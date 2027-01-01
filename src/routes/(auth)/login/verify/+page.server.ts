import { fail, redirect } from '@sveltejs/kit';
import { codeError, readCode, safeNext, secondFactorPath, verifiedFactors } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const next = safeNext(url.searchParams.get('next'));
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(next)}`);
	if (locals.aal === 'aal2') redirect(303, next);
	if (!verifiedFactors(locals.user).length) redirect(303, secondFactorPath(locals.user, next));
	return { next };
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		if (!locals.user) redirect(303, '/login');
		const code = readCode((await request.formData()).get('code'));
		if (!code) return fail(400, { message: 'Enter the 6-digit code.' });

		// A code is accepted from any of the user's authenticators.
		let rejected: { status?: number } | null = null;
		for (const factor of verifiedFactors(locals.user)) {
			const { error } = await locals.supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
			if (!error) redirect(303, safeNext(url.searchParams.get('next')));
			rejected = error;
			if (error.status === 429) break;
		}
		return fail(400, { message: codeError(rejected) });
	}
};
