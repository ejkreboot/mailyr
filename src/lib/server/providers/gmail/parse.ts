// Pure helpers for the Gmail adapter: header/address parsing, MIME walking, folder mapping.
import type { Address, Folder } from '#lib/types.ts';
import type { ProviderAttachment } from '../types.ts';
import { calendarRank, MAX_CALENDAR_BYTES } from '../calendar-part.ts';

export interface GmailHeader {
	name: string;
	value: string;
}
export interface GmailPart {
	partId?: string;
	mimeType?: string;
	filename?: string;
	headers?: GmailHeader[];
	body?: { size?: number; data?: string; attachmentId?: string };
	parts?: GmailPart[];
}
export interface GmailMessage {
	id: string;
	threadId?: string;
	labelIds?: string[];
	snippet?: string;
	historyId?: string;
	internalDate?: string;
	payload?: GmailPart;
}

export function folderFromLabels(labels: string[] | undefined): Folder {
	const l = labels ?? [];
	if (l.includes('TRASH')) return 'trash';
	if (l.includes('SPAM')) return 'spam';
	if (l.includes('INBOX')) return 'inbox';
	if (l.includes('SENT')) return 'sent';
	if (l.includes('DRAFT')) return 'drafts';
	return 'archive';
}

export function base64urlDecode(data: string): Buffer {
	return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

export function base64urlEncode(buf: Buffer): string {
	return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
		if (e[0] === '#') {
			const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
			try {
				return String.fromCodePoint(code);
			} catch {
				return m;
			}
		}
		return ENTITIES[e.toLowerCase()] ?? m;
	});
}

function decodeBytes(buf: Buffer, charset: string): string {
	try {
		return new TextDecoder(charset.toLowerCase()).decode(buf);
	} catch {
		return buf.toString('utf8');
	}
}

/** Decode RFC 2047 encoded words (=?charset?B|Q?text?=). */
export function decodeMimeWords(input: string): string {
	if (!input.includes('=?')) return input;
	const collapsed = input.replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?[^?]+\?[bBqQ]\?)/g, '$1');
	return collapsed.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (m, charset: string, enc: string, text: string) => {
		const cs = charset.split('*')[0];
		try {
			if (enc.toUpperCase() === 'B') return decodeBytes(Buffer.from(text, 'base64'), cs);
			const q = text.replace(/_/g, ' ');
			const bytes: number[] = [];
			for (let i = 0; i < q.length; i++) {
				if (q[i] === '=' && /^[0-9a-f]{2}$/i.test(q.slice(i + 1, i + 3))) {
					bytes.push(parseInt(q.slice(i + 1, i + 3), 16));
					i += 2;
				} else bytes.push(q.charCodeAt(i) & 0xff);
			}
			return decodeBytes(Buffer.from(bytes), cs);
		} catch {
			return m;
		}
	});
}

/** Split on commas that are outside quotes, angle brackets and comments. */
function splitAddressList(s: string): string[] {
	const out: string[] = [];
	let cur = '';
	let quote = false;
	let angle = 0;
	let paren = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (quote) {
			cur += c;
			if (c === '\\' && i + 1 < s.length) cur += s[++i];
			else if (c === '"') quote = false;
			continue;
		}
		if (c === '"') quote = true;
		else if (c === '<') angle++;
		else if (c === '>') angle = Math.max(0, angle - 1);
		else if (c === '(') paren++;
		else if (c === ')') paren = Math.max(0, paren - 1);
		if ((c === ',' || c === ';') && !angle && !paren) {
			if (cur.trim()) out.push(cur.trim());
			cur = '';
		} else cur += c;
	}
	if (cur.trim()) out.push(cur.trim());
	return out;
}

export function parseAddress(raw: string): Address | null {
	const s = raw.trim();
	if (!s) return null;
	const angle = s.match(/^(.*?)<([^<>]*)>\s*$/s);
	let name: string | null = null;
	let address: string;
	if (angle) {
		address = angle[2].trim();
		name = angle[1].trim();
		if (name.startsWith('"') && name.endsWith('"') && name.length >= 2) name = name.slice(1, -1).replace(/\\(.)/g, '$1');
		name = decodeMimeWords(name).trim();
	} else {
		address = s.replace(/^mailto:/i, '');
	}
	address = address.toLowerCase();
	if (!address.includes('@')) return null;
	if (name && name.toLowerCase() === address) name = null;
	return { name: name || null, address };
}

export function parseAddressList(raw: string | null | undefined): Address[] {
	if (!raw) return [];
	const out: Address[] = [];
	for (const part of splitAddressList(raw)) {
		const a = parseAddress(part);
		if (a) out.push(a);
	}
	return out;
}

export function headerMap(headers: GmailHeader[] | undefined): Map<string, string> {
	const m = new Map<string, string>();
	for (const h of headers ?? []) {
		const k = h.name.toLowerCase();
		if (!m.has(k)) m.set(k, h.value);
	}
	return m;
}

export function hasAttachmentHeuristic(msg: GmailMessage): boolean {
	const ct = headerMap(msg.payload?.headers).get('content-type') ?? '';
	if (/multipart\/(mixed|signed)/i.test(ct) || msg.payload?.mimeType === 'multipart/mixed') return true;
	return false;
}

export function toHeader(msg: GmailMessage) {
	const h = headerMap(msg.payload?.headers);
	const labels = msg.labelIds ?? [];
	const from = parseAddress(decodeMimeWords(h.get('from') ?? ''));
	const internal = msg.internalDate ? Number(msg.internalDate) : NaN;
	let sentAt = Number.isFinite(internal) ? new Date(internal) : new Date(h.get('date') ?? '');
	if (Number.isNaN(sentAt.getTime())) sentAt = new Date(0);
	const subject = h.get('subject');
	const snippet = msg.snippet ? decodeEntities(msg.snippet).slice(0, 200) : null;
	return {
		providerMessageId: msg.id,
		threadId: msg.threadId ?? null,
		folder: folderFromLabels(labels),
		fromName: from?.name ?? null,
		fromAddress: from?.address ?? '',
		to: parseAddressList(decodeMimeWords(h.get('to') ?? '')),
		cc: parseAddressList(decodeMimeWords(h.get('cc') ?? '')),
		subject: subject ? decodeMimeWords(subject).trim() : null,
		snippet,
		sentAt,
		isRead: !labels.includes('UNREAD'),
		isStarred: labels.includes('STARRED'),
		hasAttachments: hasAttachmentHeuristic(msg),
		listUnsubscribe: h.get('list-unsubscribe') ?? null,
		listUnsubscribePost: h.get('list-unsubscribe-post') ?? null,
		listId: h.get('list-id') ?? null,
		messageIdHeader: h.get('message-id')?.trim() ?? null
	};
}

function charsetOf(part: GmailPart): string {
	const ct = headerMap(part.headers).get('content-type') ?? '';
	return ct.match(/charset="?([^";\s]+)"?/i)?.[1] ?? 'utf-8';
}

/**
 * The message's meeting invite part. Small parts carry their data inline; larger ones (and most
 * file attachments) only an attachmentId to fetch separately.
 */
export interface GmailCalendarPart {
	data?: string;
	attachmentId?: string;
	charset: string;
}

export function decodeCalendarPart(data: string, charset: string): string {
	return decodeBytes(base64urlDecode(data), charset);
}

export function extractBody(payload: GmailPart | undefined): {
	html: string | null;
	text: string | null;
	attachments: ProviderAttachment[];
	calendarPart: GmailCalendarPart | null;
} {
	let html: string | null = null;
	let text: string | null = null;
	const attachments: ProviderAttachment[] = [];
	let calendarPart: GmailCalendarPart | null = null;
	let calendarPartRank = 0;
	const walk = (part: GmailPart) => {
		const mime = (part.mimeType ?? '').toLowerCase();
		const rank = calendarRank(mime, part.filename);
		if (rank > calendarPartRank && (part.body?.size ?? 0) <= MAX_CALENDAR_BYTES && (part.body?.data || part.body?.attachmentId)) {
			calendarPart = { data: part.body.data, attachmentId: part.body.attachmentId, charset: charsetOf(part) };
			calendarPartRank = rank;
		}
		if (part.filename) {
			attachments.push({
				filename: part.filename,
				contentType: part.mimeType ?? 'application/octet-stream',
				size: part.body?.size ?? 0
			});
		} else if (part.body?.data && (mime === 'text/html' || mime === 'text/plain')) {
			const s = decodeBytes(base64urlDecode(part.body.data), charsetOf(part));
			if (mime === 'text/html' && html === null) html = s;
			else if (mime === 'text/plain' && text === null) text = s;
		}
		for (const p of part.parts ?? []) walk(p);
	};
	if (payload) walk(payload);
	return { html, text, attachments, calendarPart };
}
