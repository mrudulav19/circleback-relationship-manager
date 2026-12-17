/**
 * End-to-end test of the scheduled run against a real Supabase stack: the request handler, the
 * database functions and the Resend client (with Resend's HTTP API faked, so nothing is sent).
 *
 *   npx supabase start
 *   SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_KEY=<publishable key> \
 *   SUPABASE_TEST_SECRET_KEY=<secret key> npm run test:integration
 *
 * Skipped unless both keys are set. Never point this at a production project: it creates
 * throwaway accounts, and a run processes every account in the database.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSchedulerDb } from './db.ts';
import { handleRequest } from './handler.ts';
import { createResendMailer } from './resend.ts';
import { parseConfig, runScheduler } from './scheduler.ts';

declare const process: { env: Record<string, string | undefined> };

const url = process.env.SUPABASE_TEST_URL;
const publishableKey = process.env.SUPABASE_TEST_KEY ?? '';
const secretKey = process.env.SUPABASE_TEST_SECRET_KEY ?? '';
const CRON_SECRET = 'c'.repeat(64);

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

interface Captured {
  to: string;
  subject: string;
  text: string;
  key: string;
}

/** Resend stand-in: records each email, honours idempotency keys, fails on request. */
function fakeResend() {
  const sent: Captured[] = [];
  const byKey = new Map<string, string>();
  const failFor = new Set<string>();
  const fetch = async (_url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    const body = JSON.parse(init.body as string) as { to: string[]; subject: string; text: string };
    await new Promise((r) => setTimeout(r, 20)); // a little latency, so concurrent runs overlap
    if (failFor.has(body.to[0])) {
      return new Response(JSON.stringify({ name: 'internal_server_error', message: 'Try again' }), { status: 500 });
    }
    const key = headers['Idempotency-Key'];
    const existing = byKey.get(key);
    if (existing) return new Response(JSON.stringify({ id: existing }), { status: 200 });
    const id = `email_${sent.length + 1}`;
    byKey.set(key, id);
    sent.push({ to: body.to[0], subject: body.subject, text: body.text, key });
    return new Response(JSON.stringify({ id }), { status: 200 });
  };
  return { sent, failFor, mailer: createResendMailer('re_fake', { fetch }) };
}

describe.skipIf(!url || !secretKey)('send-reminders (integration)', () => {
  const admin: SupabaseClient = createClient(url!, secretKey, opts);
  const db = createSchedulerDb(admin);
  const stamp = Date.now();
  const addr = (name: string) => `${name}+${stamp}@example.com`;
  const users: Record<string, { id: string; client: SupabaseClient }> = {};
  const sendingConfig = parseConfig((k) => ({ EMAIL_SENDING_ENABLED: 'true', RESEND_API_KEY: 're_fake' })[k]);
  const fast = { ...sendingConfig, sendIntervalMs: 0 };

  async function makeUser(name: string, timezone: string) {
    const { data, error } = await admin.auth.admin.createUser({
      email: addr(name),
      password: `pw-${stamp}-${name}`,
      email_confirm: true,
      user_metadata: { display_name: name[0].toUpperCase() + name.slice(1), timezone },
    });
    if (error) throw error;
    const client = createClient(url!, publishableKey, opts);
    const { error: signInError } = await client.auth.signInWithPassword({ email: addr(name), password: `pw-${stamp}-${name}` });
    if (signInError) throw signInError;
    await client.rpc('ensure_my_profile');
    // Email hour 0: always past it, whatever time the test runs.
    const { error: prefError } = await client.from('reminder_preferences').update({ email_hour: 0 }).eq('user_id', data.user.id);
    if (prefError) throw prefError;
    users[name] = { id: data.user.id, client };
    return users[name];
  }

  async function addOverdue(client: SupabaseClient, fullName: string) {
    const last = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
    const { error } = await client.from('contacts').insert({
      full_name: fullName, phone: '+919876543210', relationship_type: 'friend', closeness_level: 3, last_contacted_at: last, checkin_interval_days: 30,
    });
    if (error) throw error;
  }

  async function emailRows(userId: string) {
    const { data, error } = await admin
      .from('notifications')
      .select('title, in_app, email_status, email_attempts, email_message_id, email_error')
      .eq('user_id', userId)
      .order('title');
    if (error) throw error;
    return data;
  }

  const post = (body: unknown) =>
    new Request('http://local/functions/v1/send-reminders', {
      method: 'POST',
      headers: { 'x-cron-secret': CRON_SECRET, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    const alice = await makeUser('alice', 'Asia/Kolkata');
    const bob = await makeUser('bob', 'America/Los_Angeles');
    await addOverdue(alice.client, 'Olivia Overdue');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const [, m, d] = today.split('-').map(Number);
    const { error } = await alice.client.from('contacts').insert({
      full_name: 'Fay Family', phone: '+919876543210', relationship_type: 'family', closeness_level: 5, checkin_interval_days: 30,
      last_contacted_at: today, birthday_month: m, birthday_day: d,
    });
    if (error) throw error;
    await addOverdue(bob.client, 'Ben Overdue');
    // Scenario 6: Bob turns email reminders off.
    const { error: offError } = await bob.client.from('reminder_preferences').update({ email_enabled: false }).eq('user_id', bob.id);
    if (offError) throw offError;
  });

  it('dry run by default: reminders are created with nobody signed in, nothing is sent or claimed', async () => {
    const { sent, mailer } = fakeResend();
    const res = await handleRequest(post({}), {
      cronSecret: CRON_SECRET,
      config: parseConfig((k) => ({ RESEND_API_KEY: 're_fake' })[k]),
      db: () => db,
      mailer,
      log: () => {},
    });
    const summary = await res.json();
    expect(res.status).toBe(200);
    expect(summary.mode).toBe('dry_run');
    expect(summary.preview).toContainEqual({ to: 'a•••@example.com', subject: "It's Fay's birthday today 🎉 + 1 more reminder", reminders: 2 });
    expect(sent).toHaveLength(0);

    const alice = await emailRows(users.alice.id);
    expect(alice.map((r) => r.title)).toEqual(["It's Fay's birthday today 🎉", 'Time to reach out to Olivia']);
    expect(alice.every((r) => r.email_status === 'pending' && r.email_attempts === 0)).toBe(true);
  });

  it('scenario 6: with email off, in-app reminders continue but no email is queued', async () => {
    const bob = await emailRows(users.bob.id);
    expect(bob).toEqual([
      { title: 'Time to reach out to Ben', in_app: true, email_status: 'skipped', email_attempts: 0, email_message_id: null, email_error: null },
    ]);
    const { data } = await users.bob.client.from('notifications').select('title');
    expect(data?.map((r) => r.title)).toEqual(['Time to reach out to Ben']);
  });

  it('sends one digest per user with every pending reminder, and records delivery', async () => {
    const { sent, mailer } = fakeResend();
    const summary = await runScheduler(db, mailer, fast);
    expect(summary.mode).toBe('send');
    const mine = sent.filter((e) => e.to.endsWith(`+${stamp}@example.com`));
    expect(mine.map((e) => [e.to, e.subject])).toEqual([[addr('alice'), "It's Fay's birthday today 🎉 + 1 more reminder"]]);
    expect(mine[0].text).toContain('Hi Alice,');
    expect(mine[0].text).toContain('Time to reach out to Olivia');

    const alice = await emailRows(users.alice.id);
    expect(alice.map((r) => r.email_status)).toEqual(['sent', 'sent']);
    expect(new Set(alice.map((r) => r.email_message_id)).size).toBe(1);
    expect((await emailRows(users.bob.id))[0].email_status).toBe('skipped');
  });

  it('never sends the same reminder twice, and at most one digest a day', async () => {
    const { sent, mailer } = fakeResend();
    await runScheduler(db, mailer, fast);
    expect(sent.filter((e) => e.to === addr('alice'))).toHaveLength(0);

    // A new reminder later the same day waits for tomorrow's digest.
    await addOverdue(users.alice.client, 'Pia Later');
    await runScheduler(db, mailer, fast);
    expect(sent.filter((e) => e.to === addr('alice'))).toHaveLength(0);
    const pia = (await emailRows(users.alice.id)).find((r) => r.title === 'Time to reach out to Pia');
    expect(pia?.email_status).toBe('pending');
  });

  it('two overlapping runs send a digest only once', async () => {
    const dana = await makeUser('dana', 'Europe/Berlin');
    await addOverdue(dana.client, 'Dev Overdue');
    const { sent, mailer } = fakeResend();
    await Promise.all([runScheduler(db, mailer, fast), runScheduler(db, mailer, fast), runScheduler(db, mailer, fast)]);
    expect(sent.filter((e) => e.to === addr('dana'))).toHaveLength(1);
    expect((await emailRows(dana.id)).map((r) => r.email_status)).toEqual(['sent']);
  });

  it('keeps a failed email pending for a later run instead of retrying at once', async () => {
    const eve = await makeUser('eve', 'UTC');
    await addOverdue(eve.client, 'Eli Overdue');
    const { sent, failFor, mailer } = fakeResend();
    failFor.add(addr('eve'));
    const summary = await runScheduler(db, mailer, fast);
    expect(summary.errors.some((e) => e.startsWith('e•••@example.com: Resend 500'))).toBe(true);
    let rows = await emailRows(eve.id);
    expect(rows[0]).toMatchObject({ email_status: 'pending', email_attempts: 1, email_error: 'Resend 500 internal_server_error: Try again' });

    failFor.clear();
    await runScheduler(db, mailer, fast);
    expect(sent.filter((e) => e.to === addr('eve'))).toHaveLength(0);
    rows = await emailRows(eve.id);
    expect(rows[0].email_attempts).toBe(1);
  });

  it('users cannot reach the email queue or each other\'s reminders', async () => {
    const { error } = await users.alice.client.rpc('email_digests', { p_claim: true });
    expect(error?.message).toMatch(/permission denied/);
    const { error: recordError } = await users.alice.client.rpc('record_email_result', {
      p_user: users.alice.id, p_ids: [], p_outcome: 'sent',
    });
    expect(recordError?.message).toMatch(/permission denied/);
    const { data } = await users.alice.client.from('notifications').select('user_id');
    expect(new Set(data?.map((r) => r.user_id))).toEqual(new Set([users.alice.id]));
    const { error: markerError } = await users.alice.client
      .from('reminder_preferences').update({ email_last_sent_on: null }).eq('user_id', users.alice.id);
    expect(markerError?.message).toMatch(/permission denied/);
  });
});
