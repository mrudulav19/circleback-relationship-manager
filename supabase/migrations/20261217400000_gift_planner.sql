-- Phase 6: Gift planner.
--
--  * gift_ideas gains purchased_on and given_on. A trigger keeps them in step with the
--    status (in the owner's timezone), so gift history always has a date.
--  * Gift text is trimmed; prices, dates and status/date combinations are constrained.
--  * Marking a gift purchased or given completes that person's open "gift preparation"
--    reminders, like logging an interaction completes "check-in overdue" ones.
--  * gift_preparation() lists upcoming birthdays with their gift readiness, using the
--    same rules as src/utils/gifts.ts. The Phase 8 scheduler can call it as service role.
--  * Clients may no longer write id, created_at (= date added) or updated_at.

-- ───────────────────────────────────────────────────────────── Columns

alter table public.gift_ideas
  add column if not exists purchased_on date,
  add column if not exists given_on date;

-- Gifts saved before Phase 6: date them from their last change.
update public.gift_ideas
   set purchased_on = coalesce(purchased_on, updated_at::date)
 where status in ('purchased', 'given');
update public.gift_ideas
   set given_on = coalesce(given_on, updated_at::date)
 where status = 'given';
update public.gift_ideas
   set purchased_on = null, given_on = null
 where status in ('idea', 'planned');
update public.gift_ideas
   set given_on = null
 where status = 'purchased';

-- ───────────────────────────────────────────────────────────── Normalisation + status dates

create or replace function public.normalize_gift()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today date;
begin
  new.name := btrim(regexp_replace(coalesce(new.name, ''), '\s+', ' ', 'g'));
  new.description := btrim(coalesce(new.description, ''));
  new.notes := btrim(coalesce(new.notes, ''));

  -- "Today" for the owner, so a gift marked given late in the evening in Kolkata is dated correctly.
  select public.local_date(p.timezone) into v_today from public.profiles p where p.id = new.user_id;
  v_today := coalesce(v_today, (now() at time zone 'utc')::date);

  case new.status
    when 'idea', 'planned' then
      new.purchased_on := null;
      new.given_on := null;
    when 'purchased' then
      new.given_on := null;
      new.purchased_on := coalesce(new.purchased_on, v_today);
    when 'given' then
      new.given_on := coalesce(new.given_on, v_today);
      new.purchased_on := least(coalesce(new.purchased_on, new.given_on), new.given_on);
  end case;

  -- UTC today + 1 accepts any date that is already "today" somewhere in the world.
  if new.purchased_on > (now() at time zone 'utc')::date + 1
     or new.given_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'new row for relation "gift_ideas" violates check constraint "gift_ideas_dates_not_future"'
      using errcode = '23514', constraint = 'gift_ideas_dates_not_future';
  end if;
  return new;
end;
$$;

drop trigger if exists gift_ideas_normalize on public.gift_ideas;
create trigger gift_ideas_normalize
  before insert or update on public.gift_ideas
  for each row execute function public.normalize_gift();

-- Fires the trigger once for every existing row (trims text).
update public.gift_ideas set name = name;

alter table public.gift_ideas
  add constraint gift_ideas_price_max check (estimated_price <= 1000000),
  add constraint gift_ideas_dates_range check (
    (purchased_on is null or purchased_on >= date '1900-01-01')
    and (given_on is null or given_on >= date '1900-01-01')
    and (occasion_date is null or occasion_date between date '1900-01-01' and date '2999-12-31')
  ),
  add constraint gift_ideas_status_dates check (
    case status
      when 'idea' then purchased_on is null and given_on is null
      when 'planned' then purchased_on is null and given_on is null
      when 'purchased' then purchased_on is not null and given_on is null
      when 'given' then purchased_on is not null and given_on is not null and purchased_on <= given_on
    end
  );

-- ───────────────────────────────────────────────────────────── Completing gift reminders

-- A purchased or given gift resolves the person's open "gift preparation" reminders.
-- A gift saved for a specific occasion only resolves the reminder for that birthday
-- (the dedupe key is gift_preparation:<contact>:<birthday>-d<days>).
create or replace function public.handle_gift_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('purchased', 'given')
     and (tg_op = 'INSERT'
          or old.status not in ('purchased', 'given')
          or new.contact_id is distinct from old.contact_id
          or new.occasion_date is distinct from old.occasion_date) then
    update public.notifications n
       set completed_at = now(),
           read_at = coalesce(n.read_at, now())
     where n.user_id = new.user_id
       and n.contact_id = new.contact_id
       and n.type = 'gift_preparation'
       and n.completed_at is null
       and (new.occasion_date is null
            or left(split_part(n.dedupe_key, ':', 3), 10) = to_char(new.occasion_date, 'YYYY-MM-DD'));
  end if;
  return new;
end;
$$;

drop trigger if exists gift_ideas_after_change on public.gift_ideas;
create trigger gift_ideas_after_change
  after insert or update on public.gift_ideas
  for each row execute function public.handle_gift_change();

-- ───────────────────────────────────────────────────────────── Gift preparation

-- Upcoming birthdays (within p_within_days of each user's local today, or of p_on) with
-- the gifts that count for that birthday. Mirrors giftPreparation() in src/utils/gifts.ts:
--   a gift counts when its occasion_date is that birthday, or it has no occasion and is
--   still open (idea/planned/purchased) or was given since the previous birthday.
--   ready = purchased or given; ideas = idea or planned.
-- A birthday is listed when its schedule has a gift_preparation rule or a gift counts.
-- SECURITY INVOKER: a signed-in user sees only their own rows; the service role sees all.
create or replace function public.gift_preparation(p_within_days int default 30, p_on date default null)
returns table (
  user_id uuid,
  contact_id uuid,
  full_name text,
  relationship_type public.relationship_type,
  birthday date,
  days_until int,
  has_gift_rule boolean,
  gift_reminder_on date,
  idea_count int,
  ready_count int,
  idea_names text[],
  ready_names text[],
  state text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with u as (
    select p.id, coalesce(p_on, public.local_date(p.timezone)) as today, rp.birthday_schedules as schedules
      from public.profiles p
      join public.reminder_preferences rp on rp.user_id = p.id
  ),
  b as (
    select c.id, c.user_id, c.full_name, c.relationship_type, c.birthday_month, c.birthday_day, u.today, u.schedules,
           public.next_birthday(c.birthday_month, c.birthday_day, u.today) as nb
      from u
      join public.contacts c on c.user_id = u.id
     where c.birthday_month is not null
  ),
  w as (
    select b.*,
           public.birthday_on(b.birthday_month, b.birthday_day, extract(year from b.nb)::int - 1) as prev
      from b
     where b.nb - b.today <= greatest(coalesce(p_within_days, 30), 0)
  )
  select w.user_id, w.id, w.full_name, w.relationship_type, w.nb, w.nb - w.today,
         rules.has_gift_rule, rules.next_on,
         gs.idea_count, gs.ready_count,
         coalesce(gs.idea_names, '{}'), coalesce(gs.ready_names, '{}'),
         case when gs.ready_count > 0 then 'ready' when gs.idea_count > 0 then 'ideas' else 'none' end
    from w
    cross join lateral (
      select count(*) > 0 as has_gift_rule,
             min(w.nb - x.d) filter (where w.nb - x.d >= w.today) as next_on
        from (
          select (r ->> 'days_before')::numeric::int as d
            from jsonb_array_elements(coalesce(w.schedules -> w.relationship_type::text, '[]'::jsonb)) r
           where r ->> 'kind' = 'gift_preparation'
        ) x
    ) rules
    cross join lateral (
      select count(*) filter (where gi.status in ('idea', 'planned'))::int as idea_count,
             count(*) filter (where gi.status in ('purchased', 'given'))::int as ready_count,
             array_agg(gi.name order by gi.created_at, gi.id) filter (where gi.status in ('idea', 'planned')) as idea_names,
             array_agg(gi.name order by gi.created_at, gi.id) filter (where gi.status in ('purchased', 'given')) as ready_names
        from public.gift_ideas gi
       where gi.contact_id = w.id
         and gi.user_id = w.user_id
         and (gi.occasion_date = w.nb
              or (gi.occasion_date is null
                  and (gi.status <> 'given' or (gi.given_on > w.prev and gi.given_on <= w.nb))))
    ) gs
   where rules.has_gift_rule or gs.idea_count > 0 or gs.ready_count > 0
   order by w.user_id, w.nb - w.today, w.full_name;
$$;

-- ───────────────────────────────────────────────────────────── Indexes

create index if not exists gift_ideas_user_given_idx on public.gift_ideas (user_id, given_on desc) where status = 'given';

-- ───────────────────────────────────────────────────────────── Privileges

-- Users write what a gift is, never who owns it, its id or its timestamps (created_at = date added).
revoke insert, update on public.gift_ideas from authenticated;
grant insert (user_id, contact_id, name, description, estimated_price, status, notes, occasion_date, purchased_on, given_on)
  on public.gift_ideas to authenticated;
grant update (contact_id, name, description, estimated_price, status, notes, occasion_date, purchased_on, given_on)
  on public.gift_ideas to authenticated;

revoke execute on function public.normalize_gift() from public, anon, authenticated;
revoke execute on function public.handle_gift_change() from public, anon, authenticated;
revoke execute on function public.gift_preparation(int, date) from public, anon;
grant execute on function public.gift_preparation(int, date) to authenticated, service_role;
