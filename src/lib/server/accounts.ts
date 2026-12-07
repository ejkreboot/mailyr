import type { SupabaseClient } from '@supabase/supabase-js';
import { error } from '@sveltejs/kit';
import type { MailAccount, ProviderKind } from '#lib/types.ts';
import { adminClient } from './supabase.ts';
import { decryptJson, encryptJson } from './crypto.ts';
import { createProvider } from './providers/index.ts';
import type { AccountCredentials, MailProvider } from './providers/types.ts';

const ACCOUNT_COLORS = ['#7aa2ff', '#ff6b5a', '#5ee0b8', '#f5c46b', '#c792ea', '#5ccfe6'];

export async function listAccounts(supabase: SupabaseClient): Promise<MailAccount[]> {
	const { data, error: err } = await supabase
		.from('mail_accounts')
		.select('*')
		.order('created_at', { ascending: true });
	if (err) throw err;
	return (data ?? []) as MailAccount[];
}

/** Loads an account through RLS, so a user can only ever reach their own. 404s otherwise. */
export async function getAccount(supabase: SupabaseClient, accountId: string): Promise<MailAccount> {
	const { data, error: err } = await supabase.from('mail_accounts').select('*').eq('id', accountId).maybeSingle();
	if (err) throw err;
	if (!data) error(404, 'Account not found');
	return data as MailAccount;
}

/**
 * Creates (or reconnects) an account and stores its credentials encrypted.
 * Call only after provider.testConnection() succeeded.
 */
export async function saveAccount(
	supabase: SupabaseClient,
	input: { provider: ProviderKind; email: string; displayName?: string | null },
	credentials: AccountCredentials
): Promise<MailAccount> {
	const existing = await listAccounts(supabase);
	const match = existing.find(
		(a) => a.provider === input.provider && a.email.toLowerCase() === input.email.toLowerCase()
	);

	let account: MailAccount;
	if (match) {
		const { data, error: err } = await supabase
			.from('mail_accounts')
			.update({ display_name: input.displayName ?? match.display_name, sync_error: null })
			.eq('id', match.id)
			.select('*')
			.single();
		if (err) throw err;
		account = data as MailAccount;
	} else {
		const { data, error: err } = await supabase
			.from('mail_accounts')
			.insert({
				provider: input.provider,
				email: input.email.toLowerCase(),
				display_name: input.displayName ?? null,
				color: ACCOUNT_COLORS[existing.length % ACCOUNT_COLORS.length]
			})
			.select('*')
			.single();
		if (err) throw err;
		account = data as MailAccount;
	}

	await storeCredentials(account.id, credentials);
	return account;
}

async function storeCredentials(accountId: string, credentials: AccountCredentials) {
	const { error: err } = await adminClient()
		.from('mail_account_secrets')
		.upsert({ account_id: accountId, ciphertext: encryptJson(credentials), updated_at: new Date().toISOString() });
	if (err) throw err;
}

async function loadCredentials(accountId: string): Promise<AccountCredentials> {
	const { data, error: err } = await adminClient()
		.from('mail_account_secrets')
		.select('ciphertext')
		.eq('account_id', accountId)
		.maybeSingle();
	if (err) throw err;
	if (!data) throw new Error('No credentials stored for this account; reconnect it.');
	return decryptJson<AccountCredentials>(data.ciphertext);
}

export async function deleteAccount(supabase: SupabaseClient, accountId: string) {
	// RLS-scoped delete; secrets and messages cascade.
	const { error: err } = await supabase.from('mail_accounts').delete().eq('id', accountId);
	if (err) throw err;
}

/** Opens a provider for an account the user owns. Always closes it afterwards. */
export async function withProvider<T>(
	account: MailAccount,
	fn: (provider: MailProvider) => Promise<T>
): Promise<T> {
	const credentials = await loadCredentials(account.id);
	const provider = createProvider(credentials, {
		accountEmail: account.email,
		onCredentialsUpdate: (next) => storeCredentials(account.id, next)
	});
	try {
		return await fn(provider);
	} finally {
		await provider.close().catch(() => {});
	}
}
