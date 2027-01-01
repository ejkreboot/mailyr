import type { SupabaseClient, User } from '@supabase/supabase-js';

declare global {
	namespace App {
		interface Locals {
			/** Request-scoped Supabase client acting as the signed-in user (RLS applies). */
			supabase: SupabaseClient;
			/** Verified user (via auth.getUser), or null. */
			user: User | null;
			/** Assurance level of the session: aal2 once a second factor is verified. Null when signed out. */
			aal: 'aal1' | 'aal2' | null;
			/** Authenticator enrollment in progress, carried from a rejected code back to the setup page. */
			enrollment?: { factorId: string; qr: string; secret: string };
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
