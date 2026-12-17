import { expect, test, type Page } from '@playwright/test';

/** Collects console errors (CSP violations are reported there), page crashes and failed requests. */
function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => {
    // A navigation cancels requests still in flight on the old page; that is not a failure.
    if (r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`request failed: ${r.url()} ${r.failure()?.errorText ?? ''}`);
  });
  return problems;
}

async function signUp(page: Page, name = 'Robin Tester') {
  await page.goto('/signup');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(`e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`);
  await page.getByLabel('Password').fill('password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
}

const isoDaysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test('serves the security headers Vercel adds', async ({ request }) => {
  const res = await request.get('/people');
  expect(res.status()).toBe(200);
  const h = res.headers();
  expect(h['content-security-policy']).toContain("default-src 'self'");
  expect(h['content-security-policy']).toContain("script-src 'self';");
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['content-security-policy']).toContain("object-src 'none'");
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
});

test('signed-out visitors are sent to the login page', async ({ page }) => {
  await page.goto('/people');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('every page renders without errors, CSP violations or sideways scrolling', async ({ page }) => {
  const problems = watchForProblems(page);
  await signUp(page);
  // A very long unbroken name must wrap or truncate, never push the layout sideways.
  await page.goto('/people/new');
  await page.getByLabel('Full name').fill(`Wolfeschlegelsteinhausenbergerdorff${'x'.repeat(60)}`);
  await page.getByLabel('Last contacted').fill(isoDaysAgo(90));
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
  const pages: [string, string | RegExp][] = [
    ['/', /^Good (morning|afternoon|evening), Robin$/],
    ['/people', 'People'],
    ['/people/new', 'Add a person'],
    ['/interactions', 'Interaction history'],
    ['/birthdays', 'Birthdays'],
    ['/gifts', 'Gift planner'],
    ['/notifications', 'Notifications'],
    ['/settings', 'Settings'],
  ];
  for (const [path, heading] of pages) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first(), path).toHaveText(heading);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(1);
  }
  expect(problems).toEqual([]);
});

test('scenario 1 + 5 in the UI: overdue person, log a call, back on track', async ({ page }) => {
  const problems = watchForProblems(page);
  await signUp(page);

  await page.goto('/people/new');
  await page.getByLabel('Full name').fill('Ava Overdue');
  await page.getByLabel('Last contacted').fill(isoDaysAgo(35));
  await page.getByLabel(/Check in every/).fill('30');
  await page.getByRole('button', { name: 'Add person' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ava Overdue');
  const status = page.locator('dt', { hasText: 'Status' }).locator('xpath=following-sibling::dd');
  await expect(status).toHaveText('Overdue');

  await page.getByRole('button', { name: 'Log a phone call' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log an interaction' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Notes').fill('Long catch-up call');
  await dialog.getByRole('button', { name: 'Save interaction' }).click();
  await expect(dialog).toBeHidden();

  await expect(status).toHaveText('On track');
  await expect(page.getByText('Long catch-up call')).toBeVisible();
  expect(problems).toEqual([]);
});

test('scenario 7 in the UI: a second account sees none of the first account\'s people', async ({ browser }) => {
  const alice = await browser.newPage();
  await signUp(alice, 'Alice');
  await alice.goto('/people/new');
  await alice.getByLabel('Full name').fill('Only Alice Knows');
  await alice.getByRole('button', { name: 'Add person' }).click();
  await expect(alice.getByRole('heading', { level: 1 })).toHaveText('Only Alice Knows');
  const aliceProfile = alice.url();

  // Same browser storage, different account (demo mode keeps both in this browser).
  await alice.goto('/settings');
  await alice.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(alice).toHaveURL(/\/login$/);
  await signUp(alice, 'Bob');
  await alice.goto('/people');
  await expect(alice.getByText('Only Alice Knows')).toHaveCount(0);
  await alice.goto(aliceProfile);
  await expect(alice.getByText('Only Alice Knows')).toHaveCount(0);
});

test('keyboard: Escape closes dialogs and the mobile menu', async ({ page, isMobile }) => {
  await signUp(page);
  await page.goto('/interactions');
  await page.getByRole('button', { name: 'Log interaction' }).click();
  await expect(page.getByRole('dialog', { name: 'Log an interaction' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  if (isMobile) {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
  }
});
