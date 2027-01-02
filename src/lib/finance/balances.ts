// Balances: totals, and past balances worked back from today's balance and the transactions since.
import { addDays, dayNumber } from './dates.ts';
import { latestValue, valueHistory } from './property.ts';
import { isLiability, type FinanceAccount, type Property, type Txn } from './types.ts';

export interface Totals {
	assets: number;
	liabilities: number;
	net: number;
}

/** A property counts at its full value; what is owed on it is among the accounts. */
export function totals(accounts: FinanceAccount[], properties: Property[] = []): Totals {
	let assets = 0;
	let liabilities = 0;
	for (const a of accounts) {
		if (a.hidden || a.current_balance == null) continue;
		if (isLiability(a)) liabilities += a.current_balance;
		else assets += a.current_balance;
	}
	for (const p of properties) if (!p.hidden) assets += latestValue(p)?.amount ?? 0;
	return { assets, liabilities, net: assets - liabilities };
}

/**
 * An account's balance at the end of each of the last `days` days (oldest first, today last).
 * Yesterday's balance is today's with today's posted transactions undone. Only cash and
 * credit accounts have transactions to undo; other accounts stay level.
 */
export function balanceHistory(account: FinanceAccount, txns: Txn[], today: string, days: number): number[] {
	const out = new Array<number>(days).fill(account.current_balance ?? 0);
	if (account.type !== 'depository' && account.type !== 'credit') return out;
	// Money out lowers a cash balance and raises what is owed on a card.
	const sign = account.type === 'credit' ? -1 : 1;
	const end = dayNumber(today);
	const change = new Array<number>(days).fill(0);
	for (const t of txns) {
		if (t.pending || t.account_id !== account.id) continue;
		const back = end - dayNumber(t.date);
		if (back >= 0 && back < days) change[days - 1 - back] += t.amount * sign;
	}
	for (let i = days - 2; i >= 0; i--) out[i] = out[i + 1] + change[i + 1];
	return out;
}

export interface BalancePoint {
	date: string;
	value: number;
}

/** Net worth at the end of each of the last `days` days, from each account's history and each property's. */
export function netWorthHistory(
	histories: { account: FinanceAccount; history: number[] }[],
	today: string,
	days: number,
	properties: Property[] = []
): BalancePoint[] {
	const out: BalancePoint[] = [];
	const owned = properties.filter((p) => !p.hidden).map((p) => valueHistory(p, today, days));
	for (let i = 0; i < days; i++) {
		let value = 0;
		for (const { account, history } of histories) {
			if (account.hidden || account.current_balance == null) continue;
			value += isLiability(account) ? -history[i] : history[i];
		}
		for (const values of owned) value += values[i];
		out.push({ date: addDays(today, i - (days - 1)), value });
	}
	return out;
}
