// Client helper for POST /api/unsubscribe.
import { invalidate } from '$app/navigation';

export interface UnsubscribeResponse {
	status: 'success' | 'manual' | 'failed' | 'pending';
	method: 'one-click' | 'mailto' | 'http' | null;
	url?: string;
	message?: string;
	moved?: number;
}

type Options = { then?: 'archive' | 'trash'; block?: boolean; refresh?: boolean; messageId?: string };

async function post(sender: string, opts: Options, mailto?: string): Promise<UnsubscribeResponse | { status: 'confirm'; target?: string }> {
	const res = await fetch('/api/unsubscribe', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ sender, messageId: opts.messageId, mailto, then: opts.then, block: opts.block })
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) return { status: 'failed', method: null, message: data?.message ?? `Request failed (${res.status})` };
	return data;
}

/**
 * Unsubscribes from a sender; with `messageId`, using that message's own unsubscribe header.
 * Some senders can only be left by emailing them. The address comes from the sender's message,
 * so it is shown and the email goes out only if the user agrees.
 */
export async function unsubscribeSender(sender: string, opts: Options = {}): Promise<UnsubscribeResponse> {
	try {
		let data = await post(sender, opts);
		if (data.status === 'confirm') {
			const target = data.target;
			if (!target) return { status: 'failed', method: null, message: 'Unsubscribe failed' };
			if (!confirm(`Unsubscribing from ${sender} means sending an email from your mailbox to:\n\n${target}\n\nSend it?`)) {
				return { status: 'failed', method: 'mailto', message: 'The unsubscribe email was not sent.' };
			}
			data = await post(sender, opts, target);
			if (data.status === 'confirm') return { status: 'failed', method: 'mailto', message: 'The unsubscribe address changed. Try again.' };
		}
		return data;
	} finally {
		if (opts.refresh !== false) await invalidate('app:mail');
	}
}

/** Open a manual unsubscribe page safely. */
export function openUnsubscribePage(url: string) {
	window.open(url, '_blank', 'noopener');
}
