// Pure helpers for the IMAP adapter (no network, unit-testable).
import type { Address, Folder } from '#lib/types.ts';

// ── Message ids ───────────────────────────────────────────────────

export function makeId(path: string, uidValidity: string | bigint | number, uid: number): string {
	return `${path}:${uidValidity}:${uid}`;
}

/** Parses from the right, since mailbox paths may themselves contain ':'. */
export function parseId(id: string): { path: string; uidValidity: string; uid: number } | null {
	const i2 = id.lastIndexOf(':');
	if (i2 < 0) return null;
	const i1 = id.lastIndexOf(':', i2 - 1);
	if (i1 <= 0) return null;
	const uid = Number(id.slice(i2 + 1));
	const uidValidity = id.slice(i1 + 1, i2);
	if (!Number.isInteger(uid) || uid <= 0 || !/^\d+$/.test(uidValidity)) return null;
	return { path: id.slice(0, i1), uidValidity, uid };
}

// ── Folder resolution ─────────────────────────────────────────────

export interface ListedMailbox {
	path: string;
	name?: string;
	specialUse?: string;
	flags?: Iterable<string>;
}

const SPECIAL_USE: Record<string, Folder> = {
	'\\Sent': 'sent',
	'\\Junk': 'spam',
	'\\Trash': 'trash',
	'\\Archive': 'archive'
};

const NAME_FALLBACKS: Record<Exclude<Folder, 'inbox' | 'drafts'>, string[]> = {
	sent: ['sent', 'sent items', 'sent messages', 'sent mail'],
	spam: ['junk', 'spam', 'junk e-mail', 'junk email', 'bulk mail'],
	trash: ['trash', 'deleted items', 'deleted messages', 'deleted'],
	archive: ['archive', 'archives']
};

/** Maps our folders to mailbox paths. \All (e.g. Gmail All Mail) is deliberately NOT archive. */
export function resolveFolders(list: ListedMailbox[]): Partial<Record<Folder, string>> {
	const out: Partial<Record<Folder, string>> = {};
	const inbox = list.find((m) => m.path.toUpperCase() === 'INBOX');
	out.inbox = inbox?.path ?? 'INBOX';

	for (const m of list) {
		const f = m.specialUse ? SPECIAL_USE[m.specialUse] : undefined;
		if (f && !out[f]) out[f] = m.path;
	}
	const leaf = (m: ListedMailbox) => (m.name ?? m.path.split(/[/.]/).pop() ?? m.path).toLowerCase();
	for (const f of ['sent', 'spam', 'trash', 'archive'] as const) {
		if (out[f]) continue;
		for (const candidate of NAME_FALLBACKS[f]) {
			// Prefer top-level (or namespaced "INBOX.Sent") matches over deep ones.
			const hit =
				list.find((m) => m.path.toLowerCase() === candidate) ??
				list.find((m) => leaf(m) === candidate && !m.specialUse);
			if (hit) {
				out[f] = hit.path;
				break;
			}
		}
	}
	return out;
}

// ── UID ranges ────────────────────────────────────────────────────

/** [1,2,3,7,9,10] → "1:3,7,9:10" */
export function toRangeString(uids: number[]): string {
	const s = [...new Set(uids)].sort((a, b) => a - b);
	const parts: string[] = [];
	for (let i = 0; i < s.length; ) {
		let j = i;
		while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
		parts.push(j > i ? `${s[i]}:${s[j]}` : `${s[i]}`);
		i = j + 1;
	}
	return parts.join(',');
}

export function chunk<T>(arr: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
	return out;
}

// ── Headers ───────────────────────────────────────────────────────

/** Parses a raw header block into lower-cased name → unfolded value (first occurrence wins). */
export function parseHeaders(raw: Buffer | string | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	if (!raw) return out;
	const text = typeof raw === 'string' ? raw : raw.toString('utf8');
	const lines = text.split(/\r?\n/);
	let cur: string | null = null;
	const flush = () => {
		if (cur === null) return;
		const idx = cur.indexOf(':');
		if (idx > 0) {
			const name = cur.slice(0, idx).trim().toLowerCase();
			const value = cur.slice(idx + 1).trim();
			if (name && !(name in out)) out[name] = value;
		}
		cur = null;
	};
	for (const line of lines) {
		if (/^[ \t]/.test(line) && cur !== null) cur += ' ' + line.trim();
		else {
			flush();
			cur = line;
		}
	}
	flush();
	return out;
}

// ── Body structure ────────────────────────────────────────────────

export interface StructNode {
	type: string;
	parameters?: Record<string, string>;
	encoding?: string;
	size?: number;
	disposition?: string;
	dispositionParameters?: Record<string, string>;
	childNodes?: StructNode[];
}

const IGNORED_ATTACHMENT_TYPES = new Set(['application/pgp-signature', 'application/pkcs7-signature', 'application/x-pkcs7-signature']);

export function hasAttachments(node: StructNode | undefined): boolean {
	if (!node) return false;
	if (node.childNodes?.length) return node.childNodes.some(hasAttachments);
	const type = (node.type ?? '').toLowerCase();
	if (IGNORED_ATTACHMENT_TYPES.has(type)) return false;
	const disp = (node.disposition ?? '').toLowerCase();
	if (disp === 'attachment') return true;
	return Boolean(node.dispositionParameters?.filename || node.parameters?.name);
}

export interface SnippetPart {
	part: string;
	isHtml: boolean;
	encoding: string;
	charset: string;
	maxLength: number;
}

/** Picks the first text/plain (else text/html) leaf that is not an attachment. */
export function pickSnippetPart(root: StructNode | undefined): SnippetPart | null {
	if (!root) return null;
	let plain: SnippetPart | null = null;
	let html: SnippetPart | null = null;
	const walk = (n: StructNode, path: string) => {
		const type = (n.type ?? '').toLowerCase();
		if (n.childNodes?.length) {
			if (type === 'message/rfc822') return;
			n.childNodes.forEach((c, i) => walk(c, path ? `${path}.${i + 1}` : `${i + 1}`));
			return;
		}
		if ((n.disposition ?? '').toLowerCase() === 'attachment') return;
		const part = path || '1';
		const charset = n.parameters?.charset ?? 'utf-8';
		const encoding = (n.encoding ?? '7bit').toLowerCase();
		if (type === 'text/plain' && !plain) plain = { part, isHtml: false, encoding, charset, maxLength: 2048 };
		else if (type === 'text/html' && !html) html = { part, isHtml: true, encoding, charset, maxLength: 8192 };
	};
	walk(root, '');
	return plain ?? html;
}

// ── Snippet decoding ──────────────────────────────────────────────

export function decodeQuotedPrintable(input: string): Buffer {
	const s = input.replace(/=\r?\n/g, '');
	const bytes: number[] = [];
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c === 0x3d && /^[0-9a-fA-F]{2}$/.test(s.slice(i + 1, i + 3))) {
			bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
			i += 2;
		} else if (c < 0x80) bytes.push(c);
		else bytes.push(...Buffer.from(s[i], 'utf8'));
	}
	return Buffer.from(bytes);
}

export function decodeBody(raw: Buffer, encoding: string, charset: string): string {
	let bytes: Buffer;
	switch (encoding.toLowerCase()) {
		case 'base64':
			bytes = Buffer.from(raw.toString('latin1').replace(/[^A-Za-z0-9+/]/g, ''), 'base64');
			break;
		case 'quoted-printable':
			bytes = decodeQuotedPrintable(raw.toString('latin1'));
			break;
		default:
			bytes = raw;
	}
	try {
		return new TextDecoder(charset || 'utf-8').decode(bytes);
	} catch {
		return new TextDecoder('utf-8').decode(bytes);
	}
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '', zwj: '' };

export function stripHtml(html: string): string {
	return html
		.replace(/<(style|script|head)[\s\S]*?(<\/\1>|$)/gi, ' ')
		.replace(/<!--[\s\S]*?(-->|$)/g, ' ')
		.replace(/<[^>]*>?/g, ' ')
		.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
			if (e[0] === '#') {
				const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
				try {
					return String.fromCodePoint(code);
				} catch {
					return ' ';
				}
			}
			return ENTITIES[e.toLowerCase()] ?? ' ';
		});
}

export function makeSnippet(text: string, isHtml: boolean, max = 200): string | null {
	let t = isHtml ? stripHtml(text) : text;
	t = t
		// invisible padding characters used by marketing mail
		.replace(/[​-‏͏­﻿]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	if (!t) return null;
	return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

// ── Addresses ─────────────────────────────────────────────────────

export function toAddresses(list: { name?: string; address?: string }[] | undefined): Address[] {
	return (list ?? [])
		.filter((a) => a.address)
		.map((a) => ({ name: a.name || null, address: a.address as string }));
}

// ── Errors ────────────────────────────────────────────────────────

interface ErrLike {
	code?: string;
	message?: string;
	response?: string;
	responseText?: string;
	authenticationFailed?: boolean;
	serverResponseCode?: string;
}

/** Turns IMAP/SMTP/network errors into a message fit for the connect form. */
export function friendlyError(err: unknown, side: 'IMAP' | 'SMTP'): Error {
	const e = (err ?? {}) as ErrLike;
	const code = e.code ?? '';
	const msg = e.message ?? String(err);
	const detail = (e.responseText || e.response || '').toString().trim();
	const tail = detail ? ` Server said: ${detail.slice(0, 200)}` : '';

	if (e.authenticationFailed || code === 'EAUTH' || e.serverResponseCode === 'AUTHENTICATIONFAILED' || /auth(entication)? (failed|error)|invalid credentials|login failed|AUTHENTICATIONFAILED/i.test(msg)) {
		return new Error(`${side} authentication failed. Check the username and password; many providers require an app password.${tail}`);
	}
	if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EDNS') {
		return new Error(`Could not find the ${side} server. Check the host name.`);
	}
	if (code === 'ECONNREFUSED') {
		return new Error(`The ${side} server refused the connection. Check the port and security setting.`);
	}
	if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || /timed? ?out/i.test(msg)) {
		return new Error(`The ${side} server did not respond in time. Check the host, port and security setting.`);
	}
	if (/^(ERR_TLS|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_SSL)/.test(code) || /certificate|tls|ssl|wrong version number|handshake/i.test(msg)) {
		return new Error(`Secure connection to the ${side} server failed (${code || 'TLS error'}). Check the security setting (SSL/TLS vs STARTTLS) and port.`);
	}
	if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'ESOCKET' || code === 'ECONNECTION' || code === 'NoConnection') {
		return new Error(`The ${side} connection was dropped. Check the port and security setting.${tail}`);
	}
	return new Error(`${side} error: ${(detail || msg).slice(0, 240)}`);
}
