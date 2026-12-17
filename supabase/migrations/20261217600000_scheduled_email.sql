-- CircleBack – Phase 8: scheduled reminders and email delivery.
--
-- Every hour pg_cron asks pg_net to call the `send-reminders` Edge Function. The function:
--   1. generate_notifications()      creates due reminders for every user (Phase 7), so reminders
--                                    appear even when nobody has the app open;
--   2. expire_pending_emails()       stops emails that should no longer go out;
--   3. email_digests(claim => true)  claims one daily digest per user whose local email hour has come;
--   4. sends each digest through Resend and reports back with record_email_result().
-- Nothing is emailed until the function's EMAIL_SENDING_ENABLED secret is "true" (see docs/email-reminders.md).
-- All functions below are server-only: the service role (Edge Function) or postgres (pg_cron).

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ───────────────────────────────────────────────────────────── Columns

-- Local hour (in the user's timezone) from which the daily email may go out.
alter table public.reminder_preferences
  add column if not exists email_hour smallint not null default 8,
  add column if not exists email_last_sent_on date;

alter table public.reminder_preferences
  drop constraint if exists reminder_preferences_email_hour_check,
  add constraint reminder_preferences_email_hour_check check (email_hour between 0 and 23);

comment on column public.reminder_preferences.email_hour is
  'Local hour (0–23, user timezone) from which the daily reminder email may be sent.';
comment on column public.reminder_preferences.email_last_sent_on is
  'Local date of the last digest sent. Server-only; limits email to one digest a day.';

-- Users choose their email hour; email_last_sent_on stays server-only (no update grant).
grant update (email_hour) on public.reminder_preferences to authenticated;

alter table public.notifications
  add column if not exists email_attempts smallint not null default 0,
  add column if not exists email_claimed_at timestamptz,
  add column if not exists email_message_id text;

comment on column public.notifications.email_attempts is 'Send attempts so far (server-only). Gives up after 3.';
comment on column public.notifications.email_claimed_at is
  'Set while a scheduler run is sending this reminder (server-only). A claim older than 15 minutes is treated as abandoned.';
comment on column public.notifications.email_message_id is 'Resend email id of the digest that carried this reminder (server-only).';

-- ───────────────────────────────────────────────────────────── Housekeeping

-- Marks pending emails that must not be sent any more as skipped, with the reason:
--   email turned off, reminder type turned off, reminder already done, no address, or too old.
-- Returns how many were skipped. Rows claimed by a running send are left alone.
create or replace function public.expire_pending_emails(
  p_now timestamptz default now(),
  p_max_age_days integer default 2
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications n
     set email_status = 'skipped',
         email_claimed_at = null,
         email_error = r.reason
    from (
      select n2.id,
             case
               when not rp.email_enabled then 'Email reminders were turned off before it was sent.'
               when (n2.type = 'checkin_overdue' and not rp.notify_checkins)
                 or (n2.type in ('upcoming_birthday', 'birthday_today') and not rp.notify_birthdays)
                 or (n2.type = 'gift_preparation' and not rp.notify_gifts)
                 then 'This reminder type was turned off before it was sent.'
               when n2.completed_at is not null then 'Marked done before the email was sent.'
               when coalesce(btrim(p.email), '') = '' then 'No email address on the account.'
               when n2.due_on < (p_now at time zone p.timezone)::date - p_max_age_days
                 then 'Too old to email.'
             end as reason
        from public.notifications n2
        join public.reminder_preferences rp on rp.user_id = n2.user_id
        join public.profiles p on p.id = n2.user_id
       where n2.email_status = 'pending'
         and (n2.email_claimed_at is null or n2.email_claimed_at < p_now - interval '15 minutes')
    ) r
   where n.id = r.id
     and r.reason is not null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ───────────────────────────────────────────────────────────── Daily digests

-- One row per user whose daily email is due now, with the reminders it should carry.
-- A user is due when: email is on, their local hour has reached email_hour, no digest was sent
-- yet on their local today, and they have pending reminders not claimed by another run.
-- p_claim = false: preview only (dry run). p_claim = true: lock and claim the rows (each claim
-- counts an attempt), skipping rows another run holds, so overlapping runs never send twice.
create or replace function public.email_digests(
  p_now timestamptz default now(),
  p_max_users integer default 25,
  p_claim boolean default false,
  p_max_attempts integer default 3
)
returns table (
  user_id uuid,
  email text,
  display_name text,
  timezone text,
  local_date date,
  attempt integer,
  items jsonb
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_users uuid[];
  v_ids uuid[];
begin
  select array_agg(u.uid order by u.uid)
    into v_users
    from (
      select distinct n.user_id as uid
        from public.notifications n
        join public.reminder_preferences rp on rp.user_id = n.user_id
        join public.profiles p on p.id = n.user_id
       where n.email_status = 'pending'
         and n.email_attempts < p_max_attempts
         and (n.email_claimed_at is null or n.email_claimed_at < p_now - interval '15 minutes')
         and rp.email_enabled
         and coalesce(btrim(p.email), '') <> ''
         and extract(hour from p_now at time zone p.timezone) >= rp.email_hour
         and (rp.email_last_sent_on is null or rp.email_last_sent_on < (p_now at time zone p.timezone)::date)
       order by n.user_id
       limit greatest(p_max_users, 0)
    ) u;

  if v_users is null then
    return;
  end if;

  if p_claim then
    -- The status and claim conditions are re-checked on the locked row version, so a row a
    -- concurrent run has just claimed or sent is not picked up again.
    with locked as (
      select n.id
        from public.notifications n
       where n.user_id = any (v_users)
         and n.email_status = 'pending'
         and n.email_attempts < p_max_attempts
         and (n.email_claimed_at is null or n.email_claimed_at < p_now - interval '15 minutes')
       for update of n skip locked
    )
    update public.notifications n
       set email_claimed_at = p_now,
           email_attempts = n.email_attempts + 1
      from locked
     where n.id = locked.id;

    select array_agg(n.id) into v_ids
      from public.notifications n
     where n.user_id = any (v_users)
       and n.email_status = 'pending'
       and n.email_claimed_at = p_now;
  else
    select array_agg(n.id) into v_ids
      from public.notifications n
     where n.user_id = any (v_users)
       and n.email_status = 'pending'
       and n.email_attempts < p_max_attempts
       and (n.email_claimed_at is null or n.email_claimed_at < p_now - interval '15 minutes');
  end if;

  if v_ids is null then
    return;
  end if;

  return query
  select p.id,
         p.email,
         p.display_name,
         p.timezone,
         (p_now at time zone p.timezone)::date,
         max(n.email_attempts)::integer + case when p_claim then 0 else 1 end,
         jsonb_agg(
           jsonb_build_object(
             'id', n.id,
             'type', n.type,
             'title', n.title,
             'body', n.body,
             'due_on', n.due_on,
             'contact_id', n.contact_id
           )
           order by n.due_on desc,
                    array_position(array['birthday_today', 'gift_preparation', 'upcoming_birthday', 'checkin_overdue']::text[], n.type::text),
                    n.title, n.id
         )
    from public.notifications n
    join public.profiles p on p.id = n.user_id
   where n.id = any (v_ids)
   group by p.id, p.email, p.display_name, p.timezone
   order by p.id;
end;
$$;

-- Stores the outcome of one digest for the reminders it carried.
--   sent     email_status 'sent', Resend id kept, user's digest for p_local_date done
--   failed   back to 'pending' for the next hourly run (not this one), or 'failed' after the last attempt
--   rejected 'failed' at once (a permanent error, e.g. Resend refused the address)
--   skipped  'skipped' with the reason (e.g. recipient outside EMAIL_ALLOWED_RECIPIENTS)
-- Only rows still pending and claimed are touched. Returns how many rows changed.
create or replace function public.record_email_result(
  p_user uuid,
  p_ids uuid[],
  p_outcome text,
  p_local_date date default null,
  p_message_id text default null,
  p_error text default null,
  p_max_attempts integer default 3
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_outcome not in ('sent', 'failed', 'rejected', 'skipped') then
    raise exception 'Unknown email outcome: %', p_outcome using errcode = '22023';
  end if;

  update public.notifications n
     set email_status = case
           when p_outcome = 'sent' then 'sent'::public.email_status
           when p_outcome = 'skipped' then 'skipped'::public.email_status
           when p_outcome = 'rejected' or n.email_attempts >= p_max_attempts then 'failed'::public.email_status
           else 'pending'::public.email_status
         end,
         email_sent_at = case when p_outcome = 'sent' then now() else n.email_sent_at end,
         email_message_id = case when p_outcome = 'sent' then left(p_message_id, 200) else n.email_message_id end,
         email_error = case when p_outcome = 'sent' then null else left(coalesce(p_error, 'Unknown error'), 500) end,
         -- A retry keeps its claim time, so the 15-minute claim window doubles as back-off:
         -- the same run does not pick it up again, the next hourly run does.
         email_claimed_at = case
           when p_outcome = 'failed' and n.email_attempts < p_max_attempts then now()
           else null
         end
   where n.user_id = p_user
     and n.id = any (p_ids)
     and n.email_status = 'pending'
     and n.email_claimed_at is not null;

  get diagnostics v_count = row_count;

  if p_outcome = 'sent' and v_count > 0 then
    update public.reminder_preferences rp
       set email_last_sent_on = greatest(coalesce(rp.email_last_sent_on, p_local_date),
                                         coalesce(p_local_date, (now() at time zone p.timezone)::date))
      from public.profiles p
     where rp.user_id = p_user
       and p.id = p_user;
  end if;

  return v_count;
end;
$$;

-- ───────────────────────────────────────────────────────────── Scheduler

-- Stores (or replaces) the two values the hourly job needs in Supabase Vault, so neither is
-- written into a migration or the cron table:
--   select public.configure_reminder_scheduler('https://<ref>.supabase.co', '<CRON_SECRET>');
create or replace function public.configure_reminder_scheduler(p_project_url text, p_cron_secret text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_project_url !~ '^https?://[^/\s]+/?$' then
    raise exception 'Project URL must look like https://<project-ref>.supabase.co' using errcode = '22023';
  end if;
  if char_length(coalesce(p_cron_secret, '')) < 32 then
    raise exception 'Use a random cron secret of at least 32 characters' using errcode = '22023';
  end if;

  select id into v_id from vault.secrets where name = 'circleback_project_url';
  if v_id is null then
    perform vault.create_secret(rtrim(p_project_url, '/'), 'circleback_project_url', 'CircleBack: project URL for the reminder scheduler');
  else
    perform vault.update_secret(v_id, rtrim(p_project_url, '/'));
  end if;

  select id into v_id from vault.secrets where name = 'circleback_cron_secret';
  if v_id is null then
    perform vault.create_secret(p_cron_secret, 'circleback_cron_secret', 'CircleBack: shared secret for the send-reminders function');
  else
    perform vault.update_secret(v_id, p_cron_secret);
  end if;
end;
$$;

-- Called by pg_cron every hour: an asynchronous POST to the send-reminders Edge Function.
-- Returns the pg_net request id, or null (with a warning) while the scheduler is not configured.
create or replace function public.invoke_send_reminders(p_body jsonb default '{}'::jsonb)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'circleback_project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'circleback_cron_secret';

  if v_url is null or v_secret is null then
    raise warning 'CircleBack reminder scheduler is not configured: run public.configure_reminder_scheduler(url, secret).';
    return null;
  end if;

  return net.http_post(
    url := v_url || '/functions/v1/send-reminders',
    body := coalesce(p_body, '{}'::jsonb),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 120000
  );
end;
$$;

-- Hourly at minute 5, so every timezone (including :30 and :45 offsets) gets a run within each
-- local hour. Daily cleanup keeps pg_cron's run history small on the free plan.
do $$
begin
  perform cron.schedule('circleback-send-reminders', '5 * * * *', 'select public.invoke_send_reminders()');
  perform cron.schedule(
    'circleback-cron-cleanup',
    '17 3 * * *',
    $job$delete from cron.job_run_details where end_time < now() - interval '7 days'$job$
  );
end;
$$;

-- ───────────────────────────────────────────────────────────── Privileges

revoke execute on function public.expire_pending_emails(timestamptz, integer) from public, anon, authenticated;
revoke execute on function public.email_digests(timestamptz, integer, boolean, integer) from public, anon, authenticated;
revoke execute on function public.record_email_result(uuid, uuid[], text, date, text, text, integer) from public, anon, authenticated;
revoke execute on function public.configure_reminder_scheduler(text, text) from public, anon, authenticated, service_role;
revoke execute on function public.invoke_send_reminders(jsonb) from public, anon, authenticated, service_role;

grant execute on function public.expire_pending_emails(timestamptz, integer) to service_role;
grant execute on function public.email_digests(timestamptz, integer, boolean, integer) to service_role;
grant execute on function public.record_email_result(uuid, uuid[], text, date, text, text, integer) to service_role;
