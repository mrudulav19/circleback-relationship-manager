// The hourly run, independent of Deno and supabase-js so it can be tested with fakes and
// against a real local database (scheduler.test.ts, scheduler.integration.test.ts).

import { renderDigest } from './email.ts';
import type { Digest, Mailer, RunSummary, SchedulerConfig, SchedulerDb } from './types.ts';

/** "m•••@example.com": enough to recognise an address in logs without exposing it. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '•••';
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** Stable per user, day and set of reminders: a retry of the same digest is deduplicated by Resend. */
export function idempotencyKey(digest: Digest): string {
  const ids = digest.items.map((i) => i.id).sort().join(',');
  let h = 2166136261;
  for (let i = 0; i < ids.length; i++) {
    h ^= ids.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `circleback-digest/${digest.user_id}/${digest.local_date}/${(h >>> 0).toString(16)}-${digest.items.length}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function dryRunReason(cfg: SchedulerConfig): string | null {
  if (!cfg.sendingEnabled) return 'EMAIL_SENDING_ENABLED is not "true"';
  if (!cfg.hasApiKey) return 'RESEND_API_KEY is not set';
  return null;
}

/**
 * One scheduler run:
 *   1. create due reminders for every user (in-app and email rows, Phase 7 rules);
 *   2. skip pending emails that must not go out any more;
 *   3. dry run: report what would be sent, change nothing else;
 *      send: claim digests in batches, send each through the mailer and record the outcome.
 */
export async function runScheduler(
  db: SchedulerDb,
  mailer: Mailer | null,
  cfg: SchedulerConfig,
  now: () => Date = () => new Date(),
  opts: { forceDryRun?: boolean } = {},
): Promise<RunSummary> {
  const started = now().getTime();
  const reason = opts.forceDryRun ? 'dry_run requested' : dryRunReason(cfg);
  const summary: RunSummary = {
    ok: true,
    mode: reason || !mailer ? 'dry_run' : 'send',
    ...(reason ? { reason } : !mailer ? { reason: 'no mailer configured' } : {}),
    generated: 0,
    expired: 0,
    digests: 0,
    sent: 0,
    retrying: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  };

  summary.generated = await db.generateNotifications();
  summary.expired = await db.expirePendingEmails(now());

  if (summary.mode === 'dry_run') {
    const digests = await db.emailDigests(now(), 1000, false);
    summary.digests = digests.length;
    summary.preview = digests.map((d) => ({
      to: maskEmail(d.email),
      subject: renderDigest(d, cfg.appUrl).subject,
      reminders: d.items.length,
    }));
    return summary;
  }

  let firstSend = true;
  while (now().getTime() - started < cfg.timeBudgetMs) {
    const batch = await db.emailDigests(now(), cfg.batchSize, true);
    if (batch.length === 0) break;
    summary.digests += batch.length;

    for (const digest of batch) {
      const ids = digest.items.map((i) => i.id);
      const base = { user_id: digest.user_id, ids, local_date: digest.local_date };

      if (cfg.allowedRecipients && !cfg.allowedRecipients.has(digest.email.trim().toLowerCase())) {
        await db.recordEmailResult({
          ...base,
          outcome: 'skipped',
          error: 'Recipient is not in EMAIL_ALLOWED_RECIPIENTS (Resend test mode).',
        });
        summary.skipped += ids.length;
        continue;
      }

      if (!firstSend && cfg.sendIntervalMs > 0) await sleep(cfg.sendIntervalMs);
      firstSend = false;

      const { subject, html, text } = renderDigest(digest, cfg.appUrl);
      let result;
      try {
        result = await mailer!.send({
          to: digest.email,
          from: cfg.from,
          subject,
          html,
          text,
          idempotencyKey: idempotencyKey(digest),
        });
      } catch (e) {
        result = { ok: false as const, error: e instanceof Error ? e.message : String(e), permanent: false };
      }

      if (result.ok) {
        await db.recordEmailResult({ ...base, outcome: 'sent', message_id: result.id });
        summary.sent += ids.length;
      } else {
        const outcome = result.permanent ? 'rejected' : 'failed';
        await db.recordEmailResult({ ...base, outcome, error: result.error });
        summary.errors.push(`${maskEmail(digest.email)}: ${result.error}`);
        if (result.permanent || digest.attempt >= 3) summary.failed += ids.length;
        else summary.retrying += ids.length;
      }
    }

    if (batch.length < cfg.batchSize) break;
  }

  summary.ok = summary.errors.length === 0;
  return summary;
}

/** Constant-time comparison for the shared cron secret. */
export function secretsMatch(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (!given || !expected) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Reads the secret from `x-cron-secret` or `Authorization: Bearer …`. */
export function requestSecret(headers: Headers): string | null {
  const direct = headers.get('x-cron-secret');
  if (direct) return direct.trim();
  const auth = headers.get('authorization');
  const m = auth?.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

export function parseConfig(env: (name: string) => string | undefined): SchedulerConfig {
  const allowed = (env('EMAIL_ALLOWED_RECIPIENTS') ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const appUrl = env('APP_URL')?.trim();
  return {
    sendingEnabled: (env('EMAIL_SENDING_ENABLED') ?? 'false').trim().toLowerCase() === 'true',
    hasApiKey: Boolean(env('RESEND_API_KEY')?.trim()),
    from: env('EMAIL_FROM')?.trim() || 'CircleBack <onboarding@resend.dev>',
    allowedRecipients: allowed.length > 0 ? new Set(allowed) : null,
    appUrl: appUrl && /^https?:\/\//.test(appUrl) ? appUrl : null,
    batchSize: 25,
    timeBudgetMs: 90_000,
    sendIntervalMs: 250,
  };
}
