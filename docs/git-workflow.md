# Git workflow

## First push

```bash
cd circleback-relationship-manager
git init -b main            # skip if already a repo
git add .
git status                  # confirm no .env or secrets are listed
git commit -m "Phase 1: project setup, UI and reminder engine"
git remote add origin https://github.com/<your-username>/circleback-relationship-manager.git
git push -u origin main
```

Create the empty repository on GitHub first (no README, no .gitignore), public visibility.

## Each phase

```bash
git checkout -b phase-2-supabase
# …work…
npm test && npm run build
git add .
git commit -m "Phase 2: Supabase schema, RLS and auth"
git push -u origin phase-2-supabase
# open a pull request on GitHub, merge, then:
git checkout main && git pull
```

## Before every commit

- `git status` must not show `.env` or any key file.
- `git diff --cached | grep -iE "service_role|re_[A-Za-z0-9]{10}|sk_"` should print nothing.
- Screenshots and seed data must contain fictional people only.
