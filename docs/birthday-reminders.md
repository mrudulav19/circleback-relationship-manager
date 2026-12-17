# Birthday calendar and reminders

Phase 5. Source: `src/utils/birthdays.ts`, `src/utils/reminders.ts`, `src/pages/BirthdaysPage.tsx`,
the schedule editor in `src/pages/SettingsPage.tsx`, and the migration
`supabase/migrations/20261217300000_birthday_reminders.sql`.

## Rules

| Rule | Behaviour |
|---|---|
| Recurrence | Birthdays are stored as month + day and repeat every year. The next birthday is this year's date if it is today or later, otherwise next year's. |
| Unknown birth year | `birth_year` is optional. Without it the birthday still recurs and reminds; only the age ("turning 32") is hidden. |
| 29 February | Celebrated on **28 February** in non-leap years and on 29 February in leap years. Reminders count back from the date that year (7 days before 28 Feb 2027 is 21 Feb). |
| Timezone | "Today" is the user's local date in `profiles.timezone` (`todayInTimeZone()` in the app, `local_date()` in Postgres). All maths is on calendar dates, so daylight-saving changes never shift a birthday. |
| Days remaining | `next_birthday − today`, 0 on the day. |

## Reminder schedules

Each relationship type has its own schedule in `reminder_preferences.birthday_schedules`
(JSON: `{ "<type>": [{ "days_before": 7, "kind": "upcoming_birthday" }, …] }`).

| Relationship | Default |
|---|---|
| Close friend (best friends) | 7 days before (upcoming birthday), 1 day before (gift preparation), on the day (birthday today) |
| Family | 7 days before, 1 day before (gift preparation), on the day |
| Friend | 1 day before (upcoming birthday), on the day |
| Colleague | on the day |
| Acquaintance | on the day |

Customise them in **Settings → Relationship rhythm → Birthday reminder schedules** (or "Customise" on the
Birthday Calendar). Rules, enforced by the app and by the CHECK constraint
`reminder_preferences_birthday_schedules_valid` (`valid_birthday_schedules()`):

- 0 to 60 days before, whole days, at most one reminder per day and 6 per relationship type;
- the on-the-day reminder is always **Birthday today**; earlier ones are **Upcoming birthday** or **Gift preparation**;
- all five relationship types are present (an empty list means "no birthday reminders").

The migration resets any schedule saved earlier that breaks these rules to the defaults, so the
constraint holds for every row.

## Which reminder fires (catch-up)

On a given day the **closest rule whose day has arrived** fires: the smallest `days_before` that is
≥ the days remaining. So a 7-day reminder that nobody saw (app closed, scheduled job missed) still
appears on day 5, and only one reminder per person fires per day. The dedupe key is per birthday
and rule, `<kind>:<contact id>:<birthday date>-d<days_before>`, so a caught-up reminder is never
created twice and each rule fires at most once a year.

`notify_birthdays` controls upcoming-birthday and birthday-today reminders, `notify_gifts` controls
gift preparation.

## Birthday Calendar page

- Month grid (Monday first) with avatars on each birthday; today is outlined; 29 Feb people show on 28 Feb in non-leap years.
- **Coming up** list for the next 30 days, 3 months or 12 months, filterable by relationship: name, weekday and date,
  days remaining, age when known, relationship type, and the **reminder purpose** (what the current or next reminder is for:
  "Plan a gift or a call", "Get the gift ready", "Send your wishes today") with the date of the next reminder.
- **Your reminder schedule** summary per relationship type with a link to edit it.

## Database functions

| Function | Use |
|---|---|
| `birthday_on(month, day, year)` | Date a birthday is observed in a year (29 Feb → 28 Feb in non-leap years). |
| `next_birthday(month, day, from)` | Next occurrence on or after `from`. |
| `local_date(tz, at default now())` | Calendar date in an IANA timezone. |
| `valid_birthday_schedules(jsonb)` | Schedule validation used by the CHECK constraint. |
| `upcoming_birthdays(p_within_days default 365)` | The signed-in user's list: contact, next birthday, days until, age, the reminder due now and the next reminder. `SECURITY INVOKER`, so RLS applies. |
| `birthday_reminders_due(p_on default null)` | Birthday reminders due on each user's local today (or `p_on`), honouring `notify_*` and returning the app's dedupe key. A signed-in user gets only their own; the Phase 8 scheduler calls it with the service role to get everyone's. |

Call them from the app with `supabase.rpc('upcoming_birthdays', { p_within_days: 30 })`.
Anonymous visitors cannot execute any of them.

## Tests

- `src/utils/birthdays.test.ts`: catch-up, purpose text, 29 Feb (both kinds of year), unknown birth year, window, schedule validation.
- `src/utils/reminders.test.ts`: spec scenarios 2, 3 and 4 in the reminder engine.
- `supabase/tests/database/birthdays.test.sql` (46 checks): date helpers, leap years, year boundary, timezones, schedule validation,
  scenarios 2–4, catch-up, preferences, the calendar function and privacy.
- `src/services/supabaseStore.integration.test.ts`: custom schedules round-trip through `reminder_preferences`, invalid ones come back as a readable
  message, and the database and app agree on every date, days remaining, age and due-reminder key for a user in Asia/Kolkata.
