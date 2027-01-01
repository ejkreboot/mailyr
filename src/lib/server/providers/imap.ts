// IMAP/SMTP adapter: imapflow for reading, nodemailer for sending, mailparser for bodies.
import { isIP } from 'node:net';
import { ImapFlow, type FetchMessageObject } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { simpleParser } from 'mailparser';
import { calendarRank, isInlineCalendar, MAX_CALENDAR_BYTES } from './calendar-part.ts';
import type { Folder } from '#lib/types.ts';
import { BlockedHostError, IMAP_PORTS, resolvePublicHost, SMTP_PORTS } from '../net.ts';
import type {
	ImapCredentials,
	MailProvider,
	OutgoingMessage,
	ProviderContext,
	ProviderMessageBody,
	ProviderMessageHeader,
	SyncOptions,
	SyncResult
} from './types.ts';
import {
	chunk,
	decodeBody,
	friendlyError,
	hasAttachments,
	makeId,
	MailError,
	makeSnippet,
	parseHeaders,
	parseId,
	pickSnippetPart,
	resolveFolders,
	toAddresses,
	toRangeString,
	type SnippetPart
} from './imap/helpers.ts';

const MAX_KNOWN_UIDS = 5000;
const FETCH_CHUNK = 150;
const REFRESH_RECENT = 100; // flag re-check window when the server has no CONDSTORE
const SYNC_BUDGET_MS = 45_000; // Vercel functions are capped at 60s
const AUTO_SAVES_SENT = /(^|\.)(gmail\.com|googlemail\.com|office365\.com|outlook\.com)$/i;

interface FolderState {
	path: string;
	uidValidity: string;
	uidNext: number;
	highestModseq?: string;
	uids: number[];
}
type SyncState = Record<string, FolderState>;

/**
 * Checks a server's port and address, and says how to dial it: connect to `host` (the checked
 * IP address) while `servername` keeps SNI and certificate checks on the name the user gave.
 */
async function pinned(server: { host: string; port: number }, side: 'IMAP' | 'SMTP') {
	const allowed = side === 'IMAP' ? IMAP_PORTS : SMTP_PORTS;
	if (!allowed.includes(server.port)) throw new BlockedHostError(`That ${side} port isn’t allowed. Use ${allowed.join(', ')}.`);
	const { address } = await resolvePublicHost(server.host);
	const name = server.host.trim();
	return { host: address, servername: isIP(name) ? undefined : name.replace(/\.$/, '') };
}

export function createImapProvider(credentials: ImapCredentials, ctx: ProviderContext): MailProvider {
	const { imap, smtp } = credentials;
	let client: ImapFlow | null = null;
	let folderMap: Partial<Record<Folder, string>> | null = null;

	async function newClient(): Promise<ImapFlow> {
		const target = await pinned(imap, 'IMAP');
		const c = new ImapFlow({
			host: target.host,
			servername: target.servername,
			port: imap.port,
			secure: imap.secure,
			doSTARTTLS: imap.secure ? undefined : true,
			auth: { user: imap.user, pass: imap.pass },
			logger: false,
			connectionTimeout: 15_000,
			greetingTimeout: 15_000,
			socketTimeout: 60_000,
			disableAutoIdle: true
		});
		// Without a listener an async socket error would crash the process.
		c.on('error', () => {
			if (client === c) client = null;
		});
		return c;
	}

	async function connect(): Promise<ImapFlow> {
		if (client?.usable) return client;
		let c: ImapFlow;
		try {
			c = await newClient();
			await c.connect();
		} catch (err) {
			throw friendlyError(err, 'IMAP');
		}
		client = c;
		return c;
	}

	async function folders(c: ImapFlow): Promise<Partial<Record<Folder, string>>> {
		if (!folderMap) {
			const list = await c.list();
			folderMap = resolveFolders(list);
		}
		return folderMap;
	}

	/** Runs fn with the mailbox locked (read-only unless told otherwise); always releases. */
	async function withMailbox<T>(c: ImapFlow, path: string, readOnly: boolean, fn: () => Promise<T>): Promise<T> {
		const lock = await c.getMailboxLock(path, { readOnly });
		try {
			return await fn();
		} finally {
			lock.release();
		}
	}

	/** Keeps whatever the server said out of errors raised after sign-in. */
	async function guard<T>(fn: () => Promise<T>): Promise<T> {
		try {
			return await fn();
		} catch (err) {
			throw friendlyError(err, 'IMAP', 'request');
		}
	}

	// ── sync ────────────────────────────────────────────────────────

	async function fetchHeaders(
		c: ImapFlow,
		path: string,
		folder: Folder,
		uidValidity: string,
		range: string,
		changedSince?: bigint
	): Promise<ProviderMessageHeader[]> {
		const gm = c.capabilities.has('X-GM-EXT-1');
		const raw: FetchMessageObject[] = [];
		for await (const msg of c.fetch(
			range,
			{
				uid: true,
				flags: true,
				envelope: true,
				bodyStructure: true,
				internalDate: true,
				headers: ['list-unsubscribe', 'list-unsubscribe-post', 'list-id', 'message-id'],
				...(gm ? { threadId: true } : {})
			},
			{ uid: true, ...(changedSince ? { changedSince } : {}) }
		)) {
			raw.push(msg);
		}

		const snippets = await fetchSnippets(c, raw).catch(() => new Map<number, string>());

		return raw.map((m) => {
			const env = m.envelope ?? {};
			const h = parseHeaders(m.headers);
			const from = env.from?.[0];
			const dateOf = (d: Date | string | undefined) => {
				const x = d ? new Date(d) : null;
				return x && !isNaN(x.getTime()) ? x : null;
			};
			return {
				providerMessageId: makeId(path, uidValidity, m.uid),
				threadId: gm && m.threadId ? String(m.threadId) : null,
				folder,
				fromName: from?.name || null,
				fromAddress: (from?.address ?? '').toLowerCase(),
				to: toAddresses(env.to),
				cc: toAddresses(env.cc),
				subject: env.subject ?? null,
				snippet: snippets.get(m.uid) ?? null,
				sentAt: dateOf(env.date) ?? dateOf(m.internalDate) ?? new Date(),
				isRead: m.flags?.has('\\Seen') ?? false,
				isStarred: m.flags?.has('\\Flagged') ?? false,
				hasAttachments: hasAttachments(m.bodyStructure as never),
				listUnsubscribe: h['list-unsubscribe'] || null,
				listUnsubscribePost: h['list-unsubscribe-post'] || null,
				listId: h['list-id'] || null,
				messageIdHeader: env.messageId ?? h['message-id'] ?? null
			};
		});
	}

	/** Fetches a small partial of each message's first text part, grouped so it costs few round trips. */
	async function fetchSnippets(c: ImapFlow, msgs: FetchMessageObject[]): Promise<Map<number, string>> {
		const groups = new Map<string, { part: SnippetPart; uids: Map<number, SnippetPart> }>();
		for (const m of msgs) {
			const part = pickSnippetPart(m.bodyStructure as never);
			if (!part) continue;
			const key = `${part.part}|${part.maxLength}`;
			let g = groups.get(key);
			if (!g) groups.set(key, (g = { part, uids: new Map() }));
			g.uids.set(m.uid, part);
		}
		const out = new Map<number, string>();
		for (const g of groups.values()) {
			for (const uids of chunk([...g.uids.keys()], 300)) {
				for await (const msg of c.fetch(
					toRangeString(uids),
					{ uid: true, bodyParts: [{ key: g.part.part, maxLength: g.part.maxLength }] },
					{ uid: true }
				)) {
					const buf = msg.bodyParts?.values().next().value;
					const p = g.uids.get(msg.uid);
					if (!buf || !p) continue;
					const snippet = makeSnippet(decodeBody(buf, p.encoding, p.charset), p.isHtml);
					if (snippet) out.set(msg.uid, snippet);
				}
			}
		}
		return out;
	}

	async function syncFolder(
		c: ImapFlow,
		folder: Folder,
		path: string,
		prev: FolderState | undefined,
		initialLimit: number
	): Promise<{ messages: ProviderMessageHeader[]; removedIds: string[]; state: FolderState } | null> {
		let lock;
		try {
			lock = await c.getMailboxLock(path, { readOnly: true });
		} catch {
			return null; // mailbox vanished or is unselectable; skip it
		}
		try {
			const mb = c.mailbox;
			if (!mb) return null;
			const uidValidity = String(mb.uidValidity);
			const all = ((await c.search({ all: true }, { uid: true })) || []).slice().sort((a, b) => a - b);
			const allSet = new Set(all);
			const removedIds: string[] = [];
			let messages: ProviderMessageHeader[] = [];
			let known: number[];
			const hasModseq = mb.highestModseq !== undefined && !mb.noModseq;

			if (!prev || prev.uidValidity !== uidValidity || prev.path !== path) {
				if (prev) for (const u of prev.uids) removedIds.push(makeId(prev.path, prev.uidValidity, u));
				const wanted = all.slice(-initialLimit);
				for (const part of chunk(wanted, FETCH_CHUNK)) {
					messages.push(...(await fetchHeaders(c, path, folder, uidValidity, toRangeString(part))));
				}
				known = wanted;
			} else {
				const fresh = all.filter((u) => u >= prev.uidNext);
				for (const part of chunk(fresh, FETCH_CHUNK)) {
					messages.push(...(await fetchHeaders(c, path, folder, uidValidity, toRangeString(part))));
				}
				const freshSet = new Set(fresh);
				if (hasModseq && prev.highestModseq) {
					if (BigInt(prev.highestModseq) < (mb.highestModseq as bigint)) {
						const changed = await fetchHeaders(c, path, folder, uidValidity, '1:*', BigInt(prev.highestModseq));
						messages.push(...changed.filter((m) => !freshSet.has(parseId(m.providerMessageId)?.uid ?? -1)));
					}
				} else if (!hasModseq) {
					const recent = all.filter((u) => !freshSet.has(u)).slice(-REFRESH_RECENT);
					if (recent.length) messages.push(...(await fetchHeaders(c, path, folder, uidValidity, toRangeString(recent))));
				}
				const gone = prev.uids.filter((u) => !allSet.has(u));
				for (const u of gone) removedIds.push(makeId(path, uidValidity, u));
				const goneSet = new Set(gone);
				known = [...prev.uids.filter((u) => !goneSet.has(u)), ...fresh];
			}

			const uids = [...new Set(known)].sort((a, b) => a - b).slice(-MAX_KNOWN_UIDS);
			const state: FolderState = {
				path,
				uidValidity,
				uidNext: mb.uidNext,
				...(hasModseq ? { highestModseq: String(mb.highestModseq) } : {}),
				uids
			};
			return { messages, removedIds, state };
		} finally {
			lock.release();
		}
	}

	async function sync(state: Record<string, unknown>, options: SyncOptions): Promise<SyncResult> {
		const started = Date.now();
		const c = await connect();
		const map = await folders(c);
		const prevState = (state ?? {}) as SyncState;
		const nextState: SyncState = { ...prevState };
		const messages: ProviderMessageHeader[] = [];
		const removedIds: string[] = [];

		for (const folder of options.folders) {
			const path = map[folder];
			if (!path) continue;
			// Out of time: leave this folder's state alone; it is picked up on the next run.
			if (Date.now() - started > SYNC_BUDGET_MS) break;
			const res = await syncFolder(c, folder, path, prevState[folder], options.initialLimit);
			if (!res) continue;
			messages.push(...res.messages);
			removedIds.push(...res.removedIds);
			nextState[folder] = res.state;
		}
		return { messages, removedIds, state: nextState };
	}

	// ── message operations ─────────────────────────────────────────

	async function getMessage(providerMessageId: string): Promise<ProviderMessageBody> {
		const id = parseId(providerMessageId);
		if (!id) throw new MailError('Invalid message id');
		const c = await connect();
		const source = await withMailbox(c, id.path, true, async () => {
			if (c.mailbox && String(c.mailbox.uidValidity) !== id.uidValidity) throw new MailError('Message no longer exists on the server');
			const m = await c.fetchOne(String(id.uid), { source: true }, { uid: true });
			if (!m || !m.source) throw new MailError('Message not found on the server');
			return m.source;
		});
		const parsed = await simpleParser(source);
		const invite = parsed.attachments
			.filter((a) => calendarRank(a.contentType, a.filename) > 0 && a.size <= MAX_CALENDAR_BYTES)
			.sort((a, b) => calendarRank(b.contentType, b.filename) - calendarRank(a.contentType, a.filename))[0];
		return {
			html: typeof parsed.html === 'string' ? parsed.html : null,
			text: parsed.text ?? null,
			attachments: parsed.attachments
				.filter((a) => !isInlineCalendar(a.contentType, a.filename))
				.map((a) => ({
					filename: a.filename || 'attachment',
					contentType: a.contentType,
					size: a.size
				})),
			calendar: invite ? invite.content.toString('utf8') : null
		};
	}

	function groupByMailbox(ids: string[]) {
		const groups = new Map<string, { uidValidity: string; uids: number[]; ids: string[] }[]>();
		const bad: string[] = [];
		for (const id of ids) {
			const p = parseId(id);
			if (!p) {
				bad.push(id);
				continue;
			}
			const list = groups.get(p.path) ?? [];
			let g = list.find((x) => x.uidValidity === p.uidValidity);
			if (!g) list.push((g = { uidValidity: p.uidValidity, uids: [], ids: [] }));
			g.uids.push(p.uid);
			g.ids.push(id);
			groups.set(p.path, list);
		}
		return { groups, bad };
	}

	async function setFlags(ids: string[], flags: { read?: boolean; starred?: boolean }): Promise<void> {
		if (!ids.length || (flags.read === undefined && flags.starred === undefined)) return;
		const c = await connect();
		const { groups } = groupByMailbox(ids);
		for (const [path, list] of groups) {
			await withMailbox(c, path, false, async () => {
				for (const g of list) {
					if (c.mailbox && String(c.mailbox.uidValidity) !== g.uidValidity) continue; // stale ids
					const range = toRangeString(g.uids);
					const apply = async (flag: string, on: boolean) => {
						if (on) await c.messageFlagsAdd(range, [flag], { uid: true });
						else await c.messageFlagsRemove(range, [flag], { uid: true });
					};
					if (flags.read !== undefined) await apply('\\Seen', flags.read);
					if (flags.starred !== undefined) await apply('\\Flagged', flags.starred);
				}
			});
		}
	}

	async function move(ids: string[], to: Folder): Promise<Map<string, string | null>> {
		const result = new Map<string, string | null>();
		if (!ids.length) return result;
		const c = await connect();
		const map = await folders(c);
		let dest = map[to];
		if (!dest) {
			if (to !== 'archive') throw new MailError(`This mailbox has no ${to} folder to move messages to`);
			await c.mailboxCreate('Archive').catch(() => {}); // may already exist unsubscribed/unlisted
			dest = 'Archive';
			map.archive = dest;
		}
		const { groups, bad } = groupByMailbox(ids);
		for (const id of bad) result.set(id, null);

		for (const [path, list] of groups) {
			for (const g of list) {
				if (path === dest) {
					for (const id of g.ids) result.set(id, id);
					continue;
				}
				try {
					const res = await withMailbox(c, path, false, async () => {
						if (c.mailbox && String(c.mailbox.uidValidity) !== g.uidValidity) return null;
						return c.messageMove(toRangeString(g.uids), dest as string, { uid: true });
					});
					g.uids.forEach((uid, i) => {
						const newUid = res ? res.uidMap?.get(uid) : undefined;
						result.set(
							g.ids[i],
							res && newUid !== undefined && res.uidValidity !== undefined ? makeId(dest as string, res.uidValidity, newUid) : null
						);
					});
				} catch (err) {
					throw friendlyError(err, 'IMAP', 'request');
				}
			}
		}
		return result;
	}

	async function transport() {
		const target = await pinned(smtp, 'SMTP');
		return nodemailer.createTransport({
			host: target.host,
			tls: { servername: target.servername },
			port: smtp.port,
			secure: smtp.secure,
			requireTLS: !smtp.secure,
			auth: { user: smtp.user, pass: smtp.pass },
			connectionTimeout: 15_000,
			greetingTimeout: 15_000,
			socketTimeout: 30_000
		});
	}

	async function send(message: OutgoingMessage): Promise<void> {
		const addr = (a: { name?: string | null; address: string }) => (a.name ? { name: a.name, address: a.address } : a.address);
		const composer = new MailComposer({
			from: addr(message.from),
			to: message.to.map(addr),
			cc: message.cc?.map(addr),
			bcc: message.bcc?.map(addr),
			subject: message.subject,
			text: message.text,
			html: message.html,
			inReplyTo: message.inReplyTo ?? undefined,
			references: message.references ?? undefined,
			date: new Date()
		});
		const raw = await composer.compile().build();
		const recipients = [...message.to, ...(message.cc ?? []), ...(message.bcc ?? [])].map((a) => a.address);
		if (!recipients.length) throw new MailError('No recipients');

		const t = await transport();
		try {
			await t.sendMail({ envelope: { from: message.from.address, to: recipients }, raw });
		} catch (err) {
			throw friendlyError(err, 'SMTP');
		} finally {
			t.close();
		}

		if (AUTO_SAVES_SENT.test(smtp.host)) return;
		try {
			const c = await connect();
			const sent = (await folders(c)).sent;
			if (sent) await c.append(sent, raw, ['\\Seen'], new Date());
		} catch {
			// The mail has been sent; failing to file a copy must not surface as a send failure.
		}
	}

	async function testConnection(): Promise<void> {
		const c = await connect();
		await folders(c).catch(() => {});
		await close();
		const t = await transport();
		try {
			await t.verify();
		} catch (err) {
			throw friendlyError(err, 'SMTP');
		} finally {
			t.close();
		}
	}

	async function close(): Promise<void> {
		const c = client;
		client = null;
		if (!c) return;
		try {
			await c.logout();
		} catch {
			try {
				c.close();
			} catch {
				// ignore
			}
		}
	}

	return {
		testConnection,
		sync: (state, options) => guard(() => sync(state, options)),
		getMessage: (id) => guard(() => getMessage(id)),
		setFlags: (ids, flags) => guard(() => setFlags(ids, flags)),
		move: (ids, to) => guard(() => move(ids, to)),
		send,
		close
	};
}
