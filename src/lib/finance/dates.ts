// Calendar-date helpers for `YYYY-MM-DD` strings (no time zones: bank dates are plain dates).

const DAY_MS = 86_400_000;

/** Days since the epoch for a `YYYY-MM-DD` date. */
export function dayNumber(date: string): number {
	return Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY_MS);
}

export function fromDayNumber(n: number): string {
	return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
	return fromDayNumber(dayNumber(date) + days);
}

export function daysBetween(from: string, to: string): number {
	return dayNumber(to) - dayNumber(from);
}

/** Same day of the month `months` later, clamped to the month's length (Jan 31 + 1 → Feb 28). */
export function addMonths(date: string, months: number): string {
	const y = +date.slice(0, 4);
	const m = +date.slice(5, 7) - 1 + months;
	const d = +date.slice(8, 10);
	const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

/** `YYYY-MM` of a date. */
export function monthOf(date: string): string {
	return date.slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
	return addMonths(`${month}-01`, by).slice(0, 7);
}

export function daysInMonth(month: string): number {
	return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
}

/** Today's date in the server's or browser's local time zone. */
export function localToday(now = new Date()): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const monthLong = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthShort = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayShort = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayFull = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const utc = (date: string) => new Date(`${date.length === 7 ? `${date}-01` : date}T00:00:00Z`);

/** "December 2026" */
export const monthTitle = (month: string) => monthLong.format(utc(month));
/** "Dec" */
export const monthLabel = (month: string) => monthShort.format(utc(month));
/** "Dec 2026" */
export const monthYearLabel = (date: string) => monthYear.format(utc(date));
/** "Dec 14"; the year is added when the date is far enough from `today` to be ambiguous without it. */
export function dayLabel(date: string, today?: string): string {
	return (today && Math.abs(daysBetween(today, date)) > 300 ? dayFull : dayShort).format(utc(date));
}
