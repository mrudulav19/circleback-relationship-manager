# Reminder logic

Source: `src/utils/checkins.ts`, `src/utils/birthdays.ts`, `src/utils/reminders.ts` and, in Supabase mode,
`notification_candidates()` / `generate_notifications()` in the database (same rules, same text).
Tests: `src/utils/reminders.test.ts`, `supabase/tests/database/notifications.test.sql`.
How reminders reach the user: [notifications.md](notifications.md).

## Dates and timezones

- Reminder math uses **calendar dates** (`YYYY-MM-DD`), never timestamps, so daylight-saving changes and server timezones cannot shift results by a day.
- "Today" is the user's local date: `todayInTimeZone(profile.timezone)`. A user in Asia/Kolkata gets tomorrow's reminders at their midnight, not at UTC midnight.

## Check-ins

```
next_check_in = last_contacted_at + checkin_interval_days
days_until    = next_check_in − today

days_until < 0                → Overdue
0 ≤ days_until ≤ due_soon     → Due soon   (due_soon window default 3 days)
otherwise                     → On track
never contacted               → due today
```

Default intervals: close friend 14, family 30, friend 30, colleague 60, acquaintance 90 days.
Each contact keeps its own interval. When a default changes, Settings can move the people still on
the old default to the new one; people with a custom interval keep theirs.

`last_contacted_at = greatest(date typed on the contact form, latest interaction)`, recomputed
whenever an interaction is logged, edited or deleted, so back-filling an older call never makes
someone look more overdue and deleting an entry never leaves a stale date. In Supabase,
`next_check_in` is also stored as the generated column `contacts.next_checkin_on`.
Details: [relationship-tracking.md](relationship-tracking.md).

## Birthdays

- Stored as month + day, with optional `birth_year`. Age is shown only when the year is known.
- Next occurrence: this year's date if it is today or later, otherwise next year's.
- **29 February** is observed on **28 February** in non-leap years.

Default schedules (days before → reminder type):

| Relationship | 7 | 1 | 0 |
|---|---|---|---|
| Close friend (best friends) | Upcoming birthday | Gift preparation | Birthday today |
| Family | Upcoming birthday | Gift preparation | Birthday today |
| Friend | – | Upcoming birthday | Birthday today |
| Colleague | – | – | Birthday today |
| Acquaintance | – | – | Birthday today |

Schedules are editable in Settings per relationship type and stored in `reminder_preferences.birthday_schedules`
(0–60 days before, one rule per day, up to 6 per type, "Birthday today" exactly on the day).

**Catch-up:** on any day, the closest rule whose day has arrived fires (smallest `days_before` ≥ days remaining).
A missed 7-day reminder therefore appears on day 5 instead of being lost, and only one birthday reminder per person
fires per day. Postgres runs the same rule in `birthday_reminders_due()`. Details: [birthday-reminders.md](birthday-reminders.md).

## Reminder types

| Type | When |
|---|---|
| `checkin_overdue` | Contact's status is Overdue |
| `upcoming_birthday` | The due schedule rule (see catch-up) is of that type |
| `gift_preparation` | The due schedule rule is of that type; body lists the open ideas, the gift that is ready, or suggests a card. Completed automatically when a gift for that birthday is purchased or given ([gift-planner.md](gift-planner.md)) |
| `birthday_today` | Birthday is today |

Preferences: `notify_checkins`, `notify_birthdays` (upcoming + today), `notify_gifts`.
`in_app_enabled` controls whether new reminders are listed in the app; `email_enabled` controls email only.
With both off nothing is created. Open check-in reminders whose missed date no longer applies (last contact
or interval changed) complete themselves on the next generation run.

## Duplicate prevention

Each candidate has a `dedupe_key`:

- Check-in: `checkin_overdue:<contact>:<missed next_check_in date>` – one reminder per missed cycle, not one per day.
- Birthday: `<type>:<contact>:<birthday date>-d<days_before>` – one per rule per year.

The store inserts only unseen keys. In the database this is the unique constraint on
`(user_id, dedupe_key)` with `insert … on conflict do nothing` inside `generate_notifications()`,
so the app's refresh and the scheduled job can run any number of times, even at once.

## Email status

`not_requested` · `pending` (queued) · `sent` · `failed` · `skipped` (not emailed, reason in `email_error`).
Generation sets `pending` (email on) or `skipped` (email off). The hourly `send-reminders` Edge Function
sends each user one daily digest through Resend at their local email hour, and only when
`EMAIL_SENDING_ENABLED=true` and the Resend key is configured. Just before sending it re-checks the
preferences, so turning email off stops emails already queued. See [email-reminders.md](email-reminders.md).
