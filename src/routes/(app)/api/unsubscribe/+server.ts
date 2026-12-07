import { error, json } from '@sveltejs/kit';
import { applyActionToSender } from '#lib/server/mail.ts';
import { unsubscribe } from '#lib/server/unsubscribe.ts';
import type { RequestHandler } from './$types';
import { check } from '#lib/server/db-error.ts';

/**
 * POST { sender, then?: 'archive'|'trash', block?: boolean }
 * -> { status, method, url?, message?, moved? }
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const body = await request.json().catch(() => null);
	const sender = typeof body?.sender === 'string' ? body.sender.trim().toLowerCase() : '';
	if (!sender) error(400, 'Provide a sender');
	const then = body.then === 'archive' || body.then === 'trash' ? body.then : null;
	if (body.then != null && !then) error(400, 'Invalid "then"');

	const result = await unsubscribe(locals.supabase, locals.user.id, sender);
	let moved: number | undefined;

	try {
		if (then && (result.status === 'success' || result.status === 'manual')) {
			moved = (await applyActionToSender(locals.supabase, sender, { type: 'move', to: then })).count;
		}
		if (body.block === true) {
			const { error: err } = await locals.supabase
				.from('sender_rules')
				.upsert({ user_id: locals.user.id, from_address: sender, action: 'block' }, { onConflict: 'user_id,from_address' });
			check(err);
			moved = (moved ?? 0) + (await applyActionToSender(locals.supabase, sender, { type: 'move', to: 'trash' })).count;
		}
	} catch (e) {
		return json({ ...result, moved, message: `${result.message ?? ''} Follow-up failed: ${e instanceof Error ? e.message : e}`.trim() });
	}
	return json({ ...result, moved });
};
