import { fail } from '@sveltejs/kit';
import { getAccount } from '#lib/server/accounts.ts';
import { CalendarInputError, IMPORT_MAX_BYTES, importIcs, previewInvite } from '#lib/server/calendar.ts';
import { getMessage, getMessageBody } from '#lib/server/mail.ts';
import type { ProviderMessageBody } from '#lib/server/providers/types.ts';
import type { InvitePreview } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

/** A meeting invite: its iCal text (posted back to add it) and what adding it would change. */
export interface Invite {
	ics: string;
	preview: InvitePreview;
}

type Body = Omit<ProviderMessageBody, 'calendar'> & { invite: Invite | null };

// Deliberately no depends('app:mail'): re-running this load would refetch the body from the provider.
export const load: PageServerLoad = async ({ params, locals }) => {
	const message = await getMessage(locals.supabase, params.id);
	const account = await getAccount(locals.supabase, message.account_id);
	const { sync_state: _s, ...safeAccount } = account;

	const body: Promise<Body | { error: string }> = getMessageBody(locals.supabase, message)
		.then(async ({ calendar, ...rest }) => {
			// A bad invite shouldn't stop the message from showing.
			const preview = calendar ? await previewInvite(locals.supabase, calendar).catch(() => null) : null;
			return { ...rest, invite: calendar && preview ? { ics: calendar, preview } : null };
		})
		.catch((e) => ({
			error: e instanceof Error && e.message ? e.message : 'The mail provider could not be reached.'
		}));

	return { message, account: safeAccount, body };
};

export const actions: Actions = {
	/** Imports the message's invite into the local calendar and returns the refreshed preview. */
	addToCalendar: async ({ request, locals }) => {
		const ics = String((await request.formData()).get('ics') ?? '');
		if (!ics.trim()) return fail(400, { message: 'This message has no invite to add.' });
		if (ics.length > IMPORT_MAX_BYTES) return fail(413, { message: 'This invite is too large to import.' });
		try {
			const imported = await importIcs(locals.supabase, [{ name: 'Invite', text: ics }]);
			return { imported, preview: await previewInvite(locals.supabase, ics) };
		} catch (e) {
			if (e instanceof CalendarInputError) return fail(400, { message: e.message });
			throw e;
		}
	}
};
