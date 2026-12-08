// Gmail adapter: talks to the Gmail REST API with plain fetch.
import MailComposer from 'nodemailer/lib/mail-composer';
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';
import type { Address, Folder } from '#lib/types.ts';
import type {
	GmailCredentials,
	MailProvider,
	OutgoingMessage,
	ProviderContext,
	ProviderMessageHeader,
	SyncOptions,
	SyncResult
} from './types.ts';
import { base64urlEncode, decodeCalendarPart, extractBody, toHeader, type GmailMessage } from './gmail/parse.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const METADATA_HEADERS = ['From', 'To', 'Cc', 'Subject', 'Date', 'List-Unsubscribe', 'List-Unsubscribe-Post', 'List-Id', 'Message-ID'];
const CONCURRENCY = 12;
const MAX_TRIES = 4;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class HistoryExpired extends Error {}

export async function refreshGoogleToken(refreshToken: string): Promise<{ accessToken: string; expiresAt: number }> {
	if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error('Google OAuth is not configured on this server.');
	const res = await fetch(TOKEN_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			client_id: GOOGLE_CLIENT_ID,
			client_secret: GOOGLE_CLIENT_SECRET,
			refresh_token: refreshToken,
			grant_type: 'refresh_token'
		})
	});
	const body = (await res.json().catch(() => ({}))) as {
		access_token?: string;
		expires_in?: number;
		error?: string;
		error_description?: string;
	};
	if (!res.ok || !body.access_token) {
		if (body.error === 'invalid_grant')
			throw new Error('Google access was revoked or expired. Reconnect this account.');
		throw new Error(`Google token refresh failed: ${body.error_description ?? body.error ?? res.status}`);
	}
	return { accessToken: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
}

export function createGmailProvider(credentials: GmailCredentials, ctx: ProviderContext): MailProvider {
	let creds = { ...credentials };

	async function accessToken(force = false): Promise<string> {
		if (!force && creds.accessToken && creds.expiresAt && creds.expiresAt - Date.now() > 60_000) return creds.accessToken;
		const t = await refreshGoogleToken(creds.refreshToken);
		creds = { ...creds, accessToken: t.accessToken, expiresAt: t.expiresAt };
		await ctx.onCredentialsUpdate?.(creds).catch(() => {});
		return creds.accessToken!;
	}

	async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; query?: URLSearchParams } = {}): Promise<T> {
		const url = `${API}${path}${init.query ? `?${init.query}` : ''}`;
		let refreshedOn401 = false;
		for (let attempt = 1; ; attempt++) {
			const token = await accessToken();
			const res = await fetch(url, {
				method: init.method ?? 'GET',
				headers: {
					authorization: `Bearer ${token}`,
					...(init.body !== undefined ? { 'content-type': 'application/json' } : {})
				},
				body: init.body !== undefined ? JSON.stringify(init.body) : undefined
			});
			if (res.ok) {
				const text = await res.text();
				return (text ? JSON.parse(text) : {}) as T;
			}
			if (res.status === 401 && !refreshedOn401) {
				refreshedOn401 = true;
				await accessToken(true);
				continue;
			}
			if ((res.status === 429 || res.status >= 500) && attempt < MAX_TRIES) {
				const retryAfter = Number(res.headers.get('retry-after'));
				await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 8000) : 500 * 2 ** (attempt - 1));
				continue;
			}
			const err = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
			const msg = err?.error?.message ?? res.statusText;
			if (res.status === 404 && path.startsWith('/history')) throw new HistoryExpired(msg);
			throw new Error(`Gmail API error (${res.status}): ${msg}`);
		}
	}

	async function pool<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
		const out: R[] = new Array(items.length);
		let next = 0;
		const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
			while (next < items.length) {
				const i = next++;
				out[i] = await fn(items[i]);
			}
		});
		await Promise.all(workers);
		return out;
	}

	async function listIds(folder: Folder, limit: number): Promise<string[]> {
		const q = new URLSearchParams();
		switch (folder) {
			case 'inbox': q.append('labelIds', 'INBOX'); break;
			case 'sent': q.append('labelIds', 'SENT'); break;
			case 'drafts': q.append('labelIds', 'DRAFT'); break;
			case 'spam': q.append('labelIds', 'SPAM'); q.set('includeSpamTrash', 'true'); break;
			case 'trash': q.append('labelIds', 'TRASH'); q.set('includeSpamTrash', 'true'); break;
			case 'archive': q.set('q', '-in:inbox -in:sent -in:spam -in:trash -in:drafts -in:chats'); break;
		}
		const ids: string[] = [];
		let pageToken: string | undefined;
		while (ids.length < limit) {
			q.set('maxResults', String(Math.min(500, limit - ids.length)));
			if (pageToken) q.set('pageToken', pageToken);
			const r = await api<{ messages?: { id: string }[]; nextPageToken?: string }>('/messages', { query: q });
			for (const m of r.messages ?? []) ids.push(m.id);
			pageToken = r.nextPageToken;
			if (!pageToken) break;
		}
		return ids.slice(0, limit);
	}

	/** Returns null for messages that no longer exist. */
	async function fetchMetadata(id: string): Promise<GmailMessage | null> {
		const q = new URLSearchParams({ format: 'metadata' });
		for (const h of METADATA_HEADERS) q.append('metadataHeaders', h);
		try {
			return await api<GmailMessage>(`/messages/${encodeURIComponent(id)}`, { query: q });
		} catch (e) {
			if (e instanceof Error && /\(404\)/.test(e.message)) return null;
			throw e;
		}
	}

	function maxHistory(a: string | undefined, b: string | undefined): string | undefined {
		if (!a) return b;
		if (!b) return a;
		return BigInt(b) > BigInt(a) ? b : a;
	}

	async function initialSync(options: SyncOptions): Promise<SyncResult> {
		const profile = await api<{ historyId: string }>('/profile');
		const lists = await Promise.all(options.folders.map((f) => listIds(f, options.initialLimit)));
		const ids = [...new Set(lists.flat())];
		const fetched = await pool(ids, fetchMetadata);
		const messages: ProviderMessageHeader[] = [];
		let historyId: string | undefined = profile.historyId;
		for (const m of fetched) {
			if (!m) continue;
			messages.push(toHeader(m));
			historyId = maxHistory(historyId, m.historyId);
		}
		// The profile historyId was captured before listing, so changes made during the sync are replayed next time.
		return { messages, removedIds: [], state: { historyId: profile.historyId } };
	}

	async function incrementalSync(startHistoryId: string): Promise<SyncResult> {
		const touched = new Set<string>();
		const deleted = new Set<string>();
		let latest = startHistoryId;
		let pageToken: string | undefined;
		do {
			const q = new URLSearchParams({ startHistoryId, maxResults: '500' });
			for (const t of ['messageAdded', 'messageDeleted', 'labelAdded', 'labelRemoved']) q.append('historyTypes', t);
			if (pageToken) q.set('pageToken', pageToken);
			const r = await api<{
				history?: {
					id: string;
					messagesAdded?: { message: { id: string } }[];
					messagesDeleted?: { message: { id: string } }[];
					labelsAdded?: { message: { id: string } }[];
					labelsRemoved?: { message: { id: string } }[];
				}[];
				nextPageToken?: string;
				historyId?: string;
			}>('/history', { query: q });
			for (const h of r.history ?? []) {
				for (const x of h.messagesAdded ?? []) { touched.add(x.message.id); deleted.delete(x.message.id); }
				for (const x of h.labelsAdded ?? []) touched.add(x.message.id);
				for (const x of h.labelsRemoved ?? []) touched.add(x.message.id);
				for (const x of h.messagesDeleted ?? []) { deleted.add(x.message.id); touched.delete(x.message.id); }
			}
			latest = maxHistory(latest, r.historyId) ?? latest;
			pageToken = r.nextPageToken;
		} while (pageToken);

		const fetched = await pool([...touched], async (id) => ({ id, m: await fetchMetadata(id) }));
		const messages: ProviderMessageHeader[] = [];
		const removedIds = new Set(deleted);
		for (const { id, m } of fetched) {
			if (m) messages.push(toHeader(m));
			else removedIds.add(id);
		}
		return { messages, removedIds: [...removedIds], state: { historyId: latest } };
	}

	async function batchModify(ids: string[], add: string[], remove: string[]) {
		for (let i = 0; i < ids.length; i += 1000) {
			await api('/messages/batchModify', {
				method: 'POST',
				body: { ids: ids.slice(i, i + 1000), addLabelIds: add, removeLabelIds: remove }
			});
		}
	}

	return {
		async testConnection() {
			await api('/profile');
		},

		async sync(state, options) {
			const historyId = typeof state?.historyId === 'string' ? state.historyId : undefined;
			if (!historyId) return initialSync(options);
			try {
				return await incrementalSync(historyId);
			} catch (e) {
				if (e instanceof HistoryExpired) return initialSync(options);
				throw e;
			}
		},

		async getMessage(id) {
			const m = await api<GmailMessage>(`/messages/${encodeURIComponent(id)}`, { query: new URLSearchParams({ format: 'full' }) });
			const { calendarPart, ...body } = extractBody(m.payload);
			let calendar: string | null = null;
			if (calendarPart) {
				// An unreadable invite shouldn't stop the message from opening.
				try {
					const data =
						calendarPart.data ??
						(
							await api<{ data?: string }>(
								`/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(calendarPart.attachmentId!)}`
							)
						).data;
					if (data) calendar = decodeCalendarPart(data, calendarPart.charset);
				} catch {
					calendar = null;
				}
			}
			return { ...body, calendar };
		},

		async setFlags(ids, flags) {
			if (!ids.length) return;
			const add: string[] = [];
			const remove: string[] = [];
			if (flags.read !== undefined) (flags.read ? remove : add).push('UNREAD');
			if (flags.starred !== undefined) (flags.starred ? add : remove).push('STARRED');
			if (add.length || remove.length) await batchModify(ids, add, remove);
		},

		async move(ids, to) {
			const map = new Map<string, string | null>(ids.map((id) => [id, id]));
			if (!ids.length) return map;
			const plans: Partial<Record<Folder, [string[], string[]]>> = {
				inbox: [['INBOX'], ['TRASH', 'SPAM']],
				archive: [[], ['INBOX', 'SPAM', 'TRASH']],
				trash: [['TRASH'], ['INBOX', 'SPAM']],
				spam: [['SPAM'], ['INBOX', 'TRASH']]
			};
			const plan = plans[to];
			if (!plan) throw new Error(`Gmail cannot move messages to "${to}".`);
			await batchModify(ids, plan[0], plan[1]);
			return map;
		},

		async send(message: OutgoingMessage) {
			const fmt = (a: Address) => ({ name: a.name ?? '', address: a.address });
			const composer = new MailComposer({
				from: fmt(message.from),
				to: message.to.map(fmt),
				cc: message.cc?.map(fmt),
				bcc: message.bcc?.map(fmt),
				subject: message.subject,
				text: message.text,
				html: message.html,
				inReplyTo: message.inReplyTo ?? undefined,
				references: message.references ?? undefined
			});
			const raw = await new Promise<Buffer>((resolve, reject) =>
				composer.compile().build((err, buf) => (err ? reject(err) : resolve(buf)))
			);
			await api('/messages/send', { method: 'POST', body: { raw: base64urlEncode(raw) } });
		},

		async close() {}
	};
}
