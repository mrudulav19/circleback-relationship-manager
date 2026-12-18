-- Birthday calendar and reminder tests (pgTAP). Run with: npx supabase test db
-- Covers spec test scenarios 2 (best friend's birthday in 7 days), 3 (tomorrow:
-- gift preparation) and 4 (birthday today), annual recurrence, unknown birth
-- years, 29 February, timezones, schedule validation and privacy.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(46);

-- ── Date helpers
select is(public.birthday_on(2, 29, 2027), '2027-02-28'::date, '29 Feb is observed on 28 Feb in a non-leap year');
select is(public.birthday_on(2, 29, 2028), '2028-02-29'::date, '29 Feb is kept in a leap year');
select is(public.birthday_on(2, 29, 2100), '2100-02-28'::date, '2100 is not a leap year');
select is(public.birthday_on(2, 29, 2000), '2000-02-29'::date, '2000 is a leap year');
select is(public.next_birthday(3, 10, '2026-03-10'), '2026-03-10'::date, 'a birthday today is the next birthday');
select is(public.next_birthday(3, 10, '2026-03-11'), '2027-03-10'::date, 'birthdays recur every year');
select is(public.next_birthday(1, 2, '2026-12-30'), '2027-01-02'::date, 'next birthday crosses the year boundary');
select is(public.next_birthday(2, 29, '2026-12-17'), '2027-02-28'::date, '29 Feb: next is 28 Feb in a non-leap year');
select is(public.next_birthday(2, 29, '2027-03-01'), '2028-02-29'::date, '29 Feb: then 29 Feb in the leap year');
select is(public.local_date('Asia/Kolkata', '2026-03-10 23:30:00+00'), '2026-03-11'::date, 'local date in Kolkata is already tomorrow');
select is(public.local_date('America/Los_Angeles', '2026-03-10 23:30:00+00'), '2026-03-10'::date, 'local date in Los Angeles is still today');

-- ── Schedule validation
select ok(public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":14,"kind":"upcoming_birthday"},{"days_before":3,"kind":"gift_preparation"},{"days_before":0,"kind":"birthday_today"}],
    "family":[],"friend":[{"days_before":0,"kind":"birthday_today"}],"colleague":[],"acquaintance":[]}'::jsonb),
  'a custom schedule (incl. an empty one) is valid');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":3,"kind":"birthday_today"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  '"Birthday today" must be on the day');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":0,"kind":"upcoming_birthday"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  'the on-the-day reminder must be "Birthday today"');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":7,"kind":"upcoming_birthday"},{"days_before":7,"kind":"gift_preparation"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  'one reminder per day');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":61,"kind":"upcoming_birthday"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  'at most 60 days before');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":2.5,"kind":"upcoming_birthday"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  'whole days only');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":"7","kind":"upcoming_birthday"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  'days_before must be a number');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[],"family":[],"friend":[],"colleague":[]}'::jsonb),
  'every relationship type is required');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":7,"kind":"upcoming_birthday","x":1}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  'no unknown keys');
select ok(not public.valid_birthday_schedules(
  '{"close_friend":[{"days_before":1,"kind":"upcoming_birthday"},{"days_before":2,"kind":"upcoming_birthday"},{"days_before":3,"kind":"upcoming_birthday"},{"days_before":4,"kind":"upcoming_birthday"},{"days_before":5,"kind":"upcoming_birthday"},{"days_before":6,"kind":"upcoming_birthday"},{"days_before":0,"kind":"birthday_today"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'::jsonb),
  'at most 6 reminders per type');

-- ── Fixtures: two users in different timezones
insert into auth.users (id, email, raw_user_meta_data) values
  ('66666666-6666-6666-6666-666666666666', 'fay@example.com', '{"display_name":"Fay","timezone":"Asia/Kolkata"}'),
  ('77777777-7777-7777-7777-777777777777', 'gus@example.com', '{"display_name":"Gus","timezone":"America/Los_Angeles"}');

select ok(public.valid_birthday_schedules(birthday_schedules), 'new users get valid default schedules')
  from public.reminder_preferences where user_id = '66666666-6666-6666-6666-666666666666';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);

insert into public.contacts (id, full_name, relationship_type, birthday_month, birthday_day, birth_year, phone) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Best In Seven', 'close_friend', 3, 10, 1990, '+919876543210'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Best Tomorrow', 'close_friend', 3, 4, null, '+919876543210'),
  ('bbbbbbbb-0000-0000-0000-000000000003', 'Acq Today', 'acquaintance', 3, 3, null, '+919876543210'),
  ('bbbbbbbb-0000-0000-0000-000000000004', 'Acq In Seven', 'acquaintance', 3, 10, null, '+919876543210'),
  ('bbbbbbbb-0000-0000-0000-000000000005', 'Best In Five', 'close_friend', 3, 8, null, '+919876543210'),
  ('bbbbbbbb-0000-0000-0000-000000000006', 'Leap Family', 'family', 2, 29, 1996, '+919876543210'),
  ('bbbbbbbb-0000-0000-0000-000000000007', 'New Year Friend', 'friend', 1, 2, null, '+919876543210'),
  ('bbbbbbbb-0000-0000-0000-000000000008', 'No Birthday', 'friend', null, null, null, '+919876543210');

-- ── Scenarios, on a fixed date (3 March 2026)
select results_eq(
  $$select kind::text, days_before, birthday, dedupe_key from public.birthday_reminders_due('2026-03-03')
     where contact_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$,
  $$values ('upcoming_birthday', 7, '2026-03-10'::date, 'upcoming_birthday:bbbbbbbb-0000-0000-0000-000000000001:2026-03-10-d7')$$,
  'scenario 2: best friend 7 days away gets a preparation reminder with the app''s dedupe key');
select is((select turning from public.birthday_reminders_due('2026-03-03') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
          36, 'age is computed when the birth year is known');
select is((select kind::text from public.birthday_reminders_due('2026-03-03') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000002'),
          'gift_preparation', 'scenario 3: best friend tomorrow gets a gift preparation reminder');
select is((select turning from public.birthday_reminders_due('2026-03-03') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000002'),
          null, 'unknown birth year: no age, reminder still fires');
select is((select kind::text from public.birthday_reminders_due('2026-03-03') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000003'),
          'birthday_today', 'scenario 4: birthday today creates a birthday notification');
select is((select count(*)::int from public.birthday_reminders_due('2026-03-03') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000004'),
          0, 'acquaintances are not reminded 7 days ahead');
select results_eq(
  $$select kind::text, days_before, days_until from public.birthday_reminders_due('2026-03-03')
     where contact_id = 'bbbbbbbb-0000-0000-0000-000000000005'$$,
  $$values ('upcoming_birthday', 7, 5)$$,
  'a missed 7-day reminder is caught up on day 5, once (same dedupe key)');
select is((select count(*)::int from public.birthday_reminders_due('2026-03-03') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000008'),
          0, 'people without a birthday are skipped');
select is((select count(*)::int from public.birthday_reminders_due('2026-03-03')), 4,
          'exactly one reminder per due person');

-- ── 29 February and year boundaries
select results_eq(
  $$select kind::text, birthday, turning from public.birthday_reminders_due('2027-02-28') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000006'$$,
  $$values ('birthday_today', '2027-02-28'::date, 31)$$,
  '29 Feb birthday is celebrated on 28 Feb 2027');
select is((select kind::text from public.birthday_reminders_due('2027-02-21') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000006'),
          'upcoming_birthday', '29 Feb: the 7-day reminder counts back from 28 Feb in non-leap years');
select is((select kind::text from public.birthday_reminders_due('2028-02-29') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000006'),
          'birthday_today', '29 Feb birthday is celebrated on 29 Feb 2028');
select is((select count(*)::int from public.birthday_reminders_due('2028-02-28') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000006' and kind = 'birthday_today'),
          0, 'and not on 28 Feb in a leap year');
select results_eq(
  $$select kind::text, birthday from public.birthday_reminders_due('2027-01-01') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000007'$$,
  $$values ('upcoming_birthday', '2027-01-02'::date)$$,
  'reminders cross the new year');

-- ── Preferences
update public.reminder_preferences set notify_gifts = false;
select is((select count(*)::int from public.birthday_reminders_due('2026-03-03') where kind = 'gift_preparation'),
          0, 'gift reminders stop when gift notifications are off');
update public.reminder_preferences set notify_gifts = true, notify_birthdays = false;
select is((select string_agg(kind::text, ',') from public.birthday_reminders_due('2026-03-03')),
          'gift_preparation', 'birthday reminders stop when birthday notifications are off');
update public.reminder_preferences set notify_birthdays = true;

select throws_ok(
  $$update public.reminder_preferences set birthday_schedules =
    '{"close_friend":[{"days_before":3,"kind":"birthday_today"}],"family":[],"friend":[],"colleague":[],"acquaintance":[]}'$$,
  '23514', null, 'an invalid schedule cannot be saved');

update public.reminder_preferences set birthday_schedules =
  '{"close_friend":[{"days_before":14,"kind":"upcoming_birthday"},{"days_before":3,"kind":"gift_preparation"},{"days_before":0,"kind":"birthday_today"}],
    "family":[],"friend":[],"colleague":[],"acquaintance":[]}';
select is((select kind::text || '/' || days_before from public.birthday_reminders_due('2026-03-03') where contact_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
          'upcoming_birthday/14', 'a customised schedule is used (7 days away: the 14-day reminder, caught up)');

-- ── Calendar list (live: uses Fay's local date in Asia/Kolkata)
update public.reminder_preferences set birthday_schedules = default;
insert into public.contacts (id, full_name, relationship_type, birthday_month, birthday_day, phone) values
  ('bbbbbbbb-0000-0000-0000-000000000009', 'Soon Friend', 'close_friend',
   extract(month from public.local_date('Asia/Kolkata') + 3)::int, extract(day from public.local_date('Asia/Kolkata') + 3)::int, '+919876543210');
select results_eq(
  $$select days_until, reminder_kind::text, reminder_days_before, next_reminder_kind::text, next_reminder_on - next_birthday
      from public.upcoming_birthdays() where contact_id = 'bbbbbbbb-0000-0000-0000-000000000009'$$,
  $$values (3, 'upcoming_birthday', 7, 'gift_preparation', -1)$$,
  'calendar: days remaining, reminder due now and the next reminder');
select is((select due_on from public.birthday_reminders_due() limit 1), public.local_date('Asia/Kolkata'),
          'without a date, reminders are due on the user''s local today');
select ok((select bool_and(days_until between 0 and 30) from public.upcoming_birthdays(30)), 'the window limits the list');

-- ── Privacy
select set_config('request.jwt.claims', '{"sub":"77777777-7777-7777-7777-777777777777","role":"authenticated"}', true);
select is((select count(*)::int from public.upcoming_birthdays()), 0, 'another user sees none of these birthdays');
select is((select count(*)::int from public.birthday_reminders_due('2026-03-03')), 0, 'or reminders');

reset role;
set local role anon;
select throws_ok($$select * from public.upcoming_birthdays()$$, '42501', null, 'anonymous visitors cannot call upcoming_birthdays');
reset role;

select * from finish();
rollback;
