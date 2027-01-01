import { error, json } from '@sveltejs/kit';
import { isCurrentConsent } from '#lib/finance/consent.ts';
import { linkToken } from '#lib/server/finance/items.ts';
import { PlaidError, plaidEnabled } from '#lib/server/finance/plaid.ts';
import type { RequestHandler } from './$types';

/**
 * POST { consent } — a Plaid Link token for a new connection. Link doesn't open until the
 *   account holder has agreed to the current wording (CONSENT_VERSION).
 * POST { itemId } — a token to repair that connection.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!plaidEnabled()) error(503, 'Plaid is not configured.');
	const body = await request.json().catch(() => ({}));
	const itemId = typeof body?.itemId === 'string' ? body.itemId : undefined;
	if (!itemId && !isCurrentConsent(body?.consent)) error(400, 'Consent is needed to connect a bank.');
	try {
		return json({ token: await linkToken(locals.supabase, locals.user!.id, itemId) });
	} catch (e) {
		if (e instanceof PlaidError) error(502, e.display ?? e.message);
		throw e;
	}
};
