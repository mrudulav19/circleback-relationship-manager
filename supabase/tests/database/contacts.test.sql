-- People Directory tests (pgTAP): normalisation trigger, field constraints and column privileges.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

insert into auth.users (id, email, raw_user_meta_data) values
  ('33333333-3333-3333-3333-333333333333', 'cara@example.com', '{"display_name":"Cara"}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);

-- ── Normalisation on insert
insert into public.contacts (id, full_name, email, phone, interests, notes)
values ('cccccccc-0000-0000-0000-000000000001', '  Maya    Lin ', ' Maya@Example.COM ', ' +91 (98765) 43-210 ',
        array[' Jazz ', 'jazz', '', 'Trail   running', 'Pottery'], '  remember the tea  ');

select is((select full_name from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), 'Maya Lin', 'name is trimmed and spaces collapsed');
select is((select email from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), 'maya@example.com', 'email is trimmed and lower-cased');
select is((select phone from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), '+919876543210', 'phone is stored in E.164');
select is((select interests from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'),
          array['Jazz', 'Trail running', 'Pottery'], 'interests are de-duplicated case-insensitively, first spelling and order kept');
select is((select notes from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), 'remember the tea', 'notes are trimmed');

-- ── Normalisation on update
update public.contacts set email = '', interests = array['Tea', 'TEA'] where id = 'cccccccc-0000-0000-0000-000000000001';
select is((select email from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), null, 'empty email becomes null on update');
select is((select interests from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), array['Tea'], 'update de-duplicates interests');

-- ── Constraints
select throws_ok($$insert into public.contacts (full_name, phone) values ('   ', '+919876543210')$$, '23514', null, 'blank name is rejected');
select throws_ok($$insert into public.contacts (full_name, phone) values ('P', 'call me maybe')$$, '23514', null, 'phone with letters is rejected');
select lives_ok($$insert into public.contacts (full_name, phone) values ('P', '0044 (20) 7946-0958')$$, 'international phone format is accepted');
select is((select phone from public.contacts where full_name = 'P'), '+442079460958', '00 prefix becomes + in E.164');
select throws_ok($$insert into public.contacts (full_name, interests, phone) values ('I', array[repeat('x', 41)], '+919876543210')$$, '23514', null, 'interest over 40 characters is rejected');
select throws_ok($$insert into public.contacts (full_name, phone, interests)
                   select 'I', '+919876543210', array_agg('tag' || g) from generate_series(1, 21) g$$, '23514', null, 'more than 20 interests is rejected');
select throws_ok($$insert into public.contacts (full_name, birthday_month, birthday_day, phone) values ('B', 4, 31, '+919876543210')$$, '23514', null, '31 April is rejected');
select lives_ok($$insert into public.contacts (full_name, birthday_month, birthday_day, phone) values ('Leap', 2, 29, '+919876543210')$$, '29 February is accepted');
select throws_ok($$insert into public.contacts (full_name, birth_year, phone) values ('Y', 1990, '+919876543210')$$, '23514', null, 'birth year needs a birthday');

-- ── Phone numbers are required (E.164)
select throws_ok($$insert into public.contacts (full_name) values ('No phone')$$, '23514', null, 'a new contact needs a phone number');
select throws_ok($$insert into public.contacts (full_name, phone) values ('Blank', '   ')$$, '23514', null, 'a blank phone number is rejected');
select throws_ok($$insert into public.contacts (full_name, phone) values ('Local', '98765 43210')$$, '23514', null, 'a number without its country code is rejected');
select throws_ok($$insert into public.contacts (full_name, phone) values ('Short', '+12345')$$, '23514', null, 'too few digits is rejected');
select throws_ok($$insert into public.contacts (full_name, phone) values ('Long', '+1234567890123456')$$, '23514', null, 'more than 15 digits is rejected');
select throws_ok($$update public.contacts set phone = null where id = 'cccccccc-0000-0000-0000-000000000001'$$, '23514', null, 'a saved number cannot be removed');
select throws_ok($$update public.contacts set phone = 'call me' where id = 'cccccccc-0000-0000-0000-000000000001'$$, '23514', null, 'an edit is validated like a new number');

-- Contacts saved before phone numbers were required keep working until the number is edited.
reset role;
alter table public.contacts disable trigger contacts_phone_rules;
insert into public.contacts (id, user_id, full_name, phone) values
  ('cccccccc-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333333', 'Old No Phone', null),
  ('cccccccc-0000-0000-0000-000000000003', '33333333-3333-3333-3333-333333333333', 'Old Format', '+1 555 0100');
alter table public.contacts enable trigger contacts_phone_rules;
set local role authenticated;
select lives_ok($$update public.contacts set notes = 'still here', checkin_interval_days = 20 where id in ('cccccccc-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003')$$,
                'older contacts without a valid number can still be edited');
select lives_ok($$insert into public.interactions (contact_id, type, occurred_on) values ('cccccccc-0000-0000-0000-000000000002', 'call', current_date)$$,
                'and interactions can still be logged for them');
select is((select phone from public.contacts where id = 'cccccccc-0000-0000-0000-000000000003'), '+1 555 0100', 'an older number is left as it was');

-- ── Column privileges: ownership and audit columns are read-only
select throws_ok($$update public.contacts set user_id = '33333333-3333-3333-3333-333333333333' where id = 'cccccccc-0000-0000-0000-000000000001'$$,
                 '42501', null, 'user_id cannot be updated');
select throws_ok($$update public.contacts set created_at = now() - interval '1 year' where id = 'cccccccc-0000-0000-0000-000000000001'$$,
                 '42501', null, 'created_at cannot be updated');

reset role;
select * from finish();
rollback;
