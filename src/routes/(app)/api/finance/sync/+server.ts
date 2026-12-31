import { json } from '@sveltejs/kit';
import { isDemo } from '#lib/server/finance/ledger.ts';
import { syncAllItems } from '#lib/server/finance/sync.ts';
import type { RequestHandler } from './$types';

/** POST { itemId? } — sync one or all connected institutions. */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	if (isDemo(cookies)) return json({ results: [] });
	const body = await request.json().catch(() => ({}));
	const itemId = typeof body?.itemId === 'string' ? body.itemId : undefined;
	return json({ results: await syncAllItems(locals.supabase, itemId) });
};
