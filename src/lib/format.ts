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

/** Characters a display name can hold bare. Anything else (a comma, say) means it has to be quoted. */
const BARE_NAME = /^[\p{L}\p{N} !#$%&'*+/=?^_`{|}~-]+$/u;

/**
 * "Name <a@b>". A name is the sender's to choose, so one that could read as a second address
 * ("x@evil.example, John") is quoted: parseAddressList then keeps it as a name.
 */
export function formatAddress(a: Address): string {
	const name = a.name?.replace(/[\r\n]+/g, ' ').trim();
	if (!name) return a.address;
	return `${BARE_NAME.test(name) ? name : `"${name.replace(/(["\\])/g, '\\$1')}"`} <${a.address}>`;
}

export function formatAddresses(list: Address[] | null | undefined): string {
	return (list ?? []).map(formatAddress).join(', ');
}

/** Splits on commas, semicolons and line breaks that are outside quotes and angle brackets. */
function splitAddresses(input: string): string[] {
	const parts: string[] = [];
	let current = '';
	let quoted = false;
	let angle = false;
	for (let i = 0; i < input.length; i++) {
		const c = input[i];
		if (quoted) {
			if (c === '\\' && i + 1 < input.length) current += c + input[++i];
			else {
				if (c === '"') quoted = false;
				current += c;
			}
		} else if (c === '"') {
			quoted = true;
			current += c;
		} else if (c === '<' || c === '>') {
			angle = c === '<';
			current += c;
		} else if (!angle && (c === ',' || c === ';' || c === '\n')) {
			parts.push(current);
			current = '';
		} else current += c;
	}
	parts.push(current);
	return parts.map((p) => p.trim()).filter(Boolean);
}

/** `"A \"B\""` → `A "B"`; a bare name is returned trimmed. */
function unquoteName(raw: string): string | null {
	const name = raw.trim();
	const quoted = name.match(/^"(.*)"$/s);
	return (quoted ? quoted[1].replace(/\\(.)/gs, '$1') : name) || null;
}

/** Parse `Name <a@b>, "Last, First" <c@d>, e@f` into addresses. */
export function parseAddressList(input: string): Address[] {
	return splitAddresses(input).map((part) => {
		const m = part.match(/^(.*)<([^<>]*)>$/s);
		if (m) return { name: unquoteName(m[1]), address: m[2].trim() };
		return { name: null, address: part };
	});
}

export function plural(n: number, one: string, many = one + 's'): string {
	return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}
