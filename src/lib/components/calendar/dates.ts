// Calendar date helpers, safe for client and server.
// Grid days are plain calendar dates ('YYYY-MM-DD'), independent of time zone, so the grid
// renders identically on server and client. Placing events on days uses the browser's zone
// (timed events) or the UTC date (all-day events, see CalendarEvent).
import type { CalendarEvent } from '#lib/types.ts';

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export interface GridDay {
	key: string;
	day: number;
	inMonth: boolean;
}

export const dayKey = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
export const monthKey = (y: number, m: number) => `${y}-${pad(m)}`;
export const localDayKey = (d: Date) => dayKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
const utcDayKey = (d: Date) => dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());

/** Neighbouring month as { year, month } (month is 1–12). */
export function shiftMonth(year: number, month: number, by: number) {
	const d = new Date(Date.UTC(year, month - 1 + by, 1));
	return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/** Whole weeks (Sunday first) covering the month: 35 or 42 days. */
export function monthGrid(year: number, month: number): GridDay[] {
	const first = new Date(Date.UTC(year, month - 1, 1));
	const start = first.getTime() - first.getUTCDay() * DAY_MS;
	const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const cells = Math.ceil((first.getUTCDay() + daysInMonth) / 7) * 7;
	return Array.from({ length: cells }, (_, i) => {
		const d = new Date(start + i * DAY_MS);
		return { key: utcDayKey(d), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month - 1 };
	});
}

/** Short weekday names, Sunday first. */
export function weekdayNames(): string[] {
	const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });
	return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2023, 0, 1 + i)))); // 2023-01-01 was a Sunday
}

export function monthTitle(year: number, month: number): string {
	return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
		new Date(Date.UTC(year, month - 1, 1))
	);
}

/**
 * The days an event covers, in order. All-day events use their UTC dates (end exclusive);
 * timed events use local dates, and one ending exactly at midnight doesn't spill into that day.
 */
export function eventDays(ev: CalendarEvent, max = 62): string[] {
	const start = new Date(ev.starts_at);
	const end = new Date(ev.ends_at);
	const keys: string[] = [];
	if (ev.all_day) {
		for (let t = start.getTime(); t < Math.max(end.getTime(), start.getTime() + 1) && keys.length < max; t += DAY_MS)
			keys.push(utcDayKey(new Date(t)));
		return keys;
	}
	const last = end > start ? new Date(end.getTime() - 1) : start;
	const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
	while (d <= last && keys.length < max) {
		keys.push(localDayKey(d));
		d.setDate(d.getDate() + 1);
	}
	return keys;
}

/** "9 AM", "9:30 AM" (locale-aware). */
export function shortTime(iso: string | Date): string {
	const d = new Date(iso);
	return d.toLocaleTimeString(undefined, d.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' });
}

/** Human range for the event details view. */
export function describeRange(ev: Pick<CalendarEvent, 'all_day' | 'starts_at' | 'ends_at'>): string {
	const dateFmt = (d: Date, utc: boolean) =>
		d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', ...(utc && { timeZone: 'UTC' }) });
	const start = new Date(ev.starts_at);
	const end = new Date(ev.ends_at);
	if (ev.all_day) {
		const lastDay = new Date(Math.max(end.getTime() - DAY_MS, start.getTime()));
		return lastDay.getTime() === start.getTime() ? `${dateFmt(start, true)} · All day` : `${dateFmt(start, true)} – ${dateFmt(lastDay, true)}`;
	}
	if (localDayKey(start) === localDayKey(end)) return `${dateFmt(start, false)} · ${shortTime(start)} – ${shortTime(end)}`;
	return `${dateFmt(start, false)} ${shortTime(start)} – ${dateFmt(end, false)} ${shortTime(end)}`;
}

// ── Editor values ──────────────────────────────────────────────────

/** 'YYYY-MM-DD' and 'HH:MM' in local time, for <input type="date|time">. */
export function toLocalInputs(d: Date): { date: string; time: string } {
	return { date: localDayKey(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

/** Local date + time inputs → Date (invalid Date if incomplete). */
export function fromLocalInputs(date: string, time: string): Date {
	const [y, m, d] = date.split('-').map(Number);
	const [hh, mm] = (time || '00:00').split(':').map(Number);
	return new Date(y, m - 1, d, hh, mm);
}

/** Inclusive all-day date range of a stored all-day event. */
export function allDayInputs(ev: CalendarEvent): { start: string; end: string } {
	const start = new Date(ev.starts_at);
	const lastDay = new Date(Math.max(new Date(ev.ends_at).getTime() - DAY_MS, start.getTime()));
	return { start: utcDayKey(start), end: utcDayKey(lastDay) };
}

export function addDays(dateKey: string, days: number): string {
	const [y, m, d] = dateKey.split('-').map(Number);
	return utcDayKey(new Date(Date.UTC(y, m - 1, d + days)));
}

/** What the event dialog shows: a new event on a day, or an existing event. */
export type EventDialogTarget = { kind: 'new'; date: string } | { kind: 'event'; event: CalendarEvent };
