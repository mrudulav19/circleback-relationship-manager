-- CircleBack: required phone numbers (E.164) and star ratings for gift ideas.
--
-- 1. Contacts
--    * A phone number is required for every new contact, and it is stored in E.164
--      (+ then 7 to 15 digits, e.g. +919876543210). The app parses and validates numbers per
--      country (libphonenumber, src/utils/phone.ts) and sends E.164; the database accepts only
--      that shape, after stripping spaces and ( ) - . / from a number that starts with + or 00.
--    * Contacts saved before this migration keep their number (or no number) until it is
--      changed: the rule runs on insert and whenever the phone column changes. An existing number
--      cannot be removed. Nothing is rewritten here, so no existing row is lost or rejected, and
--      updates that do not touch the phone (for example the interactions trigger moving
--      last_contacted_at) keep working for older rows.
--    * Phone numbers stay private through the existing Row Level Security on contacts (owner
--      only); no policy or grant changes are needed for them.
--
-- 2. Gift ideas
--    * New column priority_rating: 1 to 5 stars, chosen by the user.
--        1 Last choice · 2 Low priority · 3 Decent option · 4 Great option · 5 Top choice
--    * Required for new gifts. Gifts saved before this migration have no rating (NULL, shown as
--      "Not rated") until the user rates them; once rated, a gift cannot go back to unrated.
--    * Shopping links (Amazon India, Flipkart) are built in the app from the gift name, so no URL
--      is stored.

-- ───────────────────────────────────────────────────────────── 1. Contacts: phone rules

create or replace function public.contact_phone_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Older contacts keep what they have until the number itself is edited.
  if tg_op = 'UPDATE' and new.phone is not distinct from old.phone then
    return new;
  end if;

  if new.phone is null then
    raise exception 'new row for relation "contacts" violates check constraint "contacts_phone_required"'
      using errcode = '23514', constraint = 'contacts_phone_required';
  end if;

  -- "+91 98765-43210" / "0091 98765 43210" → "+919876543210"
  if new.phone ~ '^(\+|00)' then
    new.phone := regexp_replace(new.phone, '[[:space:]().\-/]', '', 'g');
    if left(new.phone, 2) = '00' then
      new.phone := '+' || substr(new.phone, 3);
    end if;
  end if;

  if new.phone !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'new row for relation "contacts" violates check constraint "contacts_phone_e164"'
      using errcode = '23514', constraint = 'contacts_phone_e164';
  end if;
  return new;
end;
$$;

-- Runs after contacts_normalize (triggers fire in name order), which trims the number.
create trigger contacts_phone_rules
  before insert or update on public.contacts
  for each row execute function public.contact_phone_rules();

revoke execute on function public.contact_phone_rules() from public, anon, authenticated;

comment on column public.contacts.phone is
  'E.164 phone number (+919876543210). Required for new contacts; older contacts may be NULL until edited.';

-- ───────────────────────────────────────────────────────────── 2. Gift ideas: priority rating

alter table public.gift_ideas
  add column if not exists priority_rating smallint
    constraint gift_ideas_priority_rating_range check (priority_rating between 1 and 5);

comment on column public.gift_ideas.priority_rating is
  '1-5 stars chosen by the user: 1 last choice, 2 low priority, 3 decent, 4 great, 5 top choice. NULL only for gifts saved before ratings existed.';

create or replace function public.gift_priority_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.priority_rating is null and (tg_op = 'INSERT' or old.priority_rating is not null) then
    raise exception 'new row for relation "gift_ideas" violates check constraint "gift_ideas_priority_rating_required"'
      using errcode = '23514', constraint = 'gift_ideas_priority_rating_required';
  end if;
  return new;
end;
$$;

create trigger gift_ideas_priority_rules
  before insert or update on public.gift_ideas
  for each row execute function public.gift_priority_rules();

revoke execute on function public.gift_priority_rules() from public, anon, authenticated;

-- Highest rated first within a person's gifts (contact profile, birthday recommendations).
create index if not exists gift_ideas_contact_rating_idx
  on public.gift_ideas (user_id, contact_id, priority_rating desc nulls last);

-- ───────────────────────────────────────────────────────────── 3. Highest-rated ideas first

-- Gift preparation (Gift Planner, Dashboard, scheduler) and the birthday reminder texts list open
-- ideas best first: five-star ideas lead, unrated ones come last. Same bodies as before
-- (20261217400000_gift_planner.sql, 20261217500000_in_app_notifications.sql) except that order.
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
             array_agg(gi.name order by gi.priority_rating desc nulls last, gi.created_at, gi.id) filter (where gi.status in ('idea', 'planned')) as idea_names,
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

create or replace function public.notification_candidates(p_user uuid default null, p_on date default null)
returns table (
  user_id uuid,
  contact_id uuid,
  type public.notification_type,
  title text,
  body text,
  due_on date,
  dedupe_key text,
  in_app boolean,
  email_status public.email_status
)
language sql
stable
security invoker
set search_path = ''
as $$
  with u as (
    select p.id, coalesce(p_on, public.local_date(p.timezone)) as today,
           rp.in_app_enabled, rp.email_enabled, rp.notify_checkins
      from public.profiles p
      join public.reminder_preferences rp on rp.user_id = p.id
     where (p_user is null or p.id = p_user)
       and (rp.in_app_enabled or rp.email_enabled)
  ),
  checkins as (
    select c.user_id, c.id as contact_id, 'checkin_overdue'::public.notification_type as kind,
           'Time to reach out to ' || split_part(c.full_name, ' ', 1) as title,
           'Your check-in was due ' || public.notification_date_label(c.next_checkin_on)
             || ' (' || public.notification_count_label(u.today - c.next_checkin_on, 'day') || ' ago).' as body,
           u.today as due_on,
           'checkin_overdue:' || c.id::text || ':' || to_char(c.next_checkin_on, 'YYYY-MM-DD') as dedupe_key,
           u.in_app_enabled, u.email_enabled
      from u
      join public.contacts c on c.user_id = u.id
     where u.notify_checkins
       and c.next_checkin_on < u.today
  ),
  bd as (
    select r.user_id, r.contact_id, r.kind, r.days_until, r.birthday, r.due_on, r.dedupe_key,
           u.in_app_enabled, u.email_enabled,
           split_part(r.full_name, ' ', 1) as first,
           case when r.turning is not null then ' (turning ' || r.turning || ')' else '' end as turning_txt,
           case r.days_until when 0 then 'today' when 1 then 'tomorrow' else 'in ' || r.days_until || ' days' end as when_txt,
           g.ideas, g.ready, g.bought
      from public.birthday_reminders_due(p_on) r
      join u on u.id = r.user_id
      join public.contacts c on c.id = r.contact_id and c.user_id = r.user_id
      -- Gifts that count for this birthday (giftCountsForBirthday in src/utils/gifts.ts).
      cross join lateral (
        select coalesce(array_agg(gi.name order by gi.priority_rating desc nulls last, gi.created_at, gi.id) filter (where gi.status in ('idea', 'planned')), '{}') as ideas,
               coalesce(array_agg(gi.name order by gi.created_at, gi.id) filter (where gi.status in ('purchased', 'given')), '{}') as ready,
               coalesce(array_agg(gi.name order by gi.created_at, gi.id) filter (where gi.status = 'purchased'), '{}') as bought
          from public.gift_ideas gi
         where gi.contact_id = r.contact_id
           and gi.user_id = r.user_id
           and (gi.occasion_date = r.birthday
                or (gi.occasion_date is null
                    and (gi.status <> 'given'
                         or (gi.given_on > public.birthday_on(c.birthday_month, c.birthday_day, extract(year from r.birthday)::int - 1)
                             and gi.given_on <= r.birthday))))
      ) g
     where p_user is null or r.user_id = p_user
  ),
  birthdays as (
    select bd.user_id, bd.contact_id, bd.kind,
           case bd.kind
             when 'birthday_today' then 'It''s ' || bd.first || '''s birthday today 🎉'
             when 'gift_preparation' then 'Get ' || bd.first || '''s gift ready'
             else bd.first || '''s birthday is ' || bd.when_txt
           end as title,
           case bd.kind
             when 'birthday_today' then
               'Send ' || bd.first || ' your wishes' || bd.turning_txt || '.'
               || case when cardinality(bd.bought) > 0
                       then ' Don''t forget the gift: ' || public.notification_name_list(bd.bought) || '.' else '' end
             when 'gift_preparation' then
               'Birthday ' || bd.when_txt || '. ' ||
               case
                 when cardinality(bd.bought) > 0 then
                   public.notification_name_list(bd.bought) || case when cardinality(bd.bought) > 1 then ' are' else ' is' end || ' ready to give.'
                 when cardinality(bd.ready) > 0 then 'Already given: ' || public.notification_name_list(bd.ready) || '.'
                 when cardinality(bd.ideas) > 0 then
                   public.notification_count_label(cardinality(bd.ideas), 'gift idea') || ' not yet purchased: '
                   || public.notification_name_list(bd.ideas) || '.'
                 else 'No gift saved yet – a card or a call counts too.'
               end
             else
               public.notification_date_label(bd.birthday) || bd.turning_txt || '. ' ||
               case
                 when cardinality(bd.ready) > 0 then 'Gift ready: ' || public.notification_name_list(bd.ready) || '.'
                 when cardinality(bd.ideas) > 0 then
                   'You have ' || public.notification_count_label(cardinality(bd.ideas), 'gift idea') || ' saved: '
                   || public.notification_name_list(bd.ideas) || '.'
                 else 'A good moment to plan a gift or a call.'
               end
           end as body,
           bd.due_on, bd.dedupe_key, bd.in_app_enabled, bd.email_enabled
      from bd
  )
  select x.user_id, x.contact_id, x.kind, x.title, x.body, x.due_on, x.dedupe_key, x.in_app_enabled,
         case when x.email_enabled then 'pending'::public.email_status else 'skipped'::public.email_status end
    from (select * from checkins union all select * from birthdays) x
   order by x.user_id, x.dedupe_key;
$$;

-- ───────────────────────────────────────────────────────────── Privileges

-- Column grants from the gift planner migration list each writable column: add the new one.
grant insert (priority_rating), update (priority_rating) on public.gift_ideas to authenticated;
