-- Gift planner tests (pgTAP): normalisation, status dates, constraints, privileges,
-- completing gift reminders, gift_preparation() and privacy. Run with: npx supabase test db
-- Covers spec test scenario 3 (a best friend's birthday is tomorrow: gift preparation).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(41);

insert into auth.users (id, email, raw_user_meta_data) values
  ('66666666-6666-6666-6666-666666666666', 'gia@example.com', '{"display_name":"Gia","timezone":"UTC"}'),
  ('77777777-7777-7777-7777-777777777777', 'hal@example.com', '{"display_name":"Hal","timezone":"UTC"}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);

insert into public.contacts (id, full_name, relationship_type, birthday_month, birthday_day) values
  ('f0000000-0000-0000-0000-000000000001', 'Best Friend', 'close_friend', 3, 11),
  ('f0000000-0000-0000-0000-000000000002', 'Quiet Colleague', 'colleague', 3, 12),
  ('f0000000-0000-0000-0000-000000000003', 'Gifted Colleague', 'colleague', 3, 13),
  ('f0000000-0000-0000-0000-000000000004', 'Christmas Friend', 'close_friend', 3, 20),
  ('f0000000-0000-0000-0000-000000000005', 'Last Year Family', 'family', 3, 25),
  ('f0000000-0000-0000-0000-000000000006', 'Far Friend', 'close_friend', 4, 30),
  ('f0000000-0000-0000-0000-000000000007', 'No Birthday', 'close_friend', null, null);

-- ── Normalisation and status dates
insert into public.gift_ideas (contact_id, name, notes, description)
values ('f0000000-0000-0000-0000-000000000001', '  Glaze    sampler  ', '  studio shop  ', ' set of six ');

select is((select name from public.gift_ideas where contact_id = 'f0000000-0000-0000-0000-000000000001'), 'Glaze sampler',
          'gift name is trimmed and spaces collapsed');
select is((select notes || '|' || description from public.gift_ideas where name = 'Glaze sampler'), 'studio shop|set of six',
          'notes and description are trimmed');
select is((select status::text from public.gift_ideas where name = 'Glaze sampler'), 'idea', 'new gifts default to idea');
select ok((select purchased_on is null and given_on is null from public.gift_ideas where name = 'Glaze sampler'),
          'ideas have no purchase or gift date');
select ok((select created_at is not null from public.gift_ideas where name = 'Glaze sampler'), 'date added is recorded');

update public.gift_ideas set status = 'planned' where name = 'Glaze sampler';
select ok((select purchased_on is null and given_on is null from public.gift_ideas where name = 'Glaze sampler'),
          'planned gifts have no dates');

update public.gift_ideas set status = 'purchased' where name = 'Glaze sampler';
select is((select purchased_on from public.gift_ideas where name = 'Glaze sampler'), public.local_date('UTC'),
          'marking purchased sets purchased_on to the owner''s today');
select is((select given_on from public.gift_ideas where name = 'Glaze sampler'), null, 'a purchased gift has no given date');

update public.gift_ideas set status = 'given' where name = 'Glaze sampler';
select is((select given_on from public.gift_ideas where name = 'Glaze sampler'), public.local_date('UTC'),
          'marking given sets given_on to today');
select is((select purchased_on from public.gift_ideas where name = 'Glaze sampler'), public.local_date('UTC'),
          'the purchase date is kept');

update public.gift_ideas set status = 'purchased' where name = 'Glaze sampler';
select is((select given_on from public.gift_ideas where name = 'Glaze sampler'), null, 'moving back to purchased clears given_on');

update public.gift_ideas set status = 'idea' where name = 'Glaze sampler';
select ok((select purchased_on is null and given_on is null from public.gift_ideas where name = 'Glaze sampler'),
          'moving back to idea clears both dates');

insert into public.gift_ideas (contact_id, name, status, given_on)
values ('f0000000-0000-0000-0000-000000000005', 'Old scarf', 'given', date '2025-03-20');
select is((select purchased_on from public.gift_ideas where name = 'Old scarf'), date '2025-03-20',
          'a gift recorded as given without a purchase date was bought that day');

insert into public.gift_ideas (contact_id, name, status, purchased_on, given_on)
values ('f0000000-0000-0000-0000-000000000005', 'Clamped', 'given', date '2025-03-21', date '2025-03-19');
select is((select purchased_on from public.gift_ideas where name = 'Clamped'), date '2025-03-19',
          'purchase date is never later than the gift date');

-- ── Constraints
select throws_ok(
  $$insert into public.gift_ideas (contact_id, name) values ('f0000000-0000-0000-0000-000000000001', '   ')$$,
  '23514', null, 'a blank name is rejected');
select throws_ok(
  $$insert into public.gift_ideas (contact_id, name, estimated_price) values ('f0000000-0000-0000-0000-000000000001', 'x', -1)$$,
  '23514', null, 'a negative price is rejected');
select throws_ok(
  $$insert into public.gift_ideas (contact_id, name, estimated_price) values ('f0000000-0000-0000-0000-000000000001', 'x', 1000001)$$,
  '23514', null, 'prices above 1,000,000 are rejected');
select throws_ok(
  $$insert into public.gift_ideas (contact_id, name, status, purchased_on)
    values ('f0000000-0000-0000-0000-000000000001', 'x', 'purchased', current_date + 5)$$,
  '23514', null, 'a future purchase date is rejected');
select throws_ok(
  $$insert into public.gift_ideas (contact_id, name, occasion_date) values ('f0000000-0000-0000-0000-000000000001', 'x', '1800-01-01')$$,
  '23514', null, 'occasion dates before 1900 are rejected');
select lives_ok(
  $$insert into public.gift_ideas (contact_id, name, estimated_price, occasion_date)
    values ('f0000000-0000-0000-0000-000000000004', 'Christmas scarf', 0, date '2026-12-25')$$,
  'a free gift for a future occasion is fine');

-- ── Privileges: owners, ids and timestamps are not client-writable
select throws_ok($$update public.gift_ideas set created_at = now() - interval '1 year'$$, '42501', null,
                 'date added cannot be changed by the client');
select throws_ok(
  $$insert into public.gift_ideas (id, contact_id, name) values (gen_random_uuid(), 'f0000000-0000-0000-0000-000000000001', 'x')$$,
  '42501', null, 'clients cannot choose gift ids');
select throws_ok($$update public.gift_ideas set user_id = '77777777-7777-7777-7777-777777777777'$$, '42501', null,
                 'gifts cannot be handed to another user');

-- ── Completing gift preparation reminders
-- Notifications are written by the database only (Phase 7): user_id defaults to auth.uid().
reset role;
insert into public.notifications (contact_id, type, title, due_on, dedupe_key) values
  ('f0000000-0000-0000-0000-000000000001', 'gift_preparation', 'Get the gift ready', date '2026-03-10',
   'gift_preparation:f0000000-0000-0000-0000-000000000001:2026-03-11-d1'),
  ('f0000000-0000-0000-0000-000000000001', 'checkin_overdue', 'Reach out', date '2026-03-10', 'checkin:f1');
set local role authenticated;

update public.gift_ideas set occasion_date = date '2026-12-25', status = 'purchased' where name = 'Glaze sampler';
select is((select completed_at from public.notifications where dedupe_key like 'gift_preparation:%'), null,
          'a gift bought for another occasion does not complete the birthday reminder');

update public.gift_ideas set occasion_date = null where name = 'Glaze sampler';
select isnt((select completed_at from public.notifications where dedupe_key like 'gift_preparation:%'), null,
            'scenario 3: a purchased gift completes the open gift preparation reminder');
select isnt((select read_at from public.notifications where dedupe_key like 'gift_preparation:%'), null,
            'and marks it read');
select is((select completed_at from public.notifications where dedupe_key = 'checkin:f1'), null,
          'other reminder types are left alone');
update public.gift_ideas set status = 'idea' where name = 'Glaze sampler';

-- ── gift_preparation(): readiness for each upcoming birthday (as of 2026-03-10)
insert into public.gift_ideas (contact_id, name, status, purchased_on) values
  ('f0000000-0000-0000-0000-000000000003', 'Desk plant', 'purchased', date '2026-03-01');

select is((select state from public.gift_preparation(30, '2026-03-10') where full_name = 'Best Friend'), 'ideas',
          'best friend with an open idea: state ideas');
select is((select gift_reminder_on from public.gift_preparation(30, '2026-03-10') where full_name = 'Best Friend'), date '2026-03-10',
          'scenario 3: the gift reminder for a best friend is the day before the birthday');
select is((select idea_names from public.gift_preparation(30, '2026-03-10') where full_name = 'Best Friend'), array['Glaze sampler'],
          'open ideas are named');
select is((select count(*)::int from public.gift_preparation(30, '2026-03-10') where full_name = 'Quiet Colleague'), 0,
          'a colleague with no gift rule and no gifts is not listed');
select is((select state || ':' || ready_names[1] from public.gift_preparation(30, '2026-03-10') where full_name = 'Gifted Colleague'),
          'ready:Desk plant', 'a purchased gift makes a birthday ready, even without a gift rule');
select is((select state from public.gift_preparation(30, '2026-03-10') where full_name = 'Christmas Friend'), 'none',
          'a gift for another occasion does not count for the birthday');
select is((select state from public.gift_preparation(30, '2026-03-10') where full_name = 'Last Year Family'), 'none',
          'gifts given before the previous birthday are history, not this year''s gift');
select is((select count(*)::int from public.gift_preparation(30, '2026-03-10') where full_name in ('Far Friend', 'No Birthday')), 0,
          'birthdays outside the window, and people without one, are not listed');
select is((select count(*)::int from public.gift_preparation(60, '2026-03-10') where full_name = 'Far Friend'), 1,
          'a wider window includes them');
select is((select array_agg(days_until order by days_until) from public.gift_preparation(30, '2026-03-10')), array[1, 3, 10, 15],
          'listed soonest first with days remaining');

-- ── Privacy
select set_config('request.jwt.claims', '{"sub":"77777777-7777-7777-7777-777777777777","role":"authenticated"}', true);
select is((select count(*)::int from public.gift_ideas), 0, 'Hal sees none of Gia''s gifts');
select is((select count(*)::int from public.gift_preparation(365, '2026-03-10')), 0, 'Hal''s gift preparation shows none of Gia''s people');
select throws_ok(
  $$insert into public.gift_ideas (user_id, contact_id, name)
    values ('77777777-7777-7777-7777-777777777777', 'f0000000-0000-0000-0000-000000000001', 'sneaky')$$,
  '23503', null, 'Hal cannot save a gift for Gia''s contact');

reset role;
set local role anon;
select throws_ok($$select * from public.gift_preparation()$$, '42501', null, 'anonymous visitors cannot call gift_preparation');

select * from finish();
rollback;
