import type { Factor, SupabaseClient, User } from '@supabase/supabase-js';

/** Authenticator assurance level: aal1 is password only, aal2 is password plus a verified second factor. */
export type Aal = 'aal1' | 'aal2';

/**
 * Only ever redirect to a path on this origin. Browsers read "\" as "/" and drop tabs and
 * newlines, so either can turn a path into another host.
 */
export const safeNext = (next: string | null) =>
	next && next.startsWith('/') && !next.startsWith('//') && !/[\\\u0000-\u001f]/.test(next) ? next : '/mail/inbox';

/**
 * Assurance level of the session's access token.
 * Call only after auth.getUser() has validated that token: this reads the claim without verifying it.
 */
export async function sessionAal(supabase: SupabaseClient): Promise<Aal> {
	const { data } = await supabase.auth.getSession();
	try {
		const payload = data.session!.access_token.split('.')[1];
		const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
		return claims.aal === 'aal2' ? 'aal2' : 'aal1';
	} catch {
		return 'aal1';
	}
}

/** Authenticator apps the user has finished enrolling. */
export function verifiedFactors(user: User | null): Factor[] {
	return (user?.factors ?? []).filter((f) => f.factor_type === 'totp' && f.status === 'verified');
}

/** Where a password-only session goes next: enter a code, or enroll a first authenticator. */
export function secondFactorPath(user: User | null, next: string): string {
	const step = verifiedFactors(user).length ? '/login/verify' : '/login/setup';
	return `${step}?next=${encodeURIComponent(next)}`;
}

const SIX_DIGITS = /^\d{6}$/;

/** The 6-digit code from a form field, or null when it isn't one. */
export function readCode(value: FormDataEntryValue | null): string | null {
	const code = String(value ?? '').replace(/\s+/g, '');
	return SIX_DIGITS.test(code) ? code : null;
}

/** Message for a rejected code. */
export function codeError(error: { status?: number } | null): string {
	return error?.status === 429 ? 'Too many attempts. Wait a minute, then try again.' : 'That code did not match. Enter the current one.';
}
