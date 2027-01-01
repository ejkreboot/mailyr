// Unsubscribe engine: RFC 8058 one-click, RFC 2369 mailto, and a manual fallback.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MessageRow, UnsubscribeMethod, UnsubscribeStatus } from '#lib/types.ts';
import { sendMessage } from './mail.ts';
import { requestPublicUrl } from './net.ts';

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
	const bracketed = [...unfolded.matchAll(/<([^<>]*)>/g)].map((m) => m[1]);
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

// ── One-click POST ─────────────────────────────────────────────────

const MAX_REDIRECTS = 3;

/** The link comes from a stranger's mail: plain https on its usual port. The address is checked when connecting. */
function oneClickUrl(raw: string): URL {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new Error('Invalid URL');
	}
	if (url.protocol !== 'https:') throw new Error('Only https URLs are allowed');
	if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
	if (url.port && url.port !== '443') throw new Error('Non-standard ports are not allowed');
	return url;
}

async function oneClickPost(start: string): Promise<void> {
	let target = start;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		const url = oneClickUrl(target);
		const res = await requestPublicUrl(url, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: 'List-Unsubscribe=One-Click',
			signal: AbortSignal.timeout(10_000)
		});
		res.body.destroy();
		if (res.status >= 200 && res.status < 300) return;
		if (res.status >= 300 && res.status < 400) {
			const loc = res.headers.location;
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
