// Recurring charges: finds subscriptions and bills in a transaction history, and decides
// which ones deserve a second look.
import { category } from './categories.ts';
import { addDays, addMonths, dayLabel, daysBetween, monthYearLabel } from './dates.ts';
import type { RecurringState, Txn } from './types.ts';

export type Cadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual';

interface CadenceSpec {
	id: Cadence;
	label: string;
	/** Short unit for "$9.99 / mo". */
	unit: string;
	days: number;
	/** Gap between two charges, in days, that counts as this cadence. */
	min: number;
	max: number;
	/** Charges needed before the pattern is believed. */
	minCount: number;
	perYear: number;
}

export const CADENCES: CadenceSpec[] = [
	{ id: 'weekly', label: 'Weekly', unit: 'wk', days: 7, min: 6, max: 8, minCount: 4, perYear: 365.25 / 7 },
	{ id: 'biweekly', label: 'Every 2 weeks', unit: '2 wk', days: 14, min: 13, max: 16, minCount: 4, perYear: 365.25 / 14 },
	{ id: 'monthly', label: 'Monthly', unit: 'mo', days: 30, min: 26, max: 35, minCount: 3, perYear: 12 },
	{ id: 'quarterly', label: 'Quarterly', unit: 'qtr', days: 91, min: 84, max: 98, minCount: 3, perYear: 4 },
	{ id: 'semiannual', label: 'Every 6 months', unit: '6 mo', days: 183, min: 170, max: 196, minCount: 2, perYear: 2 },
	{ id: 'annual', label: 'Yearly', unit: 'yr', days: 365, min: 350, max: 380, minCount: 2, perYear: 1 }
];

export const cadence = (id: Cadence) => CADENCES.find((c) => c.id === id)!;

export interface Charge {
	id: string;
	date: string;
	amount: number;
}

export interface RecurringStream {
	/** Stable id for the user's decision about this charge. */
	key: string;
	merchant: string;
	merchantKey: string;
	cadence: Cadence;
	/** Subscriptions can be cancelled at will; bills (rent, utilities, insurance, loans) mostly can't. */
	kind: 'subscription' | 'bill';
	/** Display category id. */
	category: string;
	pfcDetailed: string | null;
	/** Amounts differ from charge to charge (utilities). */
	variable: boolean;
	/** Latest charge; for variable charges, the recent average. */
	amount: number;
	/** Cost per year at the current amount. */
	annual: number;
	currency: string;
	/** Oldest first. */
	charges: Charge[];
	first: string;
	last: string;
	/** When the next charge is expected. */
	next: string;
	/** Still being charged, as far as the history shows. */
	active: boolean;
	/** Total charged over the known history. */
	total: number;
	/** Account of the latest charge. */
	accountId: string;
	website: string | null;
	/** Raw bank description of the latest charge. */
	rawName: string;
	/** The most recent change in price, if the amount is otherwise steady. */
	priceChange: { from: number; to: number; since: string; pct: number } | null;
}

const BILL_DETAIL = /INSURANCE|TAX|EDUCATION|CHILDCARE|TUITION/;
/** Categories where a varying amount can still be a recurring charge. */
const VARIABLE_OK = new Set(['housing', 'debt', 'services']);
/** Categories of everyday purchases, where two similar charges a year apart are usually coincidence. */
const EVERYDAY = new Set(['dining', 'groceries', 'transport', 'travel', 'shopping']);

const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	const mid = s.length >> 1;
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** The cadence a date-ordered series of charges follows, or null. */
function fit(series: Txn[]): CadenceSpec | null {
	if (series.length < 2) return null;
	const gaps = series.slice(1).map((t, i) => daysBetween(series[i].date, t.date));
	const mid = median(gaps);
	const spec = CADENCES.find((c) => mid >= c.min && mid <= c.max);
	if (!spec || series.length < spec.minCount) return null;
	const hits = gaps.filter((g) => g >= spec.min && g <= spec.max).length;
	// A charge that was skipped (or filed under another description) shows up as a double gap.
	const skips = gaps.filter((g) => g >= spec.min * 2 && g <= spec.max * 2).length;
	if (hits / gaps.length < 0.6 || (hits + skips) / gaps.length < 0.75) return null;
	return spec;
}

interface Candidate {
	spec: CadenceSpec;
	series: Txn[];
	variable: boolean;
}

/** Splits charges into groups of similar amount: each within 12% of the group's smallest. */
function amountClusters(txns: Txn[]): Txn[][] {
	const sorted = [...txns].sort((a, b) => a.amount - b.amount);
	const out: Txn[][] = [];
	let floor = -Infinity;
	for (const t of sorted) {
		if (t.amount > floor * 1.12 + 0.01 || !out.length) {
			out.push([]);
			floor = t.amount;
		}
		out[out.length - 1].push(t);
	}
	return out;
}

const byDate = (a: Txn, b: Txn) => a.date.localeCompare(b.date) || a.amount - b.amount;

/** Recurring series among one merchant's charges. */
function candidates(txns: Txn[], categoryId: string): Candidate[] {
	const found: Candidate[] = [];
	const used = new Set<string>();
	const accept = (series: Txn[], spec: CadenceSpec, variable = false) => {
		found.push({ spec, series, variable });
		for (const t of series) used.add(t.id);
	};
	// Two charges are thin evidence: they are held back, and believed only if they match and the
	// merchant's other charges are (nearly) all part of some recurring series.
	const pairs: { series: Txn[]; spec: CadenceSpec }[] = [];
	const consider = (series: Txn[]) => {
		const spec = fit(series);
		if (!spec) return false;
		if (series.length > 2) accept(series, spec);
		else pairs.push({ series, spec });
		return true;
	};

	for (const cluster of amountClusters(txns)) {
		const series = cluster.sort(byDate);
		if (consider(series)) continue;
		// One-off purchases of a similar size can hide a subscription: try each exact amount on its own.
		const exact = new Map<number, Txn[]>();
		for (const t of series) {
			const cents = Math.round(t.amount * 100);
			(exact.get(cents) ?? exact.set(cents, []).get(cents)!).push(t);
		}
		if (exact.size > 1) for (const same of exact.values()) consider(same);
	}
	for (const { series, spec } of pairs) {
		const [x, y] = series.map((t) => t.amount);
		const match = Math.abs(x - y) / Math.max(x, y) <= (EVERYDAY.has(categoryId) ? 0.001 : 0.01);
		if (match && txns.length - used.size - 2 <= 4) accept(series, spec);
	}

	// A price change splits one subscription into two series, the second starting where the first stopped.
	found.sort((a, b) => a.series[0].date.localeCompare(b.series[0].date));
	for (let i = 0; i < found.length; i++) {
		for (let j = i + 1; j < found.length; j++) {
			const a = found[i];
			const b = found[j];
			if (a.spec.id !== b.spec.id) continue;
			const gap = daysBetween(a.series[a.series.length - 1].date, b.series[0].date);
			if (gap < a.spec.min || gap > a.spec.max) continue;
			a.series = [...a.series, ...b.series];
			found.splice(j, 1);
			j = i;
		}
	}

	// Bills whose amount varies (utilities). When steady amounts explain only part of the
	// history, the merchant's charges taken together are the better reading; otherwise the
	// charges left over may still form a series of their own.
	if (VARIABLE_OK.has(categoryId)) {
		const variable = (series: Txn[]) => {
			const spec = series.length >= 3 ? fit(series) : null;
			if (!spec) return null;
			const mean = series.reduce((n, t) => n + t.amount, 0) / series.length;
			const sd = Math.sqrt(series.reduce((n, t) => n + (t.amount - mean) ** 2, 0) / series.length);
			return sd / mean <= 0.6 ? spec : null;
		};
		if (used.size < txns.length * 0.8) {
			const all = [...txns].sort(byDate);
			const spec = variable(all);
			if (spec) return [{ spec, series: all, variable: true }];
		}
		const rest = txns.filter((t) => !used.has(t.id)).sort(byDate);
		const spec = variable(rest);
		if (spec) accept(rest, spec, true);
	}
	return found;
}

function nextDate(last: string, spec: CadenceSpec, series: Txn[]): string {
	if (spec.id === 'weekly') return addDays(last, 7);
	if (spec.id === 'biweekly') return addDays(last, 14);
	if (spec.id === 'monthly') {
		// Some "monthly" plans bill every four weeks.
		const gaps = series.slice(1).map((t, i) => daysBetween(series[i].date, t.date));
		return gaps.length >= 3 && median(gaps) <= 28 ? addDays(last, 28) : addMonths(last, 1);
	}
	return addMonths(last, spec.id === 'quarterly' ? 3 : spec.id === 'semiannual' ? 6 : 12);
}

function priceChange(series: Txn[]): RecurringStream['priceChange'] {
	const latest = series[series.length - 1].amount;
	for (let i = series.length - 1; i > 0; i--) {
		const before = series[i - 1].amount;
		if (Math.abs(series[i].amount - before) / before < 0.04) continue;
		// The amounts since the step must have settled at the new price.
		const settled = series.slice(i).every((t) => Math.abs(t.amount - latest) / latest < 0.04);
		return settled ? { from: before, to: latest, since: series[i].date, pct: (latest - before) / before } : null;
	}
	return null;
}

/**
 * Finds recurring charges. `categoryFor` resolves a transaction's display category (the
 * user's merchant rules applied). Pending transactions, income and transfers are ignored.
 */
export function detectRecurring(txns: Txn[], today: string, categoryFor: (t: Txn) => string): RecurringStream[] {
	const byMerchant = new Map<string, Txn[]>();
	for (const t of txns) {
		if (t.pending || t.amount <= 0 || t.date > today) continue;
		if (category(categoryFor(t)).kind !== 'spending') continue;
		(byMerchant.get(t.merchant_key) ?? byMerchant.set(t.merchant_key, []).get(t.merchant_key)!).push(t);
	}

	const streams: RecurringStream[] = [];
	for (const [merchantKey, list] of byMerchant) {
		if (list.length < 2) continue;
		const newest = list.reduce((a, b) => (b.date > a.date ? b : a));
		const merchantCategory = categoryFor(newest);
		const taken = new Set<string>();

		for (const c of candidates(list, merchantCategory)) {
			const series = c.series;
			const latest = series[series.length - 1];
			const spec = c.spec;
			const recent = series.slice(-6);
			const amount = c.variable ? recent.reduce((n, t) => n + t.amount, 0) / recent.length : latest.amount;
			const grace = Math.max(7, Math.round(spec.days * 0.2));
			const categoryId = categoryFor(latest);

			// The oldest series of a merchant and cadence keeps the plain key; later ones add their amount.
			let key = `${merchantKey}:${spec.id}`;
			if (taken.has(key)) key = `${key}:${Math.round(series[0].amount * 100)}`;
			while (taken.has(key)) key += '+';
			taken.add(key);

			streams.push({
				key,
				merchant: latest.merchant,
				merchantKey,
				cadence: spec.id,
				kind: c.variable || categoryId === 'housing' || categoryId === 'debt' || BILL_DETAIL.test(latest.pfc_detailed ?? '') ? 'bill' : 'subscription',
				category: categoryId,
				pfcDetailed: latest.pfc_detailed,
				variable: c.variable,
				amount,
				annual: amount * spec.perYear,
				currency: latest.currency,
				charges: series.map((t) => ({ id: t.id, date: t.date, amount: t.amount })),
				first: series[0].date,
				last: latest.date,
				next: nextDate(latest.date, spec, series),
				active: daysBetween(latest.date, today) <= spec.days + grace,
				total: series.reduce((n, t) => n + t.amount, 0),
				accountId: latest.account_id,
				website: latest.website ?? series.findLast((t) => t.website)?.website ?? null,
				rawName: latest.name,
				priceChange: c.variable ? null : priceChange(series)
			});
		}
	}
	return streams.sort((a, b) => b.annual - a.annual);
}

// ── Review ──────────────────────────────────────────────────────────

/** What the user's own mail says about a merchant. */
export interface MailSignal {
	/** Sender domain matched to the merchant. */
	domain: string;
	messages: number;
	unread: number;
}

export interface Flag {
	id: 'still_charging' | 'renews_soon' | 'price_up' | 'new' | 'overlap' | 'unread_mail';
	label: string;
	tone: 'danger' | 'warn' | 'info';
}

export type RecurringGroup = 'alert' | 'review' | 'active' | 'ended' | 'ignored';

export interface RecurringItem extends RecurringStream {
	state: RecurringState | null;
	decidedAt: string | null;
	flags: Flag[];
	group: RecurringGroup;
	mail: MailSignal | null;
}

/** Kinds of service people often hold several of, and how many it takes to be worth pointing out. */
const OVERLAP: Record<string, { noun: string; atLeast: number }> = {
	ENTERTAINMENT_TV_AND_MOVIES: { noun: 'streaming services', atLeast: 3 },
	ENTERTAINMENT_MUSIC_AND_AUDIO: { noun: 'music and audio services', atLeast: 2 },
	ENTERTAINMENT_VIDEO_GAMES: { noun: 'gaming services', atLeast: 2 },
	PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS: { noun: 'fitness memberships', atLeast: 2 }
};

const RENEWAL_NOTICE_DAYS = 30;
const PRICE_NEWS_DAYS = 400;
const NEW_DAYS = 120;

/** Attaches the user's decisions, the reasons to review each charge, and the group it is listed under. */
export function reviewRecurring(
	streams: RecurringStream[],
	states: Record<string, { state: RecurringState; decided_at: string }>,
	mail: Record<string, MailSignal>,
	today: string
): RecurringItem[] {
	const live = (s: RecurringStream) => s.active && s.kind === 'subscription' && !['cancelled', 'ignored'].includes(states[s.key]?.state ?? '');
	// Merchants per kind of service (one merchant may bill a membership and a yearly fee separately).
	const overlapping = new Map<string, Set<string>>();
	for (const s of streams) {
		if (!live(s) || !s.pfcDetailed || !OVERLAP[s.pfcDetailed]) continue;
		(overlapping.get(s.pfcDetailed) ?? overlapping.set(s.pfcDetailed, new Set()).get(s.pfcDetailed)!).add(s.merchantKey);
	}

	return streams.map((s) => {
		const decision = states[s.key];
		const state = decision?.state ?? null;
		const flags: Flag[] = [];
		const signal = mail[s.key] ?? null;

		// A charge after the day the user cancelled means the cancellation didn't take.
		const cancelledOn = state === 'cancelled' ? decision.decided_at.slice(0, 10) : null;
		const after = cancelledOn ? s.charges.filter((c) => c.date > addDays(cancelledOn, 1)) : [];
		if (after.length) flags.push({ id: 'still_charging', label: `Charged ${dayLabel(after[after.length - 1].date, today)}, after you cancelled`, tone: 'danger' });

		if (s.active && state !== 'cancelled' && state !== 'ignored') {
			const until = daysBetween(today, s.next);
			if (s.kind === 'subscription' && ['annual', 'semiannual', 'quarterly'].includes(s.cadence) && until >= -3 && until <= RENEWAL_NOTICE_DAYS)
				flags.push({ id: 'renews_soon', label: `Renews ${dayLabel(s.next, today)}`, tone: 'warn' });
			if (s.priceChange && s.priceChange.pct > 0 && daysBetween(s.priceChange.since, today) <= PRICE_NEWS_DAYS)
				flags.push({ id: 'price_up', label: `Up ${Math.round(s.priceChange.pct * 100)}% since ${monthYearLabel(s.priceChange.since)}`, tone: 'warn' });
			const overlap = s.kind === 'subscription' && s.pfcDetailed ? OVERLAP[s.pfcDetailed] : undefined;
			const n = overlap ? (overlapping.get(s.pfcDetailed!)?.size ?? 0) : 0;
			if (s.kind === 'subscription' && daysBetween(s.first, today) <= NEW_DAYS) flags.push({ id: 'new', label: `Started ${monthYearLabel(s.first)}`, tone: 'info' });
			if (overlap && n >= overlap.atLeast) flags.push({ id: 'overlap', label: `1 of ${n} ${overlap.noun}`, tone: 'info' });
			if (s.kind === 'subscription' && signal && signal.messages >= 4 && signal.unread / signal.messages >= 0.75)
				flags.push({ id: 'unread_mail', label: `${signal.messages - signal.unread} of ${signal.messages} emails opened`, tone: 'info' });
		}

		let group: RecurringGroup;
		if (state === 'ignored') group = 'ignored';
		else if (after.length) group = 'alert';
		else if (state === 'cancelled' || !s.active) group = 'ended';
		else if (state === 'keep' || s.kind === 'bill' || !flags.length) group = 'active';
		else group = 'review';

		return { ...s, state, decidedAt: decision?.decided_at ?? null, flags, group, mail: signal };
	});
}
