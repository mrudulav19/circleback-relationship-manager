# Deployment

CircleBack runs on two free services:

| Piece | Where | Free plan covers |
|---|---|---|
| Static React app (`dist/`) | **Vercel** (Hobby) | builds on every push, HTTPS, global CDN |
| Database, Auth, Realtime, Edge Function, hourly job | **Supabase** (Free) | 500 MB database, 50,000 monthly users, 500,000 function calls |
| Reminder emails (optional) | **Resend** (Free) | 100 emails a day |

```
Browser ──HTTPS──► Vercel (index.html + /assets, security headers from vercel.json)
   │
   └──HTTPS / WSS──► Supabase  ── Auth (Google) ── Postgres + RLS ── Realtime
                         ▲
        pg_cron (hourly) ┘──► Edge Function send-reminders ──► Resend
```

The browser only ever holds the **publishable** key; Row Level Security protects every row. Secret
keys, the cron secret and the Resend key stay in Supabase.

Total time: about 30 minutes the first time. Steps 1–4 make a working app; step 5 adds email.
Every command is for **Windows PowerShell**, run in the project folder (the one with `package.json`).

## 0. Before you start

- `main` is up to date: `git checkout main; git pull`
- Dependencies installed: `npm install`
- Accounts: GitHub (the repository), [Supabase](https://supabase.com/dashboard), [Vercel](https://vercel.com/signup)
  (sign up with GitHub), a Google account for the OAuth client, and optionally [Resend](https://resend.com).

Set two variables in the PowerShell window you will use; later commands reuse them. You get the Vercel
URL in step 3, so set `$app` then.

```powershell
$ref = "<your-project-ref>"            # the id in your Supabase dashboard URL: supabase.com/dashboard/project/<ref>
$api = "https://$ref.supabase.co"
```

## 1. Supabase: schema

Skip "create" if the project exists already.

1. [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**: name `circleback`, a strong database
   password (save it in a password manager), the region nearest to you, Free plan.
2. Apply every migration (safe to repeat: already-applied migrations are skipped):

```powershell
npx supabase login                         # opens the browser once
npx supabase link --project-ref $ref       # asks for the database password
npx supabase migration list --remote       # Local vs Remote: what is not applied yet
npx supabase db push --remote              # applies supabase/migrations/* to the hosted project
```

`migration list` should now show the same timestamps in both columns. Without `--remote`, `db push`
targets a local Docker database and fails with `ECONNREFUSED 127.0.0.1:54322`.

3. Dashboard → **Advisors → Security Advisor**: no errors expected.

## 2. Google sign-in

Follow [Supabase setup §3b](supabase-setup.md#3b-turn-on-sign-in-with-google) for the Google OAuth client and
the Google provider in Supabase. Then, under **Authentication → Sign In / Providers → Email**, turn off
**Allow new users to sign up** (the app has no password form).

You add the Vercel URL to Google and Supabase in step 4, once you know it.

## 3. Vercel: the app

### Option A: dashboard (recommended)

1. [vercel.com/new](https://vercel.com/new) → **Import Git Repository** → pick `circleback-relationship-manager`
   (the first time, **Install** the Vercel GitHub app and give it access to this repository).
2. Framework, install, build and output settings come from `vercel.json` (Vite, `npm ci`,
   `npm run build`, `dist`): leave them as detected.
3. Open **Environment Variables** and add three, for **Production** only:

   | Name | Value |
   |---|---|
   | `VITE_DATA_MODE` | `supabase` |
   | `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` from Supabase → **Project Settings → API Keys** |

   Never add a secret key (`sb_secret_…` / `service_role`) here: everything with a `VITE_` prefix is
   public. The build refuses to start the app with one, and the deployment check in step 6 looks for one.
4. **Deploy**. When it finishes, copy the production URL, e.g. `https://circleback-relationship-manager.vercel.app`,
   and set it in PowerShell:

```powershell
$app = "https://<your-app>.vercel.app"
```

> **Preview deployments.** Every pull request gets its own preview URL. Because the three variables are
> set for Production only, previews build in **demo mode** (fictional people, data in the browser): safe to
> share and they never touch real data. Google sign-in only works on the production URL, because Supabase
> only redirects to URLs you allow (step 4) and wildcard preview domains are not allowed (see
> [Security](security.md#hosted-project-checklist)).

### Option B: Vercel CLI

```powershell
npx vercel@latest login
npx vercel@latest link                                   # create the project, link this folder
npx vercel@latest env add VITE_DATA_MODE production      # type: supabase
npx vercel@latest env add VITE_SUPABASE_URL production   # type: https://<project-ref>.supabase.co
npx vercel@latest env add VITE_SUPABASE_PUBLISHABLE_KEY production
npx vercel@latest --prod                                 # build and deploy to production
```

`vercel link` creates a git-ignored `.vercel/` folder. Connect the GitHub repository afterwards
(Project → Settings → Git) so pushes to `main` deploy automatically.

## 4. Connect the URLs

The production URL has to be allowed in three places, or Google sign-in sends people back to localhost
or fails with `redirect_uri_mismatch`.

| Where | Setting | Value |
|---|---|---|
| Supabase → **Authentication → URL Configuration** | Site URL | `https://<your-app>.vercel.app` |
| | Redirect URLs | keep `http://localhost:5173/**`, add `https://<your-app>.vercel.app/**` |
| Google Cloud → **Credentials** → your OAuth client | Authorized JavaScript origins | add `https://<your-app>.vercel.app` (no trailing slash) |
| | Authorized redirect URIs | unchanged: `https://<project-ref>.supabase.co/auth/v1/callback` |
| Google Cloud → **OAuth consent screen** | Publishing status | *Testing* lets only listed test users sign in; **Publish app** opens it to anyone |

Google changes can take a few minutes to apply.

## 5. Scheduled reminders and email (optional)

Without this, reminders still appear in the app whenever someone opens it. With it, the hourly job
creates reminders for everyone and sends the daily email, even when nobody has CircleBack open.

Follow [Scheduled reminders and email → Deploy](email-reminders.md#deploy-windows-powershell) with one change:
use the production URL for `APP_URL`, so the links in the email open the live app:

```powershell
npx supabase secrets set "APP_URL=$app"
```

(Already deployed the function with `APP_URL=http://localhost:5173`? Run only this line; the next run uses it.)

## 6. Check the deployment

```powershell
npm run check:deploy -- $app
```

`scripts/check-deployment.mjs` looks at the live site the way a visitor's browser does and explains any
problem it finds:

| Check | What it means |
|---|---|
| App responds, Deep links work | Vercel serves the build; `/people` opened directly is not a 404 (`vercel.json` rewrite) |
| Security headers | Every header from `vercel.json` (CSP, HSTS, X-Frame-Options…) is served |
| Asset caching | Hashed files in `/assets` are cached for a year |
| No secret key in the bundle | No `sb_secret_…` or `service_role` key was built into the public JavaScript |
| Data mode | The build has a Supabase URL and key (otherwise it is the demo) |
| CSP allows Supabase | `connect-src` covers the Supabase URL, for both HTTPS and Realtime websockets |
| Google sign-in, Password sign-ups | The Google provider is on; email sign-ups are off |
| Database schema | Migrations were pushed, and an anonymous request is refused |
| Reminder function | `send-reminders` is deployed and rejects requests without the cron secret (a warning if you skipped step 5) |

It only reads, plus one request without credentials that the function refuses. Exit code 1 means a
check failed.

Then by hand, in a private browser window:

1. Open the URL → **Continue with Google** → you land on the dashboard with your Google name.
2. Add a person, log a call, reload: the data is still there.
3. Settings shows your timezone; the bell shows reminders as they come due.
4. Sign out; opening `$app/people` sends you back to the login page.
5. With step 5 done: `npx supabase db query --remote "select status, start_time from cron.job_run_details order by start_time desc limit 3;"`
   shows `succeeded` runs every hour.

## Updating the live app

| Change | What to do |
|---|---|
| App code | Merge the pull request into `main`: Vercel builds and deploys it in about a minute. The PR's preview URL shows the change first (demo mode). |
| A new migration in `supabase/migrations/` | `npx supabase db push --remote` **before** merging, so the new app never meets an old schema. Migrations only add, so the old app keeps working. |
| `supabase/functions/send-reminders/` | `npx supabase functions deploy send-reminders --no-verify-jwt --use-api` |
| An environment variable | Change it in Vercel → Settings → Environment Variables, then **Redeploy** (Deployments → ⋯). `VITE_` values are baked in at build time. |
| Roll back the app | Vercel → Deployments → pick an earlier one → **Promote to Production** (instant). |

## Custom domain (optional)

Vercel → Project → **Settings → Domains** → add your domain and follow the DNS instructions. Then repeat
step 4 with the new domain and set `APP_URL` to it. If you also give Supabase a custom domain, add it to
`connect-src` (both `https://` and `wss://`) in `vercel.json`; the deployment check catches this.

## Free-plan notes

- **Pausing.** Supabase pauses Free projects after a week with too little activity. A paused project shows
  "Project paused" in the dashboard and the app cannot sign in; press **Restore project** (data is kept).
  The hourly reminder job (step 5) and regular use keep it active.
- **Backups.** The Free plan has no downloadable backups. To keep your own copy (needs Docker Desktop):
  `npx supabase db dump --remote --data-only -f circleback-backup.sql`. The file holds personal data:
  `.gitignore` excludes `*-backup.sql`, but better keep it outside the project folder.
- Vercel Hobby is for personal, non-commercial projects.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Red "Configuration problem" box on the live login page | A `VITE_` variable is missing or misspelled in Vercel. Fix it and **Redeploy**: values are read at build time. |
| Live site shows "Explore the demo" instead of Google | `VITE_DATA_MODE` is not `supabase` for this environment (expected on preview URLs). |
| After Google sign-in you land on `localhost:5173` | Supabase **Site URL** / **Redirect URLs** do not include the Vercel URL (step 4). |
| Google says `redirect_uri_mismatch` | The OAuth client's redirect URI must be exactly `https://<project-ref>.supabase.co/auth/v1/callback`. |
| Google says "access blocked" / app not verified | The consent screen is in *Testing* and your address is not a test user, or press **Publish app**. |
| "Sign in with Google is not turned on" | Enable the Google provider in Supabase (step 2). |
| `/people` returns Vercel's 404 page | `vercel.json` is missing from the deployment, or Output Directory was overridden in the dashboard: clear the override. |
| Console shows `Refused to connect … Content Security Policy` | The Supabase URL is not in `connect-src` (custom domain): edit `vercel.json`. |
| `permission denied` / "database schema is missing" after signing in | Migrations not pushed: `npx supabase db push --remote`. |
| Build fails on Vercel with an engine or syntax error | Project → Settings → **Node.js Version**: 22.x or newer (Vite needs Node 20.19+). |
| Everything fails after a quiet week | The Supabase project is paused: **Restore project**. |
