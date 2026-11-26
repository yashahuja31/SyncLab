import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against a running SyncLab, by default the Docker stack
 * (`docker compose up --build`, http://localhost:8088), so they exercise the production build,
 * the reverse proxy, the sync server and the real sandbox.
 *
 *   npm run test:e2e                      # all specs
 *   E2E_BASE_URL=http://localhost:3000 npm run test:e2e
 *
 * The suite registers its own users and deletes them (and their rooms) at the end. It runs in one
 * worker: each user signs up once and keeps one browser context, because sign-in and sign-up are
 * rate limited per IP and refresh tokens rotate (a second context reusing a cookie would look like a
 * stolen token).
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/e2e',
  snapshotPathTemplate:
    '{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}-{platform}{ext}',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' },
  },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8088',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
