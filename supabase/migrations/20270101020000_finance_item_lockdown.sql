-- Finance: a bank connection's row is created and removed by the server only.
--
-- A connection is live (and billed) at Plaid until the server ends it there with the stored
-- access token, and deleting its row deletes that token. Until now a signed-in session could
-- delete the row, or write its own consent record, by calling the Supabase API directly.
-- From here on a session may read its connections and change only what the app's own
-- controls change; creating one, recording consent and removing one go through the server.
--
-- Apply AFTER the app version that writes these through the server is deployed: an older
-- version inserts and deletes these rows with the user's session and would be refused.

revoke insert, update, delete on public.finance_items from anon, authenticated;
grant update (nickname, selected_accounts, status, error, sync_cursor, history_status, last_synced_at)
	on public.finance_items to authenticated;

-- The token table already has RLS on and no policies; drop the table privileges as well,
-- as for mail_account_secrets.
revoke all on public.finance_item_secrets from anon, authenticated;

-- Deleting a user no longer silently deletes their connections (and with them the only way
-- to end those connections at Plaid): the user can't be deleted until each has been
-- disconnected in the app.
alter table public.finance_items
	drop constraint finance_items_user_id_fkey,
	add constraint finance_items_user_id_fkey foreign key (user_id) references auth.users (id) on delete restrict;
