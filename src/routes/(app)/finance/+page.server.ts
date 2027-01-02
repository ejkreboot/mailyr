import { balanceHistory, netWorthHistory, totals } from '#lib/finance/balances.ts';
import { categoryOf } from '#lib/finance/categories.ts';
import { addDays, localToday } from '#lib/finance/dates.ts';
import { estimateDue } from '#lib/finance/property.ts';
import { detectRecurring } from '#lib/finance/recurring.ts';
import { loadLedger } from '#lib/server/finance/ledger.ts';
import type { PageServerLoad } from './$types';

/** Days of balance history drawn. */
const DAYS = 90;
/** How far ahead expected charges are listed. */
const AHEAD = 14;

export const load: PageServerLoad = async (event) => {
	event.depends('app:finance');
	await event.parent();
	const ledger = await loadLedger(event);
	const today = localToday();

	const histories = ledger.accounts.filter((a) => !a.hidden).map((account) => ({ account, history: balanceHistory(account, ledger.transactions, today, DAYS) }));
	const history = new Map(histories.map((h) => [h.account.id, h.history]));
	const institution = new Map(ledger.items.map((i) => [i.id, i.institution_name]));

	const until = addDays(today, AHEAD);
	const upcoming = detectRecurring(ledger.transactions, today, (t) => categoryOf(t, ledger.categoryRules))
		.filter((s) => s.active && s.next >= addDays(today, -1) && s.next <= until && !['cancelled', 'ignored'].includes(ledger.recurringStates[s.key]?.state ?? ''))
		.sort((a, b) => a.next.localeCompare(b.next))
		.map((s) => ({ key: s.key, merchant: s.merchant, amount: s.amount, currency: s.currency, next: s.next < today ? today : s.next, variable: s.variable }));

	// Without real estate, the loans secured by it go too.
	const other = ledger.accounts.filter((a) => !a.property_id);
	const otherHistories = histories.filter((h) => !h.account.property_id);
	/** Net worth by day is only meaningful when something in it has a past to work back from. */
	const moves = histories.some((h) => h.account.type === 'depository' || h.account.type === 'credit');
	const revalued = ledger.properties.some((p) => !p.hidden && p.values.length > 1);

	return {
		today,
		days: DAYS,
		all: {
			totals: totals(ledger.accounts, ledger.properties),
			trend: moves || revalued ? netWorthHistory(histories, today, DAYS, ledger.properties) : []
		},
		withoutRealEstate: {
			totals: totals(other),
			trend: moves ? netWorthHistory(otherHistories, today, DAYS) : []
		},
		properties: ledger.properties,
		/** Properties whose monthly RentCast estimate should be refreshed now. */
		estimatesDue: ledger.demo ? [] : ledger.properties.filter((p) => p.auto_estimate && !p.hidden && estimateDue(p, true)).map((p) => p.id),
		accounts: ledger.accounts.map((a) => ({
			...a,
			institution: institution.get(a.item_id) ?? '',
			history: !a.hidden && (a.type === 'depository' || a.type === 'credit') ? (history.get(a.id) ?? null) : null
		})),
		upcoming
	};
};
