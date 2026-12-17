import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests: the production build in demo mode, served by `vite preview` with the same
 * security headers as Vercel (see vite.config.ts), driven in Chromium on desktop and phone sizes.
 *
 *   npx playwright install chromium   # once
 *   npm run test:e2e
 *
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE points at an existing Chromium instead of the downloaded one.
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'off',
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions: { executablePath } } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${PORT}/login`,
    // Demo mode, whatever a local .env says: process env wins over .env files in Vite.
    env: { VITE_DATA_MODE: 'local' },
    reuseExistingServer: !process.env.CI,
    stdout: 'pipe',
    timeout: 120_000,
  },
});
