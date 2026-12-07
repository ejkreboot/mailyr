// Client helper for POST /api/unsubscribe.
import { invalidate } from '$app/navigation';

export interface UnsubscribeResponse {
	status: 'success' | 'manual' | 'failed' | 'pending';
	method: 'one-click' | 'mailto' | 'http' | null;
	url?: string;
	message?: string;
	moved?: number;
}

export async function unsubscribeSender(
	sender: string,
	opts: { then?: 'archive' | 'trash'; block?: boolean; refresh?: boolean } = {}
): Promise<UnsubscribeResponse> {
	try {
		const res = await fetch('/api/unsubscribe', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ sender, then: opts.then, block: opts.block })
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) return { status: 'failed', method: null, message: data?.message ?? `Request failed (${res.status})` };
		return data as UnsubscribeResponse;
	} finally {
		if (opts.refresh !== false) await invalidate('app:mail');
	}
}

/** Open a manual unsubscribe page safely. */
export function openUnsubscribePage(url: string) {
	window.open(url, '_blank', 'noopener');
}
