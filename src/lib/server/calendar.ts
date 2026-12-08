import type { SupabaseClient } from '@supabase/supabase-js';
import { error } from '@sveltejs/kit';
import type { CalendarEvent, CalendarRow, InvitePreview } from '#lib/types.ts';
import { check } from './db-error.ts';
import { fetchFeed, normalizeFeedUrl, parseFeed, type ParsedEvent, type ParsedFeed } from './ical.ts';

export const CALENDAR_COLORS = ['#7aa2ff', '#ff6b5a', '#5ee0b8', '#f5c46b', '#c792ea', '#5ccfe6', '#f78c6c', '#a3be8c'];

const EVENT_COLUMNS = 'id, calendar_id, external_id, title, location, description, all_day, starts_at, ends_at';
/** Feed occurrences are kept from a year back to two years ahead. */
const FEED_PAST_DAYS = 365;
const FEED_FUTURE_DAYS = 730;
/** Subscriptions older than this are refreshed when the calendar is opened. */
export const FEED_STALE_MS = 60 * 60_000;
const UPSERT_CHUNK = 500;
const DAY_MS = 86_400_000;

/** A user-facing validation problem; actions turn it into fail(400). */
export class CalendarInputError extends Error {}

// ── Calendars ───────────────────────────────────────────────────────

/** All of the user's calendars, the local one first. Creates the local calendar on first use. */
export async function listCalendars(sb: SupabaseClient): Promise<CalendarRow[]> {
	const select = () => sb.from('calendars').select('*').order('kind', { ascending: false }).order('created_at');
	let { data, error: err } = await select();
	check(err, 'Loading calendars');
	if (!data?.some((c) => c.kind === 'local')) {
		const { error: insErr } = await sb.from('calendars').insert({ kind: 'local', name: 'Personal', color: CALENDAR_COLORS[0] });
		// 23505: a concurrent request created it first; either way it exists now.
		if (insErr && insErr.code !== '23505') check(insErr, 'Creating local calendar');
		({ data, error: err } = await select());
		check(err, 'Loading calendars');
	}
	return (data ?? []) as CalendarRow[];
}

export async function getCalendar(sb: SupabaseClient, id: string): Promise<CalendarRow> {
	const { data, error: err } = await sb.from('calendars').select('*').eq('id', id).maybeSingle();
	check(err, 'Loading calendar');
	if (!data) error(404, 'Calendar not found');
	return data as CalendarRow;
}

export async function updateCalendar(sb: SupabaseClient, id: string, input: { name: string; color: string }) {
	const name = input.name.trim().slice(0, 120);
	if (!name) throw new CalendarInputError('Give the calendar a name.');
	const { error: err } = await sb.from('calendars').update({ name, color: validColor(input.color) }).eq('id', id);
	check(err, 'Updating calendar');
}

/**
 * Subscribes to an iCal feed. The feed is fetched and parsed before anything is saved,
 * so a bad URL never leaves an empty calendar behind.
 */
export async function subscribeCalendar(
	sb: SupabaseClient,
	input: { url: string; name?: string; color?: string }
): Promise<{ calendar: CalendarRow; count: number }> {
	let url: string;
	try {
		url = normalizeFeedUrl(input.url);
	} catch (e) {
		throw new CalendarInputError((e as Error).message);
	}

	const { data: existing, error: exErr } = await sb.from('calendars').select('id').eq('kind', 'ical').eq('url', url).maybeSingle();
	check(exErr);
	if (existing) throw new CalendarInputError('You are already subscribed to that calendar.');

	let feed: ParsedFeed;
	try {
		feed = parseFeed(await fetchFeed(url), { window: feedWindow() });
	} catch (e) {
		throw new CalendarInputError(`Couldn’t load that calendar: ${(e as Error).message}`);
	}

	const name = (input.name?.trim() || feed.name?.trim() || new URL(url).hostname).slice(0, 120);
	const { count: n } = await sb.from('calendars').select('id', { count: 'exact', head: true });
	const color = input.color ? validColor(input.color) : CALENDAR_COLORS[(n ?? 0) % CALENDAR_COLORS.length];

	const { data, error: err } = await sb.from('calendars').insert({ kind: 'ical', name, color, url }).select('*').single();
	if (err?.code === '23505') throw new CalendarInputError('You are already subscribed to that calendar.');
	check(err, 'Saving subscription');
	const calendar = data as CalendarRow;

	const count = await writeFeed(sb, calendar, feed);
	return { calendar, count };
}

/** Re-fetches a subscription and replaces its events. Records (rather than throws) feed errors. */
export async function syncCalendar(sb: SupabaseClient, calendar: CalendarRow): Promise<{ count: number; error?: string }> {
	if (calendar.kind !== 'ical' || !calendar.url) return { count: 0 };
	let feed: ParsedFeed;
	try {
		feed = parseFeed(await fetchFeed(calendar.url), { window: feedWindow() });
	} catch (e) {
		const message = (e as Error).message;
		await sb.from('calendars').update({ sync_error: message, last_synced_at: new Date().toISOString() }).eq('id', calendar.id);
		return { count: 0, error: message };
	}
	return { count: await writeFeed(sb, calendar, feed) };
}

/** Refreshes every subscription not synced within FEED_STALE_MS. */
export async function syncStaleCalendars(sb: SupabaseClient) {
	const calendars = (await listCalendars(sb)).filter(
		(c) => c.kind === 'ical' && (!c.last_synced_at || Date.now() - Date.parse(c.last_synced_at) > FEED_STALE_MS)
	);
	return Promise.all(calendars.map(async (c) => ({ id: c.id, ...(await syncCalendar(sb, c)) })));
}

/** Removes a subscribed calendar; its events go with it (on delete cascade). */
export async function removeCalendar(sb: SupabaseClient, id: string) {
	const calendar = await getCalendar(sb, id);
	if (calendar.kind !== 'ical') throw new CalendarInputError('Your personal calendar can’t be removed.');
	const { error: err } = await sb.from('calendars').delete().eq('id', id);
	check(err, 'Removing calendar');
}

/**
 * Upserts this run's occurrences (keyed by calendar + UID|start), then deletes whatever the
 * previous run wrote that the feed no longer contains. A failure part-way leaves old and new
 * rows but never duplicates.
 */
async function writeFeed(sb: SupabaseClient, calendar: CalendarRow, feed: ParsedFeed): Promise<number> {
	const run = crypto.randomUUID();
	const now = new Date().toISOString();
	const rows = feed.events.map((e) => ({ ...e, calendar_id: calendar.id, sync_run: run, updated_at: now }));
	for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
		const { error: err } = await sb
			.from('calendar_events')
			.upsert(rows.slice(i, i + UPSERT_CHUNK), { onConflict: 'calendar_id,external_id' });
		check(err, 'Saving calendar events');
	}
	const { error: delErr } = await sb
		.from('calendar_events')
		.delete()
		.eq('calendar_id', calendar.id)
		.or(`sync_run.is.null,sync_run.neq.${run}`);
	check(delErr, 'Pruning calendar events');
	const { error: updErr } = await sb.from('calendars').update({ last_synced_at: now, sync_error: null }).eq('id', calendar.id);
	check(updErr);
	return rows.length;
}

// ── .ics import ─────────────────────────────────────────────────────

/** Total upload size; Vercel caps request bodies at 4.5 MB. */
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;
const PAGE = 1000;
const IN_CHUNK = 200;
const IMPORTED_COLUMNS = 'id, external_id, title, location, description, all_day, starts_at, ends_at';

/** Counts: `updated` only includes events whose details actually changed. */
export type ImportResult = Pick<InvitePreview, 'calendar' | 'added' | 'updated' | 'removed'>;

type ImportedRow = Omit<CalendarEvent, 'calendar_id'> & { external_id: string };

interface ImportPlan extends ImportResult {
	calendarId: string;
	/** New and changed events to upsert. */
	writes: (ParsedEvent & { calendar_id: string })[];
	/** Stored events the data cancels or no longer contains. */
	stale: ImportedRow[];
	events: ParsedEvent[];
}

/**
 * Works out what importing .ics data into the local calendar would change, without changing it.
 * Events keep `UID|start` as their external_id, so importing the same data again, or an updated
 * invite, updates them instead of adding copies; occurrences an updated or cancelled invite no
 * longer contains are removed.
 */
async function planImport(sb: SupabaseClient, files: { name: string; text: string }[]): Promise<ImportPlan> {
	const feeds: ParsedFeed[] = [];
	for (const f of files) {
		try {
			feeds.push(parseFeed(f.text, { window: feedWindow(), windowSingles: false }));
		} catch (e) {
			throw new CalendarInputError(`${f.name}: ${(e as Error).message}.`);
		}
	}
	// Later files win when the same occurrence appears twice.
	const events = new Map(feeds.flatMap((f) => f.events).map((e) => [e.external_id, e]));
	const series = new Set(feeds.flatMap((f) => f.series));
	const removed = feeds.flatMap((f) => f.removed);
	if (!events.size && !removed.length) throw new CalendarInputError('No events found in that file.');
	const cancelledUids = new Set(removed.filter((r) => r.at === null).map((r) => r.uid));
	const retracted = new Set(removed.filter((r) => r.at !== null).map((r) => `${r.uid}|${r.at}`));

	const calendar = (await listCalendars(sb)).find((c) => c.kind === 'local')!;

	// Ids of everything earlier imports left in the local calendar...
	const index: { id: string; external_id: string }[] = [];
	for (let from = 0; ; from += PAGE) {
		const { data, error: err } = await sb
			.from('calendar_events')
			.select('id, external_id')
			.eq('calendar_id', calendar.id)
			.not('external_id', 'is', null)
			.order('id')
			.range(from, from + PAGE - 1);
		check(err, 'Loading imported events');
		index.push(...(data ?? []));
		if ((data?.length ?? 0) < PAGE) break;
	}
	// ...then the details of those this data touches.
	const uidOf = (externalId: string) => externalId.slice(0, externalId.lastIndexOf('|'));
	const isStale = (externalId: string) => {
		const uid = uidOf(externalId);
		return series.has(uid) || cancelledUids.has(uid) || retracted.has(externalId.replace(/#\d+$/, ''));
	};
	const touched = index.filter((r) => events.has(r.external_id) || isStale(r.external_id)).map((r) => r.id);
	const existing = new Map<string, ImportedRow>();
	for (let i = 0; i < touched.length; i += IN_CHUNK) {
		const { data, error: err } = await sb.from('calendar_events').select(IMPORTED_COLUMNS).in('id', touched.slice(i, i + IN_CHUNK));
		check(err, 'Loading imported events');
		for (const row of (data ?? []) as ImportedRow[]) existing.set(row.external_id, row);
	}

	const sameAs = (e: ParsedEvent, row: ImportedRow) =>
		e.title === row.title &&
		e.location === row.location &&
		e.description === row.description &&
		e.all_day === row.all_day &&
		Date.parse(e.starts_at) === Date.parse(row.starts_at) &&
		Date.parse(e.ends_at) === Date.parse(row.ends_at);

	const writes: ImportPlan['writes'] = [];
	let updated = 0;
	for (const e of events.values()) {
		const row = existing.get(e.external_id);
		if (row && sameAs(e, row)) continue;
		if (row) updated++;
		writes.push({ ...e, calendar_id: calendar.id });
	}
	const stale = [...existing.values()].filter((r) => !events.has(r.external_id));

	return {
		calendar: calendar.name,
		calendarId: calendar.id,
		added: writes.length - updated,
		updated,
		removed: stale.length,
		writes,
		stale,
		events: [...events.values()]
	};
}

/** Imports .ics data (meeting invites or an exported calendar) into the local calendar. */
export async function importIcs(sb: SupabaseClient, files: { name: string; text: string }[]): Promise<ImportResult> {
	const { calendar, added, updated, removed, writes, stale } = await planImport(sb, files);
	const now = new Date().toISOString();
	for (let i = 0; i < writes.length; i += UPSERT_CHUNK) {
		const { error: err } = await sb
			.from('calendar_events')
			.upsert(
				writes.slice(i, i + UPSERT_CHUNK).map((w) => ({ ...w, updated_at: now })),
				{ onConflict: 'calendar_id,external_id' }
			);
		check(err, 'Saving imported events');
	}
	const staleIds = stale.map((r) => r.id);
	for (let i = 0; i < staleIds.length; i += IN_CHUNK) {
		const { error: err } = await sb.from('calendar_events').delete().in('id', staleIds.slice(i, i + IN_CHUNK));
		check(err, 'Removing cancelled events');
	}
	return { calendar, added, updated, removed };
}

/**
 * Previews an email's invite, or returns null when it isn't one worth offering: replies and
 * counter-proposals from attendees (METHOD:REPLY etc.) and data with nothing in it.
 */
export async function previewInvite(sb: SupabaseClient, ics: string): Promise<InvitePreview | null> {
	const method = /^METHOD:(.*)$/im.exec(ics)?.[1].trim().toUpperCase();
	if (method && !['REQUEST', 'PUBLISH', 'CANCEL', 'ADD'].includes(method)) return null;
	let plan: ImportPlan;
	try {
		plan = await planImport(sb, [{ name: 'Invite', text: ics }]);
	} catch (e) {
		if (e instanceof CalendarInputError) return null;
		throw e;
	}
	const now = Date.now();
	const pick = (list: Pick<CalendarEvent, 'title' | 'location' | 'all_day' | 'starts_at' | 'ends_at'>[]) => {
		const sorted = [...list].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
		const e = sorted.find((x) => Date.parse(x.ends_at) >= now) ?? sorted[0];
		return e ? { title: e.title, location: e.location, all_day: e.all_day, starts_at: e.starts_at, ends_at: e.ends_at } : null;
	};
	const event = pick(plan.events) ?? pick(plan.stale);
	const at = event ? new Date(event.starts_at) : null;
	return {
		calendar: plan.calendar,
		added: plan.added,
		updated: plan.updated,
		removed: plan.removed,
		cancellation: !plan.events.length,
		event,
		occurrences: plan.events.length,
		month: at ? `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}` : null
	};
}

function feedWindow() {
	const now = Date.now();
	return { from: new Date(now - FEED_PAST_DAYS * DAY_MS), to: new Date(now + FEED_FUTURE_DAYS * DAY_MS) };
}

function validColor(c: string): string {
	return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : CALENDAR_COLORS[0];
}

// ── Events ──────────────────────────────────────────────────────────

/** Events from every calendar that overlap [from, to). */
export async function listEvents(sb: SupabaseClient, from: Date, to: Date): Promise<CalendarEvent[]> {
	const { data, error: err } = await sb
		.from('calendar_events')
		.select(EVENT_COLUMNS)
		.lt('starts_at', to.toISOString())
		.gte('ends_at', from.toISOString())
		.order('starts_at')
		.limit(5000);
	check(err, 'Loading events');
	return (data ?? []) as CalendarEvent[];
}

export interface EventInput {
	calendar_id: string;
	title: string;
	location: string | null;
	description: string | null;
	all_day: boolean;
	starts_at: string;
	ends_at: string;
}

/**
 * Reads the event editor form. Timed events arrive as ISO instants (`starts_at`, `ends_at`,
 * converted from the browser's local time); all-day events as inclusive dates
 * (`start_date`, `end_date`), stored as UTC midnights with an exclusive end.
 */
export function parseEventForm(form: FormData): EventInput {
	const str = (k: string) => String(form.get(k) ?? '').trim();
	const all_day = form.get('all_day') === 'on' || form.get('all_day') === 'true';
	let starts: Date, ends: Date;

	if (all_day) {
		const s = parseDate(str('start_date'));
		const e = parseDate(str('end_date') || str('start_date'));
		if (!s || !e) throw new CalendarInputError('Pick a start and end date.');
		starts = s;
		ends = new Date(e.getTime() + DAY_MS);
	} else {
		starts = new Date(str('starts_at'));
		ends = new Date(str('ends_at'));
		if (isNaN(starts.getTime()) || isNaN(ends.getTime())) throw new CalendarInputError('Pick a start and end time.');
	}
	if (ends < starts) throw new CalendarInputError('The event ends before it starts.');

	const title = str('title').slice(0, 500);
	if (!title) throw new CalendarInputError('Give the event a title.');
	return {
		calendar_id: str('calendar_id'),
		title,
		location: str('location').slice(0, 500) || null,
		description: str('description').slice(0, 20000) || null,
		all_day,
		starts_at: starts.toISOString(),
		ends_at: ends.toISOString()
	};
}

function parseDate(s: string): Date | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
	if (!m) return null;
	const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
	return isNaN(d.getTime()) ? null : d;
}

/** Only the local calendar takes edits; subscribed calendars mirror their feed. */
async function assertEditable(sb: SupabaseClient, calendarId: string) {
	const calendar = await getCalendar(sb, calendarId);
	if (calendar.kind !== 'local') throw new CalendarInputError('Events from subscribed calendars are read-only.');
}

async function getEventCalendarId(sb: SupabaseClient, id: string): Promise<string> {
	const { data, error: err } = await sb.from('calendar_events').select('calendar_id').eq('id', id).maybeSingle();
	check(err, 'Loading event');
	if (!data) error(404, 'Event not found');
	return data.calendar_id as string;
}

export async function createEvent(sb: SupabaseClient, input: EventInput): Promise<CalendarEvent> {
	await assertEditable(sb, input.calendar_id);
	const { data, error: err } = await sb.from('calendar_events').insert(input).select(EVENT_COLUMNS).single();
	check(err, 'Creating event');
	return data as CalendarEvent;
}

export async function updateEvent(sb: SupabaseClient, id: string, input: EventInput): Promise<CalendarEvent> {
	await assertEditable(sb, await getEventCalendarId(sb, id));
	await assertEditable(sb, input.calendar_id);
	const { data, error: err } = await sb
		.from('calendar_events')
		.update({ ...input, updated_at: new Date().toISOString() })
		.eq('id', id)
		.select(EVENT_COLUMNS)
		.single();
	check(err, 'Updating event');
	return data as CalendarEvent;
}

export async function deleteEvent(sb: SupabaseClient, id: string) {
	await assertEditable(sb, await getEventCalendarId(sb, id));
	const { error: err } = await sb.from('calendar_events').delete().eq('id', id);
	check(err, 'Deleting event');
}
