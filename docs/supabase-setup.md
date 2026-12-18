# Supabase setup

Everything here runs on the Supabase **free** plan. The Supabase CLI is installed as a dev
dependency, so `npx supabase …` works after `npm install`.

## Option A: your own hosted project (recommended)

### 1. Create the project

1. Sign in at [supabase.com/dashboard](https://supabase.com/dashboard) and click **New project**.
2. Pick a name (e.g. `circleback`), a strong database password (save it in your password manager) and the region closest to you.
3. Wait until the project shows as healthy.

### 2. Apply the schema

```bash
npx supabase login                               # opens the browser once
npx supabase link --project-ref <project-ref>    # ref = the id in your dashboard URL; asks for the DB password
npx supabase db push --remote                    # applies supabase/migrations/* to the linked project
```

Without `--remote` the CLI targets a local Docker database and fails with
`connect ECONNREFUSED 127.0.0.1:54322`.

Check it in the dashboard: **Table Editor** should list `profiles`, `reminder_preferences`,
`contacts`, `interactions`, `gift_ideas` and `notifications`, each marked RLS enabled.

### 3. Configure Auth URLs

Dashboard → **Authentication → URL Configuration**:

| Setting | Value |
|---|---|
| Site URL | `http://localhost:5173` while developing (your Vercel URL later) |
| Redirect URLs | `http://localhost:5173/**` and, once deployed, `https://<your-app>.vercel.app/**` |

These are the only places Google sign-in may send people back to.

### 3b. Turn on Sign in with Google

CircleBack signs people in with their Google account only (no passwords). One-time setup:

1. **Google Cloud Console** ([console.cloud.google.com](https://console.cloud.google.com)), any project:
   - **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding): app name
     `CircleBack`, your support email. Audience: **External**. Scopes: the default
     `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` are all CircleBack needs.
     While the app is in *Testing*, add your own Google address under **Test users**
     (or press **Publish app** so anyone can sign in).
   - **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**:
     - Authorized JavaScript origins: `http://localhost:5173` and, once deployed, `https://<your-app>.vercel.app`
     - Authorized redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`
       (Supabase shows this exact URL as **Callback URL** on its Google provider page)
   - Copy the **Client ID** and **Client secret**.
2. **Supabase dashboard → Authentication → Sign In / Providers → Google**: enable it, paste the
   Client ID and Client secret, **Save**.
3. Recommended: **Sign In / Providers → Email** → turn off **Allow new users to sign up**, so nobody can
   create a password account through the API. (The app has no password form any more.)

The first Google sign-in creates the CircleBack account: the profile takes the Google name and
the browser's timezone (changeable in Settings). If you already had an email + password account
with the same Gmail address, Supabase links Google to it automatically, so your data stays.

If the Google provider is still off, the sign-in button says so instead of leaving the app.

### 4. Branded emails (optional)

With Google sign-in Supabase no longer sends sign-up or password emails, so this step is only
needed if you turn email sign-in back on. `supabase/templates/` holds CircleBack-styled auth emails (cream, lavender and sage, matching the app).
The local stack uses them automatically. A hosted project needs them pasted once:

1. Dashboard → **Authentication → Emails** (Templates).
2. For each template below: open it, set the **Subject**, switch the body to the source/HTML view,
   replace everything with the contents of the HTML file, and **Save**.

| Dashboard template | File | Subject |
|---|---|---|
| Confirm signup | `supabase/templates/confirmation.html` | Welcome to CircleBack – confirm your email |
| Reset password | `supabase/templates/recovery.html` | Reset your CircleBack password |
| Magic link | `supabase/templates/magic_link.html` | Your CircleBack sign-in link |
| Invite user | `supabase/templates/invite.html` | You’re invited to CircleBack |
| Change email address | `supabase/templates/email_change.html` | Confirm your new CircleBack email |
| Reauthentication | `supabase/templates/reauthentication.html` | Your CircleBack verification code |
| Password changed (security notification) | `supabase/templates/password_changed_notification.html` | Your CircleBack password was changed |

The templates use Supabase's variables (`{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .Token }}`,
`{{ .NewEmail }}`, `{{ .Data.display_name }}`), so paste them unchanged. Send yourself a test
sign-up or password reset afterwards.

Don't use `npx supabase config push` for this: `supabase/config.jsonc` holds local-development
settings (localhost URLs, email confirmation off) that would overwrite your hosted auth settings.

### 5. Point the app at it

Dashboard → **Project Settings → API Keys**: copy the **Publishable key** (`sb_publishable_…`)
and the project URL (`https://<project-ref>.supabase.co`).

```bash
cp .env.example .env
```

```dotenv
VITE_DATA_MODE=supabase
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Never put the **secret** key (`sb_secret_…`) or the legacy `service_role` key in `.env` with a
`VITE_` prefix: the app refuses to start with one.

```bash
npm run dev
```

Sign up, confirm the email, sign in. New accounts start empty (no demo people).

### 6. Scheduled reminders and email (optional)

To create reminders while the app is closed and send the daily email through Resend, deploy the
`send-reminders` function and configure the hourly job: see
[Scheduled reminders and email](email-reminders.md). Email stays off until you enable it.

## Option B: fully local stack (Docker)

Needs Docker Desktop (or any Docker engine).

```bash
npm run db:start            # npx supabase start; applies migrations, prints URL + keys
npm run db:test             # pgTAP RLS tests (30 checks)
```

Use the printed `API_URL` and `PUBLISHABLE_KEY` in `.env` with `VITE_DATA_MODE=supabase`.
Local email confirmation is off (`supabase/config.jsonc`); reset emails land in Mailpit at
http://127.0.0.1:54324.

Integration tests for the data layer (creates throwaway users, local stack only):

```bash
SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_KEY=<PUBLISHABLE_KEY> npm run test:integration
```

`npx supabase db reset` rebuilds the local database from the migrations. `npx supabase stop` shuts it down.

## Changing the schema later

```bash
npx supabase migration new <short_name>     # creates supabase/migrations/<timestamp>_<short_name>.sql
# edit the file, then
npx supabase db reset                      # local
npx supabase db push --remote              # hosted
```

Never edit a migration that has already been pushed; add a new one.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Red "Configuration problem" box on the login page | `VITE_DATA_MODE=supabase` but URL/key missing or wrong in `.env`. Restart `npm run dev` after editing `.env`. |
| "Please confirm your email address first" | Open the link in the confirmation email, or turn off Confirm email while testing. |
| Reset link opens "Link expired" | Links are single-use and expire after 1 hour; check the Redirect URLs include your app URL. |
| `permission denied for table …`, or "database schema is missing" | The migration did not run: `npx supabase db push --remote`. |
| `connect ECONNREFUSED 127.0.0.1:54322` on `db push` | Add `--remote`; without it the CLI targets the local Docker stack. |
| Signed up before running the migration | The migration backfills existing users, and the app also repairs a missing profile on sign-in. |
| "Too many attempts" / email rate limit | The built-in sender is limited; wait, or configure custom SMTP. |
