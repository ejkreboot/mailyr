import { json } from '@sveltejs/kit';
import { syncAll } from '#lib/server/sync.ts';
import type { RequestHandler } from './$types';

/** POST { accountId?: string } — sync one or all of the user's accounts. */
export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const accountId = typeof body?.accountId === 'string' ? body.accountId : undefined;
	const results = await syncAll(locals.supabase, accountId);
	return json({ results });
};
