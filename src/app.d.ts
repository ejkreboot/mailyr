import type { SupabaseClient, User } from '@supabase/supabase-js';

declare global {
	namespace App {
		interface Locals {
			/** Request-scoped Supabase client acting as the signed-in user (RLS applies). */
			supabase: SupabaseClient;
			/** Verified user (via auth.getUser), or null. */
			user: User | null;
		}
		interface PageData {
			user?: { id: string; email: string | null } | null;
		}
		// interface Error {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
