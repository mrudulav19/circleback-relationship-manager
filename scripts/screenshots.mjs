#!/usr/bin/env node
// @ts-check
/**
 * Regenerates the README screenshots (screenshots/02–14) from the demo, with fictional people only.
 *
 *   npm run screenshots
 *
 * Builds the app in demo mode, serves it with `vite preview`, and drives Chromium through each page.
 * Uses Playwright's Chromium (`npx playwright install chromium` once), or the browser in
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE. Two are left alone: 01-login.png shows the Google sign-in page of
 * Supabase mode (the demo build shows the demo form instead), and 15-email-digest.png comes from the
 * email template, not the app.
 */
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium, devices } from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'screenshots');
const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}`;
const VITE = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const env = { ...process.env, VITE_DATA_MODE: 'local' }; // demo mode, whatever .env says

console.log('Building the demo…');
const build = spawnSync(process.execPath, [VITE, 'build', '--logLevel', 'warn'], { cwd: ROOT, env, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const server = spawn(process.execPath, [VITE, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, env, stdio: 'ignore' });
const stop = () => { if (!server.killed) server.kill(); };
process.on('exit', stop);

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/login`)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`vite preview did not start on port ${PORT}`);
}

/** @param {import('@playwright/test').Page} page @param {string} name */
async function shot(page, name, fullPage = true) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, name), fullPage, animations: 'disabled' });
  console.log(`  ${name}`);
}

/** Opens the demo as "Mira", which seeds the fictional people. @param {import('@playwright/test').Page} page */
async function enterDemo(page) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Your name').fill('Mira');
  await page.getByRole('button', { name: 'Explore the demo' }).click();
  await page.waitForURL(`${BASE}/`);
}

async function main() {
  await waitForServer();
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  try {
    console.log('Desktop:');
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'UTC', locale: 'en-US' });
    const page = await desktop.newPage();

    await enterDemo(page);
    await shot(page, '02-dashboard.png');

    await page.goto(`${BASE}/people`);
    await shot(page, '03-people.png');

    await page.getByRole('link', { name: /Ava Thompson/ }).first().click();
    await page.getByRole('heading', { level: 1, name: 'Ava Thompson' }).waitFor();
    await shot(page, '04-contact-profile.png');

    await page.goto(`${BASE}/interactions`);
    await shot(page, '05-interactions.png');

    await page.getByRole('button', { name: /^Edit / }).first().click();
    await page.getByRole('dialog').waitFor();
    await shot(page, '13-edit-interaction.png', false);
    await page.keyboard.press('Escape');

    await page.goto(`${BASE}/birthdays`);
    await shot(page, '06-birthdays.png');

    await page.goto(`${BASE}/gifts`);
    await shot(page, '07-gifts.png');

    await page.goto(`${BASE}/notifications`);
    await shot(page, '08-notifications.png');

    await page.goto(`${BASE}/settings`);
    await shot(page, '09-settings.png');

    await page.goto(`${BASE}/people/new`);
    await shot(page, '10-add-contact.png');

    await page.goto(`${BASE}/`);
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await page.getByRole('dialog', { name: 'Latest reminders' }).waitFor();
    await shot(page, '14-notification-bell.png', false);
    await desktop.close();

    console.log('Phone:');
    const phone = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'UTC', locale: 'en-US' });
    const mobile = await phone.newPage();
    await enterDemo(mobile);
    await shot(mobile, '11-mobile-dashboard.png', false);
    await mobile.goto(`${BASE}/people`);
    await shot(mobile, '12-mobile-people.png', false);
    await phone.close();
  } finally {
    await browser.close();
    stop();
  }
}

await main();
