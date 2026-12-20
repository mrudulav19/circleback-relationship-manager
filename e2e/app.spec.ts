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

/** Demo mode stands in for Google sign-in (Google's pages cannot be automated). */
async function signUp(page: Page, name = 'Robin Tester') {
  await page.goto('/login');
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Explore the demo' }).click();
  await expect(page).toHaveURL('/');
}

/** The phone number field (the country picker sits next to it). */
const phoneInput = (page: Page) => page.getByRole('textbox', { name: 'Phone' });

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
  await expect(page.getByRole('heading', { name: 'Welcome to CircleBack' })).toBeVisible();
  // No email and password form any more.
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await expect(page.getByLabel('Email')).toHaveCount(0);
});

test('the side menu stays hidden until the menu button is clicked', async ({ page }) => {
  await signUp(page);
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Gift planner' })).toHaveCount(0);
  // No tab bar either, on phones or computers: the side menu is the only navigation.
  await expect(page.getByRole('navigation')).toHaveCount(0);

  // The profile is separate: it opens Settings, not the menu.
  await page.getByRole('link', { name: 'Your profile and settings' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(menu).toHaveCount(0);

  const menuButton = page.getByRole('button', { name: 'Open menu' });
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  await menuButton.click();
  await expect(menu).toBeVisible();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByText('Robin Tester')).toBeVisible();

  // Picking a page closes the menu again.
  await menu.getByRole('link', { name: 'Gift planner' }).click();
  await expect(page).toHaveURL(/\/gifts$/);
  await expect(menu).toHaveCount(0);

  // So does the Close button.
  await menuButton.click();
  await menu.getByRole('button', { name: 'Close menu' }).click();
  await expect(menu).toHaveCount(0);
});

test('old email and password pages lead to the sign-in page', async ({ page }) => {
  for (const path of ['/signup', '/forgot-password', '/reset-password']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
});

test('every page renders without errors, CSP violations or sideways scrolling', async ({ page }) => {
  const problems = watchForProblems(page);
  await signUp(page);
  // A very long unbroken name must wrap or truncate, never push the layout sideways.
  await page.goto('/people/new');
  await page.getByLabel('Full name').fill(`Wolfeschlegelsteinhausenbergerdorff${'x'.repeat(60)}`);
  await phoneInput(page).fill('+44 20 7946 0958');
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
  await phoneInput(page).fill('+1 201 555 0123');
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
  await phoneInput(alice).fill('+61 4 1234 5678');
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

test('keyboard: Escape closes dialogs and the menu', async ({ page }) => {
  await signUp(page);
  await page.goto('/interactions');
  await page.getByRole('button', { name: 'Log interaction' }).click();
  await expect(page.getByRole('dialog', { name: 'Log an interaction' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const menuButton = page.getByRole('button', { name: 'Open menu' });
  await menuButton.click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
  await expect(menuButton).toBeFocused();
});

test('phone numbers: required, validated, international, then Call and Copy on the profile', async ({ page, context, isMobile }) => {
  const problems = watchForProblems(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUp(page);
  await page.goto('/people/new');
  await page.getByLabel('Full name').fill('Priya Caller');

  // 1. Cannot be saved without a phone number.
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText('Add a phone number')).toBeVisible();
  await expect(page).toHaveURL(/\/people\/new$/);

  // 2. An invalid number shows an error.
  await page.getByLabel('Country calling code').selectOption('IN');
  await phoneInput(page).fill('12345');
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText(/doesn't look like a valid India number/)).toBeVisible();
  await expect(page).toHaveURL(/\/people\/new$/);

  // 3. A valid number is accepted: national digits with the chosen country code.
  await phoneInput(page).fill('98765 43210');
  await expect(page.getByText('Saved as +91 98765 43210')).toBeVisible();
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Priya Caller');

  await expect(page.getByTestId('phone-number')).toHaveText('+91 98765 43210');
  await expect(page.getByTestId('phone-country')).toContainText('India');
  await expect(page.getByTestId('phone-country')).toContainText('Country code +91');

  // 4. Copy number puts the E.164 number on the clipboard and confirms it.
  await page.getByRole('button', { name: 'Copy number' }).click();
  await expect(page.getByText('Number copied to the clipboard.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('+919876543210');

  // Editing applies the same validation, and an international number moves the country picker.
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(phoneInput(page)).toHaveValue('098765 43210');
  await phoneInput(page).fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Add a phone number')).toBeVisible();
  await phoneInput(page).fill('+44 20 7946 0958');
  await expect(page.getByLabel('Country calling code')).toHaveValue('GB');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByTestId('phone-number')).toHaveText('+44 20 7946 0958');
  // 5. Call is a semantic tel: link with the E.164 number; nothing is dialled automatically.
  const call = page.getByRole('link', { name: /^Call Priya Caller/ });
  await expect(call).toHaveAttribute('href', 'tel:+442079460958');
  if (!isMobile) {
    // Headless Chromium has no calling app: the page must stay put and offer to log the call.
    await call.click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('button', { name: 'Log this call' })).toBeVisible();
  }

  expect(problems.filter((p) => !p.includes('tel:'))).toEqual([]);
});

test('gift ratings and shopping links: rate, re-rate, sort, search and persist', async ({ page, context }) => {
  const problems = watchForProblems(page);
  await signUp(page);
  await page.goto('/people/new');
  await page.getByLabel('Full name').fill('Best Friend');
  await phoneInput(page).fill('+91 98765 43210');
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Best Friend');

  const addGift = async (name: string, stars: number) => {
    await page.getByRole('button', { name: 'Add idea' }).click();
    const dialog = page.getByRole('dialog', { name: 'New gift idea' });
    await dialog.getByLabel('Gift', { exact: true }).fill(name);
    // The rating has no default: saving without one is refused.
    await dialog.getByRole('button', { name: 'Add gift' }).click();
    await expect(dialog.getByText('Choose a star rating.')).toBeVisible();
    await dialog.getByRole('radio', { name: new RegExp(`^${stars} stars?:`) }).click();
    await dialog.getByRole('button', { name: 'Add gift' }).click();
    await expect(dialog).toBeHidden();
  };
  await addGift('Silver bracelet', 2);
  await addGift('Kindle Paperwhite', 5);
  await addGift('Rock & Roll "Hits" #1', 3);

  const card = (name: string) => page.getByTestId('gift-item').filter({ hasText: name });
  // Five-star gift saved, highest rated first.
  await expect(card('Kindle Paperwhite').getByTestId('gift-rating')).toHaveAttribute('data-rating', '5');
  await expect(page.getByTestId('gift-item').first()).toContainText('Kindle Paperwhite');

  // Shopping links come from the saved name, encoded, opening safely in a new tab.
  const amazon = card('Kindle Paperwhite').getByRole('link', { name: /Search Amazon India/ });
  const flipkart = card('Kindle Paperwhite').getByRole('link', { name: /Search Flipkart/ });
  await expect(amazon).toHaveAttribute('href', 'https://www.amazon.in/s?k=Kindle%20Paperwhite');
  await expect(flipkart).toHaveAttribute('href', 'https://www.flipkart.com/search?q=Kindle%20Paperwhite');
  for (const link of [amazon, flipkart]) {
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  await expect(card('Rock & Roll').getByRole('link', { name: /Search Amazon India/ }))
    .toHaveAttribute('href', 'https://www.amazon.in/s?k=Rock%20%26%20Roll%20%22Hits%22%20%231');
  await expect(card('Rock & Roll').getByRole('link', { name: /Search Flipkart/ }))
    .toHaveAttribute('href', 'https://www.flipkart.com/search?q=Rock%20%26%20Roll%20%22Hits%22%20%231');

  // Clicking a shopping link opens a new tab (the store itself is not loaded in tests).
  await context.route(/amazon\.in|flipkart\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>store</title>' }));
  const [popup] = await Promise.all([page.waitForEvent('popup'), amazon.click()]);
  expect(popup.url()).toBe('https://www.amazon.in/s?k=Kindle%20Paperwhite');
  await popup.close();

  // Change a rating from two to five stars on the card.
  await card('Silver bracelet').getByRole('radio', { name: /^5 stars:/ }).click();
  await expect(card('Silver bracelet').getByTestId('gift-rating')).toHaveAttribute('data-rating', '5');

  // Ratings persist after a refresh.
  await page.reload();
  await expect(card('Silver bracelet').getByTestId('gift-rating')).toHaveAttribute('data-rating', '5');
  await expect(card('Kindle Paperwhite').getByTestId('gift-rating')).toHaveAttribute('data-rating', '5');

  // Gift Planner: sorted by rating, filters by stars and status, search.
  await page.goto('/gifts');
  // Demo accounts start with sample gifts: look at this person's.
  await page.getByLabel('Filter by person').selectOption({ label: 'Best Friend' });
  const names = () => page.getByTestId('gift-item').locator('p.font-medium').allTextContents();
  await expect.poll(names).toEqual(['Kindle Paperwhite', 'Silver bracelet', 'Rock & Roll "Hits" #1']);
  await page.getByLabel('Filter by star rating').selectOption('3');
  await expect.poll(names).toEqual(['Rock & Roll "Hits" #1']);
  await page.getByLabel('Filter by star rating').selectOption('');
  await page.getByLabel('Sort gifts').selectOption('newest');
  await expect.poll(names).toEqual(['Rock & Roll "Hits" #1', 'Kindle Paperwhite', 'Silver bracelet']);
  await page.getByLabel('Filter by purchase status').selectOption('purchased');
  await expect(page.getByTestId('gift-item')).toHaveCount(0);
  await page.getByLabel('Filter by purchase status').selectOption('');
  await page.getByLabel('Search gifts').fill('kindle');
  await expect.poll(names).toEqual(['Kindle Paperwhite']);
  expect(problems).toEqual([]);
});
