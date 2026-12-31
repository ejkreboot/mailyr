import { error, json } from '@sveltejs/kit';
import { cleanName } from '#lib/finance/types.ts';
import { renameAccount, setAccountHidden } from '#lib/server/finance/ledger.ts';
import type { RequestHandler } from './$types';

/**
 * POST { id, hidden } — leave an account out of (or put it back into) totals and spending.
 * POST { id, name } — rename an account; a blank or null name goes back to the institution's.
 */
export const POST: RequestHandler = async (event) => {
	const body = await event.request.json().catch(() => null);
	if (typeof body?.id !== 'string') error(400, 'Provide id');
	if (typeof body.hidden === 'boolean') await setAccountHidden(event, body.id, body.hidden);
	else if ('name' in body) await renameAccount(event, body.id, cleanName(body.name));
	else error(400, 'Provide hidden or name');
	return json({ ok: true });
};
