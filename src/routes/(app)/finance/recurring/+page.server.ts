import { billedVia, cancelGuide } from '#lib/finance/cancel.ts';
import { categoryOf } from '#lib/finance/categories.ts';
import { localToday } from '#lib/finance/dates.ts';
import { detectRecurring, reviewRecurring } from '#lib/finance/recurring.ts';
import { loadLedger, mailDomain, mailSignals } from '#lib/server/finance/ledger.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	event.depends('app:finance');
	await event.parent();
	const ledger = await loadLedger(event);
	const today = localToday();

	const streams = detectRecurring(ledger.transactions, today, (t) => categoryOf(t, ledger.categoryRules));
	const signals = await mailSignals(event, streams);
	const items = reviewRecurring(streams, ledger.recurringStates, signals, today).map((item) => ({
		...item,
		/** How to cancel: through the intermediary that bills it, else at the service itself. */
		via: item.kind === 'subscription' ? billedVia(item.rawName) : null,
		guide: item.kind === 'subscription' ? cancelGuide(item.merchantKey) : null,
		mailDomain: mailDomain(item)
	}));

	return {
		today,
		items,
		accounts: Object.fromEntries(ledger.accounts.map((a) => [a.id, `${a.name}${a.mask ? ` ··${a.mask}` : ''}`])),
		currency: ledger.accounts.find((a) => !a.hidden)?.currency ?? 'USD'
	};
};
