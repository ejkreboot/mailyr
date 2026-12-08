import { redirect } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { GOOGLE_CLIENT_ID } from '$app/env/private';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url, cookies }) => {
	if (!GOOGLE_CLIENT_ID) redirect(303, '/accounts?error=' + encodeURIComponent('Gmail import is not configured on this server.'));

	const state = randomBytes(24).toString('base64url');
	cookies.set('google_oauth_state', state, {
		path: '/accounts/connect/google',
		httpOnly: true,
		secure: url.protocol === 'https:',
		sameSite: 'lax',
		maxAge: 600
	});

	const params = new URLSearchParams({
		client_id: GOOGLE_CLIENT_ID,
		redirect_uri: `${url.origin}/accounts/connect/google/callback`,
		response_type: 'code',
		scope: 'openid email https://www.googleapis.com/auth/gmail.modify',
		access_type: 'offline',
		prompt: 'consent',
		include_granted_scopes: 'true',
		state
	});
	redirect(303, `https://accounts.google.com/o/oauth2/v2/auth?${params}`, { external: ['https://accounts.google.com'] });
};
