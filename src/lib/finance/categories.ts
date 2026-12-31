// Spending categories: a short display taxonomy over Plaid's personal finance categories.
import type { Txn } from './types.ts';

export type CategoryKind = 'spending' | 'income' | 'transfer';

export interface Category {
	id: string;
	label: string;
	/** Material Symbols name. */
	icon: string;
	kind: CategoryKind;
}

export const CATEGORIES: Category[] = [
	{ id: 'housing', label: 'Home & utilities', icon: 'home', kind: 'spending' },
	{ id: 'groceries', label: 'Groceries', icon: 'shopping_cart', kind: 'spending' },
	{ id: 'dining', label: 'Dining', icon: 'restaurant', kind: 'spending' },
	{ id: 'transport', label: 'Transport', icon: 'directions_car', kind: 'spending' },
	{ id: 'shopping', label: 'Shopping', icon: 'shopping_bag', kind: 'spending' },
	{ id: 'entertainment', label: 'Entertainment', icon: 'theaters', kind: 'spending' },
	{ id: 'travel', label: 'Travel', icon: 'flight', kind: 'spending' },
	{ id: 'health', label: 'Health', icon: 'medical_services', kind: 'spending' },
	{ id: 'personal', label: 'Personal care', icon: 'spa', kind: 'spending' },
	{ id: 'services', label: 'Services', icon: 'handyman', kind: 'spending' },
	{ id: 'debt', label: 'Loan payments', icon: 'account_balance', kind: 'spending' },
	{ id: 'giving', label: 'Taxes & giving', icon: 'volunteer_activism', kind: 'spending' },
	{ id: 'fees', label: 'Bank fees', icon: 'receipt_long', kind: 'spending' },
	{ id: 'other', label: 'Other', icon: 'more_horiz', kind: 'spending' },
	{ id: 'income', label: 'Income', icon: 'payments', kind: 'income' },
	{ id: 'transfer', label: 'Transfers', icon: 'swap_horiz', kind: 'transfer' }
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
const OTHER = BY_ID.get('other')!;

export function category(id: string): Category {
	return BY_ID.get(id) ?? OTHER;
}

export function isCategoryId(id: unknown): id is string {
	return typeof id === 'string' && BY_ID.has(id);
}

const PRIMARY: Record<string, string> = {
	INCOME: 'income',
	TRANSFER_IN: 'transfer',
	TRANSFER_OUT: 'transfer',
	LOAN_DISBURSEMENTS: 'transfer',
	LOAN_PAYMENTS: 'debt',
	BANK_FEES: 'fees',
	ENTERTAINMENT: 'entertainment',
	FOOD_AND_DRINK: 'dining',
	GENERAL_MERCHANDISE: 'shopping',
	HOME_IMPROVEMENT: 'housing',
	MEDICAL: 'health',
	PERSONAL_CARE: 'personal',
	GENERAL_SERVICES: 'services',
	GOVERNMENT_AND_NON_PROFIT: 'giving',
	TRANSPORTATION: 'transport',
	TRAVEL: 'travel',
	RENT_AND_UTILITIES: 'housing'
};

/** Detailed categories that belong somewhere other than their primary. */
const DETAILED: Record<string, string> = {
	FOOD_AND_DRINK_GROCERIES: 'groceries',
	// Paying a card off is not spending: the purchases on the card already count.
	LOAN_PAYMENTS_CREDIT_CARD_PAYMENT: 'transfer',
	LOAN_PAYMENTS_MORTGAGE_PAYMENT: 'housing'
};

/** Category Plaid's classification maps to. */
export function plaidCategory(primary: string | null, detailed: string | null): string {
	return (detailed && DETAILED[detailed]) || (primary && PRIMARY[primary]) || 'other';
}

/** A transaction's category: the user's rule for its merchant if there is one, else Plaid's. */
export function categoryOf(t: Pick<Txn, 'merchant_key' | 'pfc_primary' | 'pfc_detailed'>, rules: Record<string, string>): string {
	const rule = rules[t.merchant_key];
	return rule && BY_ID.has(rule) ? rule : plaidCategory(t.pfc_primary, t.pfc_detailed);
}
