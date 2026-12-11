-- API privileges complement the baseline's row-level security policies.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.match_sessions, public.match_events to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.profiles, public.match_sessions, public.match_events to service_role;
