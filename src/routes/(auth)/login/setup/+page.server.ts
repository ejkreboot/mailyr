import { error, fail, redirect } from '@sveltejs/kit';
import { codeError, readCode, safeNext, secondFactorPath, verifiedFactors } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

type Enrollment = NonNullable<App.Locals['enrollment']>;

/**
 * Start enrolling an authenticator app. Supabase shows a factor's secret only once, so an
 * earlier attempt that was never confirmed can't be resumed: it is dropped and replaced.
 */
async function enroll(locals: App.Locals): Promise<Enrollment> {
	const { mfa } = locals.supabase.auth;
	const { data: factors } = await mfa.listFactors();
	for (const f of factors?.all ?? []) {
		if (f.status === 'unverified') await mfa.unenroll({ factorId: f.id });
	}
	const { data, error: failed } = await mfa.enroll({ factorType: 'totp', issuer: 'Mailyr' });
	if (failed) error(502, failed.message);
	return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const next = safeNext(url.searchParams.get('next'));
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(next)}`);
	// Adding another authenticator needs a fully verified session; a first one needs only the password.
	const enrolled = verifiedFactors(locals.user).length > 0;
	if (enrolled && locals.aal !== 'aal2') redirect(303, secondFactorPath(locals.user, next));

	return { next, enrolled, ...(locals.enrollment ?? (await enroll(locals))) };
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const factorId = String(form.get('factorId') ?? '');
		const qr = String(form.get('qr') ?? '');
		const secret = String(form.get('secret') ?? '');
		// Without JavaScript the page reloads after a rejected code: keep showing the same QR code
		// rather than starting a new enrollment the user would have to scan again.
		if (factorId && qr.startsWith('data:image/svg+xml')) locals.enrollment = { factorId, qr, secret };

		const code = readCode(form.get('code'));
		if (!code) return fail(400, { message: 'Enter the 6-digit code.' });

		const { error: rejected } = await locals.supabase.auth.mfa.challengeAndVerify({ factorId, code });
		if (rejected) return fail(400, { message: codeError(rejected) });
		redirect(303, safeNext(url.searchParams.get('next')));
	}
};
