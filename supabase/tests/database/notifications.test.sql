-- In-app notification tests (pgTAP): generation, text, duplicate prevention, preferences
-- (incl. spec scenario 6, in-app half), stale check-ins, catch-up, timezones and privileges.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(45);

insert into auth.users (id, email, raw_user_meta_data) values
  ('88888888-8888-8888-8888-888888888888', 'nia@example.com', '{"display_name":"Nia","timezone":"UTC"}'),
  ('99999999-9999-9999-9999-999999999999', 'max@example.com', '{"display_name":"Max","timezone":"UTC"}'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'kit@example.com', '{"display_name":"Kit","timezone":"Pacific/Kiritimati"}'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'pat@example.com', '{"display_name":"Pat","timezone":"Pacific/Pago_Pago"}');

-- Fixed "today" for Nia and Max: 15 June 2026.
-- ── Nia's people
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88888888-8888-8888-8888-888888888888","role":"authenticated"}', true);

insert into public.contacts (id, full_name, relationship_type, last_contacted_at, checkin_interval_days, birthday_month, birthday_day, birth_year, phone) values
  ('c7000000-0000-0000-0000-000000000001', 'Ava Overdue', 'friend',       date '2026-05-11', 30, null, null, null, '+919876543210'), -- scenario 1: 35 days
  ('c7000000-0000-0000-0000-000000000002', 'Ben One',     'friend',       date '2026-05-15', 30, null, null, null, '+919876543210'), -- due yesterday
  ('c7000000-0000-0000-0000-000000000003', 'Cy Never',    'friend',       null,               30, null, null, null, '+919876543210'), -- never contacted
  ('c7000000-0000-0000-0000-000000000004', 'Dee Best',    'close_friend', date '2026-06-15', 14, 6, 22, 1990, '+919876543210'),     -- scenario 2: in 7 days
  ('c7000000-0000-0000-0000-000000000005', 'Eli Best',    'close_friend', date '2026-06-15', 14, 6, 16, null, '+919876543210'),     -- scenario 3: tomorrow
  ('c7000000-0000-0000-0000-000000000006', 'Fay Family',  'family',       date '2026-06-15', 30, 6, 15, 2000, '+919876543210'),     -- scenario 4: today
  ('c7000000-0000-0000-0000-000000000007', 'Gus Late',    'close_friend', date '2026-06-15', 14, 6, 20, null, '+919876543210');     -- 7-day rule missed

insert into public.gift_ideas (contact_id, name, status, priority_rating) values
  ('c7000000-0000-0000-0000-000000000005', 'Book', 'idea', 3),
  ('c7000000-0000-0000-0000-000000000005', 'Mug', 'planned', 3),
  ('c7000000-0000-0000-0000-000000000006', 'Scarf', 'purchased', 3);
-- Everything in this test shares one now(): give the gifts distinct "date added" values.
reset role;
update public.gift_ideas set created_at = created_at + interval '1 minute' where name = 'Mug';
set local role authenticated;

-- ── Candidates and text
select is((select count(*)::int from public.notification_candidates(null, date '2026-06-15')), 6,
          'six reminders are due for Nia (RLS limits a user to their own)');
select is((select title || ' | ' || body from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000001'),
          'Time to reach out to Ava | Your check-in was due Jun 10 (5 days ago).',
          'scenario 1: 35 days since contact with a 30-day interval gives an overdue reminder');
select is((select body from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000002'),
          'Your check-in was due Jun 14 (1 day ago).', 'one day overdue reads "1 day ago"');
select is((select count(*)::int from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000003'), 0,
          'a never-contacted person has no overdue reminder');
select is((select type::text || ' | ' || title || ' | ' || body from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000004'),
          'upcoming_birthday | Dee''s birthday is in 7 days | Jun 22 (turning 36). A good moment to plan a gift or a call.',
          'scenario 2: a best friend 7 days away gets a birthday preparation reminder');
select is((select type::text || ' | ' || title || ' | ' || body from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000005'),
          'gift_preparation | Get Eli''s gift ready | Birthday tomorrow. 2 gift ideas not yet purchased: Book and Mug.',
          'scenario 3: a best friend''s birthday tomorrow gets a gift preparation reminder');
select is((select type::text || ' | ' || title || ' | ' || body from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000006'),
          'birthday_today | It''s Fay''s birthday today 🎉 | Send Fay your wishes (turning 26). Don''t forget the gift: Scarf.',
          'scenario 4: birthday today gets a birthday notification');
select is((select title || ' | ' || dedupe_key from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000007'),
          'Gus''s birthday is in 5 days | upcoming_birthday:c7000000-0000-0000-0000-000000000007:2026-06-20-d7',
          'catch-up: a missed 7-day reminder still shows on day 5, once, under its own key');
select is((select dedupe_key from public.notification_candidates(null, date '2026-06-15')
            where contact_id = 'c7000000-0000-0000-0000-000000000001'),
          'checkin_overdue:c7000000-0000-0000-0000-000000000001:2026-06-10',
          'check-in key is the missed check-in date');
select ok((select bool_and(due_on = date '2026-06-15' and in_app and email_status = 'pending')
             from public.notification_candidates(null, date '2026-06-15')),
          'due today, shown in the app, email queued for Phase 8 (email on by default)');

-- ── Privileges for users
select throws_ok($$select public.generate_notifications(null, null)$$, '42501', null,
                 'users cannot run generation for everyone');
select throws_ok(
  $$insert into public.notifications (type, title, due_on, dedupe_key) values ('birthday_today', 'Fake', current_date, 'fake')$$,
  '42501', null, 'users cannot create notifications');

-- ── Generation (as the scheduler would: service role / owner)
reset role;
select is(public.generate_notifications('88888888-8888-8888-8888-888888888888', date '2026-06-15'), 6,
          'generation inserts the six due reminders');
select is(public.generate_notifications('88888888-8888-8888-8888-888888888888', date '2026-06-15'), 0,
          'running generation again creates no duplicates');
select lives_ok($$select public.generate_notifications(null, date '2026-06-15')$$, 'the scheduler can run for everyone');
select is((select count(*)::int from public.notifications where user_id = '88888888-8888-8888-8888-888888888888'), 6,
          'Nia still has exactly six notifications: no duplicates');
select is(public.generate_notifications('88888888-8888-8888-8888-888888888888', date '2026-06-16'), 1,
          'the next day only the new reminder appears (Gus is now inside 4 days: nothing; Fay done; Eli''s birthday today)');
select is((select type::text from public.notifications where user_id = '88888888-8888-8888-8888-888888888888' and due_on = date '2026-06-16'),
          'birthday_today', 'the new one is Eli''s birthday today');
select is(public.generate_notifications('88888888-8888-8888-8888-888888888888', date '2026-06-19'), 1,
          'one day before Gus''s birthday his gift reminder fires');

-- ── Stale check-in reminders resolve themselves
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88888888-8888-8888-8888-888888888888","role":"authenticated"}', true);
update public.contacts set last_contacted_at = date '2026-06-14' where id = 'c7000000-0000-0000-0000-000000000001';
update public.contacts set checkin_interval_days = 20 where id = 'c7000000-0000-0000-0000-000000000002';
reset role;
select is(public.generate_notifications('88888888-8888-8888-8888-888888888888', date '2026-06-19'), 1,
          'a changed interval that is still overdue gives one new reminder');
select isnt((select completed_at from public.notifications where dedupe_key = 'checkin_overdue:c7000000-0000-0000-0000-000000000001:2026-06-10'),
            null, 'a check-in reminder completes itself once the person is no longer overdue');
select isnt((select completed_at from public.notifications where dedupe_key = 'checkin_overdue:c7000000-0000-0000-0000-000000000002:2026-06-14'),
            null, 'the reminder for the old missed date completes when the interval changes');
select is((select body || ' | ' || coalesce(completed_at::text, 'open') from public.notifications
            where dedupe_key = 'checkin_overdue:c7000000-0000-0000-0000-000000000002:2026-06-04'),
          'Your check-in was due Jun 4 (15 days ago). | open', 'the new reminder names the new missed date');
select is((select count(*)::int from public.notifications
            where user_id = '88888888-8888-8888-8888-888888888888' and completed_at is not null and type <> 'checkin_overdue'), 0,
          'birthday reminders stay open until the user completes them');

-- ── Preferences (scenario 6, in-app half)
insert into public.contacts (id, user_id, full_name, relationship_type, last_contacted_at, checkin_interval_days, phone) values
  ('c7000000-0000-0000-0000-000000000011', '99999999-9999-9999-9999-999999999999', 'Mo Overdue', 'friend', date '2026-05-01', 30, '+919876543210');
update public.reminder_preferences set email_enabled = false where user_id = '99999999-9999-9999-9999-999999999999';
select is(public.generate_notifications('99999999-9999-9999-9999-999999999999', date '2026-06-15'), 1,
          'scenario 6: with email off the in-app reminder is still created');
select is((select in_app::text || ' ' || email_status::text from public.notifications where contact_id = 'c7000000-0000-0000-0000-000000000011'),
          'true skipped', 'scenario 6: shown in the app, email skipped');

insert into public.contacts (id, user_id, full_name, relationship_type, last_contacted_at, checkin_interval_days, phone) values
  ('c7000000-0000-0000-0000-000000000012', '99999999-9999-9999-9999-999999999999', 'Mia Overdue', 'friend', date '2026-05-01', 30, '+919876543210'),
  ('c7000000-0000-0000-0000-000000000013', '99999999-9999-9999-9999-999999999999', 'Moe Overdue', 'friend', date '2026-05-02', 30, '+919876543210'),
  ('c7000000-0000-0000-0000-000000000014', '99999999-9999-9999-9999-999999999999', 'Meg Overdue', 'friend', date '2026-05-03', 30, '+919876543210');
update public.reminder_preferences set email_enabled = true, in_app_enabled = false where user_id = '99999999-9999-9999-9999-999999999999';
select is(public.generate_notifications('99999999-9999-9999-9999-999999999999', date '2026-06-15'), 3,
          'with in-app off and email on, reminders are kept for email');
select is((select count(*)::int from public.notifications
            where user_id = '99999999-9999-9999-9999-999999999999' and not in_app and email_status = 'pending'), 3,
          'those reminders are hidden from the app and queued for email');

update public.reminder_preferences set email_enabled = false, in_app_enabled = false where user_id = '99999999-9999-9999-9999-999999999999';
insert into public.contacts (id, user_id, full_name, relationship_type, last_contacted_at, checkin_interval_days, phone) values
  ('c7000000-0000-0000-0000-000000000015', '99999999-9999-9999-9999-999999999999', 'Mel Overdue', 'friend', date '2026-05-04', 30, '+919876543210');
select is(public.generate_notifications('99999999-9999-9999-9999-999999999999', date '2026-06-15'), 0,
          'with both channels off nothing is created');

update public.reminder_preferences set in_app_enabled = true, notify_checkins = false where user_id = '99999999-9999-9999-9999-999999999999';
select is(public.generate_notifications('99999999-9999-9999-9999-999999999999', date '2026-06-15'), 0,
          'check-in reminders off: no check-in reminder');
update public.reminder_preferences set notify_checkins = true where user_id = '99999999-9999-9999-9999-999999999999';
select is(public.generate_notifications('99999999-9999-9999-9999-999999999999', date '2026-06-15'), 1,
          'turned back on, the missed reminder appears once (catch-up)');

-- ── Timezones: Kiritimati (UTC+14) and Pago Pago (UTC-11) are always on different dates.
insert into public.contacts (user_id, full_name, relationship_type, phone, birthday_month, birthday_day)
select u, 'Tz Colleague', 'colleague', '+919876543210',
       extract(month from public.local_date('Pacific/Kiritimati'))::int,
       extract(day from public.local_date('Pacific/Kiritimati'))::int
  from unnest(array['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb']::uuid[]) u;

select is(public.generate_notifications('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 1,
          'Kit (UTC+14) gets the birthday reminder on their own local date');
select is((select due_on from public.notifications where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
          public.local_date('Pacific/Kiritimati'), 'due_on is the user''s local date, not the server''s');
select is((select count(*)::int from public.notification_candidates('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') where type = 'birthday_today'), 0,
          'Pat (UTC-11) is still on an earlier date: no birthday-today reminder yet');

-- ── The app's own refresh
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
select lives_ok($$select public.refresh_my_notifications()$$, 'a user can refresh their own notifications');
select is((select count(*)::int from public.notifications), 0,
          'Pat sees none of the other users'' notifications');
select is((select count(*)::int from public.notification_candidates('88888888-8888-8888-8888-888888888888', date '2026-06-15')), 0,
          'and cannot preview another user''s reminders');

select set_config('request.jwt.claims', '{"sub":"88888888-8888-8888-8888-888888888888","role":"authenticated"}', true);
select lives_ok(
  $$update public.notifications set read_at = now() where dedupe_key like 'birthday_today:c7000000-0000-0000-0000-000000000006:%'$$,
  'a user can mark a notification read');
select lives_ok(
  $$update public.notifications set completed_at = now() where dedupe_key like 'birthday_today:c7000000-0000-0000-0000-000000000006:%'$$,
  'a user can mark a reminder completed');
select throws_ok($$update public.notifications set title = 'Changed'$$, '42501', null, 'a user cannot rewrite a notification');
select throws_ok($$delete from public.notifications$$, '42501', null,
                 'a user cannot delete notifications (that would bring the reminder back)');
select throws_ok($$update public.notifications set in_app = false$$, '42501', null, 'a user cannot hide rows from the app');

reset role;
set local role anon;
select throws_ok($$select public.refresh_my_notifications()$$, '42501', null, 'anonymous visitors cannot refresh');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$select public.refresh_my_notifications()$$, '42501', null, 'refresh needs a signed-in user');

select ok(exists (select 1 from pg_catalog.pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'),
          'notifications are published to Realtime for the live unread badge');

select * from finish();
rollback;
