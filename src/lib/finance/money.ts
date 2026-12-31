// Money formatting.

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string, digits: number, compact = false): Intl.NumberFormat {
	const key = `${currency}:${digits}:${compact}`;
	let f = formatters.get(key);
	if (!f) {
		try {
			f = new Intl.NumberFormat(undefined, {
				style: 'currency',
				currency,
				minimumFractionDigits: compact ? 0 : digits,
				maximumFractionDigits: compact ? 1 : digits,
				notation: compact ? 'compact' : 'standard'
			});
		} catch {
			// Unknown currency code: fall back to a plain number.
			f = new Intl.NumberFormat(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
		}
		formatters.set(key, f);
	}
	return f;
}

/** "$1,284.50" */
export function money(amount: number, currency = 'USD'): string {
	return formatter(currency, 2).format(amount);
}

/** "$1,285": whole units, for totals and headlines. */
export function moneyRound(amount: number, currency = 'USD'): string {
	return formatter(currency, 0).format(Math.round(amount));
}

/** "$12.9K": for chart axes. */
export function moneyCompact(amount: number, currency = 'USD'): string {
	return Math.abs(amount) < 1000 ? formatter(currency, 0).format(Math.round(amount)) : formatter(currency, 0, true).format(amount);
}

/** "+12%" / "−8%"; null when there is no base to compare against. */
export function percentChange(now: number, before: number): string | null {
	if (!before || !isFinite(before)) return null;
	const pct = Math.round(((now - before) / Math.abs(before)) * 100);
	return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`;
}
