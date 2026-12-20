# Security

How CircleBack keeps each person's relationships private, what the Phase 9 review checked, what
it found and fixed, and the settings to check on a hosted Supabase project.

## Threat model

| Who | Can reach | Must not be able to |
|---|---|---|
| Anonymous visitor | the static app, Supabase Auth sign-up/sign-in, the REST API with the publishable key | read or call anything in the database |
| Signed-in user | the REST API and Realtime as `authenticated`, two `SECURITY DEFINER` functions | read, change, delete or link to another user's rows; write server-managed columns (email status, scheduler bookkeeping, derived dates); create or forge notifications |
| The hourly scheduler | Edge Function `send-reminders` with the service role, behind `CRON_SECRET` | be triggered by anyone without the secret |
| A page that frames or injects into the app | the browser | run script, load the app in a frame, send data to other origins |

## Layers

**Database (Supabase mode).**

- Row Level Security on every table; every policy is `to authenticated` and scoped to `(select auth.uid())`, and every `UPDATE` policy checks the new row too.
- Column grants: clients can only insert and update the columns a person types. Ownership, audit, derived and email-delivery columns are read-only to them.
- Composite foreign keys `(contact_id, user_id)`: an interaction, gift or notification can only point at the owner's own contact.
- Notifications are written by the database only (`refresh_my_notifications()`, `generate_notifications()`); clients can mark them read or done.
- `anon` has no privilege on any table, column, sequence or function in `public`.
- Every function pins `search_path`. Signed-in users can call exactly two `SECURITY DEFINER` functions, both scoped to `auth.uid()` and taking no user id. Scheduler and email functions are service-role only; configuring and firing the scheduler is owner-only.
- Defaults for future objects: a new table or function in `public` grants nothing to `anon` or `PUBLIC`, and no `TRUNCATE`/`REFERENCES`/`TRIGGER` to `authenticated`.

**Edge Function.** Deployed without JWT verification; every request needs `CRON_SECRET` (at least 32 characters, compared in constant time). Real email is off until `EMAIL_SENDING_ENABLED=true`, and `EMAIL_ALLOWED_RECIPIENTS` limits who can be emailed. Email HTML escapes every user-supplied value, and links only accept `http(s)` `APP_URL`s.

**Browser.**

- Only the publishable key ships to the browser; the app refuses to start with a secret or service-role key.
- React escapes all rendered text; the code has no `dangerouslySetInnerHTML`, `eval` or `javascript:` links (enforced by `npm run lint`).
- `vercel.json` sends these headers on every response. `npm run preview` serves the same ones, so a violation shows up before deploying.

| Header | Value and why |
|---|---|
| `Content-Security-Policy` | `default-src 'self'`; scripts only from the app's own files; `connect-src` only the app and `*.supabase.co` (HTTPS and WebSocket); no plugins, no framing (`frame-ancestors 'none'`), forms and `<base>` limited to the app. Inline styles are allowed (React `style` props and the select arrow `data:` image). |
| `Strict-Transport-Security` | two years, subdomains included |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` (older browsers; CSP covers newer ones) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | camera, microphone, geolocation, payment and USB off |
| `Cross-Origin-Opener-Policy` | `same-origin` |

With a Supabase custom domain, add it to `connect-src` in `vercel.json`.

**Repository.** `.env` and key files are git-ignored. Only `.env.example` with placeholders is committed. Seed data and screenshots use fictional people. CI runs `npm audit --omit=dev --audit-level=high` on every pull request.

## Phase 9 review: findings and fixes

| # | Finding | Severity | Fix |
|---|---|---|---|
| 1 | Supabase's default privileges had left `TRUNCATE`, `REFERENCES` and `TRIGGER` on every table for `authenticated`. `TRUNCATE` ignores RLS, so a session as `authenticated` could empty a table for **all** users. The REST API, GraphQL and Realtime cannot issue `TRUNCATE`, so the app was not exploitable, but one future RPC or extension would have made it so. | Medium (latent) | Revoked in migration `20261217700000_security_hardening.sql`; checked by `security.test.sql`, including an actual `TRUNCATE` attempt. |
| 2 | Clients still held `INSERT`/`DELETE` on `profiles` and `reminder_preferences` (refused by RLS, since no policy exists). | Low | Revoked: those rows are created by the signup trigger only. |
| 3 | Inserting a contact or interaction could set `created_at`, `updated_at` and `last_contacted_manual` directly. | Low | Insert grants limited to the typed columns (plus `id`). |
| 4 | Five pure helper functions (`valid_interests`, `normalize_interests`, `is_valid_timezone`, `valid_checkin_defaults`, `set_updated_at`) were executable by `anon`. | Info | Revoked from `anon`. `set_updated_at` is revoked from clients too. |
| 5 | New tables and functions would inherit grants to `anon`/`PUBLIC`. | Low | Default privileges changed; `security.test.sql` creates a probe table and function to prove it. |
| 6 | Dialogs had no accessible name, the mobile menu could not be closed with Escape, and settings switches were not tied to their labels. | Accessibility | `aria-labelledby` on dialogs and switches, Escape closes the menu, and e2e tests cover them. |
| 7 | A very long name made pages scroll sideways on phones. | Bug | Grids use `minmax(0, 1fr)` tracks and long words wrap. The e2e test adds a 95-character name and checks every page. |

The audit also confirmed these, and the suites now hold them: RLS on every table, no
blanket policies, pinned `search_path` everywhere, service-only email and scheduler functions,
the Vault and `pg_cron` schemas out of clients' reach, only `notifications` on Realtime, CR/LF in
names collapsed by the database (no email header injection), constant-time secret comparison in
the Edge Function and `npm audit` clean.

## Hosted project checklist

`supabase/config.jsonc` is for the local stack. Set these in the dashboard of the hosted project:

- **Authentication → Sign In / Providers → Email**: turn off **Allow new users to sign up**. People sign in with Google only, so nobody should be able to create a password account through the API. If you ever turn email sign-in back on, also turn on **Confirm email** and **Secure email change**, and set a minimum password length of 8.
- **Authentication → Sign In / Providers → Google**: the OAuth client's JavaScript origins are only your own origins; its client secret lives only in Supabase.
- **Authentication → URL Configuration**: Site URL and Redirect URLs are only your own origins (`http://localhost:5173/**` and `https://<your-app>.vercel.app/**`). Never use a wildcard domain.
- **Authentication → Rate Limits**: keep the defaults or lower them. Sign-in and email sending are rate limited per IP.
- **Edge Functions → Secrets**: `CRON_SECRET` is 64 random hex characters (`openssl rand -hex 32`). Do not reuse it anywhere else.
- **Database → Advisors → Security Advisor**: should report no errors. The pgTAP suite checks the same rules locally.
- **API keys**: only the publishable key goes into Vercel (Production environment only). `npm run check:deploy -- <url>` confirms no secret key is in the public bundle. If a secret key ever leaks, rotate it in **Project Settings → API Keys**.

## Reporting a vulnerability

See [SECURITY.md](../SECURITY.md).
