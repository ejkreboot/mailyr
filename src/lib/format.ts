import type { Address } from './types.ts';

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const full = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const long = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Compact list date: time today, "Mar 4" this year, "Mar 4, 2024" otherwise. */
export function shortDate(iso: string | Date): string {
	const d = new Date(iso);
	const now = new Date();
	if (d.toDateString() === now.toDateString()) return time.format(d);
	if (d.getFullYear() === now.getFullYear()) return monthDay.format(d);
	return full.format(d);
}

export function longDate(iso: string | Date): string {
	return long.format(new Date(iso));
}

/** Date without a time: "Mar 4, 2024". */
export function fullDate(iso: string | Date): string {
	return full.format(new Date(iso));
}

export function senderLabel(name: string | null | undefined, address: string): string {
	return name?.trim() || address || '(unknown sender)';
}

export function formatAddress(a: Address): string {
	return a.name ? `${a.name} <${a.address}>` : a.address;
}

export function formatAddresses(list: Address[] | null | undefined): string {
	return (list ?? []).map(formatAddress).join(', ');
}

/** Parse "Name <a@b>, c@d" into addresses. */
export function parseAddressList(input: string): Address[] {
	return input
		.split(/[,;\n]/)
		.map((s) => s.trim())
		.filter(Boolean)
		.map((part) => {
			const m = part.match(/^(.*)<([^>]+)>$/);
			if (m) return { name: m[1].trim().replace(/^"|"$/g, '') || null, address: m[2].trim() };
			return { name: null, address: part };
		});
}

export function plural(n: number, one: string, many = one + 's'): string {
	return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}
