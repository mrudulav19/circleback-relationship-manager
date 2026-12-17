import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type HandlerDeps } from './handler.ts';
import { parseConfig } from './scheduler.ts';
import type { Mailer, SchedulerDb } from './types.ts';

const SECRET = 's'.repeat(48);

function deps(over: Partial<HandlerDeps> = {}) {
  const db: SchedulerDb = {
    generateNotifications: vi.fn(async () => 2),
    expirePendingEmails: vi.fn(async () => 0),
    emailDigests: vi.fn(async () => []),
    recordEmailResult: vi.fn(async () => 0),
  };
  const mailer: Mailer = { send: vi.fn(async () => ({ ok: true as const, id: 'email_test' })) };
  const dbFactory = vi.fn(() => db);
  const d: HandlerDeps = {
    cronSecret: SECRET,
    config: parseConfig((k) => ({ RESEND_API_KEY: 're_x' })[k]),
    db: dbFactory,
    mailer,
    now: () => new Date('2026-12-17T09:05:00Z'),
    log: () => {},
    ...over,
  };
  return { d, db, mailer, dbFactory };
}

const post = (body: unknown, headers: Record<string, string> = { 'x-cron-secret': SECRET }) =>
  new Request('http://local/functions/v1/send-reminders', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('send-reminders handler', () => {
  it('only accepts POST', async () => {
    const { d } = deps();
    expect((await handleRequest(new Request('http://local/', { method: 'GET' }), d)).status).toBe(405);
  });

  it('refuses to run without a strong CRON_SECRET', async () => {
    const { d, dbFactory } = deps({ cronSecret: 'short' });
    expect((await handleRequest(post({}), d)).status).toBe(500);
    expect(dbFactory).not.toHaveBeenCalled();
  });

  it('rejects a missing or wrong secret before touching the database', async () => {
    const { d, dbFactory } = deps();
    expect((await handleRequest(post({}, {}), d)).status).toBe(401);
    expect((await handleRequest(post({}, { 'x-cron-secret': 'x'.repeat(48) }), d)).status).toBe(401);
    expect(dbFactory).not.toHaveBeenCalled();
  });

  it('accepts the secret as a bearer token too', async () => {
    const { d } = deps();
    expect((await handleRequest(post({}, { Authorization: `Bearer ${SECRET}` }), d)).status).toBe(200);
  });

  it('rejects bodies that are not JSON objects', async () => {
    const { d } = deps();
    expect((await handleRequest(post('[1]'), d)).status).toBe(400);
    expect((await handleRequest(post('{nope'), d)).status).toBe(400);
    expect((await handleRequest(post({ action: 'delete-everything' }), d)).status).toBe(400);
  });

  it('runs the scheduler (dry run while sending is off)', async () => {
    const { d, db, mailer } = deps();
    const res = await handleRequest(post(''), d);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, mode: 'dry_run', generated: 2 });
    expect(db.generateNotifications).toHaveBeenCalledOnce();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('returns 500 with the message when the database fails', async () => {
    const { d, db } = deps();
    db.generateNotifications = vi.fn(async () => { throw new Error('generate_notifications: boom'); });
    const res = await handleRequest(post({}), d);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: 'generate_notifications: boom' });
  });

  describe('test action', () => {
    it('sends a sample even while sending is off', async () => {
      const { d, mailer, dbFactory } = deps();
      const res = await handleRequest(post({ action: 'test', to: 'me@example.com' }), d);
      expect(await res.json()).toEqual({ ok: true, id: 'email_test' });
      const sent = vi.mocked(mailer.send).mock.calls[0][0];
      expect(sent.to).toBe('me@example.com');
      expect(sent.subject).toMatch(/^\[Test\] /);
      expect(dbFactory).not.toHaveBeenCalled();
    });

    it('needs a valid address and an API key', async () => {
      expect((await handleRequest(post({ action: 'test' }), deps().d)).status).toBe(400);
      expect((await handleRequest(post({ action: 'test', to: 'not-an-email' }), deps().d)).status).toBe(400);
      const noKey = deps({ mailer: null, config: parseConfig(() => undefined) });
      const res = await handleRequest(post({ action: 'test', to: 'me@example.com' }), noKey.d);
      expect(await res.json()).toEqual({ error: 'RESEND_API_KEY is not set.' });
    });

    it('respects EMAIL_ALLOWED_RECIPIENTS', async () => {
      const { d, mailer } = deps({
        config: parseConfig((k) => ({ RESEND_API_KEY: 're_x', EMAIL_ALLOWED_RECIPIENTS: 'me@example.com' })[k]),
      });
      expect((await handleRequest(post({ action: 'test', to: 'other@example.com' }), d)).status).toBe(400);
      expect(mailer.send).not.toHaveBeenCalled();
    });

    it('passes a Resend error through as 502', async () => {
      const { d } = deps({ mailer: { send: async () => ({ ok: false, error: 'Resend 401: bad key', permanent: true }) } });
      const res = await handleRequest(post({ action: 'test', to: 'me@example.com' }), d);
      expect(res.status).toBe(502);
    });
  });
});
