import { error, json } from '@sveltejs/kit';
import { accountChoices, getItemRow } from '#lib/server/finance/items.ts';
import { PlaidError } from '#lib/server/finance/plaid.ts';
import { selectAccounts } from '#lib/server/finance/sync.ts';
import type { RequestHandler } from './$types';

/** Most accounts one institution login is expected to hold. */
const MAX_ACCOUNTS = 200;

/** GET — the institution's accounts, and which ones are in Mailyr. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const item = await getItemRow(locals.supabase, params.id);
	try {
		return json({ institution: item.institution_name, accounts: await accountChoices(locals.supabase, item) });
	} catch (e) {
		if (e instanceof PlaidError) error(502, e.display ?? e.message);
		throw e;
	}
};

/** PUT { accounts: string[] } — choose which accounts Mailyr holds (Plaid account ids), then sync. */
export const PUT: RequestHandler = async ({ params, request, locals }) => {
	const body = await request.json().catch(() => null);
	const accounts = body?.accounts;
	if (!Array.isArray(accounts) || accounts.length > MAX_ACCOUNTS || accounts.some((a) => typeof a !== 'string')) error(400, 'Provide accounts');
	try {
		return json({ result: await selectAccounts(locals.supabase, params.id, accounts) });
	} catch (e) {
		if (e instanceof PlaidError) error(502, e.display ?? e.message);
		throw e;
	}
};
