-- Finance: bank connections through Plaid, cached accounts and transactions, and the user's
-- own decisions about recurring charges and merchant categories.

-- ── Connected institutions ──────────────────────────────────────────
-- One row per Plaid Item (a login at one institution).
create table public.finance_items (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	plaid_item_id text not null unique,
	institution_id text,
	institution_name text not null default 'Bank',
	-- 'login_required': the user has to sign in at the institution again (Plaid update mode).
	status text not null default 'ok' check (status in ('ok', 'login_required', 'error')),
	error text,
	-- /transactions/sync cursor; null until the first sync.
	sync_cursor text,
	-- Whether Plaid has finished pulling history: 'pending' → 'initial' (recent months) → 'complete'.
	history_status text not null default 'pending' check (history_status in ('pending', 'initial', 'complete')),
	last_synced_at timestamptz,
	created_at timestamptz not null default now()
);

create index finance_items_user on public.finance_items (user_id);

-- Encrypted Plaid access tokens live apart from everything else: RLS on, no policies,
-- so only the service role (server) can read or write them.
create table public.finance_item_secrets (
	item_id uuid primary key references public.finance_items (id) on delete cascade,
	ciphertext text not null,
	updated_at timestamptz not null default now()
);

-- ── Accounts ────────────────────────────────────────────────────────
create table public.finance_accounts (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	item_id uuid not null references public.finance_items (id) on delete cascade,
	plaid_account_id text not null,
	name text not null,
	official_name text,
	mask text,
	-- Plaid account type: depository, credit, loan, investment, other.
	type text not null,
	subtype text,
	-- For credit and loan accounts, current_balance is the amount owed.
	current_balance numeric,
	available_balance numeric,
	credit_limit numeric,
	currency text not null default 'USD',
	-- Hidden accounts are left out of totals, spending and recurring charges.
	hidden boolean not null default false,
	updated_at timestamptz not null default now(),
	unique (item_id, plaid_account_id)
);

create index finance_accounts_user on public.finance_accounts (user_id);

-- ── Transactions ────────────────────────────────────────────────────
create table public.finance_transactions (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	account_id uuid not null references public.finance_accounts (id) on delete cascade,
	plaid_transaction_id text not null,
	date date not null,
	-- Raw description from the institution.
	name text not null default '',
	-- Display name: Plaid's merchant name, else a cleaned-up description.
	merchant text not null default '',
	-- Normalised merchant name; groups charges for recurring detection and category rules.
	merchant_key text not null default '',
	-- Plaid's sign: positive is money leaving the account, negative is money coming in.
	amount numeric not null,
	currency text not null default 'USD',
	pending boolean not null default false,
	-- Plaid personal finance category (primary and detailed).
	pfc_primary text,
	pfc_detailed text,
	website text,
	channel text,
	created_at timestamptz not null default now(),
	unique (account_id, plaid_transaction_id)
);

create index finance_transactions_user_date on public.finance_transactions (user_id, date desc);
create index finance_transactions_account_date on public.finance_transactions (account_id, date desc);

-- ── The user's decisions ────────────────────────────────────────────
-- A recurring charge is identified by a key derived from its merchant and cadence.
--   keep      — reviewed, wanted
--   cancelled — the user cancelled it on decided_at; a later charge means it didn't take
--   ignored   — not a subscription; don't show it
create table public.finance_recurring_states (
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	stream_key text not null check (char_length(stream_key) between 1 and 300),
	state text not null check (state in ('keep', 'cancelled', 'ignored')),
	decided_at timestamptz not null default now(),
	primary key (user_id, stream_key)
);

-- Puts every transaction from a merchant in a category of the user's choosing.
create table public.finance_category_rules (
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	merchant_key text not null check (char_length(merchant_key) between 1 and 200),
	category text not null check (char_length(category) between 1 and 40),
	created_at timestamptz not null default now(),
	primary key (user_id, merchant_key)
);

-- ── Row level security ──────────────────────────────────────────────
alter table public.finance_items enable row level security;
alter table public.finance_item_secrets enable row level security;
alter table public.finance_accounts enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.finance_recurring_states enable row level security;
alter table public.finance_category_rules enable row level security;

create policy "own finance items" on public.finance_items
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- An account may only point at one of the user's own items, a transaction at one of their accounts.
create policy "own finance accounts" on public.finance_accounts
	for all to authenticated
	using (user_id = (select auth.uid()))
	with check (
		user_id = (select auth.uid())
		and exists (select 1 from public.finance_items i where i.id = item_id and i.user_id = (select auth.uid()))
	);

create policy "own finance transactions" on public.finance_transactions
	for all to authenticated
	using (user_id = (select auth.uid()))
	with check (
		user_id = (select auth.uid())
		and exists (select 1 from public.finance_accounts a where a.id = account_id and a.user_id = (select auth.uid()))
	);

create policy "own recurring states" on public.finance_recurring_states
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own category rules" on public.finance_category_rules
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
