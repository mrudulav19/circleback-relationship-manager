# In-app notifications

Phase 7. Reminders are created by the database, shown in a notification centre and behind a bell
with an unread badge, and can be marked read or done. Email delivery (Resend) and the hourly schedule
that runs while nobody has the app open are Phase 8: see [email-reminders.md](email-reminders.md).

## Where reminders come from

| Mode | Who generates | When |
|---|---|---|
| Supabase | `refresh_my_notifications()` (Postgres, `SECURITY DEFINER`) for the signed-in user | On sign-in, after any change to people, gifts or preferences (debounced), when the local date rolls over, and when the tab becomes visible again |
| Supabase, scheduled | `generate_notifications()` for every user, called by the `send-reminders` Edge Function (pg_cron, service role) | Hourly at minute 5, so reminders arrive with the browser closed |
| Demo | `localStore.refreshNotifications()` with the same rules in TypeScript (`src/utils/reminders.ts`) | Same triggers as above |

`notification_candidates(p_user, p_on)` decides what is due. It reuses `birthday_reminders_due()`
(Phase 5) and the gift rules of `gift_preparation()` (Phase 6) and adds overdue check-ins. Titles,
bodies and dedupe keys match the TypeScript engine exactly; an integration test creates a mix of
people and gifts and checks the database produces the same reminders as the app predicts.

| Type | Due when | Example |
|---|---|---|
| `checkin_overdue` | `next_checkin_on` is before the user's local today | Time to reach out to Ava · Your check-in was due Jun 10 (5 days ago). |
| `upcoming_birthday` | The person's closest due schedule rule is an upcoming-birthday rule | Dee's birthday is in 7 days · Jun 22 (turning 36). A good moment to plan a gift or a call. |
| `gift_preparation` | The closest due rule is a gift rule | Get Eli's gift ready · Birthday tomorrow. 2 gift ideas not yet purchased: Book and Mug. |
| `birthday_today` | The birthday is today | It's Fay's birthday today 🎉 · Send Fay your wishes (turning 26). Don't forget the gift: Scarf. |

The text is frozen when the reminder is created, so it reads as it did that day.

## Rules

- **Timezones.** "Today" is the user's local date (`local_date(profiles.timezone)`), never the server's.
  `due_on` stores that date. A user in Kiritimati (UTC+14) gets a birthday reminder a day before a user
  in Pago Pago (UTC−11) does for the same birthday.
- **No duplicates.** Every reminder has a `dedupe_key` and `(user_id, dedupe_key)` is unique; inserts use
  `on conflict do nothing`, so overlapping runs (app + scheduler, two tabs) are safe.
  - Check-in: `checkin_overdue:<contact>:<missed next check-in date>`: one per missed cycle, not one a day.
  - Birthday: `<type>:<contact>:<birthday>-d<days before>`: one per rule per year.
- **Missed reminders still show once.** A check-in reminder appears whenever the overdue date is seen
  first, however late. For birthdays the closest rule whose day has arrived fires (the Phase 5 catch-up):
  a 7-day reminder missed on day 7 still appears on day 5, once. Turning a preference back on brings the
  currently due reminder, once.
- **Preferences.**
  - `notify_checkins`, `notify_birthdays` (upcoming + today), `notify_gifts` turn each type on or off.
  - `in_app_enabled = false`: new reminders are not listed in the app (`in_app = false`), but are still
    created when email is on, so they can still be emailed.
  - `email_enabled = false`: reminders are created for the app with `email_status = 'skipped'` (spec scenario 6).
    With email on they are `pending` until the daily email sends them (`sent` / `failed`, or `skipped` with a reason).
  - Both off: nothing is created.
- **Completing.** The user marks a reminder done (and can reopen it). Done also marks it read. The database
  completes reminders on its own when:
  - an interaction is logged for that person (check-in reminders, Phase 4 trigger);
  - a gift for that birthday is purchased or given (gift reminders, Phase 6 trigger);
  - a check-in reminder no longer applies: the last-contact date moved (typed on the form) or the interval
    changed, so that missed date is not the overdue one any more (checked on every generation run).
- **Read status.** Unread = not read and not done. The badge, the tab title "(3) CircleBack" and the
  Unread tab use this. "Mark all read" marks every reminder read.

## Security

- Clients cannot insert, delete or rewrite notifications: the insert/delete policies and privileges are
  gone and only `read_at` / `completed_at` can be updated (column grant). Deleting would also free the
  dedupe key and bring the reminder back, so there is no delete.
- `generate_notifications()` runs as its owner and is executable by the service role only.
  `refresh_my_notifications()` always uses `auth.uid()` and the user's own local date: a user cannot
  generate reminders for someone else or for another day.
- `notification_candidates()` is `SECURITY INVOKER`: a signed-in user previewing it sees only their own rows.
- Email delivery columns (`email_status` beyond the initial value, `email_sent_at`, `email_error`) are
  server-only.

## Live updates

`notifications` is in the `supabase_realtime` publication. The app subscribes to its own rows
(Realtime applies the same RLS policies) and re-reads the list when one is created or changed, so
reminders created by the Phase 8 scheduler, or marked done in another tab, show up without a reload.

## UI

- **Bell** in the sidebar (desktop) and the top bar (mobile) with the unread count; it opens the five
  newest open reminders with "Done" and "Mark all read".
- **Notifications page**: Open / Unread / Completed tabs with counts, filters for check-ins, birthdays and
  gifts, grouped by day (Today, Yesterday, Earlier this week, Earlier). Opening a reminder marks it read
  and goes to the person. Each shows its email status. A banner explains when in-app reminders are off.
- Marking read or done updates the badge at once (optimistic) and then re-reads the stored state.

## Tests

- `supabase/tests/database/notifications.test.sql` (45 checks): text for every type, spec scenarios 1–4,
  scenario 6 (in-app half), dedupe across repeated and overlapping runs, next-day runs, catch-up, stale
  check-ins, every preference combination, timezones, privileges (no insert/delete/rewrite, service-role
  only generation, no previews of other users) and the Realtime publication.
- `src/services/supabaseStore.integration.test.ts`: database and app produce identical reminders; refresh
  twice gives no duplicates; email off → `skipped`; in-app off → not listed; clients cannot insert, delete
  or forge; read/done/reopen; Realtime delivers a change to a subscribed client.
- `src/services/localStore.test.ts`: the demo store follows the same rules.
- `src/utils/notifications.test.ts`: tabs, filters, grouping by day, stale check-in detection.

## Applying the migration

```powershell
npx supabase db push --remote
```

No settings change is needed on the hosted project: Realtime is on by default and the migration adds the
table to its publication.
