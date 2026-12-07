import { fail } from '@sveltejs/kit';
import { GOOGLE_CLIENT_ID } from '$app/env/private';
import { deleteAccount, getAccount } from '#lib/server/accounts.ts';
import { syncAccount } from '#lib/server/sync.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	return {
		gmailEnabled: Boolean(GOOGLE_CLIENT_ID),
		connected: url.searchParams.get('connected'),
		connectError: url.searchParams.get('error')
	};
};

export const actions: Actions = {
	remove: async ({ request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { message: 'Missing account' });
		await deleteAccount(locals.supabase, id);
		return { removed: true };
	},
	sync: async ({ request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '');
		const account = await getAccount(locals.supabase, id);
		const result = await syncAccount(locals.supabase, account);
		if (result.error) return fail(502, { message: `${account.email}: ${result.error}` });
		return { synced: result };
	}
};
