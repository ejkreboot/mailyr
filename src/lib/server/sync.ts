import type { SupabaseClient } from '@supabase/supabase-js';
import type { MailAccount } from '#lib/types.ts';
import { listAccounts, withProvider } from './accounts.ts';
import type { ProviderMessageHeader } from './providers/types.ts';
import { chunks, moveMessagesForAccount } from './mail.ts';
import { check } from './db-error.ts';

const INITIAL_LIMIT = 250;
const CHUNK = 500;

export interface SyncSummary {
	accountId: string;
	email: string;
	added: number;
	removed: number;
	blocked: number;
	/** Messages still to fetch; syncing again continues. */
	pending: number;
	error: string | null;
}

/** Postgres text can't hold NUL, and JSON can't carry a lone surrogate: both come out of crafted headers. */
const text = (value: string): string => value.replaceAll('\u0000', '').toWellFormed();
const textOrNull = (value: string | null | undefined): string | null => (value == null ? null : text(value));

/**
 * A sender address as stored and matched: lowercase, without the characters that mean something
 * in a filter list (quotes, backslash, comma, parentheses), angle brackets or whitespace.
 * A From header can put any of these inside the brackets.
 */
const ADDRESS_NOISE = /[\s"\\,()<>\u0000-\u001f\u007f]/g;
/** Real addresses are at most 254 characters; the sender index can't hold a few thousand. */
const MAX_ADDRESS = 320;
const plainAddress = (value: string | null | undefined): string =>
	text(value ?? '').replace(ADDRESS_NOISE, '').slice(0, MAX_ADDRESS).toWellFormed();
const cleanAddress = (value: string | null | undefined): string => plainAddress(value).toLowerCase();
const isCleanAddress = (value: string): boolean => value !== '' && value === cleanAddress(value);

const cleanAddresses = (list: ProviderMessageHeader['to'] | null | undefined) =>
	(list ?? []).map((a) => ({ name: textOrNull(a.name), address: plainAddress(a.address) }));

/** The Date header is the sender's claim. One outside any sane range (or a day ahead of now) becomes now. */
function sentAt(value: Date | null | undefined): string {
	const now = Date.now();
	const time = value instanceof Date ? value.getTime() : NaN;
	return new Date(time >= 0 && time <= now + 86_400_000 ? time : now).toISOString();
}

function toRow(account: MailAccount, m: ProviderMessageHeader) {
	return {
		user_id: account.user_id,
		account_id: account.id,
		provider_message_id: text(m.providerMessageId),
		thread_id: textOrNull(m.threadId),
		folder: m.folder,
		from_name: textOrNull(m.fromName),
		from_address: cleanAddress(m.fromAddress),
		to_addresses: cleanAddresses(m.to),
		cc_addresses: cleanAddresses(m.cc),
		subject: textOrNull(m.subject),
		snippet: textOrNull(m.snippet),
		sent_at: sentAt(m.sentAt),
		is_read: m.isRead,
		is_starred: m.isStarred,
		has_attachments: m.hasAttachments,
		list_unsubscribe: textOrNull(m.listUnsubscribe),
		list_unsubscribe_post: textOrNull(m.listUnsubscribePost),
		list_id: textOrNull(m.listId),
		message_id_header: textOrNull(m.messageIdHeader)
	};
}

/**
 * Postgres rejected the row's contents (classes 22 and 23, or 54 for a value too big to index),
 * as opposed to the database being unreachable.
 */
const isDataError = (error: { code?: string } | null): boolean => /^(22|23|54)/.test(error?.code ?? '');

/**
 * Stores message rows. A row Postgres won't take is left out, so that one malformed message
 * can't hold back every later sync; returns how many were stored.
 */
async function storeRows(supabase: SupabaseClient, account: MailAccount, rows: ReturnType<typeof toRow>[]): Promise<number> {
	const options = { onConflict: 'account_id,provider_message_id' };
	let stored = 0;
	for (let i = 0; i < rows.length; i += CHUNK) {
		const chunk = rows.slice(i, i + CHUNK);
		const { error } = await supabase.from('messages').upsert(chunk, options);
		if (!error) {
			stored += chunk.length;
			continue;
		}
		if (!isDataError(error)) check(error);
		// Something in this chunk is unstorable: go one at a time and leave only that out.
		let skipped = 0;
		for (const row of chunk) {
			const { error: rowError } = await supabase.from('messages').upsert(row, options);
			if (!rowError) stored++;
			else if (isDataError(rowError)) skipped++;
			else check(rowError);
		}
		console.warn(`[sync] account ${account.id}: left out ${skipped} message(s) the database rejected`);
	}
	return stored;
}

/** Syncs in progress in this process, by account id. */
const inFlight = new Map<string, Promise<SyncSummary>>();

/**
 * Syncs one account. A sync already running for the account (the app starts one on open, and
 * "Sync now" can be clicked meanwhile) is joined rather than duplicated, so the provider's rate
 * limits aren't spent twice.
 */
export function syncAccount(supabase: SupabaseClient, account: MailAccount): Promise<SyncSummary> {
	let run = inFlight.get(account.id);
	if (!run) {
		run = runSync(supabase, account).finally(() => inFlight.delete(account.id));
		inFlight.set(account.id, run);
	}
	return run;
}

async function runSync(supabase: SupabaseClient, account: MailAccount): Promise<SyncSummary> {
	const summary: SyncSummary = { accountId: account.id, email: account.email, added: 0, removed: 0, blocked: 0, pending: 0, error: null };
	try {
		const result = await withProvider(account, (p) =>
			p.sync(account.sync_state ?? {}, {
				initialLimit: INITIAL_LIMIT,
				folders: ['inbox', 'sent', 'archive', 'spam', 'trash']
			})
		);

		summary.added = await storeRows(
			supabase,
			account,
			result.messages.map((m) => toRow(account, m))
		);

		for (const ids of chunks(result.removedIds, 100)) {
			const { error } = await supabase
				.from('messages')
				.delete()
				.eq('account_id', account.id)
				.in('provider_message_id', ids);
			check(error);
		}
		summary.removed = result.removedIds.length;
		summary.pending = result.pending ?? 0;

		summary.blocked = await applyBlockRules(supabase, account);

		await supabase
			.from('mail_accounts')
			.update({ sync_state: result.state, last_synced_at: new Date().toISOString(), sync_error: null })
			.eq('id', account.id);
	} catch (e) {
		summary.error = e instanceof Error ? e.message : String(e);
		await supabase.from('mail_accounts').update({ sync_error: summary.error }).eq('id', account.id);
	}
	return summary;
}

/** Sends inbox mail from blocked senders to trash. */
async function applyBlockRules(supabase: SupabaseClient, account: MailAccount): Promise<number> {
	const { data: rules } = await supabase.from('sender_rules').select('from_address').eq('action', 'block');
	// Only plain addresses go into the filter list: anything else could add values of its own to it.
	const blocked = (rules ?? []).map((r) => r.from_address as string).filter(isCleanAddress);
	if (!blocked.length) return 0;
	const hits: { id: string; provider_message_id: string }[] = [];
	for (const addresses of chunks(blocked, 50)) {
		const { data } = await supabase
			.from('messages')
			.select('id, provider_message_id')
			.eq('account_id', account.id)
			.eq('folder', 'inbox')
			.in('from_address', addresses);
		hits.push(...(data ?? []));
	}
	if (!hits.length) return 0;
	await moveMessagesForAccount(supabase, account, hits, 'trash');
	return hits.length;
}

export async function syncAll(supabase: SupabaseClient, accountId?: string): Promise<SyncSummary[]> {
	const accounts = (await listAccounts(supabase)).filter((a) => !accountId || a.id === accountId);
	return Promise.all(accounts.map((a) => syncAccount(supabase, a)));
}
