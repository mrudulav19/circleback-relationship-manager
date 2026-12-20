-- Sign in with Google.
--
-- Google accounts arrive with `full_name` / `name` in raw_user_meta_data instead of the
-- `display_name` the old email sign-up sent, and without a timezone (the app sets the
-- browser's timezone on first load). Read the Google names when creating the profile.
-- `create or replace` keeps the grants set in the initial schema.

create or replace function public.signup_display_name(meta jsonb, email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(coalesce(
    nullif(btrim(meta ->> 'display_name'), ''),
    nullif(btrim(meta ->> 'full_name'), ''),
    nullif(btrim(meta ->> 'name'), ''),
    split_part(coalesce(email, ''), '@', 1)
  ), 80);
$$;

revoke execute on function public.signup_display_name(jsonb, text) from public, anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  tz text := meta ->> 'timezone';
begin
  if tz is null or not public.is_valid_timezone(tz) then
    tz := 'UTC';
  end if;

  insert into public.profiles (id, email, display_name, timezone)
  values (new.id, coalesce(new.email, ''), public.signup_display_name(meta, new.email), tz);

  insert into public.reminder_preferences (user_id) values (new.id);
  return new;
end;
$$;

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
         public.signup_display_name(coalesce(u.raw_user_meta_data, '{}'::jsonb), u.email),
         case when public.is_valid_timezone(u.raw_user_meta_data ->> 'timezone')
              then u.raw_user_meta_data ->> 'timezone' else 'UTC' end
    from auth.users u
   where u.id = uid
  on conflict (id) do nothing;

  insert into public.reminder_preferences (user_id) values (uid)
  on conflict (user_id) do nothing;
end;
$$;
