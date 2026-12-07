import { error, json } from '@sveltejs/kit';
import { applyAction, applyActionToSender } from '#lib/server/mail.ts';
import type { MessageAction } from '#lib/types.ts';
import type { RequestHandler } from './$types';

const MOVE_TARGETS = ['inbox', 'archive', 'trash', 'spam'];

function parseAction(raw: unknown): MessageAction {
	const a = raw as Record<string, unknown> | null;
	if (a?.type === 'move' && typeof a.to === 'string' && MOVE_TARGETS.includes(a.to))
		return { type: 'move', to: a.to as 'inbox' | 'archive' | 'trash' | 'spam' };
	if ((a?.type === 'read' || a?.type === 'star') && typeof a.value === 'boolean') return { type: a.type, value: a.value };
	error(400, 'Invalid action');
}

/**
 * POST { ids: string[], action }        — act on specific cached messages
 * POST { sender: string, action }       — act on every message from a sender
 * action: { type: 'move', to } | { type: 'read', value } | { type: 'star', value }
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => null);
	if (!body) error(400, 'Expected JSON body');
	const action = parseAction(body.action);

	if (typeof body.sender === 'string' && body.sender) {
		return json(await applyActionToSender(locals.supabase, body.sender, action));
	}
	if (Array.isArray(body.ids) && body.ids.every((id: unknown) => typeof id === 'string')) {
		return json(await applyAction(locals.supabase, body.ids.slice(0, 2000), action));
	}
	error(400, 'Provide ids or sender');
};
