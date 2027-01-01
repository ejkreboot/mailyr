import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_URL } from '$app/env/public';
import { SUPABASE_SERVICE_ROLE_KEY } from '$app/env/private';

let admin: SupabaseClient | undefined;

/**
 * Service-role client. Bypasses RLS: use ONLY for the secrets tables (mail_account_secrets,
 * finance_item_secrets) and for creating, consenting to and removing finance_items rows.
 * Always scope queries yourself: by a row id the user's own session just loaded through RLS,
 * or by the authenticated user's id.
 */
export function adminClient(): SupabaseClient {
	admin ??= createClient(PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
		auth: { persistSession: false, autoRefreshToken: false }
	});
	return admin;
}
