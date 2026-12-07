-- Calendar: one local calendar per user (full CRUD) plus read-only iCal subscriptions.

-- ── Calendars ───────────────────────────────────────────────────────
create table public.calendars (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	kind text not null check (kind in ('local', 'ical')),
	name text not null check (char_length(name) between 1 and 120),
	color text not null default '#7aa2ff',
	-- iCal subscriptions only: feed URL (webcal:// is stored as https://) and sync bookkeeping.
	url text,
	last_synced_at timestamptz,
	sync_error text,
	created_at timestamptz not null default now(),
	check ((kind = 'ical') = (url is not null))
);

-- Exactly one local ("Personal") calendar per user for now; created lazily by the server.
create unique index calendars_one_local_per_user on public.calendars (user_id) where kind = 'local';
create unique index calendars_unique_feed on public.calendars (user_id, url) where kind = 'ical';

-- ── Events ──────────────────────────────────────────────────────────
-- Times are UTC instants. All-day events are stored as UTC midnights with an exclusive end
-- (a one-day event on 2026-12-07 is 2026-12-07T00:00Z → 2026-12-08T00:00Z) and are
-- rendered by their UTC date, so they never shift with the viewer's time zone.
-- Recurring feed events are expanded into one row per occurrence at sync time.
create table public.calendar_events (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	-- Removing a calendar (e.g. unsubscribing a feed) removes all of its events.
	calendar_id uuid not null references public.calendars (id) on delete cascade,
	-- Feed events: UID + occurrence start, used to upsert on re-sync. Null for local events.
	external_id text,
	-- Feed events: id of the sync run that last wrote the row; stale rows are deleted after a sync.
	sync_run uuid,
	title text not null default '' check (char_length(title) <= 500),
	location text check (char_length(location) <= 500),
	description text check (char_length(description) <= 20000),
	all_day boolean not null default false,
	starts_at timestamptz not null,
	ends_at timestamptz not null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	check (ends_at >= starts_at),
	unique (calendar_id, external_id)
);

create index calendar_events_user_range on public.calendar_events (user_id, starts_at, ends_at);
create index calendar_events_calendar on public.calendar_events (calendar_id);

-- ── Row level security ──────────────────────────────────────────────
alter table public.calendars enable row level security;
alter table public.calendar_events enable row level security;

create policy "own calendars" on public.calendars
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- An event may only point at one of the user's own calendars.
create policy "own calendar events" on public.calendar_events
	for all to authenticated
	using (user_id = (select auth.uid()))
	with check (
		user_id = (select auth.uid())
		and exists (select 1 from public.calendars c where c.id = calendar_id and c.user_id = (select auth.uid()))
	);
