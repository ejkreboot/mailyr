import { redirect } from '@sveltejs/kit';
import { timingSafeEqual } from 'node:crypto';
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';
import { saveAccount } from '#lib/server/accounts.ts';
import { createGmailProvider } from '#lib/server/providers/gmail.ts';
import type { GmailCredentials } from '#lib/server/providers/types.ts';
import type { RequestHandler } from './$types';

const fail = (message: string): never => redirect(303, '/accounts?error=' + encodeURIComponent(message));

function safeEqual(a: string, b: string): boolean {
	const x = Buffer.from(a);
	const y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
}

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const expected = cookies.get('google_oauth_state');
	cookies.delete('google_oauth_state', { path: '/accounts/connect/google' });

	const oauthError = url.searchParams.get('error');
	if (oauthError) {
		fail(oauthError === 'access_denied' ? 'Google access was denied.' : `Google returned an error: ${oauthError}`);
	}
	const state = url.searchParams.get('state');
	const code = url.searchParams.get('code');
	if (!expected || !state || !safeEqual(expected, state)) fail('Google sign-in could not be verified. Please try again.');
	if (!code) fail('Google did not return an authorization code.');
	if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) fail('Gmail import is not configured on this server.');

	let email: string;
	try {
		const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				code: code!,
				client_id: GOOGLE_CLIENT_ID!,
				client_secret: GOOGLE_CLIENT_SECRET!,
				redirect_uri: `${url.origin}/accounts/connect/google/callback`,
				grant_type: 'authorization_code'
			})
		});
		const tok = (await tokenRes.json().catch(() => ({}))) as {
			access_token?: string;
			refresh_token?: string;
			expires_in?: number;
			scope?: string;
			error?: string;
			error_description?: string;
		};
		if (!tokenRes.ok || !tok.access_token) {
			throw new Error(`Google rejected the sign-in: ${tok.error_description ?? tok.error ?? tokenRes.status}`);
		}
		if (!tok.refresh_token) {
			throw new Error(
				'Google did not issue a refresh token. Remove Mailyr\'s access at myaccount.google.com/permissions, then try again.'
			);
		}
		if (tok.scope && !tok.scope.includes('gmail.modify')) {
			throw new Error('Mailyr needs permission to read and manage your Gmail. Please grant all requested access.');
		}

		const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
			headers: { authorization: `Bearer ${tok.access_token}` }
		});
		const profile = (await profileRes.json().catch(() => ({}))) as { emailAddress?: string; error?: { message?: string } };
		if (!profileRes.ok || !profile.emailAddress) {
			throw new Error(`Could not read your Gmail profile: ${profile.error?.message ?? profileRes.status}`);
		}
		email = profile.emailAddress.toLowerCase();

		const credentials: GmailCredentials = {
			kind: 'gmail',
			refreshToken: tok.refresh_token,
			accessToken: tok.access_token,
			expiresAt: Date.now() + (tok.expires_in ?? 3600) * 1000
		};
		await createGmailProvider(credentials, { accountEmail: email }).testConnection();
		await saveAccount(locals.supabase, { provider: 'gmail', email }, credentials);
	} catch (e) {
		fail(e instanceof Error ? e.message : 'Could not connect Gmail.');
		return new Response(null, { status: 500 });
	}
	redirect(303, `/accounts?connected=${encodeURIComponent(email)}`);
};
