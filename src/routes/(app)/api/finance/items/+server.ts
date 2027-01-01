import { error, json } from '@sveltejs/kit';
import { cleanName } from '#lib/finance/types.ts';
import { accountChoices, connectItem, disconnectItem, getItemRow, markRepaired, renameItem } from '#lib/server/finance/items.ts';
import { PlaidError } from '#lib/server/finance/plaid.ts';
import { selectAccounts, syncItem } from '#lib/server/finance/sync.ts';
import type { RequestHandler } from './$types';

async function body(request: Request): Promise<Record<string, unknown>> {
	const data = await request.json().catch(() => null);
	if (!data || typeof data !== 'object') error(400, 'Expected JSON body');
	return data;
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);

/**
 * POST { publicToken, institution: { id, name }, consent } — finish connecting a new institution.
 *   `consent` is the version of the wording the account holder agreed to (CONSENT_VERSION).
 *   With one account it is added and synced. With several (or one that another login at
 *   the same institution already brought in), nothing is added yet: the response is
 *   { choose: itemId } and the user picks (PUT …/items/[id]/accounts).
 * POST { itemId } — a connection was repaired in Link's update mode; it is synced.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const data = await body(request);
	try {
		let item;
		if (typeof data.publicToken === 'string') {
			const institution = (data.institution ?? {}) as Record<string, unknown>;
			item = await connectItem(locals.user!.id, data.publicToken, { id: text(institution.id), name: text(institution.name) }, data.consent);
			const accounts = await accountChoices(locals.supabase, item);
			if (accounts.length !== 1 || accounts[0].duplicate) return json({ choose: item.id });
			return json({ result: await selectAccounts(locals.supabase, item.id, [accounts[0].id]) });
		} else if (typeof data.itemId === 'string') {
			await markRepaired(locals.supabase, data.itemId);
			item = await getItemRow(locals.supabase, data.itemId);
		} else error(400, 'Provide publicToken or itemId');
		return json({ result: await syncItem(locals.supabase, item) });
	} catch (e) {
		if (e instanceof PlaidError) error(502, e.display ?? e.message);
		throw e;
	}
};

/** PATCH { id, name } — rename an institution; a blank or null name goes back to its own. */
export const PATCH: RequestHandler = async ({ request, locals }) => {
	const data = await body(request);
	const id = text(data.id);
	if (!id) error(400, 'Provide id');
	await renameItem(locals.supabase, id, cleanName(data.name));
	return json({ ok: true });
};

/** DELETE { id } — disconnect an institution and remove its accounts and transactions. */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	const id = text((await body(request)).id);
	if (!id) error(400, 'Provide id');
	try {
		await disconnectItem(locals.supabase, locals.user!.id, id);
	} catch (e) {
		if (e instanceof PlaidError) error(502, e.display ?? e.message);
		throw e;
	}
	return json({ ok: true });
};
