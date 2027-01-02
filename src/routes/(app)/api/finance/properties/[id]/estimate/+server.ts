import { json } from '@sveltejs/kit';
import { refreshEstimate } from '#lib/server/finance/properties.ts';
import { readBody } from '#lib/server/finance/property-input.ts';
import type { RequestHandler } from './$types';

/** POST { automatic? } — ask RentCast for a new estimate. An automatic one is skipped until it is due. */
export const POST: RequestHandler = async (event) => {
	const { automatic } = await readBody(event.request);
	return json({ updated: await refreshEstimate(event, event.params.id, automatic === true) });
};
