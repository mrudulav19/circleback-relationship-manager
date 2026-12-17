-- CircleBack – Phase 9: security hardening.
--
-- Findings from the Phase 9 audit (docs/security.md) and their fixes:
--
-- 1. Supabase's default privileges grant every new table to anon and authenticated. Earlier
--    migrations narrowed SELECT/INSERT/UPDATE/DELETE, but signed-in users still held TRUNCATE,
--    REFERENCES and TRIGGER on every table. TRUNCATE ignores Row Level Security, so a session
--    running as `authenticated` could empty a table for every user. The REST API cannot issue
--    TRUNCATE, so this was not reachable from the app, but it is removed here as defence in depth.
-- 2. profiles and reminder_preferences are created by the signup trigger only. Clients kept
--    INSERT and DELETE grants on them (RLS had no policy, so they were refused), now revoked.
-- 3. INSERT on contacts and interactions allowed audit and derived columns (created_at,
--    updated_at, last_contacted_manual). INSERT is now limited to the columns a person types,
--    plus id (a client-chosen UUID can only collide, never reach another user's row).
-- 4. A few pure helper functions were still executable by anon. Revoked; signed-in users keep
--    the ones the app or constraints call.
-- 5. Future objects: default privileges in public no longer hand anything to anon, nor TRUNCATE,
--    REFERENCES or TRIGGER to authenticated, and new functions are not executable by PUBLIC.
--    A new table or function therefore needs an explicit grant, which the pgTAP security suite
--    (supabase/tests/database/security.test.sql) checks for.

-- ───────────────────────────────────────────────────────────── 1. Table-level privileges
revoke truncate, references, trigger
  on public.profiles, public.reminder_preferences, public.contacts,
     public.interactions, public.gift_ideas, public.notifications
  from anon, authenticated;

-- ───────────────────────────────────────────────────────────── 2. Rows created by the database only
revoke insert, delete on public.profiles, public.reminder_preferences from authenticated;

-- ───────────────────────────────────────────────────────────── 3. Insertable columns
revoke insert on public.contacts from authenticated;
grant insert (
  id, user_id, full_name, relationship_type, closeness_level, email, phone,
  birthday_month, birthday_day, birth_year, last_contacted_at,
  checkin_interval_days, interests, notes
) on public.contacts to authenticated;

revoke insert on public.interactions from authenticated;
grant insert (id, user_id, contact_id, type, occurred_on, notes) on public.interactions to authenticated;

-- ───────────────────────────────────────────────────────────── 4. Helper functions
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.valid_interests(text[]) from public, anon;
revoke execute on function public.normalize_interests(text[]) from public, anon;
revoke execute on function public.is_valid_timezone(text) from public, anon;
revoke execute on function public.valid_checkin_defaults(jsonb) from public, anon;
grant execute on function public.valid_interests(text[]) to authenticated, service_role;
grant execute on function public.normalize_interests(text[]) to authenticated, service_role;
grant execute on function public.is_valid_timezone(text) to authenticated, service_role;
grant execute on function public.valid_checkin_defaults(jsonb) to authenticated, service_role;

-- ───────────────────────────────────────────────────────────── 5. Default privileges for new objects
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
-- PUBLIC's EXECUTE on functions is a global default, so it can only be revoked without IN SCHEMA.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from authenticated;
