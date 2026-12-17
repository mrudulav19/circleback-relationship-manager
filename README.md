<div align="center">

# CircleBack

### Personal Relationship Manager

**Remember people. Celebrate moments. Stay connected.**

CircleBack is a calm, personal space for keeping in touch with the people who matter.
It nudges you to check in with friends and family, remembers birthdays, saves gift ideas
for the right moment, and keeps a gentle timeline of your conversations.

![Dashboard](screenshots/02-dashboard.png)

</div>

---

## Status

| Phase | Scope | Status |
|---|---|---|
| 1 | Project setup, design system, all pages, reminder engine, demo data store | ✅ Done |
| 2 | Supabase schema, RLS, Supabase Auth, `supabaseStore` | ✅ Done |
| 3 | People directory on Supabase: full contact CRUD, validation, search and filters | ✅ Done |
| 4 | Relationship tracking and interaction history on Supabase | ✅ Done |
| 5 | Birthday calendar and reminders on Supabase | ✅ Done |
| 6 | Gift planner on Supabase | ✅ Done |
| 7 | In-app notifications from the database | ⏳ |
| 8 | Scheduled Edge Function + Resend email | ⏳ |
| 9 | Security tests, RLS tests, bug fixing | ⏳ |
| 10 | Deployment (Vercel) and final docs | ⏳ |

> **Two data modes, one UI.** Every read and write goes through a `DataStore` interface.
> `VITE_DATA_MODE=local` runs a browser-only demo with fictional people (no backend needed).
> `VITE_DATA_MODE=supabase` uses real accounts, Postgres and Row Level Security.
> See [Known limitations](#known-limitations).

## Features

- **Dashboard**: people count, check-ins due today, overdue contacts, birthdays in the next 30 days, gift preparation, recent interactions.
- **People directory**: add, view, edit and delete people with every field (name, relationship, closeness, email, phone, birthday with optional year, last contact, check-in interval, interests, notes). Search across name, email, phone, interests and notes (accent-insensitive). Filter by relationship, check-in status, closeness, birthday window and interest; sort by attention, name, closeness, recency, next birthday or date added. Filters live in the URL, so a filtered view can be bookmarked. Validation matches the database constraints, with a duplicate-name warning, chip input for interests and a delete confirmation that says what will be removed. See [People directory](docs/people-directory.md).
- **Relationship tracker**: per-person check-in interval with customizable per-relationship defaults (close friends 14 days, family 30, friends 30, colleagues 60, acquaintances 90), optionally applied to everyone still on the old default. Next check-in = last contact + interval; status is *On track*, *Due soon* or *Overdue*, with a progress bar through the interval on each profile. See [Relationship tracking](docs/relationship-tracking.md).
- **Interaction history**: log calls, messages, video calls, meetings and other, from the history page or one-tap quick-log buttons on a profile. Edit (including moving to another person) and delete with confirmation. Every change recalculates the last-contact date and next check-in in a database trigger, and logging resolves an open overdue reminder. A per-person timeline plus a history page with month groups, 30-day summary, search and filters by person, type and period.
- **Birthday calendar**: annual recurrence, unknown birth years, leap-day birthdays (observed on 28 Feb in non-leap years) and timezone-aware dates. Month grid plus a 30-day / 3-month / 12-month list filterable by relationship, showing name, date, days remaining, relationship type, reminder purpose and the next reminder date. Per-relationship reminder schedules (defaults from the spec) are customisable and stored in `reminder_preferences`; missed reminder days are caught up once. The same rules run in Postgres (`upcoming_birthdays()`, `birthday_reminders_due()`) for the Phase 8 scheduler. See [Birthday calendar and reminders](docs/birthday-reminders.md).
- **Gift planner**: gift ideas per person with description, estimated price, notes, occasion and date added; idea → planned → purchased → given with purchase and gift dates; search and per-person filter; gift preparation for birthdays in the next 30 days (ready / ideas / nothing yet, with the gift reminder date); gift-aware reminders that complete themselves when the gift is bought; gift history by year. The same rules run in Postgres (`gift_preparation()`). See [Gift planner](docs/gift-planner.md).
- **Notifications**: check-in overdue, upcoming birthday, gift preparation and birthday today; read/unread, mark completed, duplicate prevention, email delivery status.
- **Settings**: display name, timezone, in-app and email toggles, per-type toggles, check-in defaults and editable birthday reminder schedules.
- Responsive layout: sidebar on desktop, bottom navigation on mobile.

## Screenshots

| | |
|---|---|
| ![People](screenshots/03-people.png) | ![Contact profile](screenshots/04-contact-profile.png) |
| ![Birthdays](screenshots/06-birthdays.png) | ![Gift planner](screenshots/07-gifts.png) |
| ![Interaction history](screenshots/05-interactions.png) | ![Edit an interaction](screenshots/13-edit-interaction.png) |
| ![Notifications](screenshots/08-notifications.png) | ![Login](screenshots/01-login.png) |

<p align="center">
  <img src="screenshots/11-mobile-dashboard.png" width="260" alt="Mobile dashboard" />
  <img src="screenshots/12-mobile-people.png" width="260" alt="Mobile people" />
</p>

All people in the screenshots are fictional demo data.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Styling | Tailwind CSS v4, self-hosted Inter + Fraunces fonts, lucide icons |
| Routing | React Router |
| Database / Auth | Supabase PostgreSQL, Supabase Auth, Row Level Security, pgTAP tests |
| Scheduled jobs | Supabase Edge Functions + `pg_cron` *(Phase 8)* |
| Email | Resend *(Phase 8)* |
| Tests | Vitest |
| Hosting | Vercel |

All services have free tiers that cover a personal project.

## Getting started

Requirements: Node.js 20+ and npm.

```bash
git clone https://github.com/<your-username>/circleback-relationship-manager.git
cd circleback-relationship-manager
npm install
cp .env.example .env        # demo mode needs no real values
npm run dev                 # http://localhost:5173
```

**Demo mode** (`VITE_DATA_MODE=local`, the default): create an account with any email and an
8+ character password. Demo accounts are seeded with fictional people positioned around today's
date, so every screen has something to show. Data stays in this browser.

**Supabase mode**: create a free Supabase project, apply the migrations and set three variables.
Full steps in [docs/supabase-setup.md](docs/supabase-setup.md); the short version:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --remote     # --remote = your linked hosted project
```

```dotenv
# .env
VITE_DATA_MODE=supabase
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Then add `http://localhost:5173/**` under Authentication → URL Configuration → Redirect URLs.

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm test` | Run the unit tests (reminder engine, contacts, interactions, demo store) |
| `npm run db:start` | Start a local Supabase stack in Docker and apply migrations |
| `npm run db:test` | Run the pgTAP database tests (RLS, triggers, constraints) |
| `npm run test:integration` | End-to-end tests of `supabaseStore` against a local stack (see setup doc) |
| `npm run typecheck` | Type-check the project |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the production build |

## Project structure

```
circleback-relationship-manager/
├── public/                  static assets (favicon)
├── src/
│   ├── components/
│   │   ├── ui/              Button, Card, Field, Badge, Modal, Avatar…
│   │   ├── layout/          App shell, sidebar, mobile nav
│   │   ├── contacts/        ContactForm, ContactCard, closeness picker
│   │   ├── interactions/    Log modal, timeline
│   │   └── gifts/           Gift form, gift card, gift preparation list, delete dialog
│   ├── pages/               one file per route
│   ├── hooks/               useAuth, useAppData, useContactInsights
│   ├── services/            DataStore interface, supabaseStore, localStore (demo) + seed
│   ├── lib/                 Supabase client, env config, helpers
│   ├── types/               domain types (mirror the database schema)
│   └── utils/               dates, check-ins, interactions, contacts, birthdays, gifts, reminder engine (+ tests)
├── supabase/
│   ├── config.jsonc         local stack + auth settings
│   ├── migrations/          SQL schema, triggers, RLS policies
│   ├── templates/           branded auth emails (confirm, reset, magic link…)
│   ├── tests/database/      pgTAP tests
│   └── functions/           Edge Functions (Phase 8)
├── screenshots/
├── docs/                    architecture, reminder logic, database schema
├── .env.example
├── vercel.json              SPA rewrites
└── vite.config.ts
```

## Documentation

- [Architecture](docs/architecture.md)
- [Reminder logic](docs/reminder-logic.md)
- [Supabase setup](docs/supabase-setup.md)
- [Database schema and RLS](docs/database-schema.md)
- [People directory](docs/people-directory.md)
- [Relationship tracking and interaction history](docs/relationship-tracking.md)
- [Birthday calendar and reminders](docs/birthday-reminders.md)
- [Git workflow](docs/git-workflow.md)

## Test scenarios

`src/utils/reminders.test.ts` covers the reminder rules; `src/utils/contacts.test.ts` covers contact validation, search, filters and sorting; `supabase/tests/database/rls.test.sql` and
`src/services/supabaseStore.integration.test.ts` cover the database and security rules:

| # | Scenario | Covered by |
|---|---|---|
| 1 | Last contact 35 days ago, 30-day interval → overdue | unit test + database test (`next_checkin_on`) + integration test |
| 2 | Best friend birthday in 7 days → preparation reminder | unit test + database test (`birthday_reminders_due`) + integration test |
| 3 | Best friend birthday tomorrow → gift preparation reminder | unit test + database test (`birthday_reminders_due`, `gift_preparation`) + integration test; buying the gift completes the reminder |
| 4 | Birthday today → birthday notification | unit test + database test + integration test |
| 5 | Logging a call updates last contact and next check-in | unit test + demo store test + database trigger test + integration test |
| 6 | Email off → in-app continues, email stops | integration test (`email_status = skipped`); delivery in Phase 8 |
| 7 | Two users cannot see each other's data | RLS: pgTAP tests + integration test (read, update, delete, insert, cross-linking) |

Relationship tracking: `supabase/tests/database/interactions.test.sql` checks the last-contact triggers for log, edit, move and delete, the generated next check-in, date validation, read-only columns and interval defaults; `src/services/localStore.test.ts` checks the demo store follows the same rules.

Gift planner: `supabase/tests/database/gifts.test.sql` checks trimming, status dates in the owner's timezone, price/date constraints, server-only columns, completing gift reminders, `gift_preparation()` readiness rules and privacy; `src/utils/gifts.test.ts` and `localStore.test.ts` check the same rules in the app; the integration test checks the database and the app agree.

Birthdays: `supabase/tests/database/birthdays.test.sql` checks recurrence, 29 Feb in leap and non-leap years, the new-year boundary, timezones, schedule validation, catch-up and privacy; the integration test checks that the database and the app agree on every date and reminder.

People directory: `supabase/tests/database/contacts.test.sql` checks normalisation, field constraints and read-only ownership columns; the integration test runs full create, read, update and delete with every field.

Also tested: leap-day birthdays, year rollover, timezone-aware "today", dedupe keys, per-type preferences.

## Known limitations

- **Demo mode** keeps accounts and data in the browser's `localStorage` and does **not** store passwords securely. It exists so the UI can be explored without a backend. Use Supabase mode for real data.
- Reminders are generated when the app is open. Server-side scheduling (works with the browser closed) arrives in Phase 8.
- No reminder emails are sent yet. Notifications show "Email queued" or "Email off" depending on your settings. (Supabase Auth does send sign-up and password-reset emails.)

## Deployment

The app is a static Vite build. On Vercel: import the repository, framework preset **Vite**,
build command `npm run build`, output `dist`. `vercel.json` rewrites all routes to `index.html`.
Add `VITE_DATA_MODE`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel → Project → Settings → Environment Variables,
and add the Vercel URL to Supabase's Site URL and Redirect URLs.

## Security and privacy

- `.env`, keys and tokens are git-ignored; only `.env.example` with placeholders is committed.
- Only the Supabase **publishable** (anon) key reaches the browser; the app refuses to start with a secret/service-role key. Secret keys and the Resend key stay in Edge Function secrets.
- Row Level Security on every table limits each user to their own rows; anonymous visitors have no table access.
- Foreign keys include `user_id`, so nobody can attach an interaction, gift or notification to another user's contact.
- Never commit real contact data. The seed data is fictional.

## License

MIT
