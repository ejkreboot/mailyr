-- A row that names a mailbox must belong to that mailbox's owner. Row level security only
-- checks user_id, and a foreign key ignores it, so without this a signed-in user could file a
-- message under someone else's account_id and make that account's sync fail.

-- Rows that already break the rule (none are expected).
delete from public.messages m using public.mail_accounts a
	where a.id = m.account_id and a.user_id <> m.user_id;
update public.unsubscribe_requests r set account_id = null from public.mail_accounts a
	where a.id = r.account_id and a.user_id <> r.user_id;

alter table public.mail_accounts
	add constraint mail_accounts_id_user_key unique (id, user_id);

alter table public.messages
	drop constraint messages_account_id_fkey,
	add constraint messages_account_owner_fkey
		foreign key (account_id, user_id)
		references public.mail_accounts (id, user_id) on delete cascade;

-- Removing a mailbox clears account_id only; the request stays with its user.
alter table public.unsubscribe_requests
	drop constraint unsubscribe_requests_account_id_fkey,
	add constraint unsubscribe_requests_account_owner_fkey
		foreign key (account_id, user_id)
		references public.mail_accounts (id, user_id) on delete set null (account_id);
