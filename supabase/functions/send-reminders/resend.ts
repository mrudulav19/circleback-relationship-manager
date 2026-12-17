// Minimal Resend client over fetch (https://resend.com/docs/api-reference/emails/send-email).
// No SDK, so the function has no extra dependency and tests can pass a fake fetch.

import type { Mailer, OutgoingEmail, SendResult } from './types.ts';

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Errors worth retrying on a later run: rate limits, a request with the same idempotency key still
 * in flight, timeouts and server errors. Other 4xx (invalid address, unverified sender domain,
 * test-mode recipient restriction, bad API key) need a person to fix something first.
 */
export function isPermanent(status: number, name: string | undefined): boolean {
  if (status === 429 || status === 408 || status >= 500) return false;
  if (status === 409 && name === 'concurrent_idempotent_requests') return false;
  return status >= 400;
}

export function createResendMailer(
  apiKey: string,
  opts: { fetch?: FetchLike; baseUrl?: string; maxRateLimitWaitMs?: number } = {},
): Mailer {
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  const url = `${(opts.baseUrl ?? 'https://api.resend.com').replace(/\/+$/, '')}/emails`;
  const maxWait = opts.maxRateLimitWaitMs ?? 5000;

  async function attempt(email: OutgoingEmail): Promise<{ res: Response; json: Record<string, unknown> }> {
    const res = await doFetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': email.idempotencyKey,
        'User-Agent': 'circleback-send-reminders',
      },
      body: JSON.stringify({
        from: email.from,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        tags: [{ name: 'category', value: 'reminder_digest' }],
      }),
    });
    let json: Record<string, unknown> = {};
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      // Non-JSON error page: keep the status.
    }
    return { res, json };
  }

  return {
    async send(email: OutgoingEmail): Promise<SendResult> {
      let { res, json } = await attempt(email);
      // One polite retry after a rate limit, if Resend asks for a short wait.
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after') ?? '1') * 1000;
        if (Number.isFinite(wait) && wait <= maxWait) {
          await sleep(Math.max(wait, 250));
          ({ res, json } = await attempt(email));
        }
      }
      if (res.ok && typeof json.id === 'string') return { ok: true, id: json.id };
      const name = typeof json.name === 'string' ? json.name : undefined;
      const message = typeof json.message === 'string' ? json.message : res.statusText || 'Request failed';
      return {
        ok: false,
        error: `Resend ${res.status}${name ? ` ${name}` : ''}: ${message}`.slice(0, 500),
        permanent: isPermanent(res.status, name),
      };
    },
  };
}
