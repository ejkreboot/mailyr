import { error, json } from '@sveltejs/kit';
import { createProperty, deleteProperty, linkLoans, updateProperty } from '#lib/server/finance/properties.ts';
import { readBody, readDetails, readLoans, readValue } from '#lib/server/finance/property-input.ts';
import type { RequestHandler } from './$types';

/** POST { name, address?, autoEstimate?, loans?, value?: { amount, date, source } } — add a property. */
export const POST: RequestHandler = async (event) => {
	const body = await readBody(event.request);
	const { name, address = null, auto_estimate = false } = readDetails(body);
	if (!name) error(400, 'Give the property a name.');
	if (auto_estimate && !address) error(400, 'RentCast estimates need an address.');
	const value = body.value ? readValue(body.value) : null;
	const id = await createProperty(event, { name, address, auto_estimate, hidden: false }, value, readLoans(body) ?? []);
	return json({ id });
};

/** PATCH { id, name?, address?, autoEstimate?, hidden?, loans? } — change what is given. */
export const PATCH: RequestHandler = async (event) => {
	const body = await readBody(event.request);
	if (typeof body.id !== 'string') error(400, 'Provide id');
	const details = readDetails(body);
	const loans = readLoans(body);
	if (Object.keys(details).length) await updateProperty(event, body.id, details);
	if (loans) await linkLoans(event, body.id, loans);
	return json({ ok: true });
};

/** DELETE { id } — remove a property and its values. Its loans stay. */
export const DELETE: RequestHandler = async (event) => {
	const { id } = await readBody(event.request);
	if (typeof id !== 'string') error(400, 'Provide id');
	await deleteProperty(event, id);
	return json({ ok: true });
};
