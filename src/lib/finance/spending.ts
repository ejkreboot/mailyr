// Spending: where the money went in a month, and how that compares.
import { category, categoryOf } from './categories.ts';
import { daysInMonth, monthOf, shiftMonth } from './dates.ts';
import type { Txn } from './types.ts';

/** A transaction with its resolved category. */
export interface SpendTxn extends Txn {
	category: string;
}

export interface CategoryTotal {
	id: string;
	total: number;
	count: number;
	/** Average of the three months before, or null with no earlier history. */
	typical: number | null;
}

export interface MerchantTotal {
	key: string;
	name: string;
	category: string;
	total: number;
	count: number;
}

export interface PacePoint {
	day: number;
	/** Cumulative spending through this day; null for days that haven't happened. */
	current: number | null;
	previous: number | null;
}

export interface MonthTotal {
	month: string;
	spent: number;
	income: number;
}

export interface MonthSummary {
	month: string;
	spent: number;
	income: number;
	/** Spending categories with activity, largest first. */
	categories: CategoryTotal[];
	/** Where income came from, largest first. */
	incomeSources: { name: string; total: number }[];
	merchants: MerchantTotal[];
	pace: PacePoint[];
	/** Every transaction in the month, newest first. */
	transactions: SpendTxn[];
}

export function annotate(txns: Txn[], rules: Record<string, string>): SpendTxn[] {
	return txns.map((t) => ({ ...t, category: categoryOf(t, rules) }));
}

const isSpending = (t: SpendTxn) => category(t.category).kind === 'spending';
const isIncome = (t: SpendTxn) => category(t.category).kind === 'income';

/** Spending and income per month. Refunds reduce spending. */
export function monthTotals(txns: SpendTxn[], months: string[]): MonthTotal[] {
	const totals = new Map(months.map((m) => [m, { month: m, spent: 0, income: 0 }]));
	for (const t of txns) {
		const row = totals.get(monthOf(t.date));
		if (!row) continue;
		if (isSpending(t)) row.spent += t.amount;
		else if (isIncome(t)) row.income -= t.amount;
	}
	return [...totals.values()];
}

export function summarizeMonth(txns: SpendTxn[], month: string, today: string): MonthSummary {
	const previous = shiftMonth(month, -1);
	const lookback = [1, 2, 3].map((n) => shiftMonth(month, -n));
	const earliest = txns.length ? monthOf(txns.reduce((a, b) => (b.date < a.date ? b : a)).date) : month;
	const history = lookback.filter((m) => m >= earliest);

	const inMonth = txns.filter((t) => monthOf(t.date) === month);
	const byCategory = new Map<string, CategoryTotal>();
	const byMerchant = new Map<string, MerchantTotal>();
	const bySource = new Map<string, number>();
	let spent = 0;
	let income = 0;

	for (const t of inMonth) {
		if (isSpending(t)) {
			spent += t.amount;
			const c = byCategory.get(t.category) ?? byCategory.set(t.category, { id: t.category, total: 0, count: 0, typical: null }).get(t.category)!;
			c.total += t.amount;
			c.count++;
			const m = byMerchant.get(t.merchant_key) ?? byMerchant.set(t.merchant_key, { key: t.merchant_key, name: t.merchant, category: t.category, total: 0, count: 0 }).get(t.merchant_key)!;
			m.total += t.amount;
			m.count++;
		} else if (isIncome(t)) {
			income -= t.amount;
			bySource.set(t.merchant, (bySource.get(t.merchant) ?? 0) - t.amount);
		}
	}

	if (history.length) {
		const past = new Map<string, number>();
		for (const t of txns) if (isSpending(t) && history.includes(monthOf(t.date))) past.set(t.category, (past.get(t.category) ?? 0) + t.amount);
		for (const c of byCategory.values()) c.typical = (past.get(c.id) ?? 0) / history.length;
	}

	// Cumulative spending by day, beside the month before.
	const days = Math.max(daysInMonth(month), daysInMonth(previous));
	const daily = (m: string) => {
		const perDay = new Array<number>(days + 1).fill(0);
		for (const t of txns) if (isSpending(t) && monthOf(t.date) === m) perDay[+t.date.slice(8, 10)] += t.amount;
		return perDay;
	};
	const cur = daily(month);
	const prev = daily(previous);
	const lastDay = month === monthOf(today) ? +today.slice(8, 10) : month < monthOf(today) ? daysInMonth(month) : 0;
	const hasPrevious = previous >= earliest;
	const pace: PacePoint[] = [];
	let runCur = 0;
	let runPrev = 0;
	for (let day = 1; day <= days; day++) {
		runCur += cur[day];
		runPrev += prev[day];
		pace.push({
			day,
			current: day <= lastDay ? runCur : null,
			previous: hasPrevious && day <= daysInMonth(previous) ? runPrev : null
		});
	}

	return {
		month,
		spent,
		income,
		categories: [...byCategory.values()].sort((a, b) => b.total - a.total),
		incomeSources: [...bySource].map(([name, total]) => ({ name, total })).filter((s) => s.total > 0).sort((a, b) => b.total - a.total),
		merchants: [...byMerchant.values()].filter((m) => m.total > 0).sort((a, b) => b.total - a.total),
		pace,
		transactions: inMonth.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount)
	};
}
