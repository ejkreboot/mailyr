import { error, json } from '@sveltejs/kit';
import { linkToken } from '#lib/server/finance/items.ts';
import { PlaidError, plaidEnabled } from '#lib/server/finance/plaid.ts';
import type { RequestHandler } from './$types';

/** POST { itemId? } — a Plaid Link token: for a new connection, or to repair `itemId`. */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!plaidEnabled()) error(503, 'Plaid is not configured.');
	const body = await request.json().catch(() => ({}));
	const itemId = typeof body?.itemId === 'string' ? body.itemId : undefined;
	try {
		return json({ token: await linkToken(locals.supabase, locals.user!.id, itemId) });
	} catch (e) {
		if (e instanceof PlaidError) error(502, e.display ?? e.message);
		throw e;
	}
};
