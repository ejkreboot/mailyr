import { error, json } from '@sveltejs/kit';
import { setRecurringState } from '#lib/server/finance/ledger.ts';
import type { RequestHandler } from './$types';

const STATES = ['keep', 'cancelled', 'ignored'] as const;

/** POST { key, state } — record a decision about a recurring charge; state null clears it. */
export const POST: RequestHandler = async (event) => {
	const body = await event.request.json().catch(() => null);
	const key = typeof body?.key === 'string' ? body.key.slice(0, 300) : '';
	const state = body?.state ?? null;
	if (!key || (state !== null && !STATES.includes(state))) error(400, 'Provide key and state');
	await setRecurringState(event, key, state);
	return json({ ok: true });
};
