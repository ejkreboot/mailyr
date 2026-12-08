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

function toRow(account: MailAccount, m: ProviderMessageHeader) {
	return {
		user_id: account.user_id,
		account_id: account.id,
		provider_message_id: m.providerMessageId,
		thread_id: m.threadId,
		folder: m.folder,
		from_name: m.fromName,
		from_address: (m.fromAddress ?? '').toLowerCase(),
		to_addresses: m.to,
		cc_addresses: m.cc,
		subject: m.subject,
		snippet: m.snippet,
		sent_at: (m.sentAt instanceof Date && !isNaN(m.sentAt.getTime()) ? m.sentAt : new Date()).toISOString(),
		is_read: m.isRead,
		is_starred: m.isStarred,
		has_attachments: m.hasAttachments,
		list_unsubscribe: m.listUnsubscribe,
		list_unsubscribe_post: m.listUnsubscribePost,
		list_id: m.listId,
		message_id_header: m.messageIdHeader
	};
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

		const rows = result.messages.map((m) => toRow(account, m));
		for (let i = 0; i < rows.length; i += CHUNK) {
			const { error } = await supabase
				.from('messages')
				.upsert(rows.slice(i, i + CHUNK), { onConflict: 'account_id,provider_message_id' });
			check(error);
		}
		summary.added = rows.length;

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
	if (!rules?.length) return 0;
	const hits: { id: string; provider_message_id: string }[] = [];
	for (const addresses of chunks(rules.map((r) => r.from_address as string), 50)) {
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
