import { getAccount } from '#lib/server/accounts.ts';
import { getMessage, getMessageBody } from '#lib/server/mail.ts';
import type { ProviderMessageBody } from '#lib/server/providers/types.ts';
import type { PageServerLoad } from './$types';

// Deliberately no depends('app:mail'): re-running this load would refetch the body from the provider.
export const load: PageServerLoad = async ({ params, locals }) => {
	const message = await getMessage(locals.supabase, params.id);
	const account = await getAccount(locals.supabase, message.account_id);
	const { sync_state: _s, ...safeAccount } = account;

	const body: Promise<ProviderMessageBody | { error: string }> = getMessageBody(locals.supabase, message).catch((e) => ({
		error: e instanceof Error && e.message ? e.message : 'The mail provider could not be reached.'
	}));

	return { message, account: safeAccount, body };
};
