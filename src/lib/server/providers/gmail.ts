// Gmail adapter: talks to the Gmail REST API with plain fetch.
import MailComposer from 'nodemailer/lib/mail-composer';
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';
import type { Address, Folder } from '#lib/types.ts';
import type {
	GmailCredentials,
	MailProvider,
	OutgoingMessage,
	ProviderContext,
	SyncOptions,
	SyncResult
} from './types.ts';
import { base64urlEncode, decodeCalendarPart, extractBody, toHeader, type GmailMessage } from './gmail/parse.ts';
import { isRateLimited, limiterFor, MESSAGE_METADATA_COST, quotaCost, rateLimitInfo } from './gmail/quota.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const METADATA_HEADERS = ['From', 'To', 'Cc', 'Subject', 'Date', 'List-Unsubscribe', 'List-Unsubscribe-Post', 'List-Id', 'Message-ID'];
const CONCURRENCY = 12;
const MAX_TRIES = 4;
const MAX_RATE_LIMITED_TRIES = 4;
/** Longest wait for a quota window to reset before retrying; Vercel functions stop at 60 s. */
const MAX_QUOTA_WAIT_MS = 30_000;
/**
 * First-sync size per folder, capped below the caller's limit. Each message costs 20 quota units
 * to fetch, against 6,000 a minute per user, so the first sync is spread over several runs.
 */
const INITIAL_FOLDER_CAP: Partial<Record<Folder, number>> = { sent: 150, archive: 150, spam: 50, trash: 50 };
/**
 * Message fetches per sync run, in quota units and time: what fits in one quota minute and well
 * inside a 60 s function. Messages left over are fetched by the next sync.
 */
const RUN_BUDGET_UNITS = 3_600;
const RUN_BUDGET_MS = 35_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class HistoryExpired extends Error {}
/** Gmail kept refusing requests for quota; the caller can stop and continue later. */
class RateLimited extends Error {}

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
	// Requests are paced to stay under Gmail's per-user quota (see gmail/quota.ts).
	const quota = limiterFor(ctx.accountEmail);

	async function accessToken(force = false): Promise<string> {
		if (!force && creds.accessToken && creds.expiresAt && creds.expiresAt - Date.now() > 60_000) return creds.accessToken;
		const t = await refreshGoogleToken(creds.refreshToken);
		creds = { ...creds, accessToken: t.accessToken, expiresAt: t.expiresAt };
		await ctx.onCredentialsUpdate?.(creds).catch(() => {});
		return creds.accessToken!;
	}

	async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; query?: URLSearchParams } = {}): Promise<T> {
		const url = `${API}${path}${init.query ? `?${init.query}` : ''}`;
		const cost = quotaCost(init.method ?? 'GET', path, init.query);
		let refreshedOn401 = false;
		for (let attempt = 1; ; attempt++) {
			await quota.take(cost);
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
			const text = await res.text().catch(() => '');
			let err: { error?: { message?: string } } | null = null;
			try {
				err = JSON.parse(text);
			} catch {
				err = null;
			}
			const limited = isRateLimited(res.status, err);
			if (limited) {
				// Slow down to the project's actual limit, and hold every request for this mailbox
				// until the quota window resets.
				const info = rateLimitInfo(err);
				if (info.perMinute) quota.fitLimit(info.perMinute);
				const retryAfter = Number(res.headers.get('retry-after'));
				const wait = info.windowEndsAt
					? info.windowEndsAt - Date.now()
					: Number.isFinite(retryAfter) && retryAfter > 0
						? retryAfter * 1000
						: 1000 * 2 ** (attempt - 1);
				if (attempt < MAX_RATE_LIMITED_TRIES && wait <= MAX_QUOTA_WAIT_MS) {
					quota.pause(Math.max(wait, 0) + 250 + Math.random() * 250);
					continue;
				}
			} else if (res.status >= 500 && attempt < MAX_TRIES) {
				const retryAfter = Number(res.headers.get('retry-after'));
				await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 8000) : 500 * 2 ** (attempt - 1));
				continue;
			}
			const msg = err?.error?.message ?? res.statusText;
			if (res.status === 404 && path.startsWith('/history')) throw new HistoryExpired(msg);
			if (limited) throw new RateLimited('Gmail is limiting requests for this account right now. Try again in a minute.');
			throw new Error(`Gmail API error (${res.status}): ${msg}`);
		}
	}

	/**
	 * Fetches headers for queued message ids, in order, until the run's quota or time budget is
	 * spent or Gmail starts refusing. Returns what it got and the ids still to fetch.
	 */
	async function fetchQueue(queue: string[], deadline: number) {
		const fetched: GmailMessage[] = [];
		const gone: string[] = [];
		const done = new Set<string>();
		let units = RUN_BUDGET_UNITS;
		let next = 0;
		let stop = false;
		let failure: unknown = null;
		const worker = async () => {
			while (!stop && next < queue.length) {
				if (units < MESSAGE_METADATA_COST || Date.now() > deadline) break;
				const id = queue[next++];
				units -= MESSAGE_METADATA_COST;
				try {
					const m = await fetchMetadata(id);
					if (m) fetched.push(m);
					else gone.push(id);
					done.add(id);
				} catch (e) {
					stop = true;
					if (!(e instanceof RateLimited)) failure ??= e;
				}
			}
		};
		await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
		// A failure that stopped all progress is reported; otherwise the rest waits for the next run.
		if (failure && !done.size) throw failure;
		return { fetched, gone, remaining: queue.filter((id) => !done.has(id)) };
	}

	/** Fetches the queue and builds the result; unfetched ids are kept in state as `backfill`. */
	async function drain(queue: string[], historyId: string, deleted: Set<string>, deadline: number): Promise<SyncResult> {
		const { fetched, gone, remaining } = await fetchQueue(queue, deadline);
		return {
			messages: fetched.map(toHeader),
			removedIds: [...new Set([...deleted, ...gone])],
			state: remaining.length ? { historyId, backfill: remaining } : { historyId },
			pending: remaining.length
		};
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
		const deadline = Date.now() + RUN_BUDGET_MS;
		const profile = await api<{ historyId: string }>('/profile');
		const lists = await Promise.all(
			options.folders.map((f) => listIds(f, Math.min(options.initialLimit, INITIAL_FOLDER_CAP[f] ?? options.initialLimit)))
		);
		// Folders in the caller's order (inbox first), newest first within each.
		const ids = [...new Set(lists.flat())];
		// The profile historyId was captured before listing, so changes made during the sync are replayed next time.
		return drain(ids, profile.historyId, new Set(), deadline);
	}

	async function incrementalSync(startHistoryId: string, backfill: string[]): Promise<SyncResult> {
		const deadline = Date.now() + RUN_BUDGET_MS;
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

		// Recent changes first, then whatever an earlier first sync left to fetch.
		const queue = [...touched, ...backfill.filter((id) => !touched.has(id) && !deleted.has(id))];
		return drain(queue, latest, deleted, deadline);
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
			const backfill = Array.isArray(state?.backfill) ? state.backfill.filter((id): id is string => typeof id === 'string') : [];
			if (!historyId) return initialSync(options);
			try {
				return await incrementalSync(historyId, backfill);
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
			const mail = composer.compile();
			// Gmail takes the recipients from the headers, so Bcc has to be in them (the composer
			// leaves it out by default). Gmail removes it from the copies it delivers.
			mail.keepBcc = true;
			const raw = await new Promise<Buffer>((resolve, reject) => mail.build((err, buf) => (err ? reject(err) : resolve(buf))));
			await api('/messages/send', { method: 'POST', body: { raw: base64urlEncode(raw) } });
		},

		async close() {}
	};
}
