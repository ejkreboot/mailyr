import { fail, redirect } from '@sveltejs/kit';
import { ALLOW_SIGNUPS } from '$app/env/private';
import { safeNext, secondFactorPath } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const next = safeNext(url.searchParams.get('next'));
	if (locals.user) redirect(303, locals.aal === 'aal2' ? next : secondFactorPath(locals.user, next));
	return { next, signups: ALLOW_SIGNUPS };
};

export const actions: Actions = {
	signin: async ({ request, locals, url }) => {
		const form = await request.formData();
		const email = String(form.get('email') ?? '').trim();
		const password = String(form.get('password') ?? '');
		if (!email || !password) return fail(400, { email, mode: 'signin', message: 'Email and password are required.' });

		const { data, error } = await locals.supabase.auth.signInWithPassword({ email, password });
		if (error) return fail(400, { email, mode: 'signin', message: error.message });
		// The password alone opens nothing: go on to the second factor.
		redirect(303, secondFactorPath(data.user, safeNext(url.searchParams.get('next'))));
	},

	signup: async ({ request, locals, url }) => {
		const form = await request.formData();
		const email = String(form.get('email') ?? '').trim();
		const password = String(form.get('password') ?? '');
		// The page hides the form when signups are off; this refuses a hand-made request.
		// Supabase's own "Allow new users to sign up" setting is what closes its API.
		if (!ALLOW_SIGNUPS) return fail(403, { email, mode: 'signin', message: 'New accounts are closed.' });
		if (!email || password.length < 8)
			return fail(400, { email, mode: 'signup', message: 'Use a valid email and a password of at least 8 characters.' });

		const { data, error } = await locals.supabase.auth.signUp({
			email,
			password,
			options: { emailRedirectTo: `${url.origin}/auth/callback` }
		});
		if (error) return fail(400, { email, mode: 'signup', message: error.message });
		if (data.session) redirect(303, secondFactorPath(data.user, '/accounts'));
		return { email, mode: 'signup', confirm: true };
	}
};
