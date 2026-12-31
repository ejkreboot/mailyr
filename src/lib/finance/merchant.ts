// Merchant names: a stable key for grouping, and a readable name from raw bank descriptions.

/**
 * Normalises a merchant name to a grouping key: lower case, accents and punctuation removed,
 * words separated by single spaces. "Disney+" → "disney", "Trader Joe's" → "trader joes".
 */
export function merchantKey(name: string): string {
	return name
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/&/g, ' and ')
		.replace(/['’.]/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

/** Processor and bank prefixes that carry no merchant information. */
const PREFIXES = [
	/^(pos|ach|dbt|debit|credit|checkcard|check card|visa|purchase|recurring|payment|pmt|web|online|card|ext|pre-?auth(orized)?)\b[\s:*-]*/i,
	/^(debit card purchase|pos purchase|pos debit|recurring payment|electronic withdrawal|ach debit|ach withdrawal|point of sale)\b[\s:*-]*/i,
	/^(sq|tst|sp|pp|py|in|dd|fs|ic|cke|gg)\s*\*\s*/i,
	/^paypal\s*\*\s*/i
];

/**
 * A readable merchant name from a raw description, for transactions Plaid could not name:
 * "SQ *BLUE BOTTLE COFFEE 0423 SAN FRANCISCO CA" → "Blue Bottle Coffee".
 */
export function cleanDescription(raw: string): string {
	let s = raw.trim();
	for (let pass = 0; pass < 3; pass++) for (const p of PREFIXES) s = s.replace(p, '');
	s = s
		// Dates, card suffixes, reference numbers and store numbers.
		.replace(/\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/g, ' ')
		.replace(/\b(x{2,}|\*{2,})\d+\b/gi, ' ')
		.replace(/#\s*\d+/g, ' ')
		.replace(/\b\d{4,}\b/g, ' ')
		// Trailing "CITY ST" and phone numbers.
		.replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, ' ')
		.replace(/\s+[A-Z]{2}\s*$/, ' ')
		.replace(/[*_]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!s) s = raw.trim();
	// Bank descriptions are usually upper case; title-case them, leaving mixed case alone.
	if (s === s.toUpperCase()) s = s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
	return s.slice(0, 80);
}

/** Display name and grouping key for a transaction. */
export function merchantOf(merchantName: string | null | undefined, rawName: string): { merchant: string; merchant_key: string } {
	const merchant = merchantName?.trim() || cleanDescription(rawName) || 'Unknown';
	return { merchant, merchant_key: merchantKey(merchant) || 'unknown' };
}

/** Hostname without "www.", from a website field that may or may not carry a scheme. */
export function domainOf(website: string | null | undefined): string | null {
	if (!website) return null;
	const host = website
		.trim()
		.toLowerCase()
		.replace(/^[a-z]+:\/\//, '')
		.replace(/^www\./, '')
		.split(/[/?#]/)[0];
	return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}
