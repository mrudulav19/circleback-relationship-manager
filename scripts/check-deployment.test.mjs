import { describe, expect, it } from 'vitest';
import { assetPaths, checkDeployment, cspAllows, expectedHeaders, findBundleConfig, toOrigin } from './check-deployment.mjs';

const ORIGIN = 'https://circleback.example.app';
const API = 'https://abcdefghijklmnopqrst.supabase.co';
const KEY = 'sb_publishable_AbCdEfGhIjKlMnOp_123';
const HEADERS = expectedHeaders();
const INDEX = '<!doctype html><html><head><script type="module" crossorigin src="/assets/index-abc.js"></script><link rel="modulepreload" crossorigin href="/assets/react-def.js"></head><body><div id="root"></div></body></html>';
const BUNDLE = `const a="${API}",b="${KEY}";createClient(a,b)`;

const respond = (status, body = '', headers = {}) => new Response(body, { status, headers });

/** A fake of the deployed app and Supabase: `overrides` replaces single routes. */
function fakeFetch(overrides = {}) {
  const routes = {
    [`GET ${ORIGIN}/`]: () => respond(200, INDEX, HEADERS),
    [`GET ${ORIGIN}/people`]: () => respond(200, INDEX, HEADERS),
    [`GET ${ORIGIN}/assets/index-abc.js`]: () => respond(200, BUNDLE, { 'cache-control': 'public, max-age=31536000, immutable' }),
    [`GET ${ORIGIN}/assets/react-def.js`]: () => respond(200, 'react()'),
    [`GET ${API}/auth/v1/settings`]: () => respond(200, JSON.stringify({ external: { google: true, email: true }, disable_signup: true })),
    [`GET ${API}/rest/v1/contacts?select=id&limit=1`]: () => respond(401, '{"code":"42501","message":"permission denied for table contacts"}'),
    [`POST ${API}/functions/v1/send-reminders`]: () => respond(401, '{"error":"Unauthorized."}'),
    ...overrides,
  };
  return async (url, init = {}) => {
    const route = routes[`${init.method ?? 'GET'} ${url}`];
    if (!route) throw new Error(`unexpected request ${url}`);
    return route();
  };
}

const run = (overrides) => checkDeployment(ORIGIN, { fetch: fakeFetch(overrides), headers: HEADERS });
const statusOf = (checks, name) => checks.find((c) => c.name === name)?.status;

describe('check-deployment', () => {
  it('passes a correctly deployed app and backend', async () => {
    const checks = await run();
    expect(checks.filter((c) => c.status !== 'pass')).toEqual([]);
    expect(checks.map((c) => c.name)).toEqual([
      'App responds', 'Deep links work', 'Security headers', 'Asset caching', 'No secret key in the bundle',
      'Data mode', 'CSP allows Supabase', 'Google sign-in', 'Password sign-ups', 'Database schema', 'Reminder function',
    ]);
  });

  it('fails when deep links 404 or a security header is missing', async () => {
    const { 'content-security-policy': _csp, ...withoutCsp } = HEADERS;
    const checks = await run({
      [`GET ${ORIGIN}/`]: () => respond(200, INDEX, withoutCsp),
      [`GET ${ORIGIN}/people`]: () => respond(404, 'Not found'),
    });
    expect(statusOf(checks, 'Deep links work')).toBe('fail');
    expect(checks.find((c) => c.name === 'Security headers')).toMatchObject({ status: 'fail', detail: 'missing: content-security-policy' });
  });

  it('warns and stops when the build has no Supabase settings (demo mode)', async () => {
    const checks = await run({ [`GET ${ORIGIN}/assets/index-abc.js`]: () => respond(200, 'demo()', { 'cache-control': 'public, max-age=31536000, immutable' }) });
    expect(statusOf(checks, 'Data mode')).toBe('warn');
    expect(checks.some((c) => c.name === 'Google sign-in')).toBe(false);
  });

  it('fails loudly when a secret key is in the bundle', async () => {
    const leaked = `${BUNDLE};const s="sb_secret_ZZZZZZZZZZZZZZZZ"`;
    const checks = await run({ [`GET ${ORIGIN}/assets/index-abc.js`]: () => respond(200, leaked, { 'cache-control': 'immutable' }) });
    expect(statusOf(checks, 'No secret key in the bundle')).toBe('fail');
  });

  it('explains a missing schema, Google turned off, open sign-ups and an undeployed function', async () => {
    const checks = await run({
      [`GET ${API}/auth/v1/settings`]: () => respond(200, JSON.stringify({ external: { google: false, email: true }, disable_signup: false })),
      [`GET ${API}/rest/v1/contacts?select=id&limit=1`]: () => respond(404, '{"code":"PGRST205"}'),
      [`POST ${API}/functions/v1/send-reminders`]: () => respond(404, 'not found'),
    });
    expect(statusOf(checks, 'Google sign-in')).toBe('fail');
    expect(statusOf(checks, 'Password sign-ups')).toBe('warn');
    expect(checks.find((c) => c.name === 'Database schema')?.detail).toContain('db push --remote');
    expect(statusOf(checks, 'Reminder function')).toBe('warn');
  });

  it('fails when anonymous visitors can read rows or the cron secret is missing', async () => {
    const checks = await run({
      [`GET ${API}/rest/v1/contacts?select=id&limit=1`]: () => respond(200, '[{"id":"x"}]'),
      [`POST ${API}/functions/v1/send-reminders`]: () => respond(500, '{"error":"CRON_SECRET is not configured."}'),
    });
    expect(statusOf(checks, 'Anonymous access')).toBe('fail');
    expect(statusOf(checks, 'Reminder function')).toBe('fail');
  });

  it('stops early when the app cannot be reached', async () => {
    const checks = await run({ [`GET ${ORIGIN}/`]: () => { throw new Error('ENOTFOUND'); } });
    expect(checks).toEqual([{ status: 'fail', name: 'App responds', detail: expect.stringContaining('ENOTFOUND') }]);
  });
});

describe('helpers', () => {
  it('normalises the URL to an origin', () => {
    expect(toOrigin('circleback.vercel.app/people')).toBe('https://circleback.vercel.app');
    expect(toOrigin(' https://x.vercel.app/ ')).toBe('https://x.vercel.app');
    expect(() => toOrigin('')).toThrow(/deployed URL/);
  });

  it('finds the scripts index.html loads', () => {
    expect(assetPaths(INDEX)).toEqual(['/assets/index-abc.js', '/assets/react-def.js']);
  });

  it('reads the Supabase URL and key from the bundle, including legacy anon keys', () => {
    expect(findBundleConfig(BUNDLE)).toEqual({ supabaseUrl: API, supabaseKey: KEY, secretKey: false });
    const jwt = (role) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.c2ln`;
    expect(findBundleConfig(`x("${API}","${jwt('anon')}")`).supabaseKey).toBe(jwt('anon'));
    expect(findBundleConfig(`x("${API}","${jwt('service_role')}")`).secretKey).toBe(true);
    expect(findBundleConfig(`x("https://db.example.org","${KEY}")`).supabaseUrl).toBe('https://db.example.org');
  });

  it('checks connect-src against the Supabase host, wildcards included', () => {
    const csp = HEADERS['content-security-policy'];
    expect(cspAllows(csp, API)).toBe(true);
    expect(cspAllows(csp, 'https://db.example.org')).toBe(false);
    expect(cspAllows("connect-src 'self' https://db.example.org wss://db.example.org", 'https://db.example.org')).toBe(true);
    expect(cspAllows("connect-src 'self' https://db.example.org", 'https://db.example.org')).toBe(false);
  });
});
