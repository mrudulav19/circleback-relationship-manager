# Architecture

## Overview

```
 Browser (React + Vite)                         Supabase (Phase 2+)
┌───────────────────────────────┐            ┌──────────────────────────────┐
│ pages/  ──► hooks/useAppData  │            │ Auth (email + password)      │
│               │               │   HTTPS    │ Postgres + Row Level Security│
│               ▼               │ ─────────► │  profiles, contacts, …       │
│        services/DataStore     │            │ Edge Function: send-reminders│
│        ├─ localStore (Ph. 1)  │            │   ▲ pg_cron, daily/hourly    │
│        └─ supabaseStore (Ph.2)│            │   └─► Resend (email)         │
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
| Utils | `src/utils` | Pure, tested logic: dates, check-ins, birthdays, reminder engine. No React, no I/O. |
| Types | `src/types` | Domain types matching the database columns. |

## Why a `DataStore` interface

Phase 1 ships the full UI before the backend exists. The UI talks to a `DataStore`;
`localStore` implements it with `localStorage`. Phase 2 adds `supabaseStore` with the
same methods. Switching is one line in `src/services/index.ts`, driven by `VITE_DATA_MODE`.

## Why the reminder engine is pure

`src/utils/reminders.ts` takes contacts, gifts, preferences and a calendar date and
returns reminder candidates with dedupe keys. The browser uses it now; the scheduled
Edge Function will run the same rules (ported to Deno) so in-app and email reminders
always agree.

## Routes

| Path | Page |
|---|---|
| `/login`, `/signup`, `/forgot-password` | Auth |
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

1. User submits `LogInteractionModal`.
2. `useAppData.logInteraction` → `DataStore.logInteraction`.
3. Store inserts the interaction, moves `last_contacted_at` forward (never backwards), and completes the open overdue reminder for that person.
4. State updates; `getCheckInInfo` recomputes the next check-in and status everywhere.

In Phase 2 step 3 becomes a Postgres trigger, so it is atomic and enforced server-side.
