// Real estate: the user's properties, their dated values, and the loans linked to them.
import type { SupabaseClient } from '@supabase/supabase-js';
import { error, type Cookies } from '@sveltejs/kit';
import { localToday } from '#lib/finance/dates.ts';
import { estimateDue, estimateWait, latestValue } from '#lib/finance/property.ts';
import type { Property, PropertyValue, ValueSource } from '#lib/finance/types.ts';
import { check } from '../db-error.ts';
import { demoProperty, isDemo } from './demo.ts';
import { estimateValue, RentcastError, type RentcastEstimate } from './rentcast.ts';

const COLUMNS = 'id, name, address, currency, hidden, auto_estimate, estimate_checked_at, estimate_error';
const VALUE_COLUMNS = 'id, property_id, date, amount, source, range_low, range_high';
/** Keeps a mistake (or a script) from running up RentCast requests. */
const MAX_PROPERTIES = 20;

type Context = { locals: App.Locals; cookies: Cookies };

export interface PropertyInput {
	name: string;
	address: string | null;
	auto_estimate: boolean;
	hidden: boolean;
}

export interface ValueInput {
	date: string;
	amount: number;
	source: ValueSource;
	range_low?: number | null;
	range_high?: number | null;
}

// ── Sample data ─────────────────────────────────────────────────────

/** Changes made while looking at sample data stay in memory. Account id → property id in `links`. */
let demoStore: { properties: Property[]; links: Record<string, string> } | undefined;

export function demoProperties() {
	if (!demoStore) {
		const { property, loanId } = demoProperty(localToday());
		demoStore = { properties: [property], links: { [loanId]: property.id } };
	}
	return demoStore;
}

const demoFind = (id: string) => demoProperties().properties.find((p) => p.id === id) ?? error(404, 'Property not found');

// ── Reading ─────────────────────────────────────────────────────────

export async function listProperties(sb: SupabaseClient): Promise<Property[]> {
	const [properties, values] = await Promise.all([
		sb.from('finance_properties').select(COLUMNS).order('name'),
		sb.from('finance_property_values').select(VALUE_COLUMNS).order('date', { ascending: false })
	]);
	check(properties.error, 'Loading properties');
	check(values.error, 'Loading property values');
	const own = Map.groupBy((values.data ?? []) as PropertyValue[], (v) => v.property_id);
	return (properties.data ?? []).map((p) => ({ ...p, values: own.get(p.id) ?? [] }) as Property);
}

/** Whether the user has any. Throws a DbError when the tables aren't there yet. */
export async function hasProperties(sb: SupabaseClient): Promise<boolean> {
	const { data, error: err } = await sb.from('finance_properties').select('id').limit(1);
	check(err, 'Loading properties');
	return !!data?.length;
}

// ── Changing ────────────────────────────────────────────────────────

/** Adds a property, with its first value if given. Returns its id. */
export async function createProperty({ locals, cookies }: Context, input: PropertyInput, value: ValueInput | null, loans: string[]): Promise<string> {
	if (isDemo(cookies)) {
		const id = `demo-property-${crypto.randomUUID()}`;
		demoProperties().properties.push({ id, currency: 'USD', estimate_checked_at: null, estimate_error: null, values: [], ...input });
		if (value) demoAddValue(id, value);
		demoLink(id, loans);
		return id;
	}
	const sb = locals.supabase;
	const { count, error: countErr } = await sb.from('finance_properties').select('id', { count: 'exact', head: true });
	check(countErr, 'Loading properties');
	if ((count ?? 0) >= MAX_PROPERTIES) error(400, `Up to ${MAX_PROPERTIES} properties can be added.`);

	const { data, error: err } = await sb.from('finance_properties').insert(input).select('id').single();
	check(err, 'Adding property');
	const id = data!.id as string;
	try {
		if (value) await addValue({ locals, cookies }, id, value);
		await linkLoans({ locals, cookies }, id, loans);
	} catch (e) {
		// All or nothing: a retry would otherwise add the property twice.
		await sb.from('finance_properties').delete().eq('id', id);
		throw e;
	}
	return id;
}

export async function updateProperty({ locals, cookies }: Context, id: string, change: Partial<PropertyInput>) {
	const current = isDemo(cookies) ? demoFind(id) : await getProperty(locals.supabase, id);
	const next = { ...current, ...change };
	if (next.auto_estimate && !next.address) error(400, 'RentCast estimates need an address.');
	// The last check was about the old address.
	const moved = next.address !== current.address ? { estimate_checked_at: null, estimate_error: null } : {};
	if (isDemo(cookies)) {
		Object.assign(current, change, moved);
		return;
	}
	const { error: err } = await locals.supabase
		.from('finance_properties')
		.update({ ...change, ...moved })
		.eq('id', id);
	check(err, 'Updating property');
}

export async function deleteProperty({ locals, cookies }: Context, id: string) {
	if (isDemo(cookies)) {
		const store = demoProperties();
		store.properties = store.properties.filter((p) => p.id !== id);
		demoLink(id, []);
		return;
	}
	const { error: err } = await locals.supabase.from('finance_properties').delete().eq('id', id);
	check(err, 'Removing property');
}

/** Makes `accountIds` the loans secured by the property. One linked elsewhere moves here. */
export async function linkLoans({ locals, cookies }: Context, id: string, accountIds: string[]) {
	if (isDemo(cookies)) return demoLink(id, accountIds);
	const sb = locals.supabase;
	if (accountIds.length) {
		const { error: err } = await sb.from('finance_accounts').update({ property_id: id }).eq('type', 'loan').in('id', accountIds);
		check(err, 'Linking loans');
	}
	let rest = sb.from('finance_accounts').update({ property_id: null }).eq('property_id', id);
	if (accountIds.length) rest = rest.not('id', 'in', `(${accountIds.join(',')})`);
	const { error: err } = await rest;
	check(err, 'Unlinking loans');
}

function demoLink(id: string, accountIds: string[]) {
	const { links } = demoProperties();
	for (const [account, property] of Object.entries(links)) if (property === id) delete links[account];
	for (const account of accountIds) links[account] = id;
}

/** Records a value; one of the same kind on the same day is replaced. */
export async function addValue({ locals, cookies }: Context, propertyId: string, value: ValueInput) {
	if (isDemo(cookies)) return demoAddValue(propertyId, value);
	const { error: err } = await locals.supabase
		.from('finance_property_values')
		.upsert({ range_low: null, range_high: null, ...value, property_id: propertyId }, { onConflict: 'property_id,date,source' });
	if (err?.code === '23503') error(404, 'Property not found');
	check(err, 'Saving value');
}

function demoAddValue(propertyId: string, value: ValueInput) {
	const property = demoFind(propertyId);
	property.values = [
		...property.values.filter((v) => v.date !== value.date || v.source !== value.source),
		{ range_low: null, range_high: null, ...value, id: `demo-value-${crypto.randomUUID()}`, property_id: propertyId }
	];
}

export async function deleteValue({ locals, cookies }: Context, propertyId: string, valueId: string) {
	if (isDemo(cookies)) {
		const property = demoFind(propertyId);
		property.values = property.values.filter((v) => v.id !== valueId);
		return;
	}
	const { error: err } = await locals.supabase.from('finance_property_values').delete().eq('property_id', propertyId).eq('id', valueId);
	check(err, 'Removing value');
}

// ── RentCast ────────────────────────────────────────────────────────

async function getProperty(sb: SupabaseClient, id: string): Promise<Omit<Property, 'values'>> {
	const { data, error: err } = await sb.from('finance_properties').select(COLUMNS).eq('id', id).maybeSingle();
	check(err, 'Loading property');
	return (data as Omit<Property, 'values'> | null) ?? error(404, 'Property not found');
}

/**
 * Asks RentCast what a property is worth and records the answer. Only for properties whose
 * owner turned estimates on. Returns false when an automatic refresh isn't due yet; asking
 * again too soon by hand is refused (429).
 */
export async function refreshEstimate({ locals, cookies }: Context, id: string, automatic: boolean): Promise<boolean> {
	const demo = isDemo(cookies);
	const sb = locals.supabase;
	const property = demo ? demoFind(id) : await getProperty(sb, id);
	if (!property.auto_estimate || !property.address) error(400, 'RentCast estimates are off for this property.');

	const early = () => (automatic ? false : error(429, 'RentCast was already asked about this property in the last day.'));
	if (!estimateDue(property, automatic)) return early();

	if (demo) {
		// Sample data never leaves the machine: a made-up estimate near the last value.
		const amount = Math.round((latestValue(property as Property)?.amount ?? 300000) * 1.01);
		demoAddValue(id, { date: localToday(), amount, source: 'rentcast', range_low: Math.round(amount * 0.92), range_high: Math.round(amount * 1.08) });
		Object.assign(property, { estimate_checked_at: new Date().toISOString(), estimate_error: null });
		return true;
	}

	// Claim the check before making it, so two open tabs don't both spend a request.
	const cutoff = new Date(Date.now() - estimateWait(property, automatic)).toISOString();
	const { data: claimed, error: claimErr } = await sb
		.from('finance_properties')
		.update({ estimate_checked_at: new Date().toISOString(), estimate_error: null })
		.eq('id', id)
		.or(`estimate_checked_at.is.null,estimate_checked_at.lte."${cutoff}"`)
		.select('id');
	check(claimErr, 'Updating property');
	if (!claimed?.length) return early();

	let estimate: RentcastEstimate;
	try {
		estimate = await estimateValue(property.address);
	} catch (e) {
		if (!(e instanceof RentcastError)) throw e;
		const { error: err } = await sb.from('finance_properties').update({ estimate_error: e.message }).eq('id', id);
		check(err, 'Updating property');
		error(502, e.message);
	}
	await addValue({ locals, cookies }, id, { date: localToday(), amount: estimate.amount, source: 'rentcast', range_low: estimate.low, range_high: estimate.high });
	return true;
}
