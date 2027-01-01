// Plaid → cached accounts and transactions.
import type { SupabaseClient } from '@supabase/supabase-js';
import { merchantOf } from '#lib/finance/merchant.ts';
import type { HistoryStatus } from '#lib/finance/types.ts';
import { error } from '@sveltejs/kit';
import { check } from '../db-error.ts';
import { getItemRow, listItemRows, loadToken, requireConsent, type ItemRow } from './items.ts';
import { getAccounts, PlaidError, syncTransactions, type PlaidAccount, type PlaidTransaction, type TransactionsSyncPage } from './plaid.ts';

const CHUNK = 500;
/** Pages of 500 fetched in one run; a longer backlog continues on the next sync. */
const MAX_PAGES = 40;

export interface FinanceSyncSummary {
	itemId: string;
	institution: string;
	added: number;
	removed: number;
	/** Plaid is still collecting history; syncing again later brings the rest. */
	history: HistoryStatus;
	error: string | null;
}

function chunks<T>(list: T[], size = CHUNK): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
	return out;
}

const HISTORY: Record<TransactionsSyncPage['transactions_update_status'], HistoryStatus | null> = {
	TRANSACTIONS_UPDATE_STATUS_UNKNOWN: null,
	NOT_READY: 'pending',
	INITIAL_UPDATE_COMPLETE: 'initial',
	HISTORICAL_UPDATE_COMPLETE: 'complete'
};

function accountRow(item: ItemRow, a: PlaidAccount) {
	return {
		item_id: item.id,
		plaid_account_id: a.account_id,
		name: a.name,
		mask: a.mask,
		type: a.type,
		subtype: a.subtype,
		current_balance: a.balances.current,
		credit_limit: a.balances.limit,
		currency: a.balances.iso_currency_code ?? a.balances.unofficial_currency_code ?? 'USD',
		updated_at: new Date().toISOString()
	};
}

function transactionRow(accountId: string, t: PlaidTransaction) {
	const name = t.name ?? t.merchant_name ?? '';
	return {
		account_id: accountId,
		plaid_transaction_id: t.transaction_id,
		date: t.date,
		name,
		...merchantOf(t.merchant_name, name),
		amount: t.amount,
		currency: t.iso_currency_code ?? t.unofficial_currency_code ?? 'USD',
		pending: t.pending,
		pfc_primary: t.personal_finance_category?.primary ?? null,
		pfc_detailed: t.personal_finance_category?.detailed ?? null,
		website: t.website ?? t.counterparties?.find((c) => c.type === 'merchant' && c.website)?.website ?? null,
		channel: t.payment_channel
	};
}

/** Every change since the item's cursor. Restarts if Plaid's data changes mid-way. */
async function pull(accessToken: string, start: string | null) {
	for (let attempt = 0; ; attempt++) {
		const added = new Map<string, PlaidTransaction>();
		const removed = new Set<string>();
		let cursor = start;
		let last: TransactionsSyncPage | undefined;
		try {
			for (let page = 0; page < MAX_PAGES; page++) {
				last = await syncTransactions(accessToken, cursor);
				for (const t of [...last.added, ...last.modified]) {
					added.set(t.transaction_id, t);
					removed.delete(t.transaction_id);
				}
				for (const r of last.removed) {
					removed.add(r.transaction_id);
					added.delete(r.transaction_id);
				}
				cursor = last.next_cursor || cursor;
				if (!last.has_more) break;
			}
			return { added: [...added.values()], removed: [...removed], cursor, last: last! };
		} catch (e) {
			if (e instanceof PlaidError && e.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' && attempt < 3) continue;
			throw e;
		}
	}
}

async function runSync(sb: SupabaseClient, item: ItemRow): Promise<FinanceSyncSummary> {
	const summary: FinanceSyncSummary = { itemId: item.id, institution: item.institution_name, added: 0, removed: 0, history: item.history_status, error: null };
	try {
		const accessToken = await loadToken(item);
		const { added, removed, cursor, last } = await pull(accessToken, item.sync_cursor);

		// Accounts (and balances) come with every sync response; ask outright if this one had none.
		// Only the accounts the user chose are kept, and with them only their transactions.
		const chosen = item.selected_accounts;
		const accounts = (last.accounts?.length ? last.accounts : await getAccounts(accessToken)).filter((a) => !chosen || chosen.includes(a.account_id));
		const { data: rows, error: accountsErr } = await sb
			.from('finance_accounts')
			.upsert(accounts.map((a) => accountRow(item, a)), { onConflict: 'item_id,plaid_account_id' })
			.select('id, plaid_account_id');
		check(accountsErr, 'Saving accounts');
		const accountId = new Map((rows ?? []).map((r) => [r.plaid_account_id as string, r.id as string]));

		const txnRows = added.flatMap((t) => {
			const id = accountId.get(t.account_id);
			return id ? [transactionRow(id, t)] : [];
		});
		for (const part of chunks(txnRows)) {
			const { error: err } = await sb.from('finance_transactions').upsert(part, { onConflict: 'account_id,plaid_transaction_id' });
			check(err, 'Saving transactions');
		}
		const ownAccounts = [...accountId.values()];
		for (const part of chunks(removed, 200)) {
			const { error: err } = await sb.from('finance_transactions').delete().in('account_id', ownAccounts).in('plaid_transaction_id', part);
			check(err, 'Removing transactions');
		}

		summary.added = txnRows.length;
		summary.removed = removed.length;
		summary.history = HISTORY[last.transactions_update_status] ?? item.history_status;
		const { error: err } = await sb
			.from('finance_items')
			.update({ sync_cursor: cursor, history_status: summary.history, status: 'ok', error: null, last_synced_at: new Date().toISOString() })
			.eq('id', item.id);
		check(err, 'Saving sync state');
	} catch (e) {
		const needsLogin = e instanceof PlaidError && e.needsLogin;
		summary.error = (e instanceof PlaidError && e.display) || (e instanceof Error ? e.message : 'Sync failed');
		await sb
			.from('finance_items')
			.update({ status: needsLogin ? 'login_required' : 'error', error: summary.error })
			.eq('id', item.id);
	}
	return summary;
}

/** Syncs in progress in this process, by item id. */
const inFlight = new Map<string, Promise<FinanceSyncSummary>>();

/**
 * Syncs one institution. A sync already running for it is joined rather than duplicated.
 * Refused (403) until the account holder has consented.
 */
export function syncItem(sb: SupabaseClient, item: ItemRow): Promise<FinanceSyncSummary> {
	requireConsent(item);
	let run = inFlight.get(item.id);
	if (!run) {
		run = runSync(sb, item).finally(() => inFlight.delete(item.id));
		inFlight.set(item.id, run);
	}
	return run;
}

/**
 * Syncs every connected institution (or one). Institutions with no accounts chosen have
 * nothing to sync; ones still waiting for consent are left alone.
 */
export async function syncAllItems(sb: SupabaseClient, itemId?: string): Promise<FinanceSyncSummary[]> {
	const items = (await listItemRows(sb)).filter((i) => (!itemId || i.id === itemId) && i.selected_accounts?.length !== 0 && i.consented_at);
	return Promise.all(items.map((i) => syncItem(sb, i)));
}

/**
 * Sets which of an institution's accounts Mailyr holds, then syncs. Accounts no longer
 * chosen are removed with their transactions; a newly chosen account gets its history
 * by pulling the institution's transactions again from the start.
 */
export async function selectAccounts(sb: SupabaseClient, itemId: string, plaidAccountIds: string[]): Promise<FinanceSyncSummary | null> {
	const item = await getItemRow(sb, itemId);
	requireConsent(item);
	// A sync in flight would write accounts by the old choice; let it finish first.
	await inFlight.get(item.id)?.catch(() => {});

	const offered = new Set((await getAccounts(await loadToken(item))).map((a) => a.account_id));
	const chosen = [...new Set(plaidAccountIds)];
	if (chosen.some((id) => !offered.has(id))) error(400, 'Unknown account');

	const { data: stored, error: storedErr } = await sb.from('finance_accounts').select('id, plaid_account_id').eq('item_id', item.id);
	check(storedErr, 'Loading accounts');
	const dropped = (stored ?? []).filter((a) => !chosen.includes(a.plaid_account_id)).map((a) => a.id as string);
	if (dropped.length) {
		const { error: err } = await sb.from('finance_accounts').delete().in('id', dropped);
		check(err, 'Removing accounts');
	}

	const have = new Set((stored ?? []).map((a) => a.plaid_account_id as string));
	const added = chosen.some((id) => !have.has(id));
	const { data: updated, error: err } = await sb
		.from('finance_items')
		.update({ selected_accounts: chosen, ...(added ? { sync_cursor: null, history_status: 'pending' } : {}) })
		.eq('id', item.id)
		.select('*')
		.single();
	check(err, 'Saving chosen accounts');
	return chosen.length ? syncItem(sb, updated as ItemRow) : null;
}
