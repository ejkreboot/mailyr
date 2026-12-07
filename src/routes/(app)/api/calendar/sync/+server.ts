import { json } from '@sveltejs/kit';
import { syncStaleCalendars } from '#lib/server/calendar.ts';
import type { RequestHandler } from './$types';

/** POST — refresh every iCal subscription that hasn't synced in the last hour. */
export const POST: RequestHandler = async ({ locals }) => {
	return json({ results: await syncStaleCalendars(locals.supabase) });
};
