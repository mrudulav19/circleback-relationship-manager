-- Relationship tracking tests (pgTAP): last-contact derivation, next check-in,
-- interaction edit/delete, validation and privileges. Run with: npx supabase test db
-- Covers spec test scenarios 1 (35 days since contact, 30-day interval = overdue)
-- and 5 (logging a call updates last contact and next check-in).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);

insert into auth.users (id, email, raw_user_meta_data) values
  ('44444444-4444-4444-4444-444444444444', 'dana@example.com', '{"display_name":"Dana"}'),
  ('55555555-5555-5555-5555-555555555555', 'eli@example.com', '{"display_name":"Eli"}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);

-- ── Scenario 1: last contacted 35 days ago, 30-day interval
insert into public.contacts (id, full_name, relationship_type, last_contacted_at, checkin_interval_days, phone)
values ('dddddddd-0000-0000-0000-000000000001', 'Noor Example', 'friend', current_date - 35, 30, '+919876543210');

select is((select next_checkin_on from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date - 5, 'next check-in = last contact + interval');
select ok((select next_checkin_on < current_date from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          'scenario 1: 35 days since contact with a 30-day interval is overdue');
select is((select last_contacted_manual from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date - 35, 'the date typed on the form is kept as the manual date');

-- ── Scenario 5: logging a phone call
reset role;
insert into public.notifications (user_id, contact_id, type, title, due_on, dedupe_key)
values ((select user_id from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'), 'dddddddd-0000-0000-0000-000000000001', 'checkin_overdue', 'Reach out to Noor', current_date - 5, 'checkin:d1');
set local role authenticated;

insert into public.interactions (id, contact_id, type, occurred_on, notes)
values ('eeeeeeee-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', 'call', current_date, '  caught up  ');

select is((select last_contacted_at from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date, 'scenario 5: logging a call moves last contact to the call date');
select is((select next_checkin_on from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date + 30, 'scenario 5: next check-in is recalculated from the call');
select isnt((select completed_at from public.notifications where dedupe_key = 'checkin:d1'), null,
            'logging a call completes the open overdue reminder');
select is((select notes from public.interactions where id = 'eeeeeeee-0000-0000-0000-000000000001'), 'caught up',
          'interaction notes are trimmed');

-- ── Editing an interaction
update public.interactions set occurred_on = current_date - 10 where id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select last_contacted_at from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date - 10, 'moving the only call earlier moves last contact back with it');
select is((select next_checkin_on from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date + 20, 'and the next check-in follows');

update public.interactions set occurred_on = current_date - 50 where id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select last_contacted_at from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date - 35, 'an interaction older than the typed date falls back to the typed date');

update public.interactions set type = 'video_call', notes = 'it was video', occurred_on = current_date - 2
 where id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select type::text from public.interactions where id = 'eeeeeeee-0000-0000-0000-000000000001'), 'video_call',
          'interaction type can be edited');
select ok((select updated_at >= created_at from public.interactions where id = 'eeeeeeee-0000-0000-0000-000000000001'),
          'updated_at is maintained');

-- Moving an interaction to another person recomputes both people.
insert into public.contacts (id, full_name, relationship_type, checkin_interval_days, phone)
values ('dddddddd-0000-0000-0000-000000000002', 'Omar Example', 'colleague', 60, '+919876543210');
select is((select next_checkin_on from public.contacts where id = 'dddddddd-0000-0000-0000-000000000002'),
          null, 'never contacted: no next check-in date (due now)');

update public.interactions set contact_id = 'dddddddd-0000-0000-0000-000000000002'
 where id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select last_contacted_at from public.contacts where id = 'dddddddd-0000-0000-0000-000000000002'),
          current_date - 2, 'the new person gets the interaction date');
select is((select last_contacted_at from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date - 35, 'the old person falls back to their typed date');

-- ── Deleting
delete from public.interactions where id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select last_contacted_at from public.contacts where id = 'dddddddd-0000-0000-0000-000000000002'),
          null, 'deleting the only interaction clears a date that came only from it');

-- ── Editing the contact form while history exists
insert into public.interactions (contact_id, type, occurred_on)
values ('dddddddd-0000-0000-0000-000000000001', 'meeting', current_date - 3);
update public.contacts set last_contacted_at = current_date - 60 where id = 'dddddddd-0000-0000-0000-000000000001';
select is((select last_contacted_at from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date - 3, 'a typed date older than the latest interaction does not hide it');
select is((select last_contacted_manual from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date - 60, 'the typed date is still recorded');
update public.contacts set checkin_interval_days = 14 where id = 'dddddddd-0000-0000-0000-000000000001';
select is((select next_checkin_on from public.contacts where id = 'dddddddd-0000-0000-0000-000000000001'),
          current_date + 11, 'changing the interval recalculates the next check-in');

-- ── Validation
select throws_ok(
  $$insert into public.interactions (contact_id, type, occurred_on)
    values ('dddddddd-0000-0000-0000-000000000001', 'call', current_date + 5)$$,
  '23514', null, 'future interactions are rejected');
select throws_ok(
  $$insert into public.interactions (contact_id, type, occurred_on)
    values ('dddddddd-0000-0000-0000-000000000001', 'call', '1850-01-01')$$,
  '23514', null, 'dates before 1900 are rejected');
select throws_ok(
  $$update public.contacts set next_checkin_on = current_date where id = 'dddddddd-0000-0000-0000-000000000001'$$,
  '428C9', null, 'next_checkin_on is generated and cannot be written');
select throws_ok(
  $$update public.contacts set last_contacted_manual = current_date where id = 'dddddddd-0000-0000-0000-000000000001'$$,
  '42501', null, 'last_contacted_manual cannot be written by clients');
select throws_ok(
  $$update public.interactions set user_id = '55555555-5555-5555-5555-555555555555'$$,
  '42501', null, 'interaction owner cannot be changed');
select throws_ok(
  $$update public.reminder_preferences set checkin_defaults = '{"family":0,"close_friend":14,"friend":30,"colleague":60,"acquaintance":90}'$$,
  '23514', null, 'a check-in default of 0 days is rejected');
select throws_ok(
  $$update public.reminder_preferences set checkin_defaults = '{"family":30}'$$,
  '23514', null, 'check-in defaults must cover every relationship type');
select lives_ok(
  $$update public.reminder_preferences set checkin_defaults = '{"family":21,"close_friend":10,"friend":30,"colleague":60,"acquaintance":120}'$$,
  'custom check-in defaults are accepted');

-- ── Another user
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
insert into public.contacts (id, full_name, phone) values ('dddddddd-0000-0000-0000-000000000009', 'Eli friend', '+919876543210');
update public.interactions set contact_id = 'dddddddd-0000-0000-0000-000000000009';
select is((select count(*)::int from public.interactions), 0, 'Eli sees none of Dana''s interactions');
select throws_ok(
  $$insert into public.interactions (contact_id, type, occurred_on)
    values ('dddddddd-0000-0000-0000-000000000001', 'call', current_date)$$,
  '23503', null, 'Eli cannot log an interaction for Dana''s contact');

reset role;
select is((select count(*)::int from public.interactions where contact_id = 'dddddddd-0000-0000-0000-000000000001'), 1,
          'Eli''s update did not move Dana''s interaction');

select * from finish();
rollback;
