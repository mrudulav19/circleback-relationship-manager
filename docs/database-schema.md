# Database schema

Migrations:
- [`20261217000000_initial_schema.sql`](../supabase/migrations/20261217000000_initial_schema.sql): tables, RLS, triggers (Phase 2)
- [`20261217100000_people_directory.sql`](../supabase/migrations/20261217100000_people_directory.sql): contact normalisation, stricter contact constraints, column grants, directory indexes (Phase 3)
- [`20261217200000_relationship_tracking.sql`](../supabase/migrations/20261217200000_relationship_tracking.sql): derived last-contact date, generated next check-in, editable interactions, date validation, interval-default validation (Phase 4)
- [`20261217300000_birthday_reminders.sql`](../supabase/migrations/20261217300000_birthday_reminders.sql): birthday functions and schedule validation (Phase 5)
- [`20261217400000_gift_planner.sql`](../supabase/migrations/20261217400000_gift_planner.sql): gift purchase/given dates, gift normalisation and constraints, completing gift reminders, `gift_preparation()`, gift column grants (Phase 6)
- [`20261217500000_in_app_notifications.sql`](../supabase/migrations/20261217500000_in_app_notifications.sql) and [`20261217600000_scheduled_email.sql`](../supabase/migrations/20261217600000_scheduled_email.sql): notifications and the email scheduler (Phases 7 and 8, see [notifications.md](notifications.md) and [email-reminders.md](email-reminders.md))
- [`20261217700000_security_hardening.sql`](../supabase/migrations/20261217700000_security_hardening.sql): revokes `TRUNCATE`/`REFERENCES`/`TRIGGER` from clients, server-only rows and insert columns, closed default privileges for new objects (Phase 9, see [security.md](security.md))

Tests: [`security.test.sql`](../supabase/tests/database/security.test.sql), [`rls.test.sql`](../supabase/tests/database/rls.test.sql), [`contacts.test.sql`](../supabase/tests/database/contacts.test.sql) [`interactions.test.sql`](../supabase/tests/database/interactions.test.sql), [`birthdays.test.sql`](../supabase/tests/database/birthdays.test.sql) and [`gifts.test.sql`](../supabase/tests/database/gifts.test.sql) (pgTAP, `npm run db:test`)

The TypeScript types in `src/types/index.ts` mirror these tables column for column.

```
auth.users ─1:1─ profiles               (created by trigger on signup)
     │
     ├─1:1─ reminder_preferences        (created by trigger on signup)
     ├─1:n─ contacts ─1:n─ interactions
     │          ├────1:n─ gift_ideas
     │          └────1:n─ notifications (contact_id optional)
```

## Tables

| Table | Columns |
|---|---|
| `profiles` | `id` PK = `auth.users.id`, `email`, `display_name`, `timezone` (IANA, validated), `created_at`, `updated_at` |
| `reminder_preferences` | `user_id` PK, `in_app_enabled`, `email_enabled`, `notify_checkins`, `notify_birthdays`, `notify_gifts`, `due_soon_window_days`, `checkin_defaults jsonb`, `birthday_schedules jsonb`, `email_hour` (0–23, local; default 8), `email_last_sent_on date` (server-only), timestamps |
| `contacts` | `id`, `user_id`, `full_name`, `relationship_type` enum, `closeness_level` 1–5, `email`, `phone`, `birthday_month`, `birthday_day`, `birth_year` (optional), `last_contacted_at date` (derived), `last_contacted_manual date` (typed on the form, server-maintained), `checkin_interval_days`, `next_checkin_on date` (generated: `last_contacted_at + checkin_interval_days`), `interests text[]`, `notes`, timestamps |
| `interactions` | `id`, `user_id`, `contact_id`, `type` enum, `occurred_on date` (1900 to today), `notes` (trimmed, ≤ 5,000), `created_at`, `updated_at` |
| `gift_ideas` | `id`, `user_id`, `contact_id`, `name` (trimmed, 1–160), `description`, `estimated_price numeric(10,2)` (0–1,000,000), `status` enum, `notes`, `occasion_date`, `purchased_on date`, `given_on date` (both set from the status), timestamps (`created_at` = date added) |
| `notifications` | `id`, `user_id`, `contact_id`, `type` enum, `title`, `body`, `due_on date`, `dedupe_key`, `read_at`, `completed_at`, `email_status` enum, `email_sent_at`, `email_error`, `in_app` (Phase 7), `email_attempts`, `email_claimed_at`, `email_message_id` (Phase 8, server-only), `created_at` |

Enums: `relationship_type` (family, close_friend, friend, colleague, acquaintance),
`interaction_type` (call, message, video_call, meeting, other), `gift_status` (idea, planned,
purchased, given), `notification_type` (checkin_overdue, upcoming_birthday, gift_preparation,
birthday_today), `email_status` (not_requested, pending, sent, failed, skipped).

## Constraints

- Birthdays: month and day are set together, must be a real calendar date (29 Feb allowed), and a birth year needs a birthday.
- `closeness_level` 1–5, `checkin_interval_days` 1–730, `due_soon_window_days` 0–30, `estimated_price ≥ 0`, length limits on text.
- Contacts (Phase 3): name 1–120 characters, email ≤ 254 and email-shaped, phone uses only digits, spaces and `+ ( ) - . /` with at least 3 digits (≤ 40 characters), at most 20 interests of 1–40 characters each (`valid_interests()`), notes ≤ 5,000. The phone rule is `NOT VALID`, so it applies to new and edited rows without rejecting numbers saved earlier.
- Contacts (phone and gift priority migration, `20261217800000`): the `contacts_phone_rules` trigger requires a phone number on insert and whenever the number changes, and stores it in E.164 (`+` and 7–15 digits; separators are stripped from numbers starting with `+` or `00`). Errors: `contacts_phone_required`, `contacts_phone_e164`. Contacts saved earlier keep their number, or no number, until it is edited.
- Gift ideas: `priority_rating smallint` 1–5 (`gift_ideas_priority_rating_range`). The `gift_ideas_priority_rules` trigger requires it on insert and stops a rated gift going back to unrated (`gift_ideas_priority_rating_required`); gifts saved before the column existed stay `null` ("Not rated") until rated.
- Interactions (Phase 4): `occurred_on` from 1900-01-01 to UTC today + 1 day (no future dates; the extra day covers timezones already on tomorrow). `reminder_preferences.checkin_defaults` must hold all five relationship types as whole numbers 1–730 (`NOT VALID`: checked for new and edited rows).
- Birthday schedules (Phase 5): `reminder_preferences.birthday_schedules` must hold all five relationship types, each with at most 6 rules of 0–60 whole days before, one rule per day, and `birthday_today` exactly on the day (`valid_birthday_schedules()`, validated for every row).
- Gifts (Phase 6): `purchased_on`/`given_on` must match the status (`gift_ideas_status_dates`: none for idea/planned, purchased date for purchased, both for given with purchased ≤ given), not in the future (trigger, `gift_ideas_dates_not_future`), 1900 or later; occasion dates 1900–2999; price ≤ 1,000,000.
- `profiles.timezone` must be a timezone Postgres knows (`pg_timezone_names`).
- `notifications (user_id, dedupe_key)` is unique: the database itself prevents duplicate reminders.
- **Ownership-safe foreign keys**: `interactions`, `gift_ideas` and `notifications` reference
  `contacts (id, user_id)`, not just `contacts (id)`. A row can only point at a contact owned by the
  same user, even if someone guesses another user's contact id.
- Deleting a contact cascades to its interactions, gifts and notifications. Deleting an auth user cascades to everything.

## Indexes

`contacts (user_id)`, `contacts (user_id, full_name)`, partial `contacts (user_id, birthday_month, birthday_day)`,
`contacts (user_id, relationship_type)`, `contacts (user_id, last_contacted_at)`, `contacts (user_id, next_checkin_on)`, GIN `contacts (interests)`,
`interactions (user_id, occurred_on desc)`, `interactions (contact_id, occurred_on desc)`,
`gift_ideas (user_id, status)`, `gift_ideas (contact_id)`, partial `gift_ideas (user_id, given_on desc) where status = 'given'`, `notifications (user_id, created_at desc)`,
partial `notifications (user_id, due_on desc, created_at desc) where in_app` (notification centre), partial `notifications (user_id) where read_at is null and completed_at is null and in_app` (unread badge), partial `notifications (created_at) where email_status = 'pending'` (email queue).

## Triggers

| Trigger | What it does |
|---|---|
| `on_auth_user_created` | Creates `profiles` + `reminder_preferences`. Display name comes from signup metadata (`display_name`, or Google's `full_name` / `name`, else the email prefix); timezone from metadata, else UTC (the app then sets the browser timezone for new Google accounts). |
| `on_auth_user_email_changed` | Keeps `profiles.email` in sync. |
| `interactions_after_change` | After insert, update or delete: recomputes `last_contacted_at = greatest(last_contacted_manual, latest interaction)` for the old and new contact (`refresh_last_contacted()`); on insert, or when moved to another person, completes that person's open `checkin_overdue` notifications. Replaces the Phase 2 insert/delete triggers. |
| `interactions_validate` | Before insert/update: trims notes, rejects future dates (`23514`, `interactions_occurred_on_not_future`). |
| `contacts_sync_last_contacted` | Before insert/update from a client: a changed `last_contacted_at` becomes `last_contacted_manual`, then `last_contacted_at` is recomputed so it never hides a newer interaction. Writes made by the interaction trigger pass through (`pg_trigger_depth() > 1`). |
| `contacts_normalize` | Before insert/update: trims and collapses spaces in the name, lower-cases the email, turns blank email/phone into `null`, trims notes and de-duplicates interests case-insensitively (first spelling kept). |
| `gift_ideas_normalize` | Before insert/update: trims name (collapsing spaces), description and notes; sets or clears `purchased_on`/`given_on` from the status using the owner's local today; rejects future dates. |
| `gift_ideas_after_change` | After insert/update: a gift that becomes purchased or given (or moves person/occasion) completes that person's open `gift_preparation` notifications (only the matching birthday if the gift has an occasion date). |
| `*_set_updated_at` | Maintains `updated_at`. |

Function `ensure_my_profile()` (callable by signed-in users, `security definer`) recreates the
caller's missing profile/preferences. The app calls it if a profile is missing, and the migration
backfills users who signed up before the schema existed.

## Birthday functions (Phase 5)

`birthday_on()`, `next_birthday()`, `local_date()`, `upcoming_birthdays()` and `birthday_reminders_due()`.
The last two are `SECURITY INVOKER`, so RLS limits a signed-in user to their own rows; `anon` cannot execute any of them.
See [birthday-reminders.md](birthday-reminders.md).

## Gift function (Phase 6)

`gift_preparation(p_within_days, p_on)`: upcoming birthdays with gift readiness, `SECURITY INVOKER`, not callable by `anon`.
See [gift-planner.md](gift-planner.md).

## Notification functions (Phase 7)

| Function | Security | Callable by | Purpose |
|---|---|---|---|
| `notification_candidates(p_user, p_on)` | invoker | authenticated (own rows via RLS), service role | Reminders due on each user's local date, with text and dedupe key |
| `generate_notifications(p_user, p_on)` | definer | service role only | Inserts new reminders (`on conflict do nothing`), completes stale check-in reminders; returns how many were new |
| `refresh_my_notifications()` | definer | authenticated | `generate_notifications(auth.uid())` on the caller's local today |
| `notification_date_label()`, `notification_name_list()`, `notification_count_label()` | immutable | authenticated, service role | Text helpers matching the app's formatting |

`notifications` is in the `supabase_realtime` publication for the live unread badge.
See [notifications.md](notifications.md).

## Scheduler and email functions (Phase 8)

| Function | Callable by | Purpose |
|---|---|---|
| `expire_pending_emails(p_now, p_max_age_days)` | service role | Marks queued emails skipped (with the reason) when email or the type was turned off, the reminder is done, there is no address, or it is older than 2 days |
| `email_digests(p_now, p_max_users, p_claim, p_max_attempts)` | service role | Users whose daily email is due (local hour ≥ `email_hour`, none sent on their local today) with their pending reminders; with `p_claim` it locks (`skip locked`) and claims them |
| `record_email_result(p_user, p_ids, p_outcome, …)` | service role | `sent` / `failed` (retry next run, `failed` after 3) / `rejected` / `skipped`; only touches that user's claimed rows |
| `configure_reminder_scheduler(p_project_url, p_cron_secret)` | postgres | Stores the function URL and cron secret in Supabase Vault |
| `invoke_send_reminders(p_body)` | postgres (pg_cron) | `net.http_post` to the `send-reminders` function with the secret |

pg_cron jobs: `circleback-send-reminders` (`5 * * * *`) and `circleback-cron-cleanup` (daily, deletes job
history older than 7 days). Extensions: `pg_cron`, `pg_net` (schema `extensions`), Supabase Vault.
See [email-reminders.md](email-reminders.md).

## Row Level Security

RLS is enabled on every table. All policies are `to authenticated` and compare against
`(select auth.uid())` (evaluated once per query, not per row).

| Table | select | insert | update | delete |
|---|---|---|---|---|
| `profiles` | own | trigger only | own (`display_name`, `timezone` columns only) | via auth user |
| `reminder_preferences` | own | trigger only | own (preference columns only, incl. `email_hour`; not `email_last_sent_on`) | via auth user |
| `contacts` | own | own (contact fields, `id`, `user_id`) | own (contact fields only: not `id`, `user_id`, `created_at`, `updated_at`, `last_contacted_manual`, `next_checkin_on`) | own |
| `interactions` | own | own (`id`, `user_id`, `contact_id`, `type`, `occurred_on`, `notes`) | own (`contact_id`, `type`, `occurred_on`, `notes` only) | own |
| `gift_ideas` | own | own (gift fields only: not `id`, `created_at`, `updated_at`) | own (gift fields only, not `user_id`) | own |
| `notifications` | own | database only (Phase 7: `generate_notifications()`) | own (`read_at`, `completed_at` columns only) | none (would free the dedupe key); cascades with the contact or account |

The `anon` role has no privileges at all in `public` (tables, columns, sequences or functions).
Signed-in users have no `TRUNCATE`, `REFERENCES` or `TRIGGER` on any table (Phase 9: `TRUNCATE`
ignores RLS), and default privileges keep new tables and functions closed until a migration grants
them explicitly. Email delivery columns can only be written by
the server (service role), so a client cannot mark a reminder as emailed.

## Verified by tests

`supabase/tests/database/security.test.sql` (36 checks: invariants over every table, policy and function, plus attack attempts), `rls.test.sql` (32 checks), `contacts.test.sql` (17 checks), `interactions.test.sql` (30 checks), `birthdays.test.sql` (46 checks), `gifts.test.sql` (41 checks) and
`email.test.sql` (60 checks), `src/services/supabaseStore.integration.test.ts` (21 end-to-end tests through Supabase Auth and the REST API) and `supabase/functions/send-reminders/scheduler.integration.test.ts` cover: signup bootstrap, duplicate
prevention, server-only email status, birthday and timezone validation, contact normalisation and field limits, read-only ownership columns, last-contact triggers,
cascades, and two users unable to read, change, delete or attach data to each other's records.
