-- Scheduled email tests (pgTAP): the hourly job, daily digests per local timezone and email hour,
-- claims that stop duplicate sends, delivery outcomes and retries, expiry, preferences
-- (spec scenario 6, email half) and privileges.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(60);

-- ── The schedule
select ok(exists (select 1 from pg_extension where extname = 'pg_cron'), 'pg_cron is installed');
select ok(exists (select 1 from pg_extension where extname = 'pg_net'), 'pg_net is installed');
select is((select schedule from cron.job where jobname = 'circleback-send-reminders'), '5 * * * *',
          'the reminder job runs hourly at minute 5');
select is((select command from cron.job where jobname = 'circleback-send-reminders'), 'select public.invoke_send_reminders()',
          'the job calls invoke_send_reminders()');
select ok(exists (select 1 from cron.job where jobname = 'circleback-cron-cleanup'), 'old job history is cleaned up daily');

-- ── Scheduler configuration (Vault)
delete from vault.secrets where name in ('circleback_project_url', 'circleback_cron_secret');
select is(public.invoke_send_reminders(), null::bigint, 'without configuration the job does nothing (and warns)');
select throws_ok($$select public.configure_reminder_scheduler('not a url', repeat('x', 40))$$, '22023', null,
                 'the project URL is validated');
select throws_ok($$select public.configure_reminder_scheduler('https://abc.supabase.co', 'short')$$, '22023', null,
                 'a short cron secret is refused');
select lives_ok($$select public.configure_reminder_scheduler('https://abc.supabase.co/', repeat('x', 40))$$,
                'configuration stores the URL and secret');
select lives_ok($$select public.configure_reminder_scheduler('https://abc.supabase.co', repeat('y', 40))$$,
                'configuring again replaces the values');
select is((select decrypted_secret from vault.decrypted_secrets where name = 'circleback_project_url'), 'https://abc.supabase.co',
          'the URL is kept in Vault without a trailing slash');
select is((select count(*)::int from vault.secrets where name in ('circleback_project_url', 'circleback_cron_secret')), 2,
          'one Vault secret each, not duplicates');
select isnt(public.invoke_send_reminders(), null::bigint, 'once configured the job queues an HTTP request (pg_net)');
select ok((select headers ->> 'x-cron-secret' = repeat('y', 40) and url = 'https://abc.supabase.co/functions/v1/send-reminders'
             from net.http_request_queue order by id desc limit 1),
          'the request goes to the send-reminders function with the cron secret');

-- ── Fixtures: four users. "Now" is 15 June 2026 07:30 UTC.
insert into auth.users (id, email, raw_user_meta_data) values
  ('e1000000-0000-0000-0000-000000000001', 'ema@example.com', '{"display_name":"Ema","timezone":"UTC"}'),
  ('e1000000-0000-0000-0000-000000000002', 'kai@example.com', '{"display_name":"Kai","timezone":"Asia/Kolkata"}'),
  ('e1000000-0000-0000-0000-000000000003', 'off@example.com', '{"display_name":"Off","timezone":"UTC"}'),
  ('e1000000-0000-0000-0000-000000000004', 'rae@example.com', '{"display_name":"Rae","timezone":"UTC"}');
update public.reminder_preferences set email_enabled = false where user_id = 'e1000000-0000-0000-0000-000000000003';
update public.reminder_preferences set notify_gifts = false where user_id = 'e1000000-0000-0000-0000-000000000004';

insert into public.notifications (id, user_id, type, title, due_on, dedupe_key, email_status, completed_at) values
  -- Ema (UTC, email at 8)
  ('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'checkin_overdue', 'Time to reach out to Ava', '2026-06-15', 'k1', 'pending', null),
  ('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', 'birthday_today', 'It''s Fay''s birthday today', '2026-06-15', 'k2', 'pending', null),
  ('a1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', 'checkin_overdue', 'Done already', '2026-06-15', 'k3', 'pending', now()),
  ('a1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001', 'checkin_overdue', 'Too old', '2026-06-12', 'k4', 'pending', null),
  ('a1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001', 'checkin_overdue', 'Two days old is fine', '2026-06-13', 'k5', 'pending', null),
  ('a1000000-0000-0000-0000-000000000006', 'e1000000-0000-0000-0000-000000000001', 'checkin_overdue', 'Email was off', '2026-06-15', 'k6', 'skipped', null),
  -- Kai (Asia/Kolkata: 13:00 local)
  ('a1000000-0000-0000-0000-000000000011', 'e1000000-0000-0000-0000-000000000002', 'upcoming_birthday', 'Dee''s birthday is in 7 days', '2026-06-15', 'k11', 'pending', null),
  -- Off (email turned off after this was queued)
  ('a1000000-0000-0000-0000-000000000021', 'e1000000-0000-0000-0000-000000000003', 'checkin_overdue', 'Queued before turning off', '2026-06-15', 'k21', 'pending', null),
  -- Rae (gift reminders turned off after this was queued)
  ('a1000000-0000-0000-0000-000000000031', 'e1000000-0000-0000-0000-000000000004', 'gift_preparation', 'Get Eli''s gift ready', '2026-06-15', 'k31', 'pending', null),
  ('a1000000-0000-0000-0000-000000000032', 'e1000000-0000-0000-0000-000000000004', 'checkin_overdue', 'Time to reach out to Bo', '2026-06-15', 'k32', 'pending', null);

-- ── Expiry
select is(public.expire_pending_emails('2026-06-15 07:30+00'), 4, 'four pending emails must not be sent any more');
select is((select email_status::text || ' | ' || email_error from public.notifications where id = 'a1000000-0000-0000-0000-000000000003'),
          'skipped | Marked done before the email was sent.', 'a reminder marked done is not emailed');
select is((select email_status::text || ' | ' || email_error from public.notifications where id = 'a1000000-0000-0000-0000-000000000004'),
          'skipped | Too old to email.', 'a reminder older than two days is not emailed');
select is((select email_status::text from public.notifications where id = 'a1000000-0000-0000-0000-000000000005'),
          'pending', 'a two-day-old reminder can still go out');
select is((select email_status::text || ' | ' || email_error from public.notifications where id = 'a1000000-0000-0000-0000-000000000021'),
          'skipped | Email reminders were turned off before it was sent.',
          'scenario 6: turning email off stops emails already queued');
select is((select email_status::text || ' | ' || email_error from public.notifications where id = 'a1000000-0000-0000-0000-000000000031'),
          'skipped | This reminder type was turned off before it was sent.', 'turning a reminder type off stops its queued emails');
select is(public.expire_pending_emails('2026-06-15 07:30+00'), 0, 'expiry is idempotent');

-- ── Digests follow each user's local email hour
select is((select array_agg(email order by email) from public.email_digests('2026-06-15 07:30+00', 25, false)),
          array['kai@example.com']::text[],
          'at 07:30 UTC only Kai is due (13:00 in Kolkata); Ema and Rae (UTC, default 8:00) are not');
update public.reminder_preferences set email_hour = 9 where user_id = 'e1000000-0000-0000-0000-000000000004';
select is((select array_agg(email order by email) from public.email_digests('2026-06-15 08:05+00', 25, false)),
          array['ema@example.com', 'kai@example.com']::text[], 'at 08:05 UTC Ema is due too, Rae (email hour 9) is not');
select is((select attempt from public.email_digests('2026-06-15 08:05+00', 25, false) where email = 'ema@example.com'), 1,
          'a preview reports the attempt it would be');
select is((select (select array_agg(x ->> 'title') from jsonb_array_elements(items) x)
             from public.email_digests('2026-06-15 08:05+00', 25, false) where email = 'ema@example.com'),
          array['It''s Fay''s birthday today', 'Time to reach out to Ava', 'Two days old is fine']::text[],
          'one digest carries all pending reminders: today first, birthdays before check-ins');
select is((select local_date from public.email_digests('2026-06-16 02:45+00', 25, false) where email = 'kai@example.com'),
          date '2026-06-16', 'the digest date is the user''s local date (02:45 UTC on 16 June is 08:15 in Kolkata)');
select is((select count(*)::int from public.notifications where email_attempts > 0 or email_claimed_at is not null), 0,
          'previews claim nothing');
select is((select count(*)::int from public.email_digests('2026-06-15 08:05+00', 1, false)), 1, 'p_max_users limits a batch');

-- ── Claims prevent duplicate sends
select is((select count(*)::int from public.email_digests('2026-06-15 08:05+00', 25, true)), 2, 'a send run claims both digests');
select ok((select bool_and(email_attempts = 1 and email_claimed_at = '2026-06-15 08:05+00')
             from public.notifications where id in ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000011')),
          'claimed rows count an attempt');
select is((select count(*)::int from public.email_digests('2026-06-15 08:06+00', 25, true)), 0,
          'an overlapping run finds nothing to send');
select is((select count(*)::int from public.email_digests('2026-06-15 08:06+00', 25, false)), 0,
          'claimed rows are not previewed either');

-- ── Outcomes
select throws_ok($$select public.record_email_result('e1000000-0000-0000-0000-000000000001', '{}', 'maybe')$$, '22023', null,
                 'unknown outcomes are refused');
select is(public.record_email_result('e1000000-0000-0000-0000-000000000002',
            array['a1000000-0000-0000-0000-000000000001']::uuid[], 'sent', '2026-06-15', 'x'), 0,
          'a run can only record rows of the user it names');
select is(public.record_email_result('e1000000-0000-0000-0000-000000000001',
            array['a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000005']::uuid[],
            'sent', '2026-06-15', 'email_abc'), 3, 'a sent digest updates its three reminders');
select ok((select bool_and(email_status = 'sent' and email_message_id = 'email_abc' and email_sent_at is not null
                           and email_claimed_at is null and email_error is null)
             from public.notifications where id in ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000005')),
          'sent: status, time and Resend id are stored');
select is((select email_last_sent_on from public.reminder_preferences where user_id = 'e1000000-0000-0000-0000-000000000001'),
          date '2026-06-15', 'the user''s digest for that day is marked sent');
select is(public.record_email_result('e1000000-0000-0000-0000-000000000001',
            array['a1000000-0000-0000-0000-000000000001']::uuid[], 'failed', '2026-06-15', null, 'late'), 0,
          'a sent reminder cannot be changed afterwards');

insert into public.notifications (id, user_id, type, title, due_on, dedupe_key, email_status) values
  ('a1000000-0000-0000-0000-000000000007', 'e1000000-0000-0000-0000-000000000001', 'checkin_overdue', 'Later the same day', '2026-06-15', 'k7', 'pending');
select is((select count(*)::int from public.email_digests('2026-06-15 15:05+00', 25, false) where email = 'ema@example.com'), 0,
          'one email a day: a reminder created later waits for tomorrow');
select is((select (select array_agg(x ->> 'title') from jsonb_array_elements(items) x)
             from public.email_digests('2026-06-16 08:05+00', 25, false) where email = 'ema@example.com'),
          array['Later the same day']::text[], 'it goes out in the next day''s digest');

-- Rae: a permanent error fails at once; a recipient outside the allow-list is skipped.
update public.reminder_preferences set email_hour = 8 where user_id = 'e1000000-0000-0000-0000-000000000004';
select is((select count(*)::int from public.email_digests('2026-06-15 08:05+00', 25, true) where email = 'rae@example.com'), 1, 'Rae''s digest is claimed');
select is(public.record_email_result('e1000000-0000-0000-0000-000000000004', array['a1000000-0000-0000-0000-000000000032']::uuid[], 'rejected', '2026-06-15', null, 'Resend 403 validation_error'),
          1, 'a permanent error is recorded');
select is((select email_status::text || ' | ' || email_attempts from public.notifications where id = 'a1000000-0000-0000-0000-000000000032'),
          'failed | 1', 'a permanent error marks the email failed after one attempt');

-- Kai: temporary failures retry on later runs, then give up. (Email hour 0 so the real clock used
-- for retry claims is always past it. These claims use the real clock, so they come last.)
update public.reminder_preferences set email_hour = 0 where user_id = 'e1000000-0000-0000-0000-000000000002';
select is(public.record_email_result('e1000000-0000-0000-0000-000000000002',
            array['a1000000-0000-0000-0000-000000000011']::uuid[], 'failed', '2026-06-15', null, 'Resend 500: boom'), 1,
          'a temporary failure is recorded');
select is((select email_status::text || ' | ' || email_error || ' | ' || email_attempts from public.notifications where id = 'a1000000-0000-0000-0000-000000000011'),
          'pending | Resend 500: boom | 1', 'it stays pending with the error and one attempt');
select is((select count(*)::int from public.email_digests(now() + interval '5 minutes', 25, true) where email = 'kai@example.com'), 0,
          'the same run does not retry straight away');
select is((select attempt from public.email_digests(now() + interval '20 minutes', 25, true) where email = 'kai@example.com'), 2,
          'a later run retries it (attempt 2)');
select lives_ok($$select public.record_email_result('e1000000-0000-0000-0000-000000000002',
                    array['a1000000-0000-0000-0000-000000000011']::uuid[], 'failed', '2026-06-15', null, 'Resend 500: boom')$$,
                'second failure');
select is((select attempt from public.email_digests(now() + interval '40 minutes', 25, true) where email = 'kai@example.com'), 3,
          'third and last attempt');
select lives_ok($$select public.record_email_result('e1000000-0000-0000-0000-000000000002',
                    array['a1000000-0000-0000-0000-000000000011']::uuid[], 'failed', '2026-06-15', null, 'Resend 500: boom')$$,
                'third failure');
select is((select email_status::text || ' | ' || email_attempts || ' | ' || (email_claimed_at is null) from public.notifications where id = 'a1000000-0000-0000-0000-000000000011'),
          'failed | 3 | true', 'after three attempts the email is marked failed');
select is((select count(*)::int from public.email_digests(now() + interval '2 hours', 25, false) where email = 'kai@example.com'), 0,
          'a failed email is not tried again');

-- ── Scenario 6 end to end: email off → in-app reminders continue, nothing is queued for email
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
insert into public.contacts (full_name, relationship_type, last_contacted_at, checkin_interval_days, phone)
values ('Olivia Overdue', 'friend', current_date - 35, 30, '+919876543210');
select is(public.refresh_my_notifications(), 1, 'scenario 6: the overdue reminder is still created');
select is((select in_app::text || ' | ' || email_status::text from public.notifications where title = 'Time to reach out to Olivia'),
          'true | skipped', 'scenario 6: it shows in the app and is never emailed');

-- ── Privileges
select ok(not has_function_privilege('authenticated', 'public.email_digests(timestamptz, integer, boolean, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.record_email_result(uuid, uuid[], text, date, text, text, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.expire_pending_emails(timestamptz, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.configure_reminder_scheduler(text, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.invoke_send_reminders(jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.email_digests(timestamptz, integer, boolean, integer)', 'execute'),
          'users cannot read the email queue, record deliveries or touch the scheduler');
select ok(has_function_privilege('service_role', 'public.email_digests(timestamptz, integer, boolean, integer)', 'execute')
          and has_function_privilege('service_role', 'public.record_email_result(uuid, uuid[], text, date, text, text, integer)', 'execute')
          and not has_function_privilege('service_role', 'public.configure_reminder_scheduler(text, text)', 'execute'),
          'the Edge Function (service role) can run the queue but not change the scheduler');
select lives_ok($$update public.reminder_preferences set email_hour = 18$$, 'users choose their email hour');
select throws_ok($$update public.reminder_preferences set email_last_sent_on = null$$, '42501', null,
                 'users cannot reset their daily email marker');
select throws_ok($$update public.notifications set email_status = 'sent'$$, '42501', null,
                 'users cannot mark an email as sent');
reset role;
select throws_ok($$update public.reminder_preferences set email_hour = 24 where user_id = 'e1000000-0000-0000-0000-000000000001'$$, '23514', null,
                 'the email hour is 0–23');

select * from finish();
rollback;
