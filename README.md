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
| 2 | Supabase schema, RLS, Supabase Auth | ⏳ Next |
| 3–4 | Contacts + interactions on Supabase | ⏳ |
| 5–6 | Birthday + gift reminders on Supabase | ⏳ |
| 7 | In-app notifications from the database | ⏳ |
| 8 | Scheduled Edge Function + Resend email | ⏳ |
| 9 | Security tests, RLS tests, bug fixing | ⏳ |
| 10 | Deployment (Vercel) and final docs | ⏳ |

> **Phase 1 runs entirely in the browser.** Data is kept in `localStorage` through a
> `DataStore` interface (`src/services/localStore.ts`). Phase 2 adds a Supabase
> implementation of the same interface, so the UI does not change.
> Demo-mode limitations are listed under [Known limitations](#known-limitations-phase-1).

## Features

- **Dashboard**: people count, check-ins due today, overdue contacts, birthdays in the next 30 days, gift preparation, recent interactions.
- **People directory**: add, view, edit, delete; search by name, interest or note; filter by relationship and status; sort by attention, name, closeness or recency.
- **Relationship tracker**: per-person check-in interval with per-relationship defaults (close friends 14 days, family 30, friends 30, colleagues 60, acquaintances 90). Status is *On track*, *Due soon* or *Overdue*.
- **Interaction log**: calls, messages, video calls, meetings and other. Logging one updates the last-contact date and recalculates the next check-in, and resolves an open overdue reminder.
- **Birthday calendar**: annual recurrence, unknown birth years, leap-day birthdays (observed on 28 Feb in non-leap years), month grid and a 12-month list with days remaining and reminder purpose.
- **Gift planner**: ideas → planned → purchased → given, estimated prices, notes, preparation reminders before birthdays, gift history.
- **Notifications**: check-in overdue, upcoming birthday, gift preparation and birthday today; read/unread, mark completed, duplicate prevention, email delivery status.
- **Settings**: display name, timezone, in-app and email toggles, per-type toggles, check-in defaults and editable birthday reminder schedules.
- Responsive layout: sidebar on desktop, bottom navigation on mobile.

## Screenshots

| | |
|---|---|
| ![People](screenshots/03-people.png) | ![Contact profile](screenshots/04-contact-profile.png) |
| ![Birthdays](screenshots/06-birthdays.png) | ![Gift planner](screenshots/07-gifts.png) |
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
| Database / Auth | Supabase PostgreSQL, Supabase Auth, Row Level Security *(Phase 2)* |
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
cp .env.example .env        # Phase 1 needs no real values
npm run dev                 # http://localhost:5173
```

Create an account on the sign-up page (any email, password of 8+ characters).
New demo accounts are seeded with fictional people positioned around today's date,
so every screen has something to show.

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm test` | Run the unit tests (reminder engine) |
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
│   │   └── gifts/           Gift form, gift card
│   ├── pages/               one file per route
│   ├── hooks/               useAuth, useAppData, useContactInsights
│   ├── services/            DataStore interface + local implementation + seed
│   ├── lib/                 small helpers
│   ├── types/               domain types (mirror the database schema)
│   └── utils/               dates, check-ins, birthdays, reminder engine (+ tests)
├── supabase/
│   ├── migrations/          SQL migrations (Phase 2)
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
- [Database schema (planned)](docs/database-schema.md)
- [Git workflow](docs/git-workflow.md)

## Test scenarios

`src/utils/reminders.test.ts` covers the core rules:

| # | Scenario | Covered by |
|---|---|---|
| 1 | Last contact 35 days ago, 30-day interval → overdue | unit test |
| 2 | Best friend birthday in 7 days → preparation reminder | unit test |
| 3 | Best friend birthday tomorrow → gift preparation reminder | unit test |
| 4 | Birthday today → birthday notification | unit test |
| 5 | Logging a call updates last contact and next check-in | unit test + browser check |
| 6 | Email off → in-app continues, email stops | preference flag in Phase 1; delivery in Phase 8 |
| 7 | Two users cannot see each other's data | per-user storage in Phase 1; enforced by RLS from Phase 2 |

Also tested: leap-day birthdays, year rollover, timezone-aware "today", dedupe keys, per-type preferences.

## Known limitations (Phase 1)

- Accounts and data live in the browser's `localStorage`. Passwords are **not** stored securely. This is a UI demo, not an auth system; Supabase Auth replaces it in Phase 2.
- Password reset shows the flow but sends no email.
- Reminders are generated when the app is open. Server-side scheduling (works with the browser closed) arrives in Phase 8.
- No emails are sent. Notifications show "Email queued" or "Email off" depending on your settings.

## Deployment

The app is a static Vite build. On Vercel: import the repository, framework preset **Vite**,
build command `npm run build`, output `dist`. `vercel.json` rewrites all routes to `index.html`.
Environment variables are added in Phase 2.

## Security and privacy

- `.env`, keys and tokens are git-ignored; only `.env.example` with placeholders is committed.
- Only the Supabase **anon** key will ever reach the browser. The service-role key and Resend key stay in Edge Function secrets.
- Never commit real contact data. The seed data is fictional.

## License

MIT
