-- CircleBack · Phase 5: birthday calendar and reminders.
--
-- The birthday rules from src/utils/birthdays.ts, in the database, so the Phase 8
-- scheduler (which runs with nobody signed in) computes exactly what the app shows:
--
-- * birthday_on(month, day, year): the date a birthday is observed in a year.
--   29 Feb is observed on 28 Feb in non-leap years.
-- * next_birthday(month, day, from): the next occurrence on or after a date
--   (annual recurrence). Works without a birth year.
-- * local_date(tz): "today" in a user's IANA timezone.
-- * reminder_preferences.birthday_schedules is validated: 0-60 days before, one
--   rule per day, at most 6 per relationship type, and "birthday_today" exactly
--   on the day.
-- * upcoming_birthdays(): the signed-in user's Birthday Calendar list, with the
--   reminder due now and the next reminder to come.
-- * birthday_reminders_due(): the birthday reminders due today for every user the
--   caller can see (their own when signed in; everyone for the service role), each
--   in that user's own timezone, with the same dedupe key the app uses.

-- ───────────────────────────────────────────────────────────── Date helpers

create or replace function public.birthday_on(p_month int, p_day int, p_year int)
returns date
language sql
immutable
set search_path = ''
as $$
  select case
    when p_month = 2 and p_day = 29
         and not ((p_year % 4 = 0 and p_year % 100 <> 0) or p_year % 400 = 0)
      then make_date(p_year, 2, 28)
    else make_date(p_year, p_month, p_day)
  end;
$$;

create or replace function public.next_birthday(p_month int, p_day int, p_from date)
returns date
language sql
immutable
set search_path = ''
as $$
  select case
    when public.birthday_on(p_month, p_day, extract(year from p_from)::int) >= p_from
      then public.birthday_on(p_month, p_day, extract(year from p_from)::int)
    else public.birthday_on(p_month, p_day, extract(year from p_from)::int + 1)
  end;
$$;

-- Calendar date in an IANA timezone at an instant (default: now).
create or replace function public.local_date(p_tz text, p_at timestamptz default now())
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone coalesce(p_tz, 'UTC'))::date;
$$;

-- ───────────────────────────────────────────────────────────── Preferences: birthday schedules

-- { "<relationship type>": [ { "days_before": 0-60, "kind": "..." }, ... ], ... }
-- All five types present; at most 6 rules each; one rule per days_before;
-- days_before = 0 if and only if kind = 'birthday_today'.
create or replace function public.valid_birthday_schedules(s jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  rules jsonb;
  r jsonb;
  d numeric;
  seen numeric[];
begin
  if s is null or jsonb_typeof(s) <> 'object' then
    return false;
  end if;
  if (select count(*) from jsonb_object_keys(s)) <> 5 then
    return false;
  end if;

  for k, rules in select * from jsonb_each(s) loop
    if k not in ('family', 'close_friend', 'friend', 'colleague', 'acquaintance')
       or jsonb_typeof(rules) <> 'array'
       or jsonb_array_length(rules) > 6 then
      return false;
    end if;

    seen := '{}';
    for r in select * from jsonb_array_elements(rules) loop
      if jsonb_typeof(r) <> 'object'
         or (select count(*) from jsonb_object_keys(r)) <> 2
         or jsonb_typeof(r -> 'days_before') is distinct from 'number'
         or jsonb_typeof(r -> 'kind') is distinct from 'string' then
        return false;
      end if;
      d := (r ->> 'days_before')::numeric;
      if d <> trunc(d) or d < 0 or d > 60 or d = any (seen) then
        return false;
      end if;
      if (r ->> 'kind') not in ('upcoming_birthday', 'gift_preparation', 'birthday_today')
         or ((d = 0) <> ((r ->> 'kind') = 'birthday_today')) then
        return false;
      end if;
      seen := seen || d;
    end loop;
  end loop;

  return true;
end;
$$;

-- Schedules saved by the Phase 1-4 settings screen could hold combinations the
-- app no longer allows (e.g. "Birthday today" 3 days before). Reset only those
-- rows to the defaults so the constraint can be validated for every row.
update public.reminder_preferences
   set birthday_schedules = default
 where not public.valid_birthday_schedules(birthday_schedules);

alter table public.reminder_preferences
  add constraint reminder_preferences_birthday_schedules_valid
  check (public.valid_birthday_schedules(birthday_schedules));

-- ───────────────────────────────────────────────────────────── Birthday Calendar

-- The signed-in user's birthdays within p_within_days of their local today.
-- reminder_kind / reminder_days_before: the reminder due now (the closest rule
-- whose day has arrived; a missed day is caught up). next_reminder_*: the next
-- reminder still to come. SECURITY INVOKER: Row Level Security applies.
create or replace function public.upcoming_birthdays(p_within_days int default 365)
returns table (
  contact_id uuid,
  full_name text,
  relationship_type public.relationship_type,
  birthday_month smallint,
  birthday_day smallint,
  birth_year smallint,
  next_birthday date,
  days_until int,
  turning int,
  reminder_kind public.notification_type,
  reminder_days_before int,
  next_reminder_kind public.notification_type,
  next_reminder_on date
)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select p.id, public.local_date(p.timezone) as today, rp.birthday_schedules as schedules
      from public.profiles p
      join public.reminder_preferences rp on rp.user_id = p.id
     where p.id = (select auth.uid())
  ),
  b as (
    select c.*, me.today, me.schedules,
           public.next_birthday(c.birthday_month, c.birthday_day, me.today) as nb
      from me
      join public.contacts c on c.user_id = me.id
     where c.birthday_month is not null
  )
  select b.id, b.full_name, b.relationship_type, b.birthday_month, b.birthday_day, b.birth_year,
         b.nb,
         b.nb - b.today,
         case when b.birth_year is not null and extract(year from b.nb)::int - b.birth_year > 0
              then extract(year from b.nb)::int - b.birth_year end,
         cur.kind, cur.days_before,
         nxt.kind, b.nb - nxt.days_before
    from b
    left join lateral (
      select (r ->> 'kind')::public.notification_type as kind, (r ->> 'days_before')::numeric::int as days_before
        from jsonb_array_elements(coalesce(b.schedules -> b.relationship_type::text, '[]'::jsonb)) r
       where (r ->> 'days_before')::numeric::int >= b.nb - b.today
       order by 2 asc
       limit 1
    ) cur on true
    left join lateral (
      select (r ->> 'kind')::public.notification_type as kind, (r ->> 'days_before')::numeric::int as days_before
        from jsonb_array_elements(coalesce(b.schedules -> b.relationship_type::text, '[]'::jsonb)) r
       where (r ->> 'days_before')::numeric::int < b.nb - b.today
       order by 2 desc
       limit 1
    ) nxt on true
   where b.nb - b.today <= greatest(coalesce(p_within_days, 365), 0)
   order by b.nb - b.today, b.full_name;
$$;

-- ───────────────────────────────────────────────────────────── Due reminders (for the scheduler)

-- Birthday reminders due on each user's local today (or on p_on, for tests).
-- Honors notify_birthdays (upcoming + today) and notify_gifts. Only the closest
-- due rule fires, and dedupe_key matches src/utils/reminders.ts:
--   <kind>:<contact id>:<birthday date>-d<days_before>
-- so inserting with "on conflict (user_id, dedupe_key) do nothing" never duplicates.
-- SECURITY INVOKER: a signed-in user sees only their own; the service role sees all.
create or replace function public.birthday_reminders_due(p_on date default null)
returns table (
  user_id uuid,
  contact_id uuid,
  full_name text,
  relationship_type public.relationship_type,
  kind public.notification_type,
  days_before int,
  birthday date,
  days_until int,
  turning int,
  due_on date,
  dedupe_key text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with u as (
    select p.id, coalesce(p_on, public.local_date(p.timezone)) as today,
           rp.birthday_schedules as schedules, rp.notify_birthdays, rp.notify_gifts
      from public.profiles p
      join public.reminder_preferences rp on rp.user_id = p.id
  ),
  b as (
    select c.id, c.user_id, c.full_name, c.relationship_type, c.birth_year, u.today, u.schedules,
           u.notify_birthdays, u.notify_gifts,
           public.next_birthday(c.birthday_month, c.birthday_day, u.today) as nb
      from u
      join public.contacts c on c.user_id = u.id
     where c.birthday_month is not null
  )
  select b.user_id, b.id, b.full_name, b.relationship_type,
         rule.kind, rule.days_before, b.nb, b.nb - b.today,
         case when b.birth_year is not null and extract(year from b.nb)::int - b.birth_year > 0
              then extract(year from b.nb)::int - b.birth_year end,
         b.today,
         rule.kind::text || ':' || b.id::text || ':' || to_char(b.nb, 'YYYY-MM-DD') || '-d' || rule.days_before
    from b
    join lateral (
      select (r ->> 'kind')::public.notification_type as kind, (r ->> 'days_before')::numeric::int as days_before
        from jsonb_array_elements(coalesce(b.schedules -> b.relationship_type::text, '[]'::jsonb)) r
       where (r ->> 'days_before')::numeric::int >= b.nb - b.today
       order by 2 asc
       limit 1
    ) rule on true
   where case when rule.kind = 'gift_preparation' then b.notify_gifts else b.notify_birthdays end
   order by b.user_id, b.nb - b.today, b.full_name;
$$;

-- ───────────────────────────────────────────────────────────── Grants

revoke execute on function public.birthday_on(int, int, int) from public, anon;
revoke execute on function public.next_birthday(int, int, date) from public, anon;
revoke execute on function public.local_date(text, timestamptz) from public, anon;
revoke execute on function public.valid_birthday_schedules(jsonb) from public, anon;
revoke execute on function public.upcoming_birthdays(int) from public, anon;
revoke execute on function public.birthday_reminders_due(date) from public, anon;

grant execute on function public.birthday_on(int, int, int) to authenticated, service_role;
grant execute on function public.next_birthday(int, int, date) to authenticated, service_role;
grant execute on function public.local_date(text, timestamptz) to authenticated, service_role;
-- The CHECK constraint calls this as whoever writes the row.
grant execute on function public.valid_birthday_schedules(jsonb) to authenticated, service_role;
grant execute on function public.upcoming_birthdays(int) to authenticated;
grant execute on function public.birthday_reminders_due(date) to authenticated, service_role;
