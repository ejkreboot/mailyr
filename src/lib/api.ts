// Client helpers for the JSON API.
import { invalidate } from '$app/navigation';
import type { MessageAction } from './types.ts';

async function post(url: string, body: unknown) {
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data?.message ?? `Request failed (${res.status})`);
	return data;
}

/** Act on messages by id, then refresh mail data. */
export async function actOnMessages(ids: string[], action: MessageAction) {
	const result = await post('/api/messages', { ids, action });
	await invalidate('app:mail');
	return result as { count: number };
}

/** Act on every message from a sender, then refresh mail data. */
export async function actOnSender(sender: string, action: MessageAction) {
	const result = await post('/api/messages', { sender, action });
	await invalidate('app:mail');
	return result as { count: number };
}
