# Architecture

## Overview

```
 Browser (React + Vite)                         Supabase
┌───────────────────────────────┐            ┌──────────────────────────────┐
│ pages/  ──► hooks/useAppData  │            │ Auth (email + password)      │
│               │               │   HTTPS    │ Postgres + Row Level Security│
│               ▼               │ ─────────► │  profiles, contacts, …       │
│        services/DataStore     │            │ Edge Function: send-reminders│
│        ├─ localStore (demo)   │            │   ▲ pg_cron + pg_net, hourly │
│        └─ supabaseStore       │            │   └─► Resend (email)         │
│ utils/ reminder engine (pure) │            └──────────────────────────────┘
└───────────────────────────────┘
```

## Layers

| Layer | Folder | Responsibility |
|---|---|---|
| Pages | `src/pages` | One component per route. Read state from hooks, render components. |
| Components | `src/components` | Reusable UI (`ui/`), app shell (`layout/`), domain widgets. |
| Hooks | `src/hooks` | `useAuth` (session), `useAppData` (all user data + actions), `useContactInsights` (derived check-in status). |
| Services | `src/services` | `DataStore` interface. All reads and writes go through it. |
| Utils | `src/utils` | Pure, tested logic: dates, check-ins, birthdays, reminder engine, contact validation and directory search (`contacts.ts`). No React, no I/O. |
| Types | `src/types` | Domain types matching the database columns. |

## Why a `DataStore` interface

The UI talks only to a `DataStore`. `localStore` implements it with `localStorage` (demo mode);
`supabaseStore` implements it with Supabase Auth and PostgREST. `src/services/index.ts` picks one
from `VITE_DATA_MODE` and shows a configuration error on the login page instead of silently
falling back if Supabase mode is misconfigured.

## Security model (Supabase mode)

- The browser holds the publishable key and the signed-in user's JWT, nothing else.
- Row Level Security restricts every table to `user_id = auth.uid()`; the `userId` arguments in
  the store are for inserts and query plans, not the security boundary.
- Composite foreign keys `(contact_id, user_id) → contacts (id, user_id)` stop cross-account links.
- Column-level grants: users can only change contact fields (never `user_id` or timestamps) on contacts, `display_name`/`timezone` on profiles and
  `read_at`/`completed_at` on notifications. Email delivery status is server-only.
- Notifications are created only by the database (`refresh_my_notifications()` for the signed-in user,
  `generate_notifications()` for the hourly scheduler); clients cannot insert, rewrite or delete them.
  Realtime pushes changes to the user's own rows so the unread badge stays live.
- Signup bootstrap (profile + preferences) runs in a `security definer` trigger on `auth.users`.
- Defence in depth (Phase 9): no `TRUNCATE` for clients, nothing for `anon`, closed default privileges,
  security headers with a strict Content-Security-Policy. `security.test.sql` checks these rules
  for every table, policy and function. See [Security](security.md).

## Auth flows

| Flow | How |
|---|---|
| Sign in / sign up | One button, **Continue with Google**: `auth.signInWithOAuth({ provider: 'google' })` with the PKCE flow and `prompt=select_account`. Google returns to `/`, where the client exchanges the code for a session. The first sign-in creates the account; `handle_new_user()` takes the name from Google's `full_name`/`name`. Before leaving, the app checks `/auth/v1/settings` and explains if the Google provider is off. |
| Timezone | Google sends none, so the browser timezone is kept in `sessionStorage` across the redirect and set on a profile created in the last 15 minutes that is still on the UTC default. |
| Cancelled sign-in | Supabase returns `?error_description=…`; the sign-in page shows it. |
| Sign out | `signOut`; `onAuthStateChange` keeps tabs in sync and refreshes tokens. |
| Demo mode | No Google: **Explore the demo** opens a browser-only account per name, seeded with example people. |
| Email + password | Removed from the app (old `/signup`, `/forgot-password`, `/reset-password` links go to `/login`). `signUp`/`signIn` stay on the `DataStore` for the automated tests only. |

## Why the reminder engine is pure

`src/utils/reminders.ts` takes contacts, gifts, preferences and a calendar date and
returns reminder candidates with dedupe keys. The demo store uses it. In Supabase mode the same
rules run in Postgres (`notification_candidates()`), so the app's refresh and the hourly scheduled
Edge Function create identical reminders; an integration test checks both produce the same
types, text and keys. See [notifications.md](notifications.md).

## Scheduled reminders and email

Reminders must also arrive when nobody has the app open. pg_cron runs `invoke_send_reminders()` every
hour (minute 5); it reads the function URL and a shared `CRON_SECRET` from Supabase Vault and calls the
`send-reminders` Edge Function through pg_net. The function generates reminders for every user, then
sends each user at most one daily digest through Resend at their chosen local hour, claiming rows so
overlapping runs never send twice. Email stays off (dry run) until `EMAIL_SENDING_ENABLED=true`.
The function's logic is plain TypeScript with injected database and mailer, so the same code runs in
the Edge Runtime, in unit tests with fakes and in an integration test against a real database.
See [email-reminders.md](email-reminders.md).

## Routes

| Path | Page |
|---|---|
| `/login` | Sign in with Google (demo button in demo mode) |
| `/` | Dashboard |
| `/people` | People directory |
| `/people/new`, `/people/:id/edit` | Add / edit contact |
| `/people/:id` | Contact profile + timeline + gifts |
| `/interactions` | Interaction history |
| `/birthdays` | Birthday calendar |
| `/gifts` | Gift planner |
| `/notifications` | Notifications |
| `/settings` | Profile, notifications, rhythm |

## Request flow: logging an interaction

1. User submits `LogInteractionModal` (or edits / deletes an entry on an `EditableTimeline`).
2. `useAppData.logInteraction` / `updateInteraction` / `deleteInteraction` → the matching `DataStore` method.
3. Store writes the interaction and recomputes `last_contacted_at = greatest(typed date, latest interaction)`
   for every affected person; logging also completes that person's open overdue reminder.
4. The store returns the changed contacts; state updates and `getCheckInInfo` recomputes the next check-in and status everywhere.

In Supabase mode step 3 is the `interactions_after_change` Postgres trigger, so it is atomic and enforced server-side.
`contacts.next_checkin_on` is a stored generated column. See [relationship-tracking.md](relationship-tracking.md).
