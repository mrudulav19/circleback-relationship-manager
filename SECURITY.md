# Security policy

CircleBack is a portfolio project, but it is built to hold real personal data, so security reports are welcome.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private reporting instead:
**Security → Report a vulnerability** on this repository. Include the steps to reproduce and what an attacker could do.
You can expect a reply within a week.

## Scope

In scope: the app in this repository, its Supabase migrations (RLS, grants, functions) and the `send-reminders` Edge Function.
Out of scope: demo mode (`VITE_DATA_MODE=local`), which deliberately keeps everything in the browser's `localStorage` for trying the UI and is not meant for real data, and the Supabase, Vercel and Resend platforms themselves.

## How the app is secured

See [docs/security.md](docs/security.md) for the threat model, the controls, the Phase 9 review findings and the checklist for a hosted Supabase project.
