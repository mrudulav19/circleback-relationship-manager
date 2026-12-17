-- People Directory tests (pgTAP): normalisation trigger, field constraints and column privileges.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

insert into auth.users (id, email, raw_user_meta_data) values
  ('33333333-3333-3333-3333-333333333333', 'cara@example.com', '{"display_name":"Cara"}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);

-- ── Normalisation on insert
insert into public.contacts (id, full_name, email, phone, interests, notes)
values ('cccccccc-0000-0000-0000-000000000001', '  Maya    Lin ', ' Maya@Example.COM ', '   ',
        array[' Jazz ', 'jazz', '', 'Trail   running', 'Pottery'], '  remember the tea  ');

select is((select full_name from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), 'Maya Lin', 'name is trimmed and spaces collapsed');
select is((select email from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), 'maya@example.com', 'email is trimmed and lower-cased');
select is((select phone from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), null, 'blank phone becomes null');
select is((select interests from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'),
          array['Jazz', 'Trail running', 'Pottery'], 'interests are de-duplicated case-insensitively, first spelling and order kept');
select is((select notes from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), 'remember the tea', 'notes are trimmed');

-- ── Normalisation on update
update public.contacts set email = '', interests = array['Tea', 'TEA'] where id = 'cccccccc-0000-0000-0000-000000000001';
select is((select email from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), null, 'empty email becomes null on update');
select is((select interests from public.contacts where id = 'cccccccc-0000-0000-0000-000000000001'), array['Tea'], 'update de-duplicates interests');

-- ── Constraints
select throws_ok($$insert into public.contacts (full_name) values ('   ')$$, '23514', null, 'blank name is rejected');
select throws_ok($$insert into public.contacts (full_name, phone) values ('P', 'call me maybe')$$, '23514', null, 'phone with letters is rejected');
select lives_ok($$insert into public.contacts (full_name, phone) values ('P', '+44 (20) 7946-0958')$$, 'international phone format is accepted');
select throws_ok($$insert into public.contacts (full_name, interests) values ('I', array[repeat('x', 41)])$$, '23514', null, 'interest over 40 characters is rejected');
select throws_ok($$insert into public.contacts (full_name, interests)
                   select 'I', array_agg('tag' || g) from generate_series(1, 21) g$$, '23514', null, 'more than 20 interests is rejected');
select throws_ok($$insert into public.contacts (full_name, birthday_month, birthday_day) values ('B', 4, 31)$$, '23514', null, '31 April is rejected');
select lives_ok($$insert into public.contacts (full_name, birthday_month, birthday_day) values ('Leap', 2, 29)$$, '29 February is accepted');
select throws_ok($$insert into public.contacts (full_name, birth_year) values ('Y', 1990)$$, '23514', null, 'birth year needs a birthday');

-- ── Column privileges: ownership and audit columns are read-only
select throws_ok($$update public.contacts set user_id = '33333333-3333-3333-3333-333333333333' where id = 'cccccccc-0000-0000-0000-000000000001'$$,
                 '42501', null, 'user_id cannot be updated');
select throws_ok($$update public.contacts set created_at = now() - interval '1 year' where id = 'cccccccc-0000-0000-0000-000000000001'$$,
                 '42501', null, 'created_at cannot be updated');

reset role;
select * from finish();
rollback;
