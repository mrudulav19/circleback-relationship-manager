// HTTP layer of the send-reminders function: authentication, request parsing and the actions.
//   POST {}                              hourly run (what pg_cron sends)
//   POST {"dry_run": true}               run without sending or claiming anything
//   POST {"action": "test", "to": "…"}   send one sample digest with fictional people to check
//                                        RESEND_API_KEY and EMAIL_FROM (works while sending is off)
// Every request needs the shared CRON_SECRET in `x-cron-secret` (or `Authorization: Bearer …`).

import { renderDigest, sampleDigest } from './email.ts';
import { maskEmail, requestSecret, runScheduler, secretsMatch } from './scheduler.ts';
import type { Mailer, SchedulerConfig, SchedulerDb } from './types.ts';

export interface HandlerDeps {
  cronSecret: string | undefined;
  config: SchedulerConfig;
  /** Created lazily so a rejected request never touches the database. */
  db: () => SchedulerDb;
  mailer: Mailer | null;
  now?: () => Date;
  log?: (line: string) => void;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const now = deps.now ?? (() => new Date());

  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  if (!deps.cronSecret || deps.cronSecret.length < 32) {
    log('send-reminders: CRON_SECRET is missing or shorter than 32 characters; refusing to run.');
    return json(500, { error: 'CRON_SECRET is not configured.' });
  }
  if (!secretsMatch(requestSecret(req.headers), deps.cronSecret)) return json(401, { error: 'Unauthorized.' });

  let body: Record<string, unknown> = {};
  try {
    const raw = await req.text();
    body = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('not an object');
  } catch {
    return json(400, { error: 'Body must be a JSON object.' });
  }

  try {
    if (body.action === 'test') {
      const to = typeof body.to === 'string' ? body.to.trim() : '';
      if (!EMAIL_RE.test(to)) return json(400, { error: 'Give a recipient: {"action":"test","to":"you@example.com"}.' });
      if (!deps.mailer || !deps.config.hasApiKey) return json(400, { error: 'RESEND_API_KEY is not set.' });
      if (deps.config.allowedRecipients && !deps.config.allowedRecipients.has(to.toLowerCase())) {
        return json(400, { error: 'That address is not in EMAIL_ALLOWED_RECIPIENTS.' });
      }
      const digest = sampleDigest(to, now().toISOString().slice(0, 10));
      const { subject, html, text } = renderDigest(digest, deps.config.appUrl);
      const result = await deps.mailer.send({
        to,
        from: deps.config.from,
        subject: `[Test] ${subject}`,
        html,
        text,
        idempotencyKey: `circleback-test/${to.toLowerCase()}/${now().toISOString().slice(0, 16)}`,
      });
      log(`send-reminders: test email to ${maskEmail(to)}: ${result.ok ? `sent ${result.id}` : result.error}`);
      return result.ok ? json(200, { ok: true, id: result.id }) : json(502, { ok: false, error: result.error });
    }

    if (body.action !== undefined && body.action !== 'run') return json(400, { error: 'Unknown action.' });

    const summary = await runScheduler(deps.db(), deps.mailer, deps.config, now, { forceDryRun: body.dry_run === true });
    log(`send-reminders: ${JSON.stringify({ ...summary, preview: undefined })}`);
    return json(200, summary);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log(`send-reminders: run failed: ${message}`);
    return json(500, { ok: false, error: message });
  }
}
