import { json } from '@sveltejs/kit';
import { recordConsent } from '#lib/server/finance/items.ts';
import { syncItem } from '#lib/server/finance/sync.ts';
import type { RequestHandler } from './$types';

/**
 * PUT { consent } — the account holder agrees to the current wording (CONSENT_VERSION) for a
 * connection made before consent was recorded. The connection is then synced, if it has accounts.
 */
export const PUT: RequestHandler = async ({ params, request, locals }) => {
	const body = await request.json().catch(() => null);
	const item = await recordConsent(locals.supabase, locals.user!.id, params.id, body?.consent);
	return json({ result: item.selected_accounts?.length === 0 ? null : await syncItem(locals.supabase, item) });
};
