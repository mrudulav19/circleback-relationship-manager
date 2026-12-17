// CircleBack – send-reminders Edge Function (Phase 8).
// Called hourly by pg_cron (see supabase/migrations/20261217600000_scheduled_email.sql).
// Deploy without JWT verification; the function checks its own CRON_SECRET instead:
//   npx supabase functions deploy send-reminders --no-verify-jwt --use-api
//
// Secrets (npx supabase secrets set NAME=value):
//   CRON_SECRET                 required; the same value is stored in Vault for pg_cron
//   EMAIL_SENDING_ENABLED       "true" to send; anything else is a dry run (default)
//   RESEND_API_KEY              re_…; without it every run is a dry run
//   EMAIL_FROM                  default "CircleBack <onboarding@resend.dev>"
//   EMAIL_ALLOWED_RECIPIENTS    optional comma list; only these addresses are emailed
//   APP_URL                     optional; adds "Open CircleBack" and settings links
// SUPABASE_URL and the secret key are provided by Supabase automatically.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { createSchedulerDb } from './db.ts';
import { handleRequest } from './handler.ts';
import { createResendMailer } from './resend.ts';
import { parseConfig } from './scheduler.ts';

const env = (name: string) => Deno.env.get(name);

/** New projects expose SUPABASE_SECRET_KEYS (JSON); older ones SUPABASE_SERVICE_ROLE_KEY. */
function serviceKey(): string {
  const keys = env('SUPABASE_SECRET_KEYS');
  if (keys) {
    try {
      const parsed = JSON.parse(keys) as Record<string, string>;
      const key = parsed.default ?? Object.values(parsed)[0];
      if (key) return key;
    } catch {
      // fall through to the legacy key
    }
  }
  const legacy = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!legacy) throw new Error('No Supabase secret key available to the function.');
  return legacy;
}

Deno.serve((req) => {
  const config = parseConfig(env);
  const apiKey = env('RESEND_API_KEY')?.trim();
  return handleRequest(req, {
    cronSecret: env('CRON_SECRET')?.trim(),
    config,
    mailer: apiKey ? createResendMailer(apiKey, { baseUrl: env('RESEND_API_URL') }) : null,
    db: () =>
      createSchedulerDb(
        createClient(env('SUPABASE_URL')!, serviceKey(), {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        }),
      ),
  });
});
