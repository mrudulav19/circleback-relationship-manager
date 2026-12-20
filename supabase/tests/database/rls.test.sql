-- Row Level Security and trigger tests (pgTAP). Run with: supabase test db
-- Covers spec test scenario 7 (two users cannot access each other's data)
-- and scenario 5 (logging a call updates last contact) at the database level.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);

-- Two users, created the way Supabase Auth does it (fires handle_new_user).
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.com', '{"display_name":"Alice","timezone":"Asia/Kolkata"}'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.com',   '{"timezone":"Not/AZone"}');

select is((select count(*)::int from public.profiles), 2, 'signup creates a profile per user');
select is((select count(*)::int from public.reminder_preferences), 2, 'signup creates default preferences');
select is((select timezone from public.profiles where email = 'alice@example.com'), 'Asia/Kolkata', 'timezone from signup metadata');
select is((select timezone from public.profiles where email = 'bob@example.com'), 'UTC', 'invalid timezone falls back to UTC');
select is((select display_name from public.profiles where email = 'bob@example.com'), 'bob', 'display name defaults to email prefix');

-- A Google sign-in sends full_name / name (and no timezone).
insert into auth.users (id, email, raw_user_meta_data) values
  ('33333333-3333-3333-3333-333333333333', 'gia@gmail.com', '{"full_name":"Gia Google","name":"Gia G","avatar_url":"https://x"}'),
  ('44444444-4444-4444-4444-444444444444', 'nia@gmail.com', '{"name":"Nia"}');
select is((select display_name from public.profiles where email = 'gia@gmail.com'), 'Gia Google', 'Google full_name becomes the display name');
select is((select display_name from public.profiles where email = 'nia@gmail.com'), 'Nia', 'Google name is used when full_name is missing');
select is((select timezone from public.profiles where email = 'gia@gmail.com'), 'UTC', 'Google accounts start in UTC until the app sets the browser timezone');
delete from auth.users where id in ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444');

-- ── Act as Alice
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

insert into public.contacts (id, full_name, relationship_type, last_contacted_at, checkin_interval_days, phone)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ava Example', 'close_friend', current_date - 35, 30, '+919876543210');
-- Notifications are written by the database only (Phase 7), so the fixture goes in as the owner.
reset role;
insert into public.notifications (user_id, contact_id, type, title, due_on, dedupe_key, email_status)
values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 'checkin_overdue', 'Reach out', current_date, 'checkin_overdue:a:1', 'pending');
set local role authenticated;

select is((select user_id from public.contacts where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          '11111111-1111-1111-1111-111111111111'::uuid, 'user_id defaults to auth.uid()');

reset role;
select throws_ok(
  $$insert into public.notifications (user_id, contact_id, type, title, due_on, dedupe_key)
    values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 'checkin_overdue', 'Dup', current_date, 'checkin_overdue:a:1')$$,
  '23505', null, 'duplicate dedupe_key is rejected');
set local role authenticated;

select throws_ok(
  $$insert into public.notifications (type, title, due_on, dedupe_key, email_status)
    values ('birthday_today', 'x', current_date, 'fake-sent', 'sent')$$,
  '42501', null, 'client cannot create notifications (or claim an email was sent)');

select throws_ok(
  $$update public.notifications set email_status = 'sent'$$,
  '42501', null, 'client cannot change email delivery status');

select throws_ok(
  $$insert into public.contacts (full_name, birthday_month, birthday_day, phone) values ('Bad date', 2, 30, '+919876543210')$$,
  '23514', null, 'impossible birthday (30 Feb) is rejected');

select lives_ok(
  $$insert into public.contacts (full_name, birthday_month, birthday_day, phone) values ('Leap baby', 2, 29, '+919876543210')$$,
  'leap-day birthday is accepted');

-- Scenario 5: logging a call moves last contact forward and completes the overdue reminder.
insert into public.interactions (contact_id, type, occurred_on)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'call', current_date);
select is((select last_contacted_at from public.contacts where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          current_date, 'logging a call updates last_contacted_at');
select isnt((select completed_at from public.notifications where dedupe_key = 'checkin_overdue:a:1'),
            null, 'logging a call completes the open overdue reminder');

insert into public.interactions (contact_id, type, occurred_on)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'message', current_date - 100);
select is((select last_contacted_at from public.contacts where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          current_date, 'back-filled interaction never moves last contact backwards');

delete from public.interactions where contact_id = 'aaaaaaaa-0000-0000-0000-000000000001' and type = 'call';
select is((select last_contacted_at from public.contacts where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          current_date - 35, 'deleting an interaction recomputes last contact (keeps the date typed on the form)');

insert into public.gift_ideas (contact_id, name, estimated_price, priority_rating)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'Glaze sampler', 45, 3);

select throws_ok(
  $$update public.profiles set timezone = 'Mars/Olympus'$$,
  '23514', null, 'invalid timezone is rejected');

-- ── Act as Bob
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

select is((select count(*)::int from public.contacts), 0, 'Bob sees none of Alice''s contacts');
select is((select count(*)::int from public.interactions), 0, 'Bob sees none of Alice''s interactions');
select is((select count(*)::int from public.gift_ideas), 0, 'Bob sees none of Alice''s gifts');
select is((select count(*)::int from public.notifications), 0, 'Bob sees none of Alice''s notifications');
select is((select count(*)::int from public.profiles), 1, 'Bob sees only his own profile');
select is((select count(*)::int from public.reminder_preferences), 1, 'Bob sees only his own preferences');

update public.contacts set full_name = 'Hacked' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from public.contacts where id = 'aaaaaaaa-0000-0000-0000-000000000001';

select throws_ok(
  $$insert into public.contacts (user_id, full_name, phone) values ('11111111-1111-1111-1111-111111111111', 'Planted', '+919876543210')$$,
  '42501', null, 'Bob cannot insert a contact into Alice''s account');

select throws_ok(
  $$insert into public.interactions (contact_id, type, occurred_on)
    values ('aaaaaaaa-0000-0000-0000-000000000001', 'call', current_date)$$,
  '23503', null, 'Bob cannot log an interaction against Alice''s contact');

select throws_ok(
  $$insert into public.gift_ideas (contact_id, name, priority_rating) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Spy gift', 3)$$,
  '23503', null, 'Bob cannot attach a gift to Alice''s contact');

-- ── Anonymous visitors
reset role;
set local role anon;
select throws_ok($$select count(*) from public.contacts$$, '42501', null, 'anonymous users cannot read contacts');
select throws_ok($$select count(*) from public.profiles$$, '42501', null, 'anonymous users cannot read profiles');

-- ── Back as the database owner: Alice's data is untouched by Bob
reset role;
select is((select full_name from public.contacts where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'Ava Example', 'Bob''s update had no effect');
select is((select count(*)::int from public.contacts where user_id = '11111111-1111-1111-1111-111111111111'),
          2, 'Bob''s delete had no effect');

-- Deleting a contact cascades to its history.
delete from public.contacts where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select count(*)::int from public.interactions) + (select count(*)::int from public.gift_ideas)
          + (select count(*)::int from public.notifications), 0, 'deleting a contact removes its interactions, gifts and notifications');

-- Self-heal: a user whose profile is missing gets it back via ensure_my_profile().
delete from public.reminder_preferences where user_id = '22222222-2222-2222-2222-222222222222';
delete from public.profiles where id = '22222222-2222-2222-2222-222222222222';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select public.ensure_my_profile();
select is((select count(*)::int from public.profiles), 1, 'ensure_my_profile recreates a missing profile');
select is((select count(*)::int from public.reminder_preferences), 1, 'ensure_my_profile recreates missing preferences');
reset role;

select * from finish();
rollback;
