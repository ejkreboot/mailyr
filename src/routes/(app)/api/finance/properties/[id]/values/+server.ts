import { error, json } from '@sveltejs/kit';
import { addValue, deleteValue } from '#lib/server/finance/properties.ts';
import { readBody, readValue } from '#lib/server/finance/property-input.ts';
import type { RequestHandler } from './$types';

/** POST { amount, date, source } — record what the property was worth on a date. */
export const POST: RequestHandler = async (event) => {
	await addValue(event, event.params.id, readValue(await readBody(event.request)));
	return json({ ok: true });
};

/** DELETE { id } — remove a recorded value. */
export const DELETE: RequestHandler = async (event) => {
	const { id } = await readBody(event.request);
	if (typeof id !== 'string') error(400, 'Provide id');
	await deleteValue(event, event.params.id, id);
	return json({ ok: true });
};
