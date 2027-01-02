-- Finance: real estate the user owns, its value over time, and the loans against it.
-- Only adds to the schema: apply BEFORE the app version that reads it is deployed.

create table public.finance_properties (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	name text not null check (char_length(name) between 1 and 80),
	-- "Street, City, State, Zip". Needed only for RentCast estimates.
	address text check (char_length(address) between 1 and 200),
	currency text not null default 'USD',
	-- Left out of totals, as for accounts.
	hidden boolean not null default false,
	-- The user agreed to have the address sent to RentCast for estimates.
	auto_estimate boolean not null default false,
	-- Last request to RentCast (requests are metered), and why it failed if it did.
	estimate_checked_at timestamptz,
	estimate_error text,
	created_at timestamptz not null default now(),
	constraint finance_properties_id_user_key unique (id, user_id),
	check (not auto_estimate or address is not null)
);

create index finance_properties_user on public.finance_properties (user_id);

-- What a property was worth on a date. The latest one counts towards net worth.
create table public.finance_property_values (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	property_id uuid not null,
	date date not null,
	amount numeric not null check (amount > 0),
	source text not null check (source in ('estimate', 'appraisal', 'assessment', 'purchase', 'rentcast')),
	-- RentCast's range around its estimate.
	range_low numeric,
	range_high numeric,
	created_at timestamptz not null default now(),
	unique (property_id, date, source),
	-- A value belongs to the property's owner.
	constraint finance_property_values_owner_fkey
		foreign key (property_id, user_id)
		references public.finance_properties (id, user_id) on delete cascade
);

create index finance_property_values_user on public.finance_property_values (user_id);

-- The property a loan is secured by. Removing the property only clears the link.
alter table public.finance_accounts
	add column property_id uuid,
	add constraint finance_accounts_property_owner_fkey
		foreign key (property_id, user_id)
		references public.finance_properties (id, user_id) on delete set null (property_id);

create index finance_accounts_property on public.finance_accounts (property_id) where property_id is not null;

-- ── Row level security ──────────────────────────────────────────────
alter table public.finance_properties enable row level security;
alter table public.finance_property_values enable row level security;

create policy "own properties" on public.finance_properties
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own property values" on public.finance_property_values
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "second factor verified" on public.finance_properties
	as restrictive for all to authenticated
	using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');

create policy "second factor verified" on public.finance_property_values
	as restrictive for all to authenticated
	using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');
