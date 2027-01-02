// Real estate: what a property is worth on a day, and what is owed against it.
import { addDays, dayNumber, daysBetween } from './dates.ts';
import type { FinanceAccount, Property, PropertyValue, ValueSource } from './types.ts';

export const SOURCE_LABEL: Record<ValueSource, string> = {
	estimate: 'My estimate',
	appraisal: 'Appraisal',
	assessment: 'Tax assessment',
	purchase: 'Purchase price',
	rentcast: 'RentCast'
};

/** Sources the user can enter a value under. */
export const MANUAL_SOURCES = ['estimate', 'appraisal', 'assessment', 'purchase'] as const satisfies ValueSource[];

/** A value older than this is flagged. */
export const STALE_DAYS = 182;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/**
 * Whether RentCast may be asked again. Requests are metered: an automatic refresh waits 30
 * days and one the user asks for waits a day. After a failure both come round sooner.
 */
export function estimateDue(p: Pick<Property, 'estimate_checked_at' | 'estimate_error'>, automatic: boolean, now = Date.now()): boolean {
	return !p.estimate_checked_at || Date.parse(p.estimate_checked_at) <= now - estimateWait(p, automatic);
}

export function estimateWait(p: Pick<Property, 'estimate_error'>, automatic: boolean): number {
	if (automatic) return p.estimate_error ? DAY_MS : 30 * DAY_MS;
	return p.estimate_error ? MINUTE_MS : DAY_MS;
}

/** One value per day, oldest first. On the same day, one the user entered wins over RentCast's. */
function timeline(values: PropertyValue[]): PropertyValue[] {
	const byDate = new Map<string, PropertyValue>();
	for (const v of values) {
		const other = byDate.get(v.date);
		if (!other || other.source === 'rentcast') byDate.set(v.date, v);
	}
	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The value that counts now: the latest one. */
export function latestValue(p: Property): PropertyValue | null {
	return timeline(p.values).at(-1) ?? null;
}

export function isStale(v: PropertyValue, today: string): boolean {
	return daysBetween(v.date, today) > STALE_DAYS;
}

/**
 * A property's value at the end of each of the last `days` days (oldest first, today last).
 * Between two dated values it moves in a straight line; before the first and after the last
 * it is level, so adding a property doesn't read as a gain.
 */
export function valueHistory(p: Property, today: string, days: number): number[] {
	const line = timeline(p.values);
	if (!line.length) return new Array<number>(days).fill(0);
	const points = line.map((v) => ({ day: dayNumber(v.date), amount: v.amount }));
	const last = points[points.length - 1];
	const first = dayNumber(addDays(today, 1 - days));
	const out: number[] = [];
	let next = 0;
	for (let i = 0; i < days; i++) {
		const day = first + i;
		while (next < points.length && points[next].day <= day) next++;
		// Today is the latest value even if that is dated tomorrow in the user's time zone.
		if (next === points.length || i === days - 1) out.push(last.amount);
		else if (next === 0) out.push(points[0].amount);
		else {
			const a = points[next - 1];
			const b = points[next];
			out.push(a.amount + ((b.amount - a.amount) * (day - a.day)) / (b.day - a.day));
		}
	}
	return out;
}

export interface Standing {
	/** Owed on the linked loans. */
	owed: number;
	equity: number;
	/** Loan-to-value, 0–1 (above 1 when more is owed than it is worth). */
	ltv: number;
}

/**
 * Equity in a property, from the linked loans that count in totals. Null when its value or a
 * loan's balance isn't known.
 */
export function standing(p: Property, accounts: FinanceAccount[]): Standing | null {
	const value = latestValue(p)?.amount;
	const loans = accounts.filter((a) => a.property_id === p.id && !a.hidden);
	if (!value || loans.some((a) => a.current_balance == null)) return null;
	const owed = loans.reduce((n, a) => n + a.current_balance!, 0);
	return { owed, equity: value - owed, ltv: owed / value };
}
