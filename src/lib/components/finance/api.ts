// Client helpers for the finance JSON API.
import { invalidate } from '$app/navigation';

/** Calls a finance endpoint, then refreshes the finance views. Throws with the server's message. */
export async function financeCall(path: string, body: unknown, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'POST') {
	const res = await fetch(`/api/finance/${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data?.message ?? `Request failed (${res.status})`);
	await invalidate('app:finance');
	return data;
}
