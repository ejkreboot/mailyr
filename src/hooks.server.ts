import { createServerClient } from '@supabase/ssr';
import { redirect } from '@sveltejs/kit';
import { sequence, type Handle, type HandleServerError } from '@sveltejs/kit/hooks';
import { secondFactorPath, sessionAal } from '#lib/server/auth.ts';
import { toDbError } from '#lib/server/db-error.ts';
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';

// Readable without signing in: these exact pages, and everything under the sign-in paths.
const PUBLIC_PAGES = ['/', '/privacy', '/terms'];
const PUBLIC_PATHS = ['/login', '/auth/'];

const supabase: Handle = async ({ event, resolve }) => {
	event.locals.supabase = createServerClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, {
		cookies: {
			getAll: () => event.cookies.getAll(),
			setAll: (cookiesToSet) => {
				for (const { name, value, options } of cookiesToSet) {
					// @supabase/ssr asks for httpOnly: false so a browser client could read the session.
					// Mailyr has none: only the server uses these cookies, so page scripts never see them.
					event.cookies.set(name, value, { ...options, path: '/', httpOnly: true });
				}
			}
		}
	});

	// getUser() validates the JWT with Supabase Auth; never trust getSession() alone server-side.
	const { data } = await event.locals.supabase.auth.getUser();
	event.locals.user = data.user ?? null;
	event.locals.aal = data.user ? await sessionAal(event.locals.supabase) : null;

	return resolve(event, {
		filterSerializedResponseHeaders: (name) => name === 'content-range' || name === 'x-supabase-api-version'
	});
};

const json = (status: number, message: string) =>
	new Response(JSON.stringify({ message }), { status, headers: { 'content-type': 'application/json' } });

// Everything outside the public and sign-in pages needs a password and a verified second factor (aal2).
const guard: Handle = async ({ event, resolve }) => {
	const path = event.url.pathname;
	const isPublic = PUBLIC_PAGES.includes(path) || PUBLIC_PATHS.some((p) => path.startsWith(p));
	if (isPublic || event.locals.aal === 'aal2') return resolve(event);

	const { user } = event.locals;
	if (path.startsWith('/api/')) return json(401, user ? 'Two-step verification required' : 'Not signed in');

	const next = path + event.url.search;
	redirect(303, user ? secondFactorPath(user, next) : `/login?next=${encodeURIComponent(next)}`);
};

// Sent with every response. The Content-Security-Policy for pages is set in vite.config.ts.
const securityHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	const { headers } = response;
	headers.set('x-content-type-options', 'nosniff');
	headers.set('x-frame-options', 'DENY');
	headers.set('referrer-policy', 'same-origin');
	if (event.url.protocol === 'https:') headers.set('strict-transport-security', 'max-age=63072000');
	return response;
};

export const handle = sequence(securityHeaders, supabase, guard);

// Log unexpected errors readably (Supabase errors are plain objects that print as "[object Object]").
export const handleError: HandleServerError = ({ kind, error, event }) => {
	if (kind !== 'unknown') return;
	const err = toDbError(error);
	console.error(`[${event.request.method} ${event.url.pathname}]`, err.stack ?? err.message);
};
