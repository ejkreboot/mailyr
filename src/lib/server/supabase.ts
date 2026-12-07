import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_URL } from '$app/env/public';
import { SUPABASE_SERVICE_ROLE_KEY } from '$app/env/private';

let admin: SupabaseClient | undefined;

/**
 * Service-role client. Bypasses RLS: use ONLY for mail_account_secrets and
 * always scope queries by the authenticated user's id yourself.
 */
export function adminClient(): SupabaseClient {
	admin ??= createClient(PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
		auth: { persistSession: false, autoRefreshToken: false }
	});
	return admin;
}
