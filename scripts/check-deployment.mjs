#!/usr/bin/env node
// @ts-check
/**
 * Checks a deployed CircleBack from the outside, the way a visitor's browser sees it.
 *
 *   npm run check:deploy -- https://your-app.vercel.app
 *
 * App (Vercel): the page loads, deep links work (SPA rewrite), every security header from
 * vercel.json is served, built assets are cached, and no secret key was baked into the bundle.
 * Backend (Supabase), using the URL and publishable key found in the bundle: the migrations were
 * pushed, anonymous visitors cannot read data, Google sign-in is on, password sign-ups are off and
 * the send-reminders function is deployed with its secret.
 *
 * Read-only: it sends GET requests, plus one POST without credentials that the reminder function
 * rejects. Exit code 1 if any check fails; warnings do not fail.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

/** @typedef {'pass' | 'warn' | 'fail'} Status */
/** @typedef {{ status: Status, name: string, detail?: string }} Check */
/** @typedef {(url: string, init?: RequestInit) => Promise<Response>} Fetch */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Headers vercel.json sets on every route, lower-cased names. */
export function expectedHeaders(vercelJson = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'))) {
  /** @type {{ source: string, headers: { key: string, value: string }[] }[]} */
  const rules = vercelJson.headers ?? [];
  const all = rules.find((r) => r.source === '/(.*)')?.headers ?? [];
  return Object.fromEntries(all.map((h) => [h.key.toLowerCase(), h.value]));
}

/** Normalises what the user typed into an origin: adds https:// and drops paths. */
export function toOrigin(input) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new Error('Give the deployed URL, e.g. npm run check:deploy -- https://your-app.vercel.app');
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  return url.origin;
}

/** Script and modulepreload URLs referenced by index.html. */
export function assetPaths(html) {
  const found = new Set();
  for (const m of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+\.js)"/g)) found.add(m[1]);
  return [...found];
}

/**
 * What the build baked in: Vite inlines VITE_* values as string literals, so the Supabase URL and
 * key are visible in the JavaScript (that is expected and safe for the publishable key).
 */
export function findBundleConfig(js) {
  const url = js.match(/https:\/\/[a-z0-9-]+\.supabase\.co(?=["'`/])/)?.[0]
    ?? js.match(/["'`](https:\/\/[a-z0-9.-]+)["'`][^"'`]{0,200}["'`](?:sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)["'`]/)?.[1];
  const key = js.match(/sb_publishable_[A-Za-z0-9_-]{10,}/)?.[0]
    ?? anonJwt(js);
  const secretKey = /sb_secret_[A-Za-z0-9_-]{10,}/.test(js) || jwtRoles(js).includes('service_role');
  return { supabaseUrl: url ?? null, supabaseKey: key ?? null, secretKey };
}

function jwtRoles(js) {
  return [...js.matchAll(/eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)].map((m) => {
    try {
      return String(JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).role ?? '');
    } catch {
      return '';
    }
  });
}

function anonJwt(js) {
  for (const m of js.matchAll(/eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
    try {
      if (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).role === 'anon') return m[0];
    } catch { /* not a JWT */ }
  }
  return null;
}

/** Does the CSP's connect-src allow requests (and Realtime websockets) to this Supabase URL? */
export function cspAllows(csp, supabaseUrl) {
  const directive = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src'));
  if (!directive) return false;
  const host = new URL(supabaseUrl).host;
  const sources = directive.split(/\s+/).slice(1);
  const allows = (scheme) => sources.some((s) => {
    if (s === `${scheme}://${host}`) return true;
    const wild = s.match(new RegExp(`^${scheme}://\\*\\.(.+)$`));
    return !!wild && host.endsWith(`.${wild[1]}`);
  });
  return allows('https') && allows('wss');
}

/**
 * Runs every check. `fetchImpl` is injectable for the unit tests.
 * @param {string} origin
 * @param {{ fetch?: Fetch, headers?: Record<string, string> }} [opts]
 * @returns {Promise<Check[]>}
 */
export async function checkDeployment(origin, opts = {}) {
  const get = opts.fetch ?? fetch;
  const expected = opts.headers ?? expectedHeaders();
  /** @type {Check[]} */
  const out = [];
  const pass = (name, detail) => out.push({ status: 'pass', name, detail });
  const warn = (name, detail) => out.push({ status: 'warn', name, detail });
  const fail = (name, detail) => out.push({ status: 'fail', name, detail });

  // ── App ─────────────────────────────────────────────────────────────────────────────────────
  let home;
  try {
    home = await get(`${origin}/`, { redirect: 'follow' });
  } catch (e) {
    fail('App responds', `${origin} could not be reached (${e instanceof Error ? e.message : e})`);
    return out;
  }
  const html = await home.text();
  if (home.status !== 200 || !html.includes('id="root"')) {
    fail('App responds', `GET / returned ${home.status}${home.status === 200 ? ' but not the CircleBack page' : ''}`);
    return out;
  }
  pass('App responds', `GET / → 200`);

  const deep = await get(`${origin}/people`, { redirect: 'manual' });
  if (deep.status === 200 && (await deep.text()).includes('id="root"')) pass('Deep links work', 'GET /people → index.html (SPA rewrite)');
  else fail('Deep links work', `GET /people returned ${deep.status}; is vercel.json deployed?`);

  const missing = [];
  const different = [];
  for (const [name, value] of Object.entries(expected)) {
    const got = home.headers.get(name);
    if (got == null) missing.push(name);
    else if (got !== value) different.push(name);
  }
  if (missing.length) fail('Security headers', `missing: ${missing.join(', ')}`);
  else if (different.length) warn('Security headers', `differ from vercel.json: ${different.join(', ')}`);
  else pass('Security headers', `${Object.keys(expected).length} headers match vercel.json`);

  const assets = assetPaths(html);
  let js = '';
  for (const asset of assets) {
    const res = await get(new URL(asset, `${origin}/`).href);
    if (res.status !== 200) {
      fail('Built assets', `${asset} returned ${res.status}`);
      continue;
    }
    js += `\n${await res.text()}`;
    if (asset === assets[0]) {
      const cache = res.headers.get('cache-control') ?? '';
      if (cache.includes('immutable')) pass('Asset caching', `${asset}: ${cache}`);
      else warn('Asset caching', `${asset} has Cache-Control "${cache}"; expected immutable`);
    }
  }
  if (!assets.length) fail('Built assets', 'index.html references no JavaScript');

  const config = findBundleConfig(js);
  if (config.secretKey) fail('No secret key in the bundle', 'a secret / service_role key is in the public JavaScript. Rotate it now in Supabase → Project Settings → API Keys, and fix the Vercel variables.');
  else pass('No secret key in the bundle');

  if (!config.supabaseUrl || !config.supabaseKey) {
    warn('Data mode', 'no Supabase URL and key in the bundle: this deployment runs the browser-only demo (VITE_DATA_MODE=local). Set the three VITE_ variables in Vercel and redeploy for real accounts.');
    return out;
  }
  pass('Data mode', `Supabase (${config.supabaseUrl})`);

  const csp = home.headers.get('content-security-policy') ?? '';
  if (cspAllows(csp, config.supabaseUrl)) pass('CSP allows Supabase', 'connect-src covers https:// and wss://');
  else fail('CSP allows Supabase', `connect-src does not allow ${config.supabaseUrl}; add it (https:// and wss://) in vercel.json`);

  // ── Backend ─────────────────────────────────────────────────────────────────────────────────
  const api = config.supabaseUrl;
  const apikey = { apikey: config.supabaseKey };

  try {
    const settings = await get(`${api}/auth/v1/settings`, { headers: apikey });
    if (settings.status === 200) {
      const s = /** @type {{ external?: Record<string, boolean>, disable_signup?: boolean }} */ (await settings.json());
      if (s.external?.google) pass('Google sign-in', 'provider is on');
      else fail('Google sign-in', 'the Google provider is off: Supabase → Authentication → Sign In / Providers → Google');
      if (s.external?.email && !s.disable_signup) {
        warn('Password sign-ups', 'Email provider still allows new sign-ups; turn off "Allow new users to sign up" under Providers → Email (the app has no password form)');
      } else pass('Password sign-ups', 'off');
    } else if (settings.status === 401) {
      fail('Supabase key', 'Supabase rejected the publishable key in the bundle; copy it again into VITE_SUPABASE_PUBLISHABLE_KEY');
    } else {
      fail('Supabase Auth', `GET /auth/v1/settings returned ${settings.status}`);
    }
  } catch (e) {
    fail('Supabase reachable', `${api} could not be reached (${e instanceof Error ? e.message : e}); is the project paused?`);
    return out;
  }

  const rest = await get(`${api}/rest/v1/contacts?select=id&limit=1`, { headers: apikey });
  const restBody = await rest.text();
  if (rest.status === 404 || restBody.includes('PGRST205')) {
    fail('Database schema', 'table contacts not found: run `npx supabase db push --remote`');
  } else if (rest.status === 401 || rest.status === 403 || restBody.includes('42501')) {
    pass('Database schema', 'present; anonymous visitors are refused (permission denied)');
  } else if (rest.status === 200 && restBody.trim() === '[]') {
    pass('Database schema', 'present; anonymous visitors see no rows');
  } else if (rest.status === 200) {
    fail('Anonymous access', 'an anonymous request read contacts rows. Check Row Level Security now.');
  } else {
    warn('Database schema', `GET /rest/v1/contacts returned ${rest.status}`);
  }

  const fn = await get(`${api}/functions/v1/send-reminders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const fnBody = await fn.text();
  if (fn.status === 401 && fnBody.includes('Unauthorized')) pass('Reminder function', 'deployed and refuses requests without the cron secret');
  else if (fn.status === 404) warn('Reminder function', 'send-reminders is not deployed yet (optional: needed for email and closed-browser reminders, see docs/email-reminders.md)');
  else if (fn.status === 500 && fnBody.includes('CRON_SECRET')) fail('Reminder function', 'deployed, but CRON_SECRET is not set: `npx supabase secrets set CRON_SECRET=...`');
  else if (fn.status === 401) fail('Reminder function', 'the gateway asked for a JWT: redeploy with `--no-verify-jwt`');
  else warn('Reminder function', `POST returned ${fn.status}`);

  return out;
}

const ICON = { pass: '✔', warn: '!', fail: '✘' };

async function main() {
  let origin;
  try {
    origin = toOrigin(process.argv[2]);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(2);
  }
  console.log(`Checking ${origin}\n`);
  const checks = await checkDeployment(origin);
  for (const c of checks) console.log(`${ICON[c.status]} ${c.name}${c.detail ? `: ${c.detail}` : ''}`);
  const failed = checks.filter((c) => c.status === 'fail').length;
  const warned = checks.filter((c) => c.status === 'warn').length;
  console.log(`\n${checks.length - failed - warned} passed, ${warned} warning${warned === 1 ? '' : 's'}, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
