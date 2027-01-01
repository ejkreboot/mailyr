-- Close two warnings from Supabase's Security Advisor.

-- 1. public.rls_auto_enable() is Supabase's own event-trigger function (it turns row level
--    security on for each new table). It is SECURITY DEFINER, and like every function in
--    public it could be called through the API by anyone. Nothing calls it that way: the
--    event trigger runs it regardless of these privileges. It is not created by a migration,
--    so a database without it is left alone.
do $$
begin
	if to_regprocedure('public.rls_auto_enable()') is null then
		return;
	end if;

	revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

	if has_function_privilege('anon', 'public.rls_auto_enable()', 'execute')
		or has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute') then
		raise warning 'public.rls_auto_enable() is still callable through the API: it is owned by another role, so this migration could not revoke it';
	end if;
end
$$;

-- 2. citext was installed in public, which the API exposes. Move it to the extensions schema.
--    Columns, indexes and the sender_summary view keep working: they refer to the type and
--    its operators by identity, not by name.
--
--    Queries that compare these columns find citext's operators through the search path, and
--    without them Postgres falls back to a case-sensitive text comparison instead of raising
--    an error. The extensions schema must therefore stay on the Data API's extra search path
--    (Supabase's default is "public, extensions").
--
--    The role that applies migrations does not have that schema on its search path, so a
--    later migration has to write the type as extensions.citext.
alter extension citext set schema extensions;
