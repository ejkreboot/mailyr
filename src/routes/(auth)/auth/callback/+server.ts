import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// Email confirmation / magic link landing: exchange the code for a session.
export const GET: RequestHandler = async ({ url, locals }) => {
	const code = url.searchParams.get('code');
	if (code) {
		const { error } = await locals.supabase.auth.exchangeCodeForSession(code);
		if (!error) redirect(303, '/accounts');
	}
	redirect(303, '/login');
};
