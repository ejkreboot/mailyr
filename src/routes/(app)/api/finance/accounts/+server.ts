import { error, json } from '@sveltejs/kit';
import { setAccountHidden } from '#lib/server/finance/ledger.ts';
import type { RequestHandler } from './$types';

/** POST { id, hidden } — leave an account out of (or put it back into) totals and spending. */
export const POST: RequestHandler = async (event) => {
	const body = await event.request.json().catch(() => null);
	if (typeof body?.id !== 'string' || typeof body?.hidden !== 'boolean') error(400, 'Provide id and hidden');
	await setAccountHidden(event, body.id, body.hidden);
	return json({ ok: true });
};
