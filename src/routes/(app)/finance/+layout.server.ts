import { DbError } from '#lib/server/db-error.ts';
import { listItems } from '#lib/server/finance/items.ts';
import { hasProperties } from '#lib/server/finance/properties.ts';
import { rentcastEnabled } from '#lib/server/finance/rentcast.ts';
import { plaidEnabled } from '#lib/server/finance/plaid.ts';
import { demoLedger, isDemo, setDemo } from '#lib/server/finance/demo.ts';
import { localToday } from '#lib/finance/dates.ts';
import type { FinanceItem } from '#lib/finance/types.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, cookies, url, depends }) => {
	depends('app:finance');
	// Development aid: ?demo=1 switches to sample data, ?demo=0 back.
	const demoParam = url.searchParams.get('demo');
	if (demoParam !== null) setDemo(cookies, demoParam !== '0');
	const demo = isDemo(cookies);

	let items: FinanceItem[] = [];
	let migrated = true;
	let owned = demo;
	if (demo) items = demoLedger(localToday()).items;
	else {
		try {
			[items, owned] = await Promise.all([listItems(locals.supabase), hasProperties(locals.supabase)]);
		} catch (e) {
			// The finance tables (or their newest columns) aren't in this Supabase project yet.
			if (e instanceof DbError && (e.code === 'PGRST205' || e.code === '42P01' || e.code === '42703')) migrated = false;
			else throw e;
		}
	}
	return { finance: { enabled: plaidEnabled(), demo, migrated, items, /** Some property has been added. */ owned, estimates: demo || rentcastEnabled() } };
};
