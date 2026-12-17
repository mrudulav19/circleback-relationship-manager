# Relationship tracking and interaction history

Phase 4. Covers spec sections 4D (relationship tracker) and 4G (interaction history), and test scenarios 1 and 5.

## Where the code lives

| Piece | File |
|---|---|
| Check-in maths: next date, status, last-contact derivation, progress (pure, unit-tested) | `src/utils/checkins.ts` |
| Interaction validation, filters, month grouping, summary (pure, unit-tested) | `src/utils/interactions.ts`, `src/utils/interactions.test.ts` |
| Log / edit modal, delete confirmation, editable timeline, progress bar | `src/components/interactions/*` |
| Interaction History page | `src/pages/InteractionsPage.tsx` |
| Per-contact timeline, quick log, "Staying in touch" card | `src/pages/ContactProfilePage.tsx` |
| Default intervals (and applying a new default to existing people) | `src/pages/SettingsPage.tsx` |
| Supabase reads and writes | `src/services/supabaseStore.ts` |
| Demo store (same rules, in the browser) | `src/services/localStore.ts`, `src/services/localStore.test.ts` |
| Database rules | `supabase/migrations/20261217200000_relationship_tracking.sql`, `supabase/tests/database/interactions.test.sql` |

## Check-in intervals

Each person has their own `checkin_interval_days` (1 to 730). New people start from the default for
their relationship type, set in **Settings → Relationship rhythm**:

| Relationship | Default |
|---|---|
| Close friend (best friends) | 14 days |
| Family | 30 days |
| Friend | 30 days |
| Colleague | 60 days |
| Acquaintance | 90 days |

When a default changes, Settings offers to move the people **still on the old default** for that type
to the new one (`applyCheckinInterval`). People given a custom interval keep it. The database checks
that the defaults cover every type with whole numbers from 1 to 730
(`reminder_preferences_checkin_defaults_valid`).

## Last contact and next check-in

```
last_contacted_at = greatest(last_contacted_manual, latest interaction date)
next_checkin_on   = last_contacted_at + checkin_interval_days      (NULL = never contacted = due now)
days_until        = next_checkin_on − today (user's timezone)

days_until < 0                 → Overdue
0 ≤ days_until ≤ due_soon      → Due soon   (window from Settings, default 3 days)
otherwise                      → On track
```

- `last_contacted_manual` is the date typed on the contact form ("we last spoke around …").
- Logging, editing or deleting an interaction recomputes `last_contacted_at` in a Postgres trigger, in
  the same transaction. Because the typed date is kept separately, deleting the only interaction
  falls back to the typed date (or to "not contacted yet") instead of leaving a stale date behind.
- Back-filling an old call never moves the date backwards. Typing an older date on the form does not
  hide a newer logged interaction.
- `next_checkin_on` is a stored generated column with an index, ready for the Phase 8 scheduler.
  The UI computes the same value with `nextCheckInDate()`.
- Logging an interaction (or moving one to another person) completes that person's open
  "check-in overdue" reminder.

## Interactions

Types: phone call, message, video call, meeting, other. Each stores the person, type, date and notes.

| Action | Where |
|---|---|
| Log | "Log interaction" on the history page, the profile, or one-tap quick-log buttons on the profile |
| Edit | Pencil on any timeline entry: type, date, notes, or move it to another person |
| Delete | Bin on any timeline entry, with a confirmation that explains the date is recalculated |

Rules (form, demo store and database agree): a person is required, the date cannot be in the future
(the database allows up to UTC today + 1 day, because it is already "today" somewhere) or before 1900,
notes are trimmed and limited to 5,000 characters. Clients can only update `contact_id`, `type`,
`occurred_on` and `notes`; `user_id` and timestamps are read-only (column grants). `last_contacted_manual`
and `next_checkin_on` cannot be written by clients.

## Interaction History page

`/interactions` shows the whole history grouped by month, newest first, with:

- 30-day summary: interactions, people reached, most common way to connect.
- Search across notes and names; filters by person, type and period (30 days, 3 months, 12 months).
  Person, type and period live in the URL, so the profile's **Full history** link opens
  `/interactions?person=<id>`.
- Edit and delete on every entry (always visible on touch screens, on hover with a mouse).

## Tests

| What | Where |
|---|---|
| Scenario 1 and 5, status boundaries, defaults, derivation, validation, filters, grouping, summary | `src/utils/interactions.test.ts` |
| Demo store follows the same rules as the database | `src/services/localStore.test.ts` |
| Triggers, generated column, edit/move/delete, validation, privileges, cross-user isolation (30 checks) | `supabase/tests/database/interactions.test.sql` |
| End to end through Supabase Auth and the REST API | `src/services/supabaseStore.integration.test.ts` |
