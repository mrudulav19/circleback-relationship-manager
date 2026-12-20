# Git workflow

`main` is always deployable: Vercel deploys every push to it. All work happens on a branch and
reaches `main` through a pull request, after CI (lint, types, unit, database, integration and
end-to-end tests) is green. Commands are for Windows PowerShell; they work the same in any shell.

## Clone and set up

```powershell
git clone https://github.com/<your-username>/circleback-relationship-manager.git
cd circleback-relationship-manager
npm install
Copy-Item .env.example .env        # macOS/Linux: cp .env.example .env
```

## A change, start to finish

```powershell
git checkout main
git pull                                   # start from the latest main
git checkout -b feature/short-description  # one branch per change

# …edit…
npm run lint; npm run typecheck; npm test  # the quick checks CI runs first
npm run build

git status                                 # .env and key files must NOT be listed
git add -A
git commit -m "Add birthday export to the calendar page"
git push -u origin feature/short-description
```

Open the pull request from the link `git push` prints (or GitHub → **Compare & pull request**).
Vercel comments a preview URL (demo mode). When CI is green, **Squash and merge**, then:

```powershell
git checkout main
git pull
git branch -d feature/short-description
```

If the change adds a file under `supabase/migrations/`, run `npx supabase db push --remote` before
merging; if it changes `supabase/functions/send-reminders/`, redeploy the function after merging
(see [Deployment → Updating the live app](deployment.md#updating-the-live-app)).

## Commit messages

One line in the imperative, under about 70 characters, saying what changes for the user:
`Show gift ideas on the birthday card`, not `fix stuff` or `update GiftsPage.tsx`.
Add a blank line and a short body when the reason is not obvious.

## Before every commit

- `git status` must not show `.env` or any key file.
- Nothing secret is staged:

  ```powershell
  git diff --cached | Select-String -Pattern 'sb_secret_|service_role|re_[A-Za-z0-9]{10}|BEGIN .*PRIVATE KEY'
  ```

  It should print nothing. (bash: `git diff --cached | grep -E 'sb_secret_|service_role|re_[A-Za-z0-9]{10}'`)
- Screenshots and seed data contain fictional people only (`npm run screenshots` uses the demo).

## If a secret was committed

Removing it in a new commit is not enough: it stays in the history. **Rotate it first** (Supabase →
Project Settings → API Keys, Resend → API Keys, or a new `CRON_SECRET`), then remove it from the code.
