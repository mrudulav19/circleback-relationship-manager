-- Security invariants (pgTAP), Phase 9. Run with: supabase test db
--
-- Two halves:
--   A. Catalog checks that hold for EVERY table, policy and function in the public schema, so a
--      future migration that forgets RLS, a grant revoke or a search_path fails this suite.
--   B. Attack attempts by a signed-in user against another user's data and server-only columns.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(36);

-- ═════════════════════════════════════════════ A. Catalog invariants

-- Tables
select is_empty(
  $$select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity$$,
  'every table in public has Row Level Security enabled');

select is_empty(
  $$select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
       and not coalesce('security_invoker=true' = any(c.reloptions), false)$$,
  'no view in public bypasses RLS (views must be security_invoker)');

select is_empty(
  $$select tablename || ': ' || policyname from pg_policies
     where schemaname = 'public' and roles <> '{authenticated}'::name[]$$,
  'every policy applies to signed-in users only (never public or anon)');

select is_empty(
  $$select tablename || ': ' || policyname from pg_policies
     where schemaname = 'public'
       and coalesce(qual, '') not like '%auth.uid()%'
       and coalesce(with_check, '') not like '%auth.uid()%'$$,
  'every policy scopes rows to auth.uid()');

select is_empty(
  $$select tablename || ': ' || policyname from pg_policies
     where schemaname = 'public' and cmd in ('UPDATE', 'ALL') and coalesce(with_check, '') not like '%auth.uid()%'$$,
  'every UPDATE policy also checks the new row (no handing rows to someone else)');

select is_empty(
  $$select tablename || ': ' || policyname from pg_policies
     where schemaname = 'public' and permissive = 'PERMISSIVE' and (qual = 'true' or with_check = 'true')$$,
  'no policy is a blanket "true"');

-- Privileges of anonymous visitors
select is_empty(
  $$select table_name || ' ' || privilege_type from information_schema.role_table_grants
     where grantee = 'anon' and table_schema = 'public'$$,
  'anon has no table privileges in public');

select is_empty(
  $$select distinct table_name || '.' || column_name from information_schema.column_privileges
     where grantee = 'anon' and table_schema = 'public'$$,
  'anon has no column privileges in public');

select is_empty(
  $$select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')$$,
  'anon cannot execute any function in public');

select is_empty(
  $$select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
       and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('anon', c.oid, 'select'))$$,
  'anon cannot use any sequence in public');

-- Privileges of signed-in users
select is_empty(
  $$select table_name || ' ' || privilege_type from information_schema.role_table_grants
     where grantee = 'authenticated' and table_schema = 'public'
       and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')$$,
  'signed-in users cannot TRUNCATE (bypasses RLS), REFERENCES or TRIGGER any table');

select is_empty(
  $$select table_name || ' ' || privilege_type from information_schema.role_table_grants
     where grantee = 'authenticated' and table_schema = 'public'
       and table_name in ('profiles', 'reminder_preferences', 'notifications')
       and privilege_type in ('INSERT', 'DELETE')$$,
  'profiles, preferences and notifications are created and deleted by the database only');

select is_empty(
  $$select table_name || '.' || column_name || ' ' || privilege_type from information_schema.column_privileges
     where grantee = 'authenticated' and table_schema = 'public'
       and privilege_type = 'UPDATE'
       and (column_name in ('id', 'user_id', 'created_at', 'updated_at', 'email_status', 'email_sent_at',
                            'email_last_sent_on', 'last_contacted_manual', 'next_checkin_on', 'dedupe_key')
            or (table_name = 'profiles' and column_name = 'email'))$$,
  'ownership, audit and server-managed columns are never updatable by clients');

select is_empty(
  $$select table_name || '.' || column_name from information_schema.column_privileges
     where grantee = 'authenticated' and table_schema = 'public'
       and privilege_type = 'INSERT'
       and column_name in ('created_at', 'updated_at', 'last_contacted_manual', 'next_checkin_on')$$,
  'clients cannot back-date audit columns or write derived ones on insert');

-- Functions
select is_empty(
  $$select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')$$,
  'every function in public pins its search_path');

select set_eq(
  $$select p.proname::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef
       and has_function_privilege('authenticated', p.oid, 'execute')$$,
  array['ensure_my_profile', 'refresh_my_notifications'],
  'signed-in users can call exactly two SECURITY DEFINER functions, both scoped to auth.uid()');

select is_empty(
  $$select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('generate_notifications', 'expire_pending_emails', 'email_digests', 'record_email_result',
                         'configure_reminder_scheduler', 'invoke_send_reminders', 'handle_new_user',
                         'handle_user_email_change', 'set_updated_at')
       and has_function_privilege('authenticated', p.oid, 'execute')$$,
  'scheduler, email and trigger functions are not callable by signed-in users');

select is_empty(
  $$select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('configure_reminder_scheduler', 'invoke_send_reminders')
       and has_function_privilege('service_role', p.oid, 'execute')$$,
  'only the database owner can configure or fire the reminder scheduler');

-- Other schemas a client could reach
select ok(not has_table_privilege('authenticated', 'auth.users', 'select'), 'signed-in users cannot read auth.users');
select ok(not has_schema_privilege('authenticated', 'vault', 'usage'), 'signed-in users cannot reach Vault secrets');
select ok(not has_schema_privilege('authenticated', 'cron', 'usage'), 'signed-in users cannot reach pg_cron');
select set_eq(
  $$select tablename::text from pg_publication_tables where pubname = 'supabase_realtime'$$,
  array['notifications'],
  'only notifications are broadcast over Realtime (RLS still applies)');

-- New objects inherit safe defaults
create table public.zz_security_probe (id int primary key);
create function public.zz_security_probe_fn() returns int language sql set search_path = '' as 'select 1';
select ok(not has_table_privilege('anon', 'public.zz_security_probe', 'select'), 'a new table is not readable by anon by default');
select ok(not has_table_privilege('authenticated', 'public.zz_security_probe', 'truncate'), 'a new table is not truncatable by clients by default');
select ok(not has_function_privilege('anon', 'public.zz_security_probe_fn()', 'execute'), 'a new function is not executable by anon by default');
drop function public.zz_security_probe_fn();
drop table public.zz_security_probe;

-- ═════════════════════════════════════════════ B. Attack attempts
insert into auth.users (id, email, raw_user_meta_data) values
  ('51111111-1111-1111-1111-111111111111', 'sec-alice@example.com', '{"display_name":"Alice"}'),
  ('52222222-2222-2222-2222-222222222222', 'sec-bob@example.com',   '{"display_name":"Bob"}');
insert into public.contacts (id, user_id, full_name, phone) values
  ('5aaaaaaa-0000-0000-0000-000000000001', '51111111-1111-1111-1111-111111111111', 'Alice''s friend', '+919876543210'),
  ('5bbbbbbb-0000-0000-0000-000000000001', '52222222-2222-2222-2222-222222222222', 'Bob''s friend', '+919876543210');
insert into public.notifications (user_id, contact_id, type, title, due_on, dedupe_key)
values ('51111111-1111-1111-1111-111111111111', '5aaaaaaa-0000-0000-0000-000000000001', 'checkin_overdue',
        'Reach out', current_date, 'sec:1');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

select throws_ok($$truncate public.contacts$$, '42501', null, 'Alice cannot TRUNCATE contacts (would wipe every user)');
select throws_ok(
  $$insert into public.contacts (user_id, full_name, phone) values ('52222222-2222-2222-2222-222222222222', 'Planted', '+919876543210')$$,
  '42501', null, 'Alice cannot create a contact in Bob''s account');
select throws_ok(
  $$update public.contacts set user_id = '52222222-2222-2222-2222-222222222222' where id = '5aaaaaaa-0000-0000-0000-000000000001'$$,
  '42501', null, 'Alice cannot hand her contact to Bob');
select throws_ok(
  $$insert into public.interactions (contact_id, type, occurred_on) values ('5bbbbbbb-0000-0000-0000-000000000001', 'call', current_date)$$,
  '23503', null, 'Alice cannot log an interaction against Bob''s contact');
select throws_ok(
  $$insert into public.gift_ideas (contact_id, name, priority_rating) values ('5bbbbbbb-0000-0000-0000-000000000001', 'Snooping gift', 3)$$,
  '23503', null, 'Alice cannot attach a gift to Bob''s contact');
select throws_ok(
  $$insert into public.contacts (full_name, created_at, phone) values ('Backdated', now() - interval '5 years', '+919876543210')$$,
  '42501', null, 'Alice cannot back-date created_at');
select throws_ok(
  $$update public.notifications set title = 'Phish: click here' where dedupe_key = 'sec:1'$$,
  '42501', null, 'Alice cannot rewrite notification text (it goes into emails)');
select throws_ok(
  $$update public.reminder_preferences set email_last_sent_on = current_date$$,
  '42501', null, 'Alice cannot tamper with the email scheduler bookkeeping');
select throws_ok(
  $$update public.profiles set email = 'attacker@example.com'$$,
  '42501', null, 'Alice cannot change the email address reminders go to');

update public.contacts set full_name = 'Renamed by Alice' where id = '5bbbbbbb-0000-0000-0000-000000000001';
delete from public.contacts where id = '5bbbbbbb-0000-0000-0000-000000000001';
reset role;
select is((select full_name from public.contacts where id = '5bbbbbbb-0000-0000-0000-000000000001'), 'Bob''s friend',
          'Alice''s update and delete of Bob''s contact touch nothing');

select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select public.refresh_my_notifications()$$, '42501', null, 'anonymous visitors cannot run notification refresh');
reset role;

select * from finish();
rollback;
