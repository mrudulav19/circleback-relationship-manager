# Scheduled reminders and email

Phase 8. Every hour a database job calls the `send-reminders` Edge Function. It creates the day's
reminders for every user, so they appear even when nobody has CircleBack open, and sends each user
one daily email through [Resend](https://resend.com). Email is **off until you switch it on**
(`EMAIL_SENDING_ENABLED=false` by default): until then every run is a dry run that reports what it
would send.

![Daily reminder email](../screenshots/15-email-digest.png)

## How it works

```
pg_cron  ──(hourly, minute 5)──►  invoke_send_reminders()  ──pg_net POST + x-cron-secret──►
send-reminders Edge Function
  1. generate_notifications()            new reminders for every user (Phase 7 rules, local date)
  2. expire_pending_emails()             skip emails that must not go out any more
  3. email_digests(claim => true)        users whose daily email is due, reminders claimed
  4. Resend POST /emails                 one digest per user, Idempotency-Key per digest
  5. record_email_result()               sent / retry later / failed / skipped
```

| Piece | Where |
|---|---|
| Hourly job, Vault-based configuration, queue functions | `supabase/migrations/20261217600000_scheduled_email.sql` |
| Edge Function (Deno) | `supabase/functions/send-reminders/` (`index.ts` wires env and clients; `handler.ts`, `scheduler.ts`, `email.ts`, `resend.ts`, `db.ts` are plain TypeScript and unit-tested) |
| Email hour setting | Settings → Notifications → Email time (`reminder_preferences.email_hour`) |
| Delivery status in the app | Each reminder shows Email queued / sent / failed / Not emailed; hover for the time or reason |

## Rules

- **One email a day, at the user's hour, in the user's timezone.** A digest is due when email is on,
  the user's local hour has reached `email_hour` (default 8:00), no digest has gone out on their local
  today (`email_last_sent_on`) and they have pending reminders. Running hourly at minute 5 means every
  timezone, including half-hour ones, is served within its hour. A reminder created after that day's
  email waits for the next day's digest, listed under "Yesterday".
- **One digest carries every pending reminder**, grouped by day, birthdays first. The subject leads with
  a single reminder or a birthday today ("It's Fay's birthday today 🎉 + 2 more reminders").
- **Preferences are checked again just before sending** (`expire_pending_emails`): an email is skipped,
  with the reason stored in `email_error`, when email was turned off (spec scenario 6), its reminder type
  was turned off, the reminder was already marked done, the account has no address, or it is more than
  two days old (so switching sending on later never mails a backlog).
- **No duplicates.**
  - The reminder itself is unique per occurrence (Phase 7 `dedupe_key`).
  - `email_digests(claim => true)` locks rows with `FOR UPDATE SKIP LOCKED` and claims them, so overlapping
    runs never pick up the same reminder. A claim older than 15 minutes counts as abandoned.
  - Each Resend request carries an `Idempotency-Key` built from user, local date and reminder ids, so a
    retry of the same digest within 24 hours is never delivered twice, even if a run crashed after Resend
    accepted it.
  - `record_email_result()` only changes rows still pending and claimed, so a sent reminder cannot be
    changed back.
- **Retries.** Rate limits, timeouts, 5xx and "request in progress" responses leave the reminders pending;
  the next hourly run tries again (attempt 2, then 3), after which they are marked `failed`. Other 4xx
  responses (bad key, unverified sender, address refused) fail at once: retrying cannot help.
- **Delivery status** (`notifications.email_status`): `pending` (queued) → `sent` (accepted by Resend;
  `email_sent_at` and the Resend id in `email_message_id`), `failed` (with `email_error`) or `skipped`
  (with the reason; no reason means email was off when the reminder was created). Bounce and delivered
  events from Resend webhooks are **not** tracked; `sent` means Resend accepted the email.
- **Security.** The function is deployed without JWT verification and checks its own `CRON_SECRET`
  (constant-time, at least 32 characters) before touching the database. The secret is stored in Supabase
  Vault for pg_cron, never in a migration or the cron table. The queue functions are executable by the
  service role only; `configure_reminder_scheduler()` and `invoke_send_reminders()` by `postgres` only.
  Users can change `email_hour` but not `email_last_sent_on` or any delivery column. Emails escape all
  user text (names, gift ideas). Logs and responses mask addresses (`m•••@example.com`).

## Function secrets

Set with `npx supabase secrets set NAME=value`. Never put them in `.env`, a `VITE_` variable or git.

| Secret | Required | Meaning |
|---|---|---|
| `CRON_SECRET` | yes | Shared secret between pg_cron and the function (64 random hex characters). Same value goes into Vault. |
| `EMAIL_SENDING_ENABLED` | no | `true` sends. Anything else, or unset, is a dry run: reminders are still created, nothing is claimed or sent. |
| `RESEND_API_KEY` | to send | `re_…` from Resend → API Keys (permission: Sending access). Without it every run is a dry run. |
| `EMAIL_FROM` | no | Default `CircleBack <onboarding@resend.dev>`. Use an address on a domain verified in Resend for real users. |
| `EMAIL_ALLOWED_RECIPIENTS` | no | Comma-separated. When set, only these addresses are emailed; others are marked skipped. |
| `APP_URL` | no | Public app URL (e.g. `http://localhost:5173`, later the Vercel URL) for the "Open CircleBack" and settings links. |

`SUPABASE_URL` and the secret key are provided to the function by Supabase automatically.

**Resend without a verified domain:** `onboarding@resend.dev` can only send to the email address of
your own Resend account. Set `EMAIL_ALLOWED_RECIPIENTS` to that address: other users' emails are then
skipped cleanly instead of failing. After verifying a domain in Resend, set `EMAIL_FROM` to an address on
it and remove `EMAIL_ALLOWED_RECIPIENTS` (`npx supabase secrets unset EMAIL_ALLOWED_RECIPIENTS`).

## Deploy (Windows PowerShell)

Run in the project folder, with the project linked (`npx supabase link --project-ref uvnomhgavtnlvyxyelzc`)
and the latest `main` pulled. Nothing here sends an email until step 8.

```powershell
# 1. Database: pg_cron + pg_net, email columns, queue functions and the hourly job
npx supabase db push --remote

# 2. A random cron secret, kept in this PowerShell window only
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$cronSecret = -join ($bytes | ForEach-Object { $_.ToString('x2') })

# 3. Function secrets, with sending OFF. The Resend key is typed at a hidden prompt.
$secure = Read-Host "Resend API key (re_...)" -AsSecureString
$resendKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
npx supabase secrets set "CRON_SECRET=$cronSecret" "EMAIL_SENDING_ENABLED=false" "RESEND_API_KEY=$resendKey" `
  "EMAIL_FROM=CircleBack <onboarding@resend.dev>" "EMAIL_ALLOWED_RECIPIENTS=you@example.com" "APP_URL=http://localhost:5173"
Remove-Variable resendKey, secure

# 4. Deploy the function (--use-api bundles on Supabase's side, so Docker is not needed)
npx supabase functions deploy send-reminders --no-verify-jwt --use-api

# 5. Tell the hourly job where to call; stores the URL and secret in Supabase Vault
npx supabase db query --remote "select public.configure_reminder_scheduler('https://uvnomhgavtnlvyxyelzc.supabase.co', '$cronSecret');"

# 6. Dry run by hand: creates due reminders, sends nothing, shows what would be sent
$fn = "https://uvnomhgavtnlvyxyelzc.supabase.co/functions/v1/send-reminders"
$headers = @{ "x-cron-secret" = $cronSecret }
Invoke-RestMethod -Method Post -Uri $fn -Headers $headers -ContentType "application/json" -Body '{}' | ConvertTo-Json -Depth 5

# 7. Check the Resend credentials: one sample email with fictional people, to your own address
Invoke-RestMethod -Method Post -Uri $fn -Headers $headers -ContentType "application/json" `
  -Body '{"action":"test","to":"you@example.com"}'

# 8. Once the sample arrived: switch sending on (takes effect on the next run)
npx supabase secrets set EMAIL_SENDING_ENABLED=true
```

Replace `you@example.com` with the email address of your Resend account (and of your CircleBack
account, if you want to receive your own digest). `db query --remote` may ask you to confirm a write to
the hosted database; answer yes.

### Check that it runs

```powershell
npx supabase db query --remote "select jobname, schedule, active from cron.job;"
npx supabase db query --remote "select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;"
npx supabase db query --remote "select status_code, left(content::text, 300) as response from net._http_response order by id desc limit 5;"
```

The response of each run is a JSON summary, for example
`{"ok":true,"mode":"send","generated":3,"expired":0,"digests":1,"sent":3,"retrying":0,"failed":0,"skipped":0,"errors":[]}`
(`sent`, `failed`, `skipped` count reminders, `digests` counts emails). Function logs: Dashboard →
Edge Functions → send-reminders → Logs. In the app each reminder shows its email status.

To get your digest during testing at any time of day, set Settings → Email time to 12:00 AM (it then goes
out on the next hourly run), or run step 6 with sending on.

### Turn it off

| Goal | Command |
|---|---|
| Stop emails, keep reminders running | `npx supabase secrets set EMAIL_SENDING_ENABLED=false` |
| Pause the schedule | `npx supabase db query --remote "select cron.alter_job(jobid, active := false) from cron.job where jobname = 'circleback-send-reminders';"` |
| Resume it | same with `active := true` |
| Rotate the cron secret | repeat steps 2, `secrets set CRON_SECRET=…` and 5 |

## Free-tier budget

Hourly runs are about 730 function invocations a month (Supabase free plan: 500,000). One email per
user per day stays well inside Resend's free plan (100 emails a day, 3,000 a month). Each run reads only
pending reminders through partial indexes. pg_cron history older than 7 days is deleted daily, and
pg_net keeps responses for 6 hours.

## Local development

Create `supabase/functions/.env` (git-ignored) with the function secrets for local runs, at least
`CRON_SECRET=<64 hex characters>` and `EMAIL_SENDING_ENABLED=false`, then:

```bash
npx supabase start                 # local stack incl. the edge runtime; applies migrations
npx supabase functions serve --env-file supabase/functions/.env
```

```bash
curl -X POST http://127.0.0.1:54321/functions/v1/send-reminders -H "x-cron-secret: $CRON_SECRET" -d '{}'
```

To exercise the database → function path locally, point the job at the local gateway:
`select public.configure_reminder_scheduler('http://supabase_kong_circleback-relationship-manager:8000', '<secret>');`
then `select public.invoke_send_reminders();` and read `net._http_response`.

`RESEND_API_URL` (test-only) points the function at a mock Resend server instead of `api.resend.com`.

## Tests

| Test | What it checks |
|---|---|
| `supabase/tests/database/email.test.sql` (60 pgTAP checks) | The hourly job and its command; Vault configuration and the queued HTTP request; every expiry reason incl. scenario 6; email hour per timezone (Kolkata vs UTC) and the user's local digest date; once a day; claims and overlapping runs; sent / retry with back-off / failed after 3 / rejected; rows of other users untouched; scenario 6 end to end (in-app reminder created, never emailed); privileges and the 0–23 hour check |
| `supabase/functions/send-reminders/*.test.ts` (Vitest, 39 tests) | Dry run by default and without a key; batches; allow-list; retry classification; idempotency keys; secret checks; request handling (405/401/400/500, test action); Resend client (headers, 403, 429 retry, 5xx); email rendering and HTML escaping |
| `supabase/functions/send-reminders/scheduler.integration.test.ts` | Against a real local stack with Resend faked: reminders created with nobody signed in, dry run changes nothing, one digest per user, scenario 6, no second email the same day, three overlapping runs send once, failure waits for a later run, users cannot reach the queue |
| Manual, local Edge Runtime | pg_cron fired the job, pg_net called the deployed function with the Vault secret, the function sent one digest to a mock Resend and skipped recipients outside the allow-list |

```bash
npm test                                   # unit tests, no backend
npx supabase test db                       # pgTAP
SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_KEY=<publishable key> \
SUPABASE_TEST_SECRET_KEY=<secret key> npm run test:integration
```
