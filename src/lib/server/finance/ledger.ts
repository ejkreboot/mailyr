// The finance views' data: accounts, transactions and the user's decisions, from the
// database — or, in development, from the sample ledger.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Cookies } from '@sveltejs/kit';
import { dev } from '$app/env';
import { cancelGuide } from '#lib/finance/cancel.ts';
import { isCategoryId } from '#lib/finance/categories.ts';
import { localToday } from '#lib/finance/dates.ts';
import { domainOf } from '#lib/finance/merchant.ts';
import type { MailSignal, RecurringStream } from '#lib/finance/recurring.ts';
import type { FinanceAccount, Ledger, RecurringState, Txn } from '#lib/finance/types.ts';
import { check, DbError } from '../db-error.ts';
import { demoLedger } from './demo.ts';
import { listItems } from './items.ts';

const DEMO_COOKIE = 'mailyr_finance_demo';
const PAGE = 1000;
const ACCOUNT_COLUMNS = 'id, item_id, name, nickname, mask, type, subtype, current_balance, credit_limit, currency, hidden';
const TXN_COLUMNS = 'id, account_id, date, name, merchant, merchant_key, amount, currency, pending, pfc_primary, pfc_detailed, website, channel';

type Context = { locals: App.Locals; cookies: Cookies };

/** Decisions made while looking at sample data stay in memory, away from the real tables. */
const demoStore = {
	rules: {} as Ledger['categoryRules'],
	states: {} as Ledger['recurringStates'],
	hidden: new Set<string>(),
	/** Account id → the name the user gave it. */
	names: {} as Record<string, string>
};

/** Sample data is a development aid: `/finance?demo=1` turns it on, `?demo=0` off. */
export function isDemo(cookies: Cookies): boolean {
	return dev && cookies.get(DEMO_COOKIE) === '1';
}

export function setDemo(cookies: Cookies, on: boolean) {
	if (!dev) return;
	if (on) cookies.set(DEMO_COOKIE, '1', { path: '/', httpOnly: true, sameSite: 'lax' });
	else cookies.delete(DEMO_COOKIE, { path: '/' });
}

async function allTransactions(sb: SupabaseClient, accountIds: string[]): Promise<Txn[]> {
	if (!accountIds.length) return [];
	const page = (from: number) =>
		sb
			.from('finance_transactions')
			.select(TXN_COLUMNS, from === 0 ? { count: 'exact' } : undefined)
			.in('account_id', accountIds)
			.order('date', { ascending: false })
			.order('id')
			.range(from, from + PAGE - 1);
	const first = await page(0);
	check(first.error, 'Loading transactions');
	const rows = (first.data ?? []) as Txn[];
	const starts: number[] = [];
	for (let from = PAGE; from < (first.count ?? 0); from += PAGE) starts.push(from);
	for (const res of await Promise.all(starts.map(page))) {
		check(res.error, 'Loading transactions');
		rows.push(...((res.data ?? []) as Txn[]));
	}
	return rows;
}

export async function loadLedger({ locals, cookies }: Context): Promise<Ledger> {
	if (isDemo(cookies)) {
		const demo = demoLedger(localToday());
		const accounts = demo.accounts.map((a) => ({ ...a, name: demoStore.names[a.id] ?? a.name, hidden: demoStore.hidden.has(a.id) }));
		const visible = new Set(accounts.filter((a) => !a.hidden).map((a) => a.id));
		return {
			items: demo.items,
			accounts,
			transactions: demo.transactions.filter((t) => visible.has(t.account_id)),
			categoryRules: { ...demoStore.rules },
			recurringStates: { ...demoStore.states },
			demo: true
		};
	}

	try {
		return await storedLedger(locals.supabase);
	} catch (e) {
		// Finance tables not created (or not up to date) yet: the layout says so; the views get an empty ledger.
		if (e instanceof DbError && (e.code === 'PGRST205' || e.code === '42P01' || e.code === '42703'))
			return { items: [], accounts: [], transactions: [], categoryRules: {}, recurringStates: {}, demo: false };
		throw e;
	}
}

async function storedLedger(sb: SupabaseClient): Promise<Ledger> {
	const [items, accountsRes, rulesRes, statesRes] = await Promise.all([
		listItems(sb),
		sb.from('finance_accounts').select(ACCOUNT_COLUMNS).order('type').order('name'),
		sb.from('finance_category_rules').select('merchant_key, category'),
		sb.from('finance_recurring_states').select('stream_key, state, decided_at')
	]);
	check(accountsRes.error, 'Loading accounts');
	check(rulesRes.error, 'Loading category rules');
	check(statesRes.error, 'Loading recurring charges');
	// The user's own name for an account, where they gave one, is the name everywhere.
	const accounts = (accountsRes.data ?? []).map(({ nickname, ...a }) => ({ ...a, name: nickname || a.name, original_name: a.name }) as FinanceAccount);
	const transactions = await allTransactions(sb, accounts.filter((a) => !a.hidden).map((a) => a.id));

	return {
		items,
		accounts,
		transactions,
		categoryRules: Object.fromEntries((rulesRes.data ?? []).map((r) => [r.merchant_key, r.category])),
		recurringStates: Object.fromEntries((statesRes.data ?? []).map((r) => [r.stream_key, { state: r.state as RecurringState, decided_at: r.decided_at }])),
		demo: false
	};
}

// ── The user's decisions ────────────────────────────────────────────

/** Records what the user decided about a recurring charge; null clears the decision. */
export async function setRecurringState({ locals, cookies }: Context, key: string, state: RecurringState | null) {
	if (isDemo(cookies)) {
		if (state) demoStore.states[key] = { state, decided_at: new Date().toISOString() };
		else delete demoStore.states[key];
		return;
	}
	const sb = locals.supabase;
	const { error } = state
		? await sb.from('finance_recurring_states').upsert({ stream_key: key, state, decided_at: new Date().toISOString() }, { onConflict: 'user_id,stream_key' })
		: await sb.from('finance_recurring_states').delete().eq('stream_key', key);
	check(error, 'Saving recurring charge');
}

/** Files every transaction from a merchant under a category; null goes back to the automatic one. */
export async function setCategoryRule({ locals, cookies }: Context, merchantKey: string, categoryId: string | null) {
	if (categoryId !== null && !isCategoryId(categoryId)) throw new Error('Unknown category');
	if (isDemo(cookies)) {
		if (categoryId) demoStore.rules[merchantKey] = categoryId;
		else delete demoStore.rules[merchantKey];
		return;
	}
	const sb = locals.supabase;
	const { error } = categoryId
		? await sb.from('finance_category_rules').upsert({ merchant_key: merchantKey, category: categoryId }, { onConflict: 'user_id,merchant_key' })
		: await sb.from('finance_category_rules').delete().eq('merchant_key', merchantKey);
	check(error, 'Saving category');
}

/** Hidden accounts stay connected but are left out of totals, spending and recurring charges. */
export async function setAccountHidden({ locals, cookies }: Context, accountId: string, hidden: boolean) {
	if (isDemo(cookies)) {
		if (hidden) demoStore.hidden.add(accountId);
		else demoStore.hidden.delete(accountId);
		return;
	}
	const { error } = await locals.supabase.from('finance_accounts').update({ hidden }).eq('id', accountId);
	check(error, 'Updating account');
}

/** Gives an account the user's own name; null goes back to the institution's. */
export async function renameAccount({ locals, cookies }: Context, accountId: string, name: string | null) {
	if (isDemo(cookies)) {
		if (name) demoStore.names[accountId] = name;
		else delete demoStore.names[accountId];
		return;
	}
	const { error } = await locals.supabase.from('finance_accounts').update({ nickname: name }).eq('id', accountId);
	check(error, 'Renaming account');
}

// ── Mail ────────────────────────────────────────────────────────────

/** The domain a merchant sends mail from: the cancellation directory's, else its website. */
export function mailDomain(stream: Pick<RecurringStream, 'merchantKey' | 'website'>): string | null {
	return cancelGuide(stream.merchantKey)?.domain ?? domainOf(stream.website);
}

/**
 * How much mail each recurring merchant sends and how much of it gets opened, from the
 * user's own mailboxes. Keyed by stream key; merchants with no mail are absent.
 */
export async function mailSignals({ locals, cookies }: Context, streams: RecurringStream[]): Promise<Record<string, MailSignal>> {
	if (isDemo(cookies)) return {};
	const domains = new Map<string, string[]>();
	for (const s of streams) {
		const d = mailDomain(s);
		if (d) (domains.get(d) ?? domains.set(d, []).get(d)!).push(s.key);
	}
	if (!domains.size) return {};

	// Senders at the domain itself or any subdomain of it (mail.netflix.com).
	const filter = [...domains.keys()].flatMap((d) => [`from_domain.eq.${d}`, `from_domain.ilike.%.${d}`]).join(',');
	const { data, error } = await locals.supabase.from('sender_summary').select('from_domain, message_count, unread_count').or(filter).limit(2000);
	// Mail is a side signal: the finance views work without it.
	if (error || !data) return {};

	const out: Record<string, MailSignal> = {};
	for (const row of data) {
		const from = String(row.from_domain).toLowerCase();
		for (const [domain, keys] of domains) {
			if (from !== domain && !from.endsWith(`.${domain}`)) continue;
			for (const key of keys) {
				const signal = (out[key] ??= { domain, messages: 0, unread: 0 });
				signal.messages += row.message_count;
				signal.unread += row.unread_count;
			}
		}
	}
	return out;
}
