import { error, json } from '@sveltejs/kit';
import { isCategoryId } from '#lib/finance/categories.ts';
import { setCategoryRule } from '#lib/server/finance/ledger.ts';
import type { RequestHandler } from './$types';

/** POST { merchant, category } — file a merchant's transactions under a category; null resets it. */
export const POST: RequestHandler = async (event) => {
	const body = await event.request.json().catch(() => null);
	const merchant = typeof body?.merchant === 'string' ? body.merchant.slice(0, 200) : '';
	const category = body?.category ?? null;
	if (!merchant || (category !== null && !isCategoryId(category))) error(400, 'Provide merchant and category');
	await setCategoryRule(event, merchant, category);
	return json({ ok: true });
};
