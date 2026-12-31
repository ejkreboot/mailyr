import { localToday, monthOf, shiftMonth } from '#lib/finance/dates.ts';
import { annotate, monthTotals, summarizeMonth } from '#lib/finance/spending.ts';
import { loadLedger } from '#lib/server/finance/ledger.ts';
import type { PageServerLoad } from './$types';

/** Months in the trend chart. */
const TREND = 12;

export const load: PageServerLoad = async (event) => {
	event.depends('app:finance');
	await event.parent();
	const ledger = await loadLedger(event);
	const today = localToday();
	const current = monthOf(today);
	const txns = annotate(ledger.transactions, ledger.categoryRules);
	const earliest = txns.length ? monthOf(txns[txns.length - 1].date) : current;

	// `?m=YYYY-MM`, within the months there is history for; defaults to this month.
	const param = event.url.searchParams.get('m') ?? '';
	const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(param) && param >= earliest && param <= current ? param : current;

	// The trend ends this month, unless the selected month is further back than it reaches.
	const end = month > shiftMonth(current, -TREND) ? current : month;
	const months = Array.from({ length: TREND }, (_, i) => shiftMonth(end, i - (TREND - 1))).filter((m) => m >= earliest);

	return {
		today,
		month,
		current,
		earliest,
		summary: summarizeMonth(txns, month, today),
		trend: monthTotals(txns, months),
		accounts: Object.fromEntries(ledger.accounts.map((a) => [a.id, `${a.name}${a.mask ? ` ··${a.mask}` : ''}`])),
		currency: ledger.accounts.find((a) => !a.hidden)?.currency ?? 'USD'
	};
};
