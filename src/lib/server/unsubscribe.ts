// Unsubscribe engine: RFC 8058 one-click, RFC 2369 mailto, and a manual fallback.
import type { SupabaseClient } from '@supabase/supabase-js';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { MessageRow, UnsubscribeMethod, UnsubscribeStatus } from '#lib/types.ts';
import { sendMessage } from './mail.ts';

export interface UnsubscribeResult {
	/** 'confirm': nothing was done yet; unsubscribing would send an email to `target`, which the user has to agree to. */
	status: UnsubscribeStatus | 'confirm';
	method: UnsubscribeMethod | null;
	url?: string;
	/** With 'confirm': the address the unsubscribe email would go to. */
	target?: string;
	message?: string;
}

export interface UnsubscribeOptions {
	/** Use this message's header (the one the user is looking at) rather than the sender's latest. */
	messageId?: string;
	/** The address the user agreed to email. An unsubscribe email is sent only to this address. */
	mailto?: string;
}

export interface ParsedListUnsubscribe {
	mailto: string[];
	http: string[];
}

/** Parse a List-Unsubscribe header: comma-separated <uri> entries; tolerates missing brackets, whitespace and folding. */
export function parseListUnsubscribe(header: string | null | undefined): ParsedListUnsubscribe {
	const out: ParsedListUnsubscribe = { mailto: [], http: [] };
	if (!header) return out;
	const unfolded = header.replace(/\r?\n[ \t]*/g, ' ');
	const bracketed = [...unfolded.matchAll(/<([^>]*)>/g)].map((m) => m[1]);
	// Without any brackets, fall back to comma splitting (mailto URIs may contain commas only when encoded).
	const parts = bracketed.length ? bracketed : unfolded.split(',');
	for (const raw of parts) {
		const uri = raw.replace(/\s+/g, '').trim();
		if (/^mailto:/i.test(uri)) out.mailto.push(uri);
		else if (/^https?:\/\//i.test(uri)) out.http.push(uri);
	}
	return out;
}

export function hasOneClick(post: string | null | undefined): boolean {
	return !!post && /list-unsubscribe\s*=\s*one-click/i.test(post);
}

/** One plain address: no display name, list, quoting or comment can ride along. */
const MAILTO_ADDRESS = /^[^\s@<>,;:"()\\]+@[^\s@<>,;:"()\\]+\.[^\s@<>,;:"()\\]+$/;
/** A bare token, as lists put in the subject or body to say which subscription to end. */
const MAILTO_TOKEN = /^[A-Za-z0-9._~:=+\/@-]{1,200}$/;

/**
 * What to send for a mailto unsubscribe link, or null if the link is unusable.
 *
 * The link is written by whoever sent the message, and the email goes out from the user's own
 * mailbox, so the sender gets no say in its wording: a subject or body is kept only when it is
 * a single token, and is otherwise the plain word. (A "subject=I quit&body=…" link addressed to
 * someone's employer would otherwise be sent as written.)
 */
export function parseMailto(uri: string): { address: string; subject: string; body: string } | null {
	const m = uri.match(/^mailto:([^?]*)(?:\?(.*))?$/i);
	if (!m) return null;
	let address: string;
	try {
		address = decodeURIComponent(m[1]).split(',')[0].trim();
	} catch {
		return null;
	}
	if (address.length > 254 || !MAILTO_ADDRESS.test(address)) return null;
	let subject = '';
	let body = '';
	for (const pair of (m[2] ?? '').split('&')) {
		const i = pair.indexOf('=');
		if (i < 0) continue;
		const key = pair.slice(0, i).toLowerCase();
		let value: string;
		try {
			value = decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' ')).trim();
		} catch {
			continue;
		}
		if (key === 'subject') subject = value;
		else if (key === 'body') body = value;
	}
	const token = (value: string) => (MAILTO_TOKEN.test(value) ? value : 'unsubscribe');
	return { address, subject: token(subject), body: token(body) };
}

// ── SSRF protection ────────────────────────────────────────────────

function parseIPv4(ip: string): number[] | null {
	const p = ip.split('.');
	if (p.length !== 4) return null;
	const n = p.map((x) => (/^\d{1,3}$/.test(x) ? Number(x) : NaN));
	return n.every((x) => x >= 0 && x <= 255) ? n : null;
}

function isPrivateIPv4(n: number[]): boolean {
	const [a, b] = n;
	return (
		a === 0 ||
		a === 10 ||
		a === 127 ||
		(a === 100 && b >= 64 && b <= 127) ||
		(a === 169 && b === 254) ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168) ||
		(a === 192 && b === 0 && n[2] === 0) ||
		a >= 224 // multicast, reserved, broadcast
	);
}

/** Expand an IPv6 literal to eight 16-bit groups, or null if malformed. */
function parseIPv6(ip: string): number[] | null {
	let s = ip.split('%')[0].toLowerCase();
	const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
	if (v4) {
		const n = parseIPv4(v4[1]);
		if (!n) return null;
		s = s.slice(0, -v4[1].length) + ((n[0] << 8) | n[1]).toString(16) + ':' + ((n[2] << 8) | n[3]).toString(16);
	}
	const halves = s.split('::');
	if (halves.length > 2) return null;
	const head = halves[0] ? halves[0].split(':') : [];
	const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
	const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
	if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
	const groups = [...head, ...Array(fill).fill('0'), ...tail];
	if (groups.length !== 8) return null;
	const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
	return nums.some(Number.isNaN) ? null : nums;
}

/** True for any address we refuse to contact. Unparseable input is treated as private. */
export function isPrivateIp(ip: string): boolean {
	const kind = isIP(ip);
	if (kind === 4) {
		const n = parseIPv4(ip);
		return !n || isPrivateIPv4(n);
	}
	if (kind === 6) {
		const g = parseIPv6(ip);
		if (!g) return true;
		if (g.every((x) => x === 0)) return true; // ::
		if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
		const first5Zero = g.slice(0, 5).every((x) => x === 0);
		// IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d) and NAT64 (64:ff9b::/96)
		const embedded =
			(first5Zero && (g[5] === 0xffff || g[5] === 0)) ||
			(g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0));
		if (embedded) {
			return isPrivateIPv4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]);
		}
		if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
		if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
		if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
		if ((g[0] & 0xff00) === 0xff00) return true; // multicast
		return false;
	}
	return true;
}

/** Throws unless the URL is safe to POST to from the server. */
export async function assertSafeUrl(raw: string): Promise<URL> {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new Error('Invalid URL');
	}
	if (url.protocol !== 'https:') throw new Error('Only https URLs are allowed');
	if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
	if (url.port && url.port !== '443') throw new Error('Non-standard ports are not allowed');
	const host = url.hostname.replace(/^\[|\]$/g, '');
	if (!host || host === 'localhost' || host.endsWith('.localhost')) throw new Error('Host not allowed');
	if (isIP(host)) {
		if (isPrivateIp(host)) throw new Error('Address not allowed');
		return url;
	}
	const addrs = await lookup(host, { all: true });
	if (!addrs.length) throw new Error('Host did not resolve');
	if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('Host resolves to a private address');
	return url;
}

// ── One-click POST ─────────────────────────────────────────────────

const MAX_REDIRECTS = 3;

async function oneClickPost(start: string): Promise<void> {
	let target = start;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		const url = await assertSafeUrl(target);
		const res = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: 'List-Unsubscribe=One-Click',
			redirect: 'manual',
			credentials: 'omit',
			signal: AbortSignal.timeout(10_000)
		});
		await res.body?.cancel().catch(() => {});
		if (res.status >= 200 && res.status < 300) return;
		if (res.status >= 300 && res.status < 400) {
			const loc = res.headers.get('location');
			if (!loc) return; // terminal 3xx
			if (hop === MAX_REDIRECTS) throw new Error('Too many redirects');
			target = new URL(loc, url).toString();
			continue;
		}
		throw new Error(`Server responded ${res.status}`);
	}
}

// ── Engine ─────────────────────────────────────────────────────────

async function record(
	supabase: SupabaseClient,
	userId: string,
	fromAddress: string,
	accountId: string | null,
	method: UnsubscribeMethod,
	target: string,
	status: UnsubscribeStatus,
	error?: string
) {
	await supabase.from('unsubscribe_requests').insert({
		user_id: userId,
		from_address: fromAddress.toLowerCase(),
		account_id: accountId,
		method,
		target,
		status,
		error: error ?? null
	});
}

/**
 * Unsubscribes from a sender using the List-Unsubscribe header of one of their messages.
 *
 * Anyone can send mail that claims to be from a sender and carries its own header, so which
 * message is used matters. From a message view it is that message (`messageId`). Otherwise it
 * is the sender's latest in the inbox or archive: mail in spam or trash is left out, and so is
 * anything dated in the future, which would otherwise stay "latest" for good.
 */
export async function unsubscribe(
	supabase: SupabaseClient,
	userId: string,
	fromAddress: string,
	options: UnsubscribeOptions = {}
): Promise<UnsubscribeResult> {
	const sender = fromAddress.trim().toLowerCase();
	let query = supabase.from('messages').select('*').eq('from_address', sender).not('list_unsubscribe', 'is', null);
	query = options.messageId
		? query.eq('id', options.messageId)
		: query.in('folder', ['inbox', 'archive']).lte('sent_at', new Date().toISOString());
	const { data, error: qerr } = await query.order('sent_at', { ascending: false }).limit(1).maybeSingle();
	if (qerr) return { status: 'failed', method: null, message: qerr.message };
	const message = data as MessageRow | null;
	if (!message?.list_unsubscribe) {
		return {
			status: 'failed',
			method: null,
			message: options.messageId
				? 'This message has no unsubscribe information.'
				: 'No unsubscribe information in inbox or archived mail from this sender. To use a message in spam or trash, open it and unsubscribe from there.'
		};
	}

	const parsed = parseListUnsubscribe(message.list_unsubscribe);
	const httpsUrl = parsed.http.find((u) => /^https:/i.test(u));
	const errors: string[] = [];

	// 1. RFC 8058 one-click (already tried, and failed, if the user is back having agreed to an email)
	if (httpsUrl && hasOneClick(message.list_unsubscribe_post) && !options.mailto) {
		try {
			await oneClickPost(httpsUrl);
			await record(supabase, userId, sender, message.account_id, 'one-click', httpsUrl, 'success');
			return { status: 'success', method: 'one-click', message: 'Unsubscribed via one-click request.' };
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			errors.push(`one-click: ${msg}`);
			await record(supabase, userId, sender, message.account_id, 'one-click', httpsUrl, 'failed', msg);
		}
	}

	// 2. mailto
	for (const uri of parsed.mailto) {
		const mt = parseMailto(uri);
		if (!mt) continue;
		// The email goes from the user's mailbox to an address the sender chose: the user sees
		// that address and agrees before anything is sent, and it is sent nowhere else.
		if (options.mailto?.trim().toLowerCase() !== mt.address.toLowerCase()) {
			return { status: 'confirm', method: 'mailto', target: mt.address };
		}
		try {
			await sendMessage(supabase, message.account_id, {
				to: [{ address: mt.address }],
				subject: mt.subject,
				text: mt.body
			});
			await record(supabase, userId, sender, message.account_id, 'mailto', uri, 'success');
			return { status: 'success', method: 'mailto', message: `Unsubscribe email sent to ${mt.address}.` };
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			errors.push(`mailto: ${msg}`);
			await record(supabase, userId, sender, message.account_id, 'mailto', uri, 'failed', msg);
		}
	}

	// 3. manual: never GET automatically
	const manual = httpsUrl ?? parsed.http[0];
	if (manual) {
		await record(supabase, userId, sender, message.account_id, 'http', manual, 'manual');
		return {
			status: 'manual',
			method: 'http',
			url: manual,
			message: 'Open the sender’s page to confirm unsubscribing.'
		};
	}

	if (!errors.length) {
		await record(supabase, userId, sender, message.account_id, 'http', '', 'failed', 'No usable unsubscribe link');
	}
	return {
		status: 'failed',
		method: null,
		message: errors.length ? errors.join('; ') : 'No usable unsubscribe link in the List-Unsubscribe header.'
	};
}
