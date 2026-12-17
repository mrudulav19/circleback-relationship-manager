-- CircleBack · Phase 3: People Directory hardening.
--
-- * Normalises contact text on every write (trimmed name, lower-case email,
--   de-duplicated interests), so data stays clean whichever client writes it.
-- * Tightens CHECK constraints to the limits the contact form enforces
--   (src/utils/contacts.ts CONTACT_LIMITS).
-- * Limits which contact columns a signed-in user may update: ownership and
--   audit columns (id, user_id, created_at, updated_at) are read-only.
-- * Adds indexes used by the directory's relationship filter and default sort.

-- ───────────────────────────────────────────────────────────── Helpers

-- True when every interest is 1–40 characters and there are at most 20.
create or replace function public.valid_interests(tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(cardinality(tags), 0) <= 20
     and not exists (
       select 1 from unnest(tags) as t(tag)
       where tag is null or char_length(btrim(tag)) not between 1 and 40
     );
$$;

-- Trims, collapses whitespace and removes case-insensitive duplicates, keeping first spelling and order.
create or replace function public.normalize_interests(tags text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(tag order by first_pos), '{}')
  from (
    select (array_agg(tag order by pos))[1] as tag, min(pos) as first_pos
    from (
      select regexp_replace(btrim(t), '\s+', ' ', 'g') as tag, pos
      from unnest(coalesce(tags, '{}')) with ordinality as u(t, pos)
    ) cleaned
    where tag <> ''
    group by lower(tag)
  ) dedup;
$$;

create or replace function public.normalize_contact()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.full_name := regexp_replace(btrim(new.full_name), '\s+', ' ', 'g');
  new.email     := nullif(lower(btrim(new.email)), '');
  new.phone     := nullif(regexp_replace(btrim(new.phone), '\s+', ' ', 'g'), '');
  new.notes     := btrim(coalesce(new.notes, ''));
  new.interests := public.normalize_interests(new.interests);
  return new;
end;
$$;

-- ───────────────────────────────────────────────────────────── Clean existing rows, then constrain

create trigger contacts_normalize
  before insert or update on public.contacts
  for each row execute function public.normalize_contact();

-- Fires the trigger above once for every existing row.
update public.contacts set full_name = full_name;

-- Older rows could hold more than 20 interests: keep the first 20.
update public.contacts set interests = interests[1:20] where cardinality(interests) > 20;
update public.contacts
  set interests = array(select left(t, 40) from unnest(interests) as t)
  where not public.valid_interests(interests);

alter table public.contacts
  add constraint contacts_interests_valid check (public.valid_interests(interests)),
  add constraint contacts_email_length check (email is null or char_length(email) <= 254),
  -- NOT VALID: enforced for new and edited rows, without rejecting phone numbers saved before Phase 3.
  add constraint contacts_phone_format check (
    phone is null
    or (phone ~ '^\+?[0-9 ().\-/]*$' and char_length(regexp_replace(phone, '\D', '', 'g')) >= 3)
  ) not valid;

-- ───────────────────────────────────────────────────────────── Column privileges

revoke update on public.contacts from authenticated;
grant update (
  full_name, relationship_type, closeness_level, email, phone,
  birthday_month, birthday_day, birth_year, last_contacted_at,
  checkin_interval_days, interests, notes
) on public.contacts to authenticated;

-- ───────────────────────────────────────────────────────────── Indexes

create index if not exists contacts_user_relationship_idx on public.contacts (user_id, relationship_type);
create index if not exists contacts_user_last_contacted_idx on public.contacts (user_id, last_contacted_at);
create index if not exists contacts_interests_gin_idx on public.contacts using gin (interests);

revoke execute on function public.normalize_contact() from public, anon, authenticated;
