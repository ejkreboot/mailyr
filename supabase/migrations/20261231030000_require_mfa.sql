-- Two-step sign-in is enforced in the database as well as in the app.
--
-- The app's route guard already turns away a session that has only passed the password step.
-- These policies make the same true for anyone calling the Supabase API directly with such a
-- session: every row needs a token at assurance level aal2 (password + verified authenticator).
--
-- Restrictive policies are ANDed with the existing "own …" policies. The *_secrets tables have
-- no policies at all (service role only) and need none here.
--
-- Apply AFTER the app version with the MFA sign-in flow is deployed: a session from an older
-- version is aal1 and will see no data once this is in place.

do $$
declare
	t text;
begin
	foreach t in array array[
		'mail_accounts', 'messages', 'sender_rules', 'unsubscribe_requests',
		'calendars', 'calendar_events',
		'todos',
		'finance_items', 'finance_accounts', 'finance_transactions',
		'finance_recurring_states', 'finance_category_rules'
	] loop
		execute format(
			'create policy "second factor verified" on public.%I as restrictive for all to authenticated '
			|| 'using ((select auth.jwt() ->> ''aal'') = ''aal2'') '
			|| 'with check ((select auth.jwt() ->> ''aal'') = ''aal2'')',
			t
		);
	end loop;
end $$;
