// Plaid REST client. Only what the finance section needs; plain fetch, no SDK.
import { PLAID_CLIENT_ID, PLAID_ENV, PLAID_SECRET } from '$app/env/private';

export const plaidEnabled = () => Boolean(PLAID_CLIENT_ID && PLAID_SECRET);

const host = () => `https://${PLAID_ENV === 'sandbox' ? 'sandbox' : 'production'}.plaid.com`;

export class PlaidError extends Error {
	type: string;
	code: string;
	/** Message Plaid wrote for the end user, when there is one. */
	display: string | null;
	constructor(body: { error_type?: string; error_code?: string; error_message?: string; display_message?: string | null }, status: number) {
		super(body.error_message || `Plaid request failed (${status})`);
		this.name = 'PlaidError';
		this.type = body.error_type ?? 'API_ERROR';
		this.code = body.error_code ?? 'UNKNOWN';
		this.display = body.display_message ?? null;
	}
	/** The user has to sign in at the institution again. */
	get needsLogin(): boolean {
		return ['ITEM_LOGIN_REQUIRED', 'PENDING_EXPIRATION', 'PENDING_DISCONNECT', 'ITEM_LOCKED', 'INVALID_CREDENTIALS', 'INVALID_MFA', 'USER_PERMISSION_REVOKED', 'ACCESS_NOT_GRANTED'].includes(this.code);
	}
}

async function plaid<T>(path: string, body: Record<string, unknown>): Promise<T> {
	if (!plaidEnabled()) throw new Error('Plaid is not configured: set PLAID_CLIENT_ID and PLAID_SECRET.');
	const res = await fetch(host() + path, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ client_id: PLAID_CLIENT_ID, secret: PLAID_SECRET, ...body }),
		signal: AbortSignal.timeout(30_000)
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new PlaidError(data, res.status);
	return data as T;
}

// ── Shapes (the fields we read) ─────────────────────────────────────

export interface PlaidAccount {
	account_id: string;
	name: string;
	mask: string | null;
	type: string;
	subtype: string | null;
	balances: { current: number | null; limit: number | null; iso_currency_code: string | null; unofficial_currency_code: string | null };
}

export interface PlaidTransaction {
	transaction_id: string;
	account_id: string;
	amount: number;
	iso_currency_code: string | null;
	unofficial_currency_code: string | null;
	date: string;
	name: string | null;
	merchant_name: string | null;
	website: string | null;
	payment_channel: string | null;
	pending: boolean;
	personal_finance_category: { primary: string; detailed: string } | null;
	counterparties?: { name: string; type: string; website: string | null }[];
}

export interface TransactionsSyncPage {
	added: PlaidTransaction[];
	modified: PlaidTransaction[];
	removed: { transaction_id: string; account_id: string }[];
	next_cursor: string;
	has_more: boolean;
	accounts: PlaidAccount[];
	transactions_update_status: 'TRANSACTIONS_UPDATE_STATUS_UNKNOWN' | 'NOT_READY' | 'INITIAL_UPDATE_COMPLETE' | 'HISTORICAL_UPDATE_COMPLETE';
}

// ── Calls ───────────────────────────────────────────────────────────

/** Two years: enough history to see yearly charges twice. Plaid's maximum. HISTORY_MONTHS in the consent wording says the same. */
const HISTORY_DAYS = 730;

/**
 * A Link token. With `accessToken`, Link opens in update mode to repair that connection;
 * otherwise it connects a new institution.
 */
export async function createLinkToken(input: { userId: string; accessToken?: string; redirectUri?: string }): Promise<string> {
	const base = {
		client_name: 'Mailyr',
		language: 'en',
		country_codes: ['US'],
		user: { client_user_id: input.userId },
		...(input.redirectUri ? { redirect_uri: input.redirectUri } : {})
	};
	const body = input.accessToken
		? { ...base, access_token: input.accessToken }
		: { ...base, products: ['transactions'], transactions: { days_requested: HISTORY_DAYS } };
	return (await plaid<{ link_token: string }>('/link/token/create', body)).link_token;
}

export function exchangePublicToken(publicToken: string) {
	return plaid<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: publicToken });
}

export async function getItem(accessToken: string) {
	return (await plaid<{ item: { item_id: string; institution_id: string | null; institution_name?: string | null } }>('/item/get', { access_token: accessToken })).item;
}

export async function getInstitutionName(institutionId: string): Promise<string | null> {
	const res = await plaid<{ institution: { name: string } }>('/institutions/get_by_id', { institution_id: institutionId, country_codes: ['US'] });
	return res.institution?.name ?? null;
}

export async function getAccounts(accessToken: string): Promise<PlaidAccount[]> {
	return (await plaid<{ accounts: PlaidAccount[] }>('/accounts/get', { access_token: accessToken })).accounts;
}

export function syncTransactions(accessToken: string, cursor: string | null): Promise<TransactionsSyncPage> {
	return plaid<TransactionsSyncPage>('/transactions/sync', {
		access_token: accessToken,
		...(cursor ? { cursor } : {}),
		count: 500,
		options: { personal_finance_category_version: 'v2', days_requested: HISTORY_DAYS }
	});
}

/**
 * Whether a token was issued by the Plaid environment these keys belong to. A production token
 * asked about with sandbox keys is "invalid" there, which says nothing about whether it is live.
 */
export const tokenMatchesEnv = (accessToken: string): boolean =>
	accessToken.startsWith(`access-${PLAID_ENV === 'sandbox' ? 'sandbox' : 'production'}-`);

/** Ends the connection at Plaid (and its billing). */
export function removeItem(accessToken: string) {
	return plaid<unknown>('/item/remove', { access_token: accessToken });
}
