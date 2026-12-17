import { describe, expect, it, vi } from 'vitest';
import { idempotencyKey, maskEmail, parseConfig, requestSecret, runScheduler, secretsMatch } from './scheduler.ts';
import type { Digest, EmailResult, Mailer, OutgoingEmail, SchedulerConfig, SchedulerDb, SendResult } from './types.ts';

const digest = (user: string, ids: string[], over: Partial<Digest> = {}): Digest => ({
  user_id: user,
  email: `${user}@example.com`,
  display_name: user,
  timezone: 'UTC',
  local_date: '2026-12-17',
  attempt: 1,
  items: ids.map((id) => ({ id, type: 'checkin_overdue', title: `Reminder ${id}`, body: 'Body', due_on: '2026-12-17', contact_id: null })),
  ...over,
});

function fakeDb(batches: Digest[][], preview: Digest[] = []) {
  const results: EmailResult[] = [];
  const claims: number[] = [];
  const db: SchedulerDb = {
    generateNotifications: vi.fn(async () => 4),
    expirePendingEmails: vi.fn(async () => 1),
    emailDigests: vi.fn(async (_now: Date, max: number, claim: boolean) => {
      if (!claim) return preview;
      claims.push(max);
      return batches.shift() ?? [];
    }),
    recordEmailResult: vi.fn(async (r: EmailResult) => {
      results.push(r);
      return r.ids.length;
    }),
  };
  return { db, results, claims };
}

function fakeMailer(reply: (e: OutgoingEmail) => SendResult | Promise<SendResult>) {
  const sent: OutgoingEmail[] = [];
  const mailer: Mailer = {
    send: vi.fn(async (e: OutgoingEmail) => {
      sent.push(e);
      return reply(e);
    }),
  };
  return { mailer, sent };
}

const cfg = (over: Partial<SchedulerConfig> = {}): SchedulerConfig => ({
  sendingEnabled: true,
  hasApiKey: true,
  from: 'CircleBack <onboarding@resend.dev>',
  allowedRecipients: null,
  appUrl: null,
  batchSize: 25,
  timeBudgetMs: 60_000,
  sendIntervalMs: 0,
  ...over,
});

describe('runScheduler', () => {
  it('is a dry run by default: generates reminders, previews, never claims or sends', async () => {
    const { db } = fakeDb([], [digest('ana', ['n1', 'n2'])]);
    const { mailer } = fakeMailer(() => ({ ok: true, id: 'x' }));
    const summary = await runScheduler(db, mailer, parseConfig(() => undefined));
    expect(summary.mode).toBe('dry_run');
    expect(summary.reason).toBe('EMAIL_SENDING_ENABLED is not "true"');
    expect(summary.generated).toBe(4);
    expect(summary.expired).toBe(1);
    expect(summary.digests).toBe(1);
    expect(summary.preview).toEqual([{ to: 'a•••@example.com', subject: '2 CircleBack reminders for Thursday, Dec 17', reminders: 2 }]);
    expect(db.emailDigests).toHaveBeenCalledWith(expect.any(Date), 1000, false);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(db.recordEmailResult).not.toHaveBeenCalled();
  });

  it('stays a dry run without an API key, or when asked', async () => {
    const { db } = fakeDb([[digest('ana', ['n1'])]]);
    const { mailer } = fakeMailer(() => ({ ok: true, id: 'x' }));
    expect((await runScheduler(db, mailer, cfg({ hasApiKey: false }))).reason).toBe('RESEND_API_KEY is not set');
    expect((await runScheduler(db, mailer, cfg(), undefined, { forceDryRun: true })).reason).toBe('dry_run requested');
    expect((await runScheduler(db, null, cfg())).mode).toBe('dry_run');
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('sends one digest per user and records it as sent', async () => {
    const { db, results } = fakeDb([[digest('ana', ['n1', 'n2']), digest('bo', ['n3'])]]);
    const { mailer, sent } = fakeMailer((e) => ({ ok: true, id: `id-${e.to}` }));
    const summary = await runScheduler(db, mailer, cfg());
    expect(summary).toMatchObject({ ok: true, mode: 'send', digests: 2, sent: 3, failed: 0, retrying: 0, skipped: 0 });
    expect(sent.map((e) => e.to)).toEqual(['ana@example.com', 'bo@example.com']);
    expect(sent[0].from).toBe('CircleBack <onboarding@resend.dev>');
    expect(sent[0].idempotencyKey).toBe(idempotencyKey(digest('ana', ['n1', 'n2'])));
    expect(results).toEqual([
      { user_id: 'ana', ids: ['n1', 'n2'], local_date: '2026-12-17', outcome: 'sent', message_id: 'id-ana@example.com' },
      { user_id: 'bo', ids: ['n3'], local_date: '2026-12-17', outcome: 'sent', message_id: 'id-bo@example.com' },
    ]);
  });

  it('keeps claiming batches until the queue is empty', async () => {
    const { db, claims } = fakeDb([[digest('a', ['1']), digest('b', ['2'])], [digest('c', ['3'])], []]);
    const { mailer } = fakeMailer(() => ({ ok: true, id: 'x' }));
    const summary = await runScheduler(db, mailer, cfg({ batchSize: 2 }));
    expect(summary.sent).toBe(3);
    expect(claims).toEqual([2, 2]); // second batch was short, so no third claim
  });

  it('skips recipients outside EMAIL_ALLOWED_RECIPIENTS without calling Resend', async () => {
    const { db, results } = fakeDb([[digest('ana', ['n1']), digest('me', ['n2'])]]);
    const { mailer, sent } = fakeMailer(() => ({ ok: true, id: 'x' }));
    const summary = await runScheduler(db, mailer, cfg({ allowedRecipients: new Set(['me@example.com']) }));
    expect(sent.map((e) => e.to)).toEqual(['me@example.com']);
    expect(results[0]).toMatchObject({ user_id: 'ana', outcome: 'skipped' });
    expect(results[0].error).toMatch(/EMAIL_ALLOWED_RECIPIENTS/);
    expect(summary).toMatchObject({ sent: 1, skipped: 1 });
  });

  it('retries temporary failures on a later run and gives up on permanent ones', async () => {
    const { db, results } = fakeDb([[digest('tmp', ['n1']), digest('perm', ['n2']), digest('last', ['n3'], { attempt: 3 })]]);
    const { mailer } = fakeMailer((e) =>
      e.to.startsWith('perm')
        ? { ok: false, error: 'Resend 403 validation_error: testing emails only', permanent: true }
        : { ok: false, error: 'Resend 500: boom', permanent: false },
    );
    const summary = await runScheduler(db, mailer, cfg());
    expect(results.map((r) => [r.user_id, r.outcome])).toEqual([
      ['tmp', 'failed'],
      ['perm', 'rejected'],
      ['last', 'failed'],
    ]);
    expect(summary).toMatchObject({ ok: false, retrying: 1, failed: 2, sent: 0 });
    expect(summary.errors).toHaveLength(3);
    expect(summary.errors[0]).toBe('t•••@example.com: Resend 500: boom');
  });

  it('treats a thrown mailer error as temporary', async () => {
    const { db, results } = fakeDb([[digest('ana', ['n1'])]]);
    const mailer: Mailer = { send: async () => { throw new Error('network down'); } };
    const summary = await runScheduler(db, mailer, cfg());
    expect(results[0]).toMatchObject({ outcome: 'failed', error: 'network down' });
    expect(summary.retrying).toBe(1);
  });

  it('stops starting batches when the time budget is used', async () => {
    const { db } = fakeDb([[digest('a', ['1'])], [digest('b', ['2'])]]);
    const { mailer } = fakeMailer(() => ({ ok: true, id: 'x' }));
    let t = 0;
    const summary = await runScheduler(db, mailer, cfg({ batchSize: 1, timeBudgetMs: 20 }), () => new Date((t += 6)));
    expect(summary.sent).toBe(1);
  });
});

describe('helpers', () => {
  it('builds the same idempotency key whatever the order of reminders', () => {
    const a = digest('u', ['x', 'y']);
    const b = { ...a, items: [...a.items].reverse() };
    expect(idempotencyKey(a)).toBe(idempotencyKey(b));
    expect(idempotencyKey(a)).not.toBe(idempotencyKey(digest('u', ['x'])));
    expect(idempotencyKey(a)).not.toBe(idempotencyKey({ ...a, local_date: '2026-12-18' }));
    expect(idempotencyKey(a).length).toBeLessThanOrEqual(256);
  });

  it('compares secrets exactly', () => {
    expect(secretsMatch('a'.repeat(40), 'a'.repeat(40))).toBe(true);
    expect(secretsMatch('a'.repeat(40), 'a'.repeat(39))).toBe(false);
    expect(secretsMatch('', '')).toBe(false);
    expect(secretsMatch(null, 'x')).toBe(false);
  });

  it('reads the secret from x-cron-secret or a bearer token', () => {
    expect(requestSecret(new Headers({ 'x-cron-secret': ' abc ' }))).toBe('abc');
    expect(requestSecret(new Headers({ Authorization: 'Bearer xyz' }))).toBe('xyz');
    expect(requestSecret(new Headers())).toBeNull();
  });

  it('masks addresses', () => {
    expect(maskEmail('mrudula@example.com')).toBe('m•••@example.com');
    expect(maskEmail('broken')).toBe('•••');
  });

  it('defaults to sending off, the Resend test sender and no allow-list', () => {
    const c = parseConfig(() => undefined);
    expect(c.sendingEnabled).toBe(false);
    expect(c.hasApiKey).toBe(false);
    expect(c.from).toBe('CircleBack <onboarding@resend.dev>');
    expect(c.allowedRecipients).toBeNull();
    expect(c.appUrl).toBeNull();
  });

  it('parses the secrets', () => {
    const env: Record<string, string> = {
      EMAIL_SENDING_ENABLED: ' TRUE ',
      RESEND_API_KEY: 're_123',
      EMAIL_FROM: 'Me <me@example.com>',
      EMAIL_ALLOWED_RECIPIENTS: 'Me@Example.com, other@example.com ,',
      APP_URL: 'https://circleback.example.app',
    };
    const c = parseConfig((k) => env[k]);
    expect(c.sendingEnabled).toBe(true);
    expect(c.hasApiKey).toBe(true);
    expect(c.from).toBe('Me <me@example.com>');
    expect([...c.allowedRecipients!]).toEqual(['me@example.com', 'other@example.com']);
    expect(c.appUrl).toBe('https://circleback.example.app');
    // A script URL must never end up as a link in an email.
    const scriptUrl = ['javascript', 'alert(1)'].join(':');
    expect(parseConfig((k) => ({ EMAIL_SENDING_ENABLED: 'yes', APP_URL: scriptUrl })[k]).sendingEnabled).toBe(false);
    expect(parseConfig((k) => ({ APP_URL: scriptUrl })[k]).appUrl).toBeNull();
  });
});
