// Finance types, safe for client and server.

export type ItemStatus = 'ok' | 'login_required' | 'error';
/** How much history Plaid has delivered: nothing yet, the recent months, or all of it. */
export type HistoryStatus = 'pending' | 'initial' | 'complete';

/** A connected institution (row in public.finance_items, without the sync cursor). */
export interface FinanceItem {
	id: string;
	institution_id: string | null;
	/** The user's name for it if they gave one, else the institution's. */
	institution_name: string;
	/** The institution's own name. */
	original_name: string;
	status: ItemStatus;
	error: string | null;
	history_status: HistoryStatus;
	/** Connected, but the user hasn't chosen which accounts to add yet. */
	needs_accounts: boolean;
	/** Connected before consent was recorded: nothing is pulled from Plaid until it is given. */
	needs_consent: boolean;
	last_synced_at: string | null;
	created_at: string;
}

/** An account as the institution reports it, offered when choosing which accounts to add. */
export interface AccountChoice {
	/** Plaid account id. */
	id: string;
	name: string;
	mask: string | null;
	type: string;
	subtype: string | null;
	balance: number | null;
	currency: string;
	selected: boolean;
	/** Already in Mailyr through another login at the same institution (a joint account, say). */
	duplicate: boolean;
}

/** Row in public.finance_accounts. For credit and loan accounts, current_balance is the amount owed. */
export interface FinanceAccount {
	id: string;
	item_id: string;
	/** The user's name for it if they gave one, else the institution's. */
	name: string;
	/** The name the institution reports. */
	original_name: string;
	mask: string | null;
	/** Plaid account type: depository, credit, loan, investment, other. */
	type: string;
	subtype: string | null;
	current_balance: number | null;
	credit_limit: number | null;
	currency: string;
	hidden: boolean;
	/** The property a loan is secured by. */
	property_id: string | null;
}

/** Where a property's value came from. All but 'rentcast' are entered by the user. */
export type ValueSource = 'estimate' | 'appraisal' | 'assessment' | 'purchase' | 'rentcast';

/** Row in public.finance_property_values: what a property was worth on a date. */
export interface PropertyValue {
	id: string;
	property_id: string;
	/** `YYYY-MM-DD` */
	date: string;
	amount: number;
	source: ValueSource;
	range_low: number | null;
	range_high: number | null;
}

/** Row in public.finance_properties, with its values. */
export interface Property {
	id: string;
	name: string;
	address: string | null;
	currency: string;
	hidden: boolean;
	/** The address may be sent to RentCast, and its estimate is refreshed monthly. */
	auto_estimate: boolean;
	estimate_checked_at: string | null;
	estimate_error: string | null;
	values: PropertyValue[];
}

/** Row in public.finance_transactions. */
export interface Txn {
	id: string;
	account_id: string;
	/** Posting date, `YYYY-MM-DD`. */
	date: string;
	/** Raw description from the institution. */
	name: string;
	/** Display name. */
	merchant: string;
	/** Normalised merchant name (see merchantKey). */
	merchant_key: string;
	/** Positive: money out. Negative: money in. */
	amount: number;
	currency: string;
	pending: boolean;
	pfc_primary: string | null;
	pfc_detailed: string | null;
	website: string | null;
	channel: string | null;
}

export type RecurringState = 'keep' | 'cancelled' | 'ignored';

/** Everything the finance views are computed from. */
export interface Ledger {
	items: FinanceItem[];
	/** All accounts, hidden ones included. */
	accounts: FinanceAccount[];
	/** All properties, hidden ones included. */
	properties: Property[];
	/** Transactions of visible accounts, newest first. */
	transactions: Txn[];
	/** merchant_key → category id chosen by the user. */
	categoryRules: Record<string, string>;
	/** stream key → the user's decision. */
	recurringStates: Record<string, { state: RecurringState; decided_at: string }>;
	/** Sample data (development only). */
	demo: boolean;
}

/** Longest name a user can give an institution or account. */
export const NAME_MAX = 80;

/** A name as typed by the user: trimmed and capped; null (use the institution's) when blank. */
export function cleanName(value: unknown): string | null {
	return typeof value === 'string' ? value.trim().slice(0, NAME_MAX).trim() || null : null;
}

/** Account groups on the balances view. */
export type AccountGroup = 'cash' | 'credit' | 'investment' | 'loan' | 'other';

export function accountGroup(a: Pick<FinanceAccount, 'type'>): AccountGroup {
	if (a.type === 'depository') return 'cash';
	if (a.type === 'credit') return 'credit';
	if (a.type === 'investment' || a.type === 'brokerage') return 'investment';
	if (a.type === 'loan') return 'loan';
	return 'other';
}

/** Credit cards and loans count against net worth. */
export function isLiability(a: Pick<FinanceAccount, 'type'>): boolean {
	return a.type === 'credit' || a.type === 'loan';
}
