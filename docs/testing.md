# Testing

CircleBack is tested at five layers. All of them run in CI on every pull request
(`.github/workflows/ci.yml`), and all of them run on a laptop.

| Layer | Command | What it covers | Count |
|---|---|---|---|
| Lint | `npm run lint` | [oxlint](https://oxc.rs): correctness, React hooks rules, accessibility, no `eval`/`innerHTML`/`javascript:` URLs | all of `src`, `supabase/functions`, `e2e`, `scripts` |
| Unit | `npm test` | Pure logic (reminder engine, birthdays, gifts, contacts, interactions, notifications), the demo store, the Edge Function's handler, email rendering and Resend client, and the **spec scenario suite** (`src/scenarios.test.ts`), and the deployment check (`scripts/check-deployment.test.mjs`) | 205 tests |
| Database | `npm run db:test` | pgTAP against a real Postgres: schema, constraints, triggers, RLS, reminder functions, scheduler, and the **security invariants suite** (`security.test.sql`) | 332 checks in 8 files |
| SQL lint | `npm run db:lint` | `plpgsql_check` over every function | all schemas |
| Integration | `npm run test:integration` | `supabaseStore` through real Supabase Auth, REST and Realtime, and the scheduler against a real database (Resend faked) | 33 tests |
| End to end | `npm run test:e2e` | Playwright drives the production build in Chromium at desktop and phone sizes, with production security headers | 10 tests × 2 viewports |

## Running everything locally

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build

# Database layers (Docker must be running)
npx supabase start            # first run downloads the images
npm run db:lint
npm run db:test
eval "$(npx supabase status -o env | grep -E '^(API_URL|PUBLISHABLE_KEY|SECRET_KEY)=')"
SUPABASE_TEST_URL=$API_URL SUPABASE_TEST_KEY=$PUBLISHABLE_KEY SUPABASE_TEST_SECRET_KEY=$SECRET_KEY npm run test:integration
npx supabase db reset         # the pgTAP suites expect an empty database; integration tests leave users behind

# Browser
npx playwright install chromium   # once
npm run test:e2e
```

On Windows PowerShell, set the integration variables with `$env:SUPABASE_TEST_URL = "http://127.0.0.1:54321"`
(and the keys from `npx supabase status`) before `npm run test:integration`.

## The spec's seven scenarios

Each scenario is tested in the browser's demo store, in the database and through the real API:

| # | Scenario | Demo store / UI | Database (pgTAP) | Real API (integration) |
|---|---|---|---|---|
| 1 | Last contact 35 days ago, 30-day interval → overdue | `scenarios.test.ts` #1, e2e "scenario 1 + 5" | `interactions.test.sql`, `notifications.test.sql` | "scenario 1 + 5" |
| 2 | Best friend birthday in 7 days → preparation reminder | `scenarios.test.ts` #2 (best friend and close family) | `birthdays.test.sql` | birthdays agree in Asia/Kolkata |
| 3 | Best friend birthday tomorrow → gift reminder | `scenarios.test.ts` #3 | `birthdays.test.sql`, `gifts.test.sql` | "scenario 3" |
| 4 | Birthday today → birthday notification | `scenarios.test.ts` #4 (every relationship type) | `birthdays.test.sql`, `notifications.test.sql` | notifications match the engine |
| 5 | Logging a call updates last contact and next check-in | `scenarios.test.ts` #5, e2e "scenario 1 + 5" (clicks through the profile) | `rls.test.sql`, `interactions.test.sql` | "scenario 1 + 5" |
| 6 | Email off → in-app continues, emails stop | `scenarios.test.ts` #6 | `notifications.test.sql`, `email.test.sql` | "scenario 6" (both suites) |
| 7 | Two users cannot see each other's data | `scenarios.test.ts` #7, e2e "scenario 7" | `rls.test.sql`, `security.test.sql` (attack attempts) | "scenario 7" + per-feature privacy tests |

## Security tests

`supabase/tests/database/security.test.sql` checks rules that must hold for **every** object, so a
future migration that forgets one fails CI:

- RLS on every table; no view bypasses RLS; every policy targets `authenticated`, scopes to `auth.uid()`, and every `UPDATE` policy checks the new row; no blanket `true` policies.
- `anon` holds no privilege on any table, column, sequence or function in `public`.
- Signed-in users have no `TRUNCATE`/`REFERENCES`/`TRIGGER`, cannot insert or delete server-created rows, cannot update ownership, audit or email-delivery columns, and cannot back-date audit columns.
- Every function pins `search_path`. Exactly two `SECURITY DEFINER` functions are callable by signed-in users, and scheduler/email functions are not.
- `auth.users`, Vault and `pg_cron` are out of reach, and only `notifications` is published to Realtime.
- A probe table and function created in the test inherit no grants to `anon`/`PUBLIC`.
- Attack attempts as a signed-in user: `TRUNCATE`, planting a contact in another account, handing a contact to someone else, logging interactions or gifts against another user's contact, back-dating, rewriting notification text, tampering with scheduler bookkeeping, changing the profile email, and silent no-op updates and deletes on someone else's rows.

The e2e suite checks the security headers on real responses and fails on any console error,
which is where the browser reports Content-Security-Policy violations.

## Bugs found in Phase 9

| Bug | Found by | Fixed in | Regression test |
|---|---|---|---|
| Signed-in role could `TRUNCATE` tables (latent; see [security.md](security.md)) | catalog audit | migration `20261217700000` | `security.test.sql` |
| Smaller grant gaps (profiles/preferences insert, audit columns, anon helpers, default privileges) | catalog audit | same migration | `security.test.sql` |
| Long names pushed Dashboard, People and Notifications sideways on phones | clicking through at 390 px | grid tracks + `overflow-wrap` in `index.css` | e2e "every page renders…" |
| Dialogs had no accessible name | lint + e2e | `Modal.tsx` | e2e uses `getByRole('dialog', { name })` |
| Escape did not close the mobile menu | lint (backdrop without keyboard handler) | `AppLayout.tsx` | e2e "keyboard" |
| Settings switches not tied to their label | lint | `Field.tsx` (`Toggle`) | lint |
| "Log a other" button label on contact profiles | e2e | `ContactProfilePage.tsx` | e2e |
