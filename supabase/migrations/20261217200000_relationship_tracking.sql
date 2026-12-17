-- CircleBack · Phase 4: relationship tracking and interaction history.
--
-- * contacts.last_contacted_at is now always derived, in the database:
--     last_contacted_at = greatest(last_contacted_manual, latest logged interaction)
--   last_contacted_manual is the date typed on the contact form ("we last spoke
--   around …"), so adding, editing or deleting interactions can never lose it,
--   and deleting the only interaction no longer leaves a stale date behind.
-- * contacts.next_checkin_on = last_contacted_at + checkin_interval_days,
--   a stored generated column the Phase 8 scheduler can index and query.
-- * Interactions can be edited (type, date, notes, even the person): the
--   contact's last-contact date is recomputed for the old and new person.
-- * Interactions cannot be dated in the future or before 1900.
-- * Check-in interval defaults in reminder_preferences are validated.

-- ───────────────────────────────────────────────────────────── contacts: derived dates

alter table public.contacts
  add column last_contacted_manual date,
  add column next_checkin_on date
    generated always as (last_contacted_at + checkin_interval_days) stored;

comment on column public.contacts.last_contacted_manual is
  'Last-contact date entered by hand on the contact form. Maintained by the contacts_sync_last_contacted trigger.';
comment on column public.contacts.last_contacted_at is
  'greatest(last_contacted_manual, latest interaction date). Maintained by triggers; writes from clients set the manual date.';
comment on column public.contacts.next_checkin_on is
  'last_contacted_at + checkin_interval_days. NULL when the person has never been contacted (due now).';

create index if not exists contacts_user_next_checkin_idx on public.contacts (user_id, next_checkin_on);

-- Latest logged interaction for one contact (NULL when there are none).
create or replace function public.latest_interaction_on(p_contact_id uuid, p_user_id uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select max(occurred_on)
    from public.interactions
   where contact_id = p_contact_id
     and user_id = p_user_id;
$$;

-- Backfill: a stored date later than every logged interaction can only have come
-- from the contact form, so it is the manual date. Runs before the trigger below exists.
update public.contacts c
   set last_contacted_manual = c.last_contacted_at
 where c.last_contacted_at is not null
   and c.last_contacted_at > coalesce(public.latest_interaction_on(c.id, c.user_id), '-infinity'::date);

-- Fix dates left stale by interactions deleted before this migration.
update public.contacts c
   set last_contacted_at = greatest(c.last_contacted_manual, public.latest_interaction_on(c.id, c.user_id))
 where c.last_contacted_at is distinct from greatest(c.last_contacted_manual, public.latest_interaction_on(c.id, c.user_id));

-- Direct writes to contacts (the contact form) set the manual date; the stored
-- last_contacted_at is then recomputed. Writes made by the interaction trigger
-- below (pg_trigger_depth() > 1) are already derived and pass through.
create or replace function public.sync_last_contacted()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.last_contacted_manual := new.last_contacted_at;
    return new; -- a brand-new contact has no interactions yet
  end if;

  if new.last_contacted_at is distinct from old.last_contacted_at then
    new.last_contacted_manual := new.last_contacted_at;
  else
    new.last_contacted_manual := old.last_contacted_manual;
  end if;

  new.last_contacted_at := greatest(new.last_contacted_manual, public.latest_interaction_on(new.id, new.user_id));
  return new;
end;
$$;

create trigger contacts_sync_last_contacted
  before insert or update on public.contacts
  for each row execute function public.sync_last_contacted();

-- Recomputes one contact's last-contact date from the manual date and its history.
create or replace function public.refresh_last_contacted(p_contact_id uuid, p_user_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.contacts c
     set last_contacted_at = greatest(c.last_contacted_manual, public.latest_interaction_on(c.id, c.user_id))
   where c.id = p_contact_id
     and c.user_id = p_user_id
     and c.last_contacted_at is distinct from greatest(c.last_contacted_manual, public.latest_interaction_on(c.id, c.user_id));
$$;

-- ───────────────────────────────────────────────────────────── interactions: edit support

alter table public.interactions
  add column updated_at timestamptz not null default now(),
  add constraint interactions_occurred_on_range check (occurred_on >= date '1900-01-01');

create trigger interactions_set_updated_at
  before update on public.interactions
  for each row execute function public.set_updated_at();

-- Trims notes and rejects future dates. "Today" differs by timezone, so anything up
-- to UTC today + 1 day is accepted (it is already today somewhere in the world).
create or replace function public.validate_interaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.notes := btrim(coalesce(new.notes, ''));
  if new.occurred_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'new row for relation "interactions" violates check constraint "interactions_occurred_on_not_future"'
      using errcode = '23514', constraint = 'interactions_occurred_on_not_future';
  end if;
  return new;
end;
$$;

create trigger interactions_validate
  before insert or update on public.interactions
  for each row execute function public.validate_interaction();

-- One trigger for every change to the history. Replaces the Phase 2 insert/delete triggers.
create or replace function public.handle_interaction_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.refresh_last_contacted(old.contact_id, old.user_id);
  end if;

  if tg_op = 'INSERT'
     or (tg_op = 'UPDATE' and (new.contact_id, new.user_id) is distinct from (old.contact_id, old.user_id)) then
    perform public.refresh_last_contacted(new.contact_id, new.user_id);
  end if;

  -- Reaching out resolves any open "check-in overdue" reminder for that person.
  if tg_op = 'INSERT'
     or (tg_op = 'UPDATE' and new.contact_id is distinct from old.contact_id) then
    update public.notifications
       set completed_at = now(),
           read_at = coalesce(read_at, now())
     where contact_id = new.contact_id
       and user_id = new.user_id
       and type = 'checkin_overdue'
       and completed_at is null;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists interactions_after_insert on public.interactions;
drop trigger if exists interactions_after_delete on public.interactions;
drop function if exists public.handle_interaction_insert();
drop function if exists public.handle_interaction_delete();

create trigger interactions_after_change
  after insert or update or delete on public.interactions
  for each row execute function public.handle_interaction_change();

-- ───────────────────────────────────────────────────────────── Privileges

-- Users may edit what an interaction says, never who owns it or its timestamps.
revoke update on public.interactions from authenticated;
grant update (contact_id, type, occurred_on, notes) on public.interactions to authenticated;

-- last_contacted_manual and next_checkin_on are maintained by the database only:
-- the Phase 3 column grant on contacts already leaves them out.

revoke execute on function public.sync_last_contacted() from public, anon, authenticated;
revoke execute on function public.validate_interaction() from public, anon, authenticated;
revoke execute on function public.handle_interaction_change() from public, anon, authenticated;
revoke execute on function public.refresh_last_contacted(uuid, uuid) from public, anon;
revoke execute on function public.latest_interaction_on(uuid, uuid) from public, anon;
-- Triggers run as the signed-in user, so these two stay callable by them. Both are
-- SECURITY INVOKER: Row Level Security still limits them to the caller's own rows.
grant execute on function public.refresh_last_contacted(uuid, uuid) to authenticated;
grant execute on function public.latest_interaction_on(uuid, uuid) to authenticated;

-- ───────────────────────────────────────────────────────────── Preferences: interval defaults

-- Every relationship type present, each a whole number of days from 1 to 730.
create or replace function public.valid_checkin_defaults(d jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(d) = 'object'
     and (select count(*) from jsonb_object_keys(d)) = 5
     and coalesce((
       select bool_and(
                k in ('family', 'close_friend', 'friend', 'colleague', 'acquaintance')
                and jsonb_typeof(v) = 'number'
                and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)
                and (v #>> '{}')::numeric between 1 and 730)
         from jsonb_each(d) as e(k, v)
     ), false);
$$;

-- NOT VALID: existing rows are not re-checked, so the push never fails on old data.
alter table public.reminder_preferences
  add constraint reminder_preferences_checkin_defaults_valid
  check (public.valid_checkin_defaults(checkin_defaults)) not valid;
