import { describe, expect, it } from 'vitest';
import { createResendMailer, isPermanent } from './resend.ts';
import type { OutgoingEmail } from './types.ts';

const email: OutgoingEmail = {
  to: 'me@example.com',
  from: 'CircleBack <onboarding@resend.dev>',
  subject: 'Hello',
  html: '<p>Hi</p>',
  text: 'Hi',
  idempotencyKey: 'circleback-digest/u/2026-12-17/abc-1',
};

function fakeFetch(replies: Array<{ status: number; body?: unknown; headers?: Record<string, string> }>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = replies.shift()!;
    return new Response(r.body === undefined ? 'oops' : JSON.stringify(r.body), { status: r.status, headers: r.headers });
  };
  return { fetch, calls };
}

describe('Resend mailer', () => {
  it('posts the email with the API key and idempotency key', async () => {
    const { fetch, calls } = fakeFetch([{ status: 200, body: { id: 'email_1' } }]);
    const result = await createResendMailer('re_test', { fetch }).send(email);
    expect(result).toEqual({ ok: true, id: 'email_1' });
    expect(calls[0].url).toBe('https://api.resend.com/emails');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer re_test');
    expect(headers['Idempotency-Key']).toBe(email.idempotencyKey);
    const body = JSON.parse(calls[0].init.body as string);
    expect(body).toMatchObject({ from: email.from, to: ['me@example.com'], subject: 'Hello', html: '<p>Hi</p>', text: 'Hi' });
  });

  it('reports a validation error as permanent', async () => {
    const { fetch } = fakeFetch([
      { status: 403, body: { name: 'validation_error', message: 'You can only send testing emails to your own email address' } },
    ]);
    const result = await createResendMailer('re_test', { fetch }).send(email);
    expect(result).toEqual({
      ok: false,
      permanent: true,
      error: 'Resend 403 validation_error: You can only send testing emails to your own email address',
    });
  });

  it('waits once after a rate limit, then succeeds', async () => {
    const { fetch, calls } = fakeFetch([
      { status: 429, body: { name: 'rate_limit_exceeded', message: 'Too many requests' }, headers: { 'retry-after': '0' } },
      { status: 200, body: { id: 'email_2' } },
    ]);
    const result = await createResendMailer('re_test', { fetch }).send(email);
    expect(result).toEqual({ ok: true, id: 'email_2' });
    expect(calls).toHaveLength(2);
  });

  it('keeps server errors and non-JSON responses retryable', async () => {
    const { fetch } = fakeFetch([{ status: 502 }]);
    const result = await createResendMailer('re_test', { fetch, baseUrl: 'http://mock/' }).send(email);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.permanent).toBe(false);
  });

  it('classifies statuses', () => {
    expect(isPermanent(400, 'validation_error')).toBe(true);
    expect(isPermanent(401, 'missing_api_key')).toBe(true);
    expect(isPermanent(409, 'invalid_idempotent_request')).toBe(true);
    expect(isPermanent(409, 'concurrent_idempotent_requests')).toBe(false);
    expect(isPermanent(429, 'rate_limit_exceeded')).toBe(false);
    expect(isPermanent(500, undefined)).toBe(false);
  });
});
