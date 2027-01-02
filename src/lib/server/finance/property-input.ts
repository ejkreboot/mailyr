// Reads property details and values out of request bodies; refuses (400) what doesn't fit.
import { error } from '@sveltejs/kit';
import { daysBetween, dayNumber, fromDayNumber, localToday } from '#lib/finance/dates.ts';
import { MANUAL_SOURCES } from '#lib/finance/property.ts';
import { cleanName } from '#lib/finance/types.ts';
import type { PropertyInput, ValueInput } from './properties.ts';

const ADDRESS_MAX = 200;
const AMOUNT_MAX = 1e10;
const ID = /^[\w-]{1,80}$/;

export async function readBody(request: Request): Promise<Record<string, unknown>> {
	const data = await request.json().catch(() => null);
	if (!data || typeof data !== 'object') error(400, 'Expected JSON body');
	return data;
}

/** The details present in the body; the rest are left alone. */
export function readDetails(body: Record<string, unknown>): Partial<PropertyInput> {
	const out: Partial<PropertyInput> = {};
	if ('name' in body) out.name = cleanName(body.name) ?? error(400, 'Give the property a name.');
	if ('address' in body) {
		const address = typeof body.address === 'string' ? body.address.replace(/\s+/g, ' ').trim() : '';
		if (address.length > ADDRESS_MAX) error(400, 'That address is too long.');
		out.address = address || null;
	}
	if (typeof body.autoEstimate === 'boolean') out.auto_estimate = body.autoEstimate;
	if (typeof body.hidden === 'boolean') out.hidden = body.hidden;
	return out;
}

/** Ids of the loans to link; undefined when the body doesn't say. */
export function readLoans(body: Record<string, unknown>): string[] | undefined {
	if (!('loans' in body)) return undefined;
	const { loans } = body;
	if (!Array.isArray(loans) || loans.length > 50 || loans.some((id) => typeof id !== 'string' || !ID.test(id))) error(400, 'Unknown loan');
	return [...new Set(loans as string[])];
}

export function readValue(raw: unknown): ValueInput {
	const v = (raw ?? {}) as Record<string, unknown>;
	const amount = typeof v.amount === 'number' ? Math.round(v.amount * 100) / 100 : NaN;
	if (!(amount > 0 && amount < AMOUNT_MAX)) error(400, 'Enter a value above zero.');
	const date = typeof v.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.date) ? v.date : '';
	// The server's day can be behind the user's by one.
	if (!date || fromDayNumber(dayNumber(date)) !== date || date < '1900-01-01' || daysBetween(localToday(), date) > 1) error(400, 'Enter a date that is not in the future.');
	const source = MANUAL_SOURCES.find((s) => s === v.source) ?? error(400, 'Unknown kind of value');
	return { amount, date, source };
}
