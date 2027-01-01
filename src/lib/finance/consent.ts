// What the account holder agrees to before a bank is connected. Safe for client and server.

/**
 * Identifies this wording. Recorded with each connection; change it whenever the terms
 * below change in substance, so a record always says which wording was agreed to.
 */
export const CONSENT_VERSION = '2027-01-01';

/** Months of transaction history requested from Plaid (see HISTORY_DAYS in the Plaid client). */
export const HISTORY_MONTHS = 24;

/** The terms, shown in full before Plaid Link opens. */
export const CONSENT_TERMS: string[] = [
	`Through Plaid, Mailyr reads account names, types and last four digits, balances, and up to ${HISTORY_MONTHS} months of transactions.`,
	'Only the accounts you choose are kept, stored encrypted. Your bank sign-in goes to Plaid and never reaches Mailyr.',
	'The data is used only to show your balances, spending and recurring charges. It is not sold or shared.',
	'Disconnecting an institution ends the connection at Plaid and deletes its accounts and transactions from Mailyr.'
];

/** The statement the account holder ticks. */
export const CONSENT_STATEMENT = 'These accounts are mine, or their holder has agreed to this, and I agree to the above.';

export const isCurrentConsent = (value: unknown): value is string => value === CONSENT_VERSION;
