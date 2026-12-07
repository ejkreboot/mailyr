-- Mailyr initial schema
-- Mail is cached as headers only; bodies are fetched live from the provider.

create extension if not exists citext;

-- ── Connected mailboxes ─────────────────────────────────────────────
create table public.mail_accounts (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	provider text not null check (provider in ('gmail', 'imap')),
	email citext not null,
	display_name text,
	color text not null default '#7aa2ff',
	sync_state jsonb not null default '{}'::jsonb,
	last_synced_at timestamptz,
	sync_error text,
	created_at timestamptz not null default now(),
	unique (user_id, provider, email)
);

-- Encrypted credentials live apart from everything else: RLS on, no policies,
-- so only the service role (server) can read or write them.
create table public.mail_account_secrets (
	account_id uuid primary key references public.mail_accounts (id) on delete cascade,
	ciphertext text not null,
	updated_at timestamptz not null default now()
);

-- ── Cached message headers ──────────────────────────────────────────
create table public.messages (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	account_id uuid not null references public.mail_accounts (id) on delete cascade,
	provider_message_id text not null,
	thread_id text,
	folder text not null default 'inbox' check (folder in ('inbox', 'sent', 'archive', 'trash', 'spam', 'drafts')),
	from_name text,
	from_address citext not null default '',
	from_domain citext generated always as (split_part(from_address::text, '@', 2)) stored,
	to_addresses jsonb not null default '[]'::jsonb,
	cc_addresses jsonb not null default '[]'::jsonb,
	subject text,
	snippet text,
	sent_at timestamptz not null default now(),
	is_read boolean not null default false,
	is_starred boolean not null default false,
	has_attachments boolean not null default false,
	list_unsubscribe text,
	list_unsubscribe_post text,
	list_id text,
	message_id_header text,
	created_at timestamptz not null default now(),
	unique (account_id, provider_message_id)
);

create index messages_user_folder_date on public.messages (user_id, folder, sent_at desc);
create index messages_account_folder_date on public.messages (account_id, folder, sent_at desc);
create index messages_user_sender on public.messages (user_id, from_address);

-- ── Junk management ─────────────────────────────────────────────────
-- Standing per-sender rules. 'block' sends future mail from the sender straight to trash.
create table public.sender_rules (
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	from_address citext not null,
	action text not null check (action in ('block', 'allow')),
	created_at timestamptz not null default now(),
	primary key (user_id, from_address)
);

create table public.unsubscribe_requests (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	from_address citext not null,
	account_id uuid references public.mail_accounts (id) on delete set null,
	method text not null check (method in ('one-click', 'mailto', 'http')),
	target text not null,
	status text not null default 'pending' check (status in ('pending', 'success', 'failed', 'manual')),
	error text,
	created_at timestamptz not null default now()
);
create index unsubscribe_requests_user_sender on public.unsubscribe_requests (user_id, from_address, created_at desc);

-- One row per sender: the core of "see everything from X in one place".
create view public.sender_summary with (security_invoker = true) as
select
	m.user_id,
	m.from_address,
	(array_agg(m.from_name order by m.sent_at desc) filter (where m.from_name is not null and m.from_name <> ''))[1] as from_name,
	m.from_domain,
	count(*)::int as message_count,
	count(*) filter (where not m.is_read)::int as unread_count,
	count(*) filter (where m.folder = 'inbox')::int as inbox_count,
	max(m.sent_at) as last_sent_at,
	min(m.sent_at) as first_sent_at,
	bool_or(m.list_unsubscribe is not null) as can_unsubscribe,
	bool_or(m.list_id is not null) as is_mailing_list,
	array_agg(distinct m.account_id) as account_ids,
	(
		select r.status from public.unsubscribe_requests r
		where r.user_id = m.user_id and r.from_address = m.from_address
		order by r.created_at desc limit 1
	) as unsubscribe_status,
	(
		select s.action from public.sender_rules s
		where s.user_id = m.user_id and s.from_address = m.from_address
	) as rule
from public.messages m
where m.folder in ('inbox', 'archive', 'spam')
group by m.user_id, m.from_address, m.from_domain;

-- ── Row level security ──────────────────────────────────────────────
alter table public.mail_accounts enable row level security;
alter table public.mail_account_secrets enable row level security;
alter table public.messages enable row level security;
alter table public.sender_rules enable row level security;
alter table public.unsubscribe_requests enable row level security;

create policy "own accounts" on public.mail_accounts
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own messages" on public.messages
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own sender rules" on public.sender_rules
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own unsubscribe requests" on public.unsubscribe_requests
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- mail_account_secrets: intentionally no policies (service role only).
revoke all on public.mail_account_secrets from anon, authenticated;
