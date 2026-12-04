import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// Runs against the real API (which serves the built app from wwwroot). Build first: npm run build.
const baseURL = process.env.MT_E2E_BASE_URL ?? 'https://localhost:5443';
// Never run "playwright install" here. Playwright finds its browsers through PLAYWRIGHT_BROWSERS_PATH; without it,
// fall back to the preinstalled Chromium (or MT_E2E_CHROMIUM).
const preinstalled = process.env.MT_E2E_CHROMIUM ?? '/opt/pw-browsers/chromium';
const executablePath = (process.env.MT_E2E_CHROMIUM || !process.env.PLAYWRIGHT_BROWSERS_PATH) && existsSync(preinstalled) ? preinstalled : undefined;

export default defineConfig({
  testDir: './e2e',
  // One worker: entering a workspace is rate-limited (5 a minute per address), so specs share saved sessions.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    launchOptions: executablePath ? { executablePath } : {}
  },
  projects: [
    { name: 'e2e', testMatch: /.*\.spec\.ts$/, testIgnore: /screens\.spec\.ts$/, use: { ...devices['Desktop Chrome'], launchOptions: executablePath ? { executablePath } : {} } },
    { name: 'screens', testMatch: /screens\.spec\.ts$/, use: { ...devices['Desktop Chrome'], deviceScaleFactor: 2, launchOptions: executablePath ? { executablePath } : {} } }
  ]
});
