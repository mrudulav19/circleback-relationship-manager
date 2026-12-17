-- CircleBack – Phase 2: initial schema, constraints, indexes, triggers and Row Level Security.
-- Apply with `supabase db push` (hosted project) or `supabase db reset` (local stack).

-- ───────────────────────────────────────────────────────────── Enums
create type public.relationship_type as enum ('family', 'close_friend', 'friend', 'colleague', 'acquaintance');
create type public.interaction_type  as enum ('call', 'message', 'video_call', 'meeting', 'other');
create type public.gift_status       as enum ('idea', 'planned', 'purchased', 'given');
create type public.notification_type as enum ('checkin_overdue', 'upcoming_birthday', 'gift_preparation', 'birthday_today');
create type public.email_status      as enum ('not_requested', 'pending', 'sent', 'failed', 'skipped');

-- ───────────────────────────────────────────────────────────── Helpers
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- True when `tz` is a valid IANA timezone name known to Postgres.
create or replace function public.is_valid_timezone(tz text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = tz);
$$;

-- ───────────────────────────────────────────────────────────── profiles
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  display_name text not null default '' check (char_length(display_name) <= 80),
  timezone     text not null default 'UTC' check (public.is_valid_timezone(timezone)),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ───────────────────────────────────────────────────────────── reminder_preferences
create table public.reminder_preferences (
  user_id              uuid primary key references auth.users (id) on delete cascade,
  in_app_enabled       boolean not null default true,
  email_enabled        boolean not null default true,
  notify_checkins      boolean not null default true,
  notify_birthdays     boolean not null default true,
  notify_gifts         boolean not null default true,
  due_soon_window_days smallint not null default 3 check (due_soon_window_days between 0 and 30),
  checkin_defaults     jsonb not null default
    '{"close_friend":14,"family":30,"friend":30,"colleague":60,"acquaintance":90}'::jsonb
    check (jsonb_typeof(checkin_defaults) = 'object'),
  birthday_schedules   jsonb not null default
    '{
      "close_friend": [{"days_before":7,"kind":"upcoming_birthday"},{"days_before":1,"kind":"gift_preparation"},{"days_before":0,"kind":"birthday_today"}],
      "family":       [{"days_before":7,"kind":"upcoming_birthday"},{"days_before":1,"kind":"gift_preparation"},{"days_before":0,"kind":"birthday_today"}],
      "friend":       [{"days_before":1,"kind":"upcoming_birthday"},{"days_before":0,"kind":"birthday_today"}],
      "colleague":    [{"days_before":0,"kind":"birthday_today"}],
      "acquaintance": [{"days_before":0,"kind":"birthday_today"}]
    }'::jsonb
    check (jsonb_typeof(birthday_schedules) = 'object'),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create trigger reminder_preferences_set_updated_at
  before update on public.reminder_preferences
  for each row execute function public.set_updated_at();

-- ───────────────────────────────────────────────────────────── contacts
create table public.contacts (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  full_name             text not null check (char_length(btrim(full_name)) between 1 and 120),
  relationship_type     public.relationship_type not null default 'friend',
  closeness_level       smallint not null default 3 check (closeness_level between 1 and 5),
  email                 text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone                 text check (phone is null or char_length(phone) <= 40),
  birthday_month        smallint check (birthday_month between 1 and 12),
  birthday_day          smallint check (birthday_day between 1 and 31),
  birth_year            smallint check (birth_year between 1900 and 2100),
  last_contacted_at     date,
  checkin_interval_days smallint not null default 30 check (checkin_interval_days between 1 and 730),
  interests             text[] not null default '{}',
  notes                 text not null default '' check (char_length(notes) <= 5000),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  -- Month and day are set together, and form a real calendar date (29 Feb allowed).
  constraint contacts_birthday_pair check ((birthday_month is null) = (birthday_day is null)),
  constraint contacts_birthday_valid check (
    birthday_month is null
    or birthday_day <= case when birthday_month = 2 then 29
                            when birthday_month in (4, 6, 9, 11) then 30
                            else 31 end
  ),
  constraint contacts_birth_year_needs_birthday check (birth_year is null or birthday_month is not null),
  -- Lets child tables reference (id, user_id) so a row can only point at its owner's contacts.
  constraint contacts_id_user_unique unique (id, user_id)
);

create index contacts_user_id_idx on public.contacts (user_id);
create index contacts_user_name_idx on public.contacts (user_id, full_name);
create index contacts_birthday_idx on public.contacts (user_id, birthday_month, birthday_day)
  where birthday_month is not null;

create trigger contacts_set_updated_at
  before update on public.contacts
  for each row execute function public.set_updated_at();

-- ───────────────────────────────────────────────────────────── interactions
create table public.interactions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id  uuid not null,
  type        public.interaction_type not null,
  occurred_on date not null,
  notes       text not null default '' check (char_length(notes) <= 5000),
  created_at  timestamptz not null default now(),
  constraint interactions_contact_fk foreign key (contact_id, user_id)
    references public.contacts (id, user_id) on delete cascade
);

create index interactions_user_id_idx on public.interactions (user_id, occurred_on desc);
create index interactions_contact_idx on public.interactions (contact_id, occurred_on desc);

-- ───────────────────────────────────────────────────────────── gift_ideas
create table public.gift_ideas (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id      uuid not null,
  name            text not null check (char_length(btrim(name)) between 1 and 160),
  description     text not null default '' check (char_length(description) <= 2000),
  estimated_price numeric(10, 2) check (estimated_price >= 0),
  status          public.gift_status not null default 'idea',
  notes           text not null default '' check (char_length(notes) <= 2000),
  occasion_date   date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint gift_ideas_contact_fk foreign key (contact_id, user_id)
    references public.contacts (id, user_id) on delete cascade
);

create index gift_ideas_user_id_idx on public.gift_ideas (user_id, status);
create index gift_ideas_contact_idx on public.gift_ideas (contact_id);

create trigger gift_ideas_set_updated_at
  before update on public.gift_ideas
  for each row execute function public.set_updated_at();

-- ───────────────────────────────────────────────────────────── notifications
create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id    uuid,
  type          public.notification_type not null,
  title         text not null check (char_length(title) <= 200),
  body          text not null default '' check (char_length(body) <= 1000),
  due_on        date not null,
  dedupe_key    text not null check (char_length(dedupe_key) <= 200),
  read_at       timestamptz,
  completed_at  timestamptz,
  email_status  public.email_status not null default 'not_requested',
  email_sent_at timestamptz,
  email_error   text,
  created_at    timestamptz not null default now(),
  -- Duplicate prevention: one row per reminder occurrence per user.
  constraint notifications_dedupe_unique unique (user_id, dedupe_key),
  constraint notifications_contact_fk foreign key (contact_id, user_id)
    references public.contacts (id, user_id) on delete cascade
);

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index notifications_user_unread_idx on public.notifications (user_id) where read_at is null;
create index notifications_contact_idx on public.notifications (contact_id);
-- For the Phase 8 email worker.
create index notifications_email_pending_idx on public.notifications (created_at) where email_status = 'pending';

-- ───────────────────────────────────────────────────────────── Interaction side effects
-- Logging an interaction moves last_contacted_at forward (never backwards) and
-- completes any open "check-in overdue" reminder for that contact, atomically.
create or replace function public.handle_interaction_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.contacts
     set last_contacted_at = greatest(coalesce(last_contacted_at, new.occurred_on), new.occurred_on)
   where id = new.contact_id
     and user_id = new.user_id;

  update public.notifications
     set completed_at = now(),
         read_at = coalesce(read_at, now())
   where contact_id = new.contact_id
     and user_id = new.user_id
     and type = 'checkin_overdue'
     and completed_at is null;

  return new;
end;
$$;

create trigger interactions_after_insert
  after insert on public.interactions
  for each row execute function public.handle_interaction_insert();

-- Deleting an interaction recomputes last_contacted_at from the remaining history.
create or replace function public.handle_interaction_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  latest date;
begin
  select max(occurred_on) into latest
    from public.interactions
   where contact_id = old.contact_id;

  if latest is not null then
    update public.contacts
       set last_contacted_at = latest
     where id = old.contact_id
       and user_id = old.user_id;
  end if;
  return old;
end;
$$;

create trigger interactions_after_delete
  after delete on public.interactions
  for each row execute function public.handle_interaction_delete();

-- ───────────────────────────────────────────────────────────── New-user bootstrap
-- Runs when Supabase Auth creates a user: creates the profile and default preferences.
-- SECURITY DEFINER because the auth service role has no grants on public tables.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  tz text := meta ->> 'timezone';
  name text := nullif(btrim(coalesce(meta ->> 'display_name', '')), '');
begin
  if tz is null or not public.is_valid_timezone(tz) then
    tz := 'UTC';
  end if;

  insert into public.profiles (id, email, display_name, timezone)
  values (new.id, coalesce(new.email, ''), left(coalesce(name, split_part(coalesce(new.email, ''), '@', 1)), 80), tz);

  insert into public.reminder_preferences (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Self-heal for accounts that existed before this migration (or whose bootstrap failed):
-- creates the caller's missing profile / preferences. Safe to call repeatedly.
create or replace function public.ensure_my_profile()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  insert into public.profiles (id, email, display_name, timezone)
  select u.id,
         coalesce(u.email, ''),
         left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''), split_part(coalesce(u.email, ''), '@', 1)), 80),
         case when public.is_valid_timezone(u.raw_user_meta_data ->> 'timezone')
              then u.raw_user_meta_data ->> 'timezone' else 'UTC' end
    from auth.users u
   where u.id = uid
  on conflict (id) do nothing;

  insert into public.reminder_preferences (user_id) values (uid)
  on conflict (user_id) do nothing;
end;
$$;

-- Keep profiles.email in sync when a user changes their login email.
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- ───────────────────────────────────────────────────────────── Row Level Security
alter table public.profiles             enable row level security;
alter table public.reminder_preferences enable row level security;
alter table public.contacts             enable row level security;
alter table public.interactions         enable row level security;
alter table public.gift_ideas           enable row level security;
alter table public.notifications        enable row level security;

-- (select auth.uid()) is evaluated once per query instead of once per row.

-- profiles: created by trigger, removed with the auth user. Users read and edit their own.
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- reminder_preferences: same shape as profiles.
create policy "preferences: read own" on public.reminder_preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy "preferences: update own" on public.reminder_preferences
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- contacts, interactions, gift_ideas: full CRUD on own rows.
-- The composite foreign keys above also stop a row pointing at someone else's contact.
create policy "contacts: read own" on public.contacts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "contacts: insert own" on public.contacts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "contacts: update own" on public.contacts
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "contacts: delete own" on public.contacts
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "interactions: read own" on public.interactions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "interactions: insert own" on public.interactions
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "interactions: update own" on public.interactions
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "interactions: delete own" on public.interactions
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "gifts: read own" on public.gift_ideas
  for select to authenticated using (user_id = (select auth.uid()));
create policy "gifts: insert own" on public.gift_ideas
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "gifts: update own" on public.gift_ideas
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "gifts: delete own" on public.gift_ideas
  for delete to authenticated using (user_id = (select auth.uid()));

-- notifications: users read, create (in-app sync) and mark their own.
-- They cannot claim an email was sent: delivery columns are written by the server only.
create policy "notifications: read own" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: insert own" on public.notifications
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and email_status in ('not_requested', 'pending', 'skipped')
    and email_sent_at is null
    and email_error is null
  );
create policy "notifications: update own" on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications: delete own" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

-- ───────────────────────────────────────────────────────────── Grants
-- Anonymous visitors get nothing. Signed-in users get table access, narrowed by RLS above.
revoke all on public.profiles, public.reminder_preferences, public.contacts,
              public.interactions, public.gift_ideas, public.notifications from anon;

grant select, update on public.profiles, public.reminder_preferences to authenticated;
grant select, insert, update, delete on public.contacts, public.interactions, public.gift_ideas to authenticated;
grant select, insert, delete on public.notifications to authenticated;

-- Column-level: only id/email are fixed on profiles; only read/completed flags change on notifications.
revoke update on public.profiles from authenticated;
grant update (display_name, timezone) on public.profiles to authenticated;
revoke update on public.notifications from authenticated;
grant update (read_at, completed_at) on public.notifications to authenticated;
revoke update on public.reminder_preferences from authenticated;
grant update (in_app_enabled, email_enabled, notify_checkins, notify_birthdays, notify_gifts,
              due_soon_window_days, checkin_defaults, birthday_schedules)
  on public.reminder_preferences to authenticated;

-- Backfill users who signed up before this migration ran.
insert into public.profiles (id, email, display_name, timezone)
select u.id,
       coalesce(u.email, ''),
       left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''), split_part(coalesce(u.email, ''), '@', 1)), 80),
       case when public.is_valid_timezone(u.raw_user_meta_data ->> 'timezone')
            then u.raw_user_meta_data ->> 'timezone' else 'UTC' end
  from auth.users u
on conflict (id) do nothing;

insert into public.reminder_preferences (user_id)
select id from auth.users
on conflict (user_id) do nothing;

-- Helper functions are internal; triggers call them.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_email_change() from public, anon, authenticated;

revoke execute on function public.ensure_my_profile() from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;
