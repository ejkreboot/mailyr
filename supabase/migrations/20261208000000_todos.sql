-- To-do list: a single ordered list per user. Checking an item off deletes it.

create table public.todos (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	title text not null check (char_length(title) between 1 and 500),
	-- Sort key, ascending. New items take min(position) - 1; reordering renumbers 1..n.
	position double precision not null default 0,
	created_at timestamptz not null default now()
);

create index todos_user_position on public.todos (user_id, position);

alter table public.todos enable row level security;

create policy "own todos" on public.todos
	for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Renumbers the given todos 1..n in array order, in one statement. Runs as the caller,
-- so RLS limits it to their own rows; ids that aren't theirs are ignored.
create function public.reorder_todos(ids uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
	update public.todos t
	set position = o.ord
	from unnest(ids) with ordinality as o (id, ord)
	where t.id = o.id;
$$;

grant execute on function public.reorder_todos(uuid[]) to authenticated;
