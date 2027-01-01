// iCal support: SSRF-hardened feed fetching, and expansion of VEVENTs (incl. recurrence) into concrete
// occurrences for both feed subscriptions and .ics file imports.
import ICAL from 'ical.js';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { runInNewContext } from 'node:vm';

export interface ParsedEvent {
	external_id: string; // `${UID}|${occurrence start as UTC ISO}`
	title: string;
	location: string | null;
	description: string | null;
	all_day: boolean;
	starts_at: string; // UTC ISO
	ends_at: string; // UTC ISO, >= starts_at
}

export interface ParsedFeed {
	name: string | null;
	events: ParsedEvent[];
	/**
	 * UIDs whose master VEVENT is in the data: `events` holds every occurrence of these within the
	 * window, so anything stored earlier under the same UID that isn't in `events` is gone.
	 */
	series: string[];
	/**
	 * Things the data says no longer exist as stored: a whole event/series (`at: null`, from
	 * STATUS:CANCELLED or METHOD:CANCEL) or one occurrence of a series whose master isn't in the
	 * data (`at`: its original start, UTC ISO), cancelled or moved. Anything in `events` wins.
	 */
	removed: { uid: string; at: string | null }[];
}

export interface ParseOptions {
	/** Expansion window for recurring events; with `windowSingles`, also a filter for one-off events. */
	window: { from: Date; to: Date };
	/** Drop one-off events outside the window (feeds). Imports keep them. Default true. */
	windowSingles?: boolean;
}

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_ITER_STEPS = 50_000; // iterator steps per series (includes steps before the window)
const MAX_PER_SERIES = 1000;
const MAX_TOTAL = 20_000;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- URL handling

/** Trim; convert webcal(s):// to https://; require http(s); reject credentials; return normalized href. */
export function normalizeFeedUrl(input: string): string {
	let s = (input ?? '').trim();
	if (!s) throw new Error('Enter a calendar URL');
	s = s.replace(/^webcals?:\/\//i, 'https://');
	let u: URL;
	try {
		u = new URL(s);
	} catch {
		throw new Error('That does not look like a valid URL');
	}
	if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Calendar URLs must start with http://, https:// or webcal://');
	if (u.username || u.password) throw new Error('Calendar URLs with embedded credentials are not supported');
	if (!u.hostname) throw new Error('That does not look like a valid URL');
	return u.href;
}

function ipv4Blocked(ip: string): boolean {
	const p = ip.split('.').map(Number);
	const [a, b] = p;
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 192 && b === 0 && p[2] === 0) return true;
	if (a === 198 && (b === 18 || b === 19)) return true;
	if (a >= 224) return true; // multicast, reserved, broadcast
	return false;
}

function ipv6Blocked(ip: string): boolean {
	let s = ip.toLowerCase();
	const zone = s.indexOf('%');
	if (zone >= 0) s = s.slice(0, zone);
	// Embedded IPv4 in dotted form (::ffff:1.2.3.4, ::1.2.3.4, 64:ff9b::1.2.3.4)
	const dotted = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
	if (dotted) {
		const v4 = dotted[1];
		const head = s.slice(0, s.length - v4.length);
		if (/^(::ffff:|::|64:ff9b::)$/.test(head) || /^[0:]*:(ffff:)?$/.test(head)) return ipv4Blocked(v4);
		return true;
	}
	// Expand to 8 groups
	const [left, right] = s.split('::');
	const l = left ? left.split(':') : [];
	const r = right !== undefined && right ? right.split(':') : [];
	const groups = s.includes('::') ? [...l, ...Array(8 - l.length - r.length).fill('0'), ...r] : l;
	if (groups.length !== 8) return true;
	const n = groups.map((g) => parseInt(g || '0', 16));
	if (n.some((x) => Number.isNaN(x))) return true;
	if (n.every((x) => x === 0)) return true; // ::
	if (n.slice(0, 7).every((x) => x === 0) && n[7] === 1) return true; // ::1
	const hi = n[0];
	// IPv4-mapped / compatible / NAT64 given in hex form: check embedded v4
	const embedded = `${n[6] >> 8}.${n[6] & 255}.${n[7] >> 8}.${n[7] & 255}`;
	if (n.slice(0, 5).every((x) => x === 0) && (n[5] === 0xffff || n[5] === 0)) return ipv4Blocked(embedded);
	if (n[0] === 0x64 && n[1] === 0xff9b && n.slice(2, 6).every((x) => x === 0)) return ipv4Blocked(embedded);
	if ((hi & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
	if ((hi & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
	if ((hi & 0xffc0) === 0xfec0) return true; // site-local
	if ((hi & 0xff00) === 0xff00) return true; // multicast
	if (hi === 0x2001 && n[1] === 0x0db8) return true; // documentation
	if (hi === 0x2002) return ipv4Blocked(`${n[1] >> 8}.${n[1] & 255}.${n[2] >> 8}.${n[2] & 255}`); // 6to4
	return false;
}

function addressBlocked(ip: string): boolean {
	const v = isIP(ip);
	if (v === 4) return ipv4Blocked(ip);
	if (v === 6) return ipv6Blocked(ip);
	return true;
}

async function assertPublicUrl(url: URL): Promise<void> {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Calendar URLs must use http or https');
	if (url.username || url.password) throw new Error('Calendar URLs with embedded credentials are not supported');
	const host = url.hostname.replace(/^\[|\]$/g, '');
	const blocked = new Error('That address is not allowed');
	if (isIP(host)) {
		if (addressBlocked(host)) throw blocked;
		return;
	}
	if (/(^|\.)localhost$/i.test(host)) throw blocked;
	let addrs: { address: string }[];
	try {
		addrs = await lookup(host, { all: true });
	} catch {
		throw new Error('Could not resolve the calendar host');
	}
	if (!addrs.length || addrs.some((a) => addressBlocked(a.address))) throw blocked;
}

/** Fetch the feed text safely (SSRF-checked, size and time limited). */
export async function fetchFeed(url: string): Promise<string> {
	let current = new URL(normalizeFeedUrl(url));
	const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	let res: Response | null = null;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		await assertPublicUrl(current);
		try {
			res = await fetch(current, {
				redirect: 'manual',
				signal,
				headers: { Accept: 'text/calendar, */*', 'User-Agent': 'Mailyr-Calendar/1.0' }
			});
		} catch (e) {
			if (signal.aborted) throw new Error('The calendar feed took too long to respond');
			throw new Error('Could not reach the calendar feed');
		}
		if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
			await res.body?.cancel().catch(() => {});
			if (hop === MAX_REDIRECTS) throw new Error('Feed redirected too many times');
			let next: URL;
			try {
				next = new URL(res.headers.get('location')!, current);
			} catch {
				throw new Error('Feed returned an invalid redirect');
			}
			current = next;
			res = null;
			continue;
		}
		break;
	}
	if (!res) throw new Error('Feed redirected too many times');
	if (res.status < 200 || res.status >= 300) {
		await res.body?.cancel().catch(() => {});
		throw new Error(`Feed returned HTTP ${res.status}`);
	}
	const tooBig = new Error('Feed is larger than 10 MB');
	const declared = Number(res.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > MAX_BYTES) {
		await res.body?.cancel().catch(() => {});
		throw tooBig;
	}
	const chunks: Uint8Array[] = [];
	let total = 0;
	if (res.body) {
		const reader = res.body.getReader();
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				total += value.byteLength;
				if (total > MAX_BYTES) {
					await reader.cancel().catch(() => {});
					throw tooBig;
				}
				chunks.push(value);
			}
		} catch (e) {
			if (e === tooBig) throw e;
			if (signal.aborted) throw new Error('The calendar feed took too long to respond');
			throw new Error('Could not read the calendar feed');
		}
	}
	const text = new TextDecoder('utf-8').decode(Buffer.concat(chunks));
	if (!/^[\s﻿]*BEGIN:VCALENDAR/i.test(text)) throw new Error('That URL did not return an iCal calendar');
	return text;
}

// ---------------------------------------------------------------- time zones

const WINDOWS_ZONES: Record<string, string> = {
	'Eastern Standard Time': 'America/New_York',
	'Central Standard Time': 'America/Chicago',
	'Mountain Standard Time': 'America/Denver',
	'US Mountain Standard Time': 'America/Phoenix',
	'Pacific Standard Time': 'America/Los_Angeles',
	'Alaskan Standard Time': 'America/Anchorage',
	'Hawaiian Standard Time': 'Pacific/Honolulu',
	'Atlantic Standard Time': 'America/Halifax',
	'Canada Central Standard Time': 'America/Regina',
	'GMT Standard Time': 'Europe/London',
	'Greenwich Standard Time': 'Atlantic/Reykjavik',
	'W. Europe Standard Time': 'Europe/Berlin',
	'Central Europe Standard Time': 'Europe/Budapest',
	'Central European Standard Time': 'Europe/Warsaw',
	'Romance Standard Time': 'Europe/Paris',
	'E. Europe Standard Time': 'Europe/Chisinau',
	'FLE Standard Time': 'Europe/Kiev',
	'GTB Standard Time': 'Europe/Bucharest',
	'Russian Standard Time': 'Europe/Moscow',
	'Turkey Standard Time': 'Europe/Istanbul',
	'Israel Standard Time': 'Asia/Jerusalem',
	'Arab Standard Time': 'Asia/Riyadh',
	'Arabian Standard Time': 'Asia/Dubai',
	'India Standard Time': 'Asia/Kolkata',
	'China Standard Time': 'Asia/Shanghai',
	'Singapore Standard Time': 'Asia/Singapore',
	'Tokyo Standard Time': 'Asia/Tokyo',
	'Korea Standard Time': 'Asia/Seoul',
	'AUS Eastern Standard Time': 'Australia/Sydney',
	'E. Australia Standard Time': 'Australia/Brisbane',
	'New Zealand Standard Time': 'Pacific/Auckland',
	'South Africa Standard Time': 'Africa/Johannesburg',
	'E. South America Standard Time': 'America/Sao_Paulo',
	'UTC': 'UTC'
};

const dtfCache = new Map<string, Intl.DateTimeFormat | null>();

function getFormatter(tz: string): Intl.DateTimeFormat | null {
	if (dtfCache.has(tz)) return dtfCache.get(tz)!;
	let f: Intl.DateTimeFormat | null = null;
	try {
		f = new Intl.DateTimeFormat('en-US', {
			timeZone: tz,
			hourCycle: 'h23',
			year: 'numeric',
			month: 'numeric',
			day: 'numeric',
			hour: 'numeric',
			minute: 'numeric',
			second: 'numeric'
		});
	} catch {
		f = null;
	}
	dtfCache.set(tz, f);
	return f;
}

/** Resolve a TZID to a usable IANA name, or null when unknown. */
function resolveZone(tzid: string): string | null {
	const cleaned = tzid.trim().replace(/^"|"$/g, '').replace(/^\//, '');
	for (const cand of [cleaned, WINDOWS_ZONES[cleaned]]) {
		if (cand && getFormatter(cand)) return cand;
	}
	return null;
}

/** Offset (ms) of `tz` from UTC at the given instant. */
function zoneOffset(f: Intl.DateTimeFormat, instant: number): number {
	const p: Record<string, number> = {};
	for (const part of f.formatToParts(new Date(instant))) if (part.type !== 'literal') p[part.type] = Number(part.value);
	const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
	return asUtc - Math.floor(instant / 1000) * 1000;
}

/** Wall-clock time in an IANA zone -> UTC ms, DST-aware (gaps resolve forward, overlaps to the first occurrence). */
function wallToUtc(tz: string, y: number, mo: number, d: number, h: number, mi: number, s: number): number {
	const f = getFormatter(tz);
	const wall = Date.UTC(y, mo - 1, d, h, mi, s);
	if (!f) return wall;
	let utc = wall - zoneOffset(f, wall);
	const again = wall - zoneOffset(f, utc);
	if (again !== utc) {
		// Offset differs at the first guess: prefer the earlier of consistent candidates.
		const check = wall - zoneOffset(f, again);
		utc = check === again ? Math.min(utc, again) : again;
	}
	return utc;
}

// ---------------------------------------------------------------- parsing

function clip(v: unknown, max: number): string {
	return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function textProp(comp: ICAL.Component, name: string): string | null {
	try {
		const v = comp.getFirstPropertyValue(name);
		return v == null ? null : String(v);
	} catch {
		return null;
	}
}

/** Convert an ICAL.Time (as parsed from `prop`) to a UTC instant in ms. */
function instant(t: ICAL.Time, tzid: string | null): number {
	if (t.isDate) return Date.UTC(t.year, t.month - 1, t.day);
	const zone = t.zone as unknown as { tzid?: string } | undefined;
	if (zone?.tzid === 'UTC' || zone?.tzid === 'Z') return t.toUnixTime() * 1000;
	if (tzid && ICAL.TimezoneService.has(tzid)) {
		const z = ICAL.TimezoneService.get(tzid);
		const c = t.clone();
		c.zone = z!;
		return c.toUnixTime() * 1000;
	}
	if (tzid) {
		const iana = resolveZone(tzid);
		if (iana) return wallToUtc(iana, t.year, t.month, t.day, t.hour, t.minute, t.second);
	}
	return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second); // floating / unknown -> UTC
}

function tzidOf(comp: ICAL.Component, name: string): string | null {
	const p = comp.getFirstProperty(name);
	const v = p?.getParameter('tzid');
	return typeof v === 'string' && v ? v : null;
}

interface Base {
	uid: string;
	comp: ICAL.Component;
	startTzid: string | null;
	allDay: boolean;
	start: number;
	end: number;
}

function readBase(comp: ICAL.Component): Base {
	const startT = comp.getFirstPropertyValue('dtstart') as ICAL.Time | null;
	if (!startT || typeof startT !== 'object' || !('year' in startT)) throw new Error('missing DTSTART');
	const allDay = !!startT.isDate;
	const startTzid = tzidOf(comp, 'dtstart');
	const start = instant(startT, startTzid);
	if (!Number.isFinite(start)) throw new Error('bad DTSTART');
	let end: number;
	const endT = comp.getFirstPropertyValue('dtend') as ICAL.Time | null;
	const dur = comp.getFirstPropertyValue('duration') as ICAL.Duration | null;
	if (endT && typeof endT === 'object' && 'year' in endT) {
		end = instant(endT, tzidOf(comp, 'dtend') ?? startTzid);
	} else if (dur && typeof dur === 'object' && 'toSeconds' in dur) {
		end = start + dur.toSeconds() * 1000;
	} else {
		end = allDay ? start + DAY_MS : start;
	}
	if (!Number.isFinite(end) || end < start) end = allDay ? start + DAY_MS : start;
	return { uid: textProp(comp, 'uid') ?? '', comp, startTzid, allDay, start, end };
}

function isCancelled(comp: ICAL.Component): boolean {
	return (textProp(comp, 'status') ?? '').toUpperCase() === 'CANCELLED';
}

function recurrenceInstant(comp: ICAL.Component): number | null {
	const t = comp.getFirstPropertyValue('recurrence-id') as ICAL.Time | null;
	if (!t || typeof t !== 'object' || !('year' in t)) return null;
	return instant(t, tzidOf(comp, 'recurrence-id') ?? tzidOf(comp, 'dtstart'));
}

/** Longest the parser may hold the server's one thread. Real feeds at the size limit take a fraction of this. */
const PARSE_LIMIT_MS = 2000;

/**
 * Runs synchronous code and stops it when the time is up. ical.js expands recurrence rules in
 * loops of its own: a rule that can never match (a daily event on February 30th) spins forever
 * inside one call, where no step counter of ours is reached. Node's vm timeout is the one thing
 * that can interrupt such a call without a second thread.
 */
function withDeadline<T>(ms: number, run: () => T): T {
	let outcome: { value: T } | { error: unknown } | undefined;
	const attempt = () => {
		try {
			outcome = { value: run() };
		} catch (error) {
			outcome = { error };
		}
	};
	try {
		runInNewContext('attempt()', { attempt }, { timeout: ms });
	} catch (error) {
		if ((error as { code?: string })?.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw error;
		throw new Error('The calendar data took too long to read');
	}
	if (!outcome) throw new Error('The calendar data could not be read');
	if ('error' in outcome) throw outcome.error;
	return outcome.value;
}

/** Reads iCal text into events. Calendar text comes from strangers (feeds, mail): see withDeadline. */
export function parseFeed(ics: string, options: ParseOptions): ParsedFeed {
	return withDeadline(PARSE_LIMIT_MS, () => readFeed(ics, options));
}

function readFeed(ics: string, { window, windowSingles = true }: ParseOptions): ParsedFeed {
	let root: ICAL.Component;
	try {
		root = new ICAL.Component(ICAL.parse(ics.replace(/^﻿/, '')));
	} catch {
		throw new Error('The calendar data could not be read');
	}
	if (root.name !== 'vcalendar') throw new Error('The calendar data is not in iCal format');

	ICAL.TimezoneService.reset();
	for (const vtz of root.getAllSubcomponents('vtimezone')) {
		try {
			ICAL.TimezoneService.register(vtz);
		} catch {
			// ignore broken VTIMEZONE; falls back to Intl
		}
	}

	const from = window.from.getTime();
	const to = window.to.getTime();
	const name = textProp(root, 'x-wr-calname');
	// A METHOD:CANCEL message (e.g. a cancelled meeting invite) cancels every VEVENT it carries.
	const cancelAll = (textProp(root, 'method') ?? '').toUpperCase() === 'CANCEL';
	const cancelled = (c: ICAL.Component) => cancelAll || isCancelled(c);

	// Group by UID: masters/standalones vs overrides.
	const masters: ICAL.Component[] = [];
	const overrides = new Map<string, ICAL.Component[]>();
	for (const ve of root.getAllSubcomponents('vevent')) {
		if (ve.hasProperty('recurrence-id')) {
			const uid = textProp(ve, 'uid') ?? '';
			const arr = overrides.get(uid) ?? [];
			arr.push(ve);
			overrides.set(uid, arr);
		} else masters.push(ve);
	}

	const out: ParsedEvent[] = [];
	// How many events share each id so far: repeats get a #n suffix.
	const seen = new Map<string, number>();
	const series = new Set<string>();
	const removed: ParsedFeed['removed'] = [];

	const emit = (src: ICAL.Component, uid: string, allDay: boolean, start: number, end: number, windowed = true) => {
		if (out.length >= MAX_TOTAL) return;
		// Overlap with [from, to); zero-length events count when they start inside.
		if (windowed && (end > start ? !(end > from && start < to) : !(start >= from && start < to))) return;
		const startIso = new Date(start).toISOString();
		const key = `${uid || 'no-uid'}|${startIso}`;
		const nth = (seen.get(key) ?? 0) + 1;
		seen.set(key, nth);
		const id = nth === 1 ? key : `${key}#${nth}`;
		const loc = clip(textProp(src, 'location'), 500);
		const desc = clip(textProp(src, 'description'), 20000);
		out.push({
			external_id: id,
			title: clip(textProp(src, 'summary'), 500),
			location: loc || null,
			description: desc || null,
			all_day: allDay,
			starts_at: startIso,
			ends_at: new Date(end).toISOString()
		});
	};

	const usedOverrides = new Set<ICAL.Component>();

	for (const ve of masters) {
		if (out.length >= MAX_TOTAL) break;
		const uid = textProp(ve, 'uid') ?? '';
		if (cancelled(ve)) {
			// Overrides may still exist but are meaningless without the master. A cancellation
			// need not carry DTSTART, so this comes before readBase.
			for (const o of overrides.get(uid) ?? []) usedOverrides.add(o);
			if (uid) removed.push({ uid, at: null });
			continue;
		}
		try {
			const base = readBase(ve);
			if (uid) series.add(uid);
			const hasRecur = ve.hasProperty('rrule') || ve.hasProperty('rdate');
			if (!hasRecur) {
				emit(ve, base.uid, base.allDay, base.start, base.end, windowSingles);
				continue;
			}
			// Index overrides for this series by the UTC instant of their RECURRENCE-ID.
			const byInstant = new Map<number, ICAL.Component>();
			for (const o of overrides.get(base.uid) ?? []) {
				try {
					const r = recurrenceInstant(o);
					if (r !== null) {
						byInstant.set(r, o);
						usedOverrides.add(o);
					}
				} catch {
					// skip bad override
				}
			}
			const duration = base.end - base.start;
			const startT = ve.getFirstPropertyValue('dtstart') as ICAL.Time;
			const it = new ICAL.RecurExpansion({ component: ve, dtstart: startT });
			let steps = 0;
			let emitted = 0;
			const handled = new Set<number>();
			while (steps++ < MAX_ITER_STEPS && emitted < MAX_PER_SERIES && out.length < MAX_TOTAL) {
				const occ = it.next();
				if (!occ) break;
				const occStart = instant(occ, base.startTzid);
				if (occStart >= to) break;
				const ov = byInstant.get(occStart);
				if (ov) {
					handled.add(occStart);
					continue; // emitted below from the override itself (it may have moved outside this loop's range)
				}
				if (occStart + duration <= from && !(duration === 0 && occStart >= from)) continue;
				emit(ve, base.uid, base.allDay, occStart, occStart + duration);
				emitted++;
			}
			// Non-cancelled overrides replace their occurrence (possibly moved), keeping their own properties.
			for (const [, o] of byInstant) {
				if (cancelled(o)) continue;
				try {
					const ob = readBase(o);
					emit(o, base.uid, ob.allDay, ob.start, ob.end);
				} catch {
					// skip malformed override
				}
			}
		} catch {
			// malformed VEVENT: skip it
		}
	}

	// Orphan overrides (no master in the data) are treated as standalone events. Each one also
	// retracts the occurrence it replaces, which an earlier import may have stored.
	for (const [uid, list] of overrides) {
		for (const o of list) {
			if (usedOverrides.has(o)) continue;
			try {
				const r = uid ? recurrenceInstant(o) : null;
				if (r !== null && Number.isFinite(r)) removed.push({ uid, at: new Date(r).toISOString() });
				if (cancelled(o)) continue;
				const ob = readBase(o);
				emit(o, uid, ob.allDay, ob.start, ob.end, windowSingles);
			} catch {
				// skip
			}
		}
	}

	out.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
	return { name: name ? clip(name, 200) || null : null, events: out, series: [...series], removed };
}
