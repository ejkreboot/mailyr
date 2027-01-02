// Connected institutions: linking through Plaid, encrypted access tokens, removal.
import type { SupabaseClient } from '@supabase/supabase-js';
import { error } from '@sveltejs/kit';
import { PLAID_REDIRECT_URI } from '$app/env/private';
import { CONSENT_VERSION, isCurrentConsent } from '#lib/finance/consent.ts';
import type { AccountChoice, FinanceItem } from '#lib/finance/types.ts';
import { decryptJson, encryptJson } from '../crypto.ts';
import { check } from '../db-error.ts';
import { adminClient } from '../supabase.ts';
import { createLinkToken, exchangePublicToken, getAccounts, getInstitutionName, getItem, PlaidError, removeItem, tokenMatchesEnv } from './plaid.ts';

const ITEM_COLUMNS = 'id, institution_id, institution_name, nickname, status, error, history_status, selected_accounts, consented_at, last_synced_at, created_at';

/** A stored item, sync cursor included. Server only. */
export interface ItemRow extends Omit<FinanceItem, 'needs_accounts' | 'needs_consent' | 'original_name'> {
	/** The institution's own name (the user's name for it is `nickname`). */
	institution_name: string;
	nickname: string | null;
	user_id: string;
	plaid_item_id: string;
	sync_cursor: string | null;
	/** Plaid ids of the accounts the user chose; null means every account. */
	selected_accounts: string[] | null;
	/** The consent wording the account holder agreed to, and when; null until they have. */
	consent_version: string | null;
	consented_at: string | null;
}

/** Nothing is asked of Plaid for a connection until its account holder has consented. */
export function requireConsent(item: Pick<ItemRow, 'consented_at'>) {
	if (!item.consented_at) error(403, 'Consent is needed before this institution can be used.');
}

export async function listItems(sb: SupabaseClient): Promise<FinanceItem[]> {
	const { data, error: err } = await sb.from('finance_items').select(ITEM_COLUMNS).order('created_at');
	check(err, 'Loading connected institutions');
	return (data ?? []).map(
		({ selected_accounts, nickname, consented_at, ...item }) =>
			({
				...item,
				institution_name: nickname || item.institution_name,
				original_name: item.institution_name,
				needs_accounts: selected_accounts?.length === 0,
				needs_consent: !consented_at
			}) as FinanceItem
	);
}

export async function listItemRows(sb: SupabaseClient): Promise<ItemRow[]> {
	const { data, error: err } = await sb.from('finance_items').select('*').order('created_at');
	check(err, 'Loading connected institutions');
	return (data ?? []) as ItemRow[];
}

/** Loads an item through RLS, so a user can only ever reach their own. 404s otherwise. */
export async function getItemRow(sb: SupabaseClient, id: string): Promise<ItemRow> {
	const { data, error: err } = await sb.from('finance_items').select('*').eq('id', id).maybeSingle();
	check(err, 'Loading institution');
	if (!data) error(404, 'Institution not found');
	return data as ItemRow;
}

async function storeToken(itemId: string, accessToken: string) {
	const { error: err } = await adminClient()
		.from('finance_item_secrets')
		.upsert({ item_id: itemId, ciphertext: encryptJson({ accessToken }), updated_at: new Date().toISOString() });
	check(err, 'Storing bank connection');
}

/** The stored access token of an item already loaded through RLS (which proves ownership); null when none is stored. */
async function storedToken(item: Pick<ItemRow, 'id'>): Promise<string | null> {
	const { data, error: err } = await adminClient().from('finance_item_secrets').select('ciphertext').eq('item_id', item.id).maybeSingle();
	check(err, 'Loading bank connection');
	return data ? decryptJson<{ accessToken: string }>(data.ciphertext).accessToken : null;
}

/** The access token of an item already loaded through RLS (which proves ownership). */
export async function loadToken(item: Pick<ItemRow, 'id'>): Promise<string> {
	const token = await storedToken(item);
	if (!token) throw new Error('No credentials stored for this institution; connect it again.');
	return token;
}

/**
 * A Link token: for a new connection, or with `itemId` to repair an existing one.
 * A new connection needs the account holder's consent first (the route checks it), and a
 * repair needs it to be on record.
 */
export async function linkToken(sb: SupabaseClient, userId: string, itemId?: string): Promise<string> {
	let accessToken: string | undefined;
	if (itemId) {
		const item = await getItemRow(sb, itemId);
		requireConsent(item);
		accessToken = await loadToken(item);
	}
	return createLinkToken({ userId, accessToken, redirectUri: PLAID_REDIRECT_URI });
}

/** Identifies the same real-world account across logins: Plaid's account ids differ per login. */
const fingerprint = (a: { mask: string | null; name: string; type: string }) => `${a.type}:${a.mask ?? a.name.toLowerCase()}`;

/**
 * The institution's accounts as Plaid reports them now, with which ones the user has chosen
 * and which are already in Mailyr through another login at the same institution.
 */
export async function accountChoices(sb: SupabaseClient, item: ItemRow): Promise<AccountChoice[]> {
	requireConsent(item);
	const chosen = item.selected_accounts;
	const held = new Set<string>();
	if (item.institution_id) {
		const others = (await listItemRows(sb)).filter((i) => i.id !== item.id && i.institution_id === item.institution_id).map((i) => i.id);
		if (others.length) {
			const { data, error: err } = await sb.from('finance_accounts').select('mask, name, type').in('item_id', others);
			check(err, 'Loading accounts');
			for (const a of data ?? []) held.add(fingerprint(a));
		}
	}
	return (await getAccounts(await loadToken(item))).map((a) => ({
		id: a.account_id,
		name: a.name,
		mask: a.mask,
		type: a.type,
		subtype: a.subtype,
		balance: a.balances.current,
		currency: a.balances.iso_currency_code ?? a.balances.unofficial_currency_code ?? 'USD',
		selected: chosen === null || chosen.includes(a.account_id),
		duplicate: held.has(fingerprint(a))
	}));
}

/**
 * Finishes Link for a new connection: exchanges the public token and stores the item, with
 * the consent just given and no accounts chosen yet. One institution can be connected several times (two people's
 * logins at the same bank); each login is its own connection, and the account chooser
 * points out accounts that an earlier login already brought in.
 *
 * The row is written by the server, not through the user's session: a connection and its
 * consent record exist only because this exchange happened. `userId` is the signed-in user.
 */
export async function connectItem(userId: string, publicToken: string, institution: { id: string | null; name: string | null }, consent: unknown): Promise<ItemRow> {
	// Before anything is exchanged: without consent there is no connection.
	if (!isCurrentConsent(consent)) error(400, 'Consent is needed to connect a bank.');
	const { access_token, item_id } = await exchangePublicToken(publicToken);
	let institutionId = institution.id;
	let name = institution.name;
	try {
		if (!institutionId) institutionId = (await getItem(access_token)).institution_id;
		if (!name && institutionId) name = await getInstitutionName(institutionId);
	} catch {
		// Naming is cosmetic; the connection itself is good.
	}

	let saved: string | undefined;
	try {
		const { data, error: err } = await adminClient()
			.from('finance_items')
			.insert({
				user_id: userId,
				plaid_item_id: item_id,
				institution_id: institutionId,
				institution_name: name || 'Bank',
				selected_accounts: [],
				consent_version: CONSENT_VERSION,
				consented_at: new Date().toISOString()
			})
			.select('*')
			.single();
		check(err, 'Saving institution');
		const item = data as ItemRow;
		saved = item.id;
		await storeToken(item.id, access_token);
		return item;
	} catch (e) {
		// Don't leave a live (billed) connection behind that Mailyr can't use or end,
		// nor a row here with no token behind it.
		await removeItem(access_token).catch((failed) => {
			console.error(`[finance] Plaid item ${item_id} could not be saved and could not be removed at Plaid: remove it in the Plaid dashboard.`, failed instanceof PlaidError ? failed.code : 'request failed');
		});
		if (saved) await adminClient().from('finance_items').delete().eq('id', saved).eq('user_id', userId);
		throw e;
	}
}

/** Gives an institution the user's own name; null goes back to the institution's. */
export async function renameItem(sb: SupabaseClient, itemId: string, name: string | null) {
	const { error: err } = await sb.from('finance_items').update({ nickname: name }).eq('id', itemId);
	check(err, 'Renaming institution');
}

/** Records consent for a connection made before consent was recorded. Written by the server: see connectItem. */
export async function recordConsent(sb: SupabaseClient, userId: string, itemId: string, consent: unknown): Promise<ItemRow> {
	if (!isCurrentConsent(consent)) error(400, 'Consent is needed.');
	const item = await getItemRow(sb, itemId);
	const { data, error: err } = await adminClient()
		.from('finance_items')
		.update({ consent_version: CONSENT_VERSION, consented_at: new Date().toISOString() })
		.eq('id', item.id)
		.eq('user_id', userId)
		.select('*')
		.single();
	check(err, 'Recording consent');
	return data as ItemRow;
}

/** After Link's update mode succeeds, the connection works again. */
export async function markRepaired(sb: SupabaseClient, itemId: string) {
	const { error: err } = await sb.from('finance_items').update({ status: 'ok', error: null }).eq('id', itemId);
	check(err, 'Updating institution');
}

/** Plaid says the connection no longer exists there, so there is nothing left to end. */
function goneAtPlaid(e: unknown, accessToken: string): boolean {
	if (!(e instanceof PlaidError)) return false;
	// "Invalid token" only means "gone" when the token belongs to the environment that was asked.
	return e.code === 'ITEM_NOT_FOUND' || (e.code === 'INVALID_ACCESS_TOKEN' && tokenMatchesEnv(accessToken));
}

/**
 * Ends the connection at Plaid, then removes the item with its accounts and transactions.
 *
 * The order matters: the stored token is the only way to end the connection (and its billing)
 * at Plaid, and removing the item removes the token. So nothing is removed here unless Plaid
 * confirmed the connection is over, or there never was a token. A timeout, a network failure
 * or a token that can't be decrypted leaves everything in place to try again.
 */
export async function disconnectItem(sb: SupabaseClient, userId: string, itemId: string) {
	const item = await getItemRow(sb, itemId);
	let accessToken: string | null;
	try {
		accessToken = await storedToken(item);
	} catch (e) {
		console.error(`[finance] The stored token for item ${item.id} could not be read`, e instanceof Error ? e.message : e);
		error(500, 'This connection could not be ended: its stored credentials could not be read. Nothing was removed.');
	}
	if (accessToken) {
		try {
			await removeItem(accessToken);
		} catch (e) {
			if (!goneAtPlaid(e, accessToken)) {
				if (e instanceof PlaidError) throw e;
				error(502, 'Plaid could not be reached to end this connection, so nothing was removed. Try again.');
			}
		}
	}
	// Rows are removed by the server (the user's session may not delete them: see the
	// finance_item_lockdown migration), for the item RLS just showed to be this user's.
	const { error: err } = await adminClient().from('finance_items').delete().eq('id', item.id).eq('user_id', userId);
	check(err, 'Removing institution');
}
