import { error, json } from '@sveltejs/kit';
import { applyActionToSender } from '#lib/server/mail.ts';
import { unsubscribe } from '#lib/server/unsubscribe.ts';
import type { RequestHandler } from './$types';
import { check } from '#lib/server/db-error.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST { sender, messageId?, mailto?, then?: 'archive'|'trash', block?: boolean }
 * -> { status, method, url?, target?, message?, moved? }
 *
 * `messageId` unsubscribes using that message's header (from the message view).
 * When unsubscribing means sending an email, nothing is done and the answer is
 * { status: 'confirm', target }: post again with `mailto: target` once the user agrees.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const body = await request.json().catch(() => null);
	const sender = typeof body?.sender === 'string' ? body.sender.trim().toLowerCase() : '';
	if (!sender) error(400, 'Provide a sender');
	const then = body.then === 'archive' || body.then === 'trash' ? body.then : null;
	if (body.then != null && !then) error(400, 'Invalid "then"');
	if (body.messageId != null && !(typeof body.messageId === 'string' && UUID.test(body.messageId))) error(400, 'Invalid "messageId"');
	if (body.mailto != null && !(typeof body.mailto === 'string' && body.mailto.length <= 254)) error(400, 'Invalid "mailto"');

	const result = await unsubscribe(locals.supabase, locals.user.id, sender, { messageId: body.messageId, mailto: body.mailto });
	// Nothing has happened yet, so nothing follows either.
	if (result.status === 'confirm') return json(result);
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
