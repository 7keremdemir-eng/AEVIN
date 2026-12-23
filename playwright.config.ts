import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4173);
const baseURL = process.env.E2E_URL ?? `http://localhost:${port}`;

/** Uçtan uca testler gerçek üretim derlemesine karşı koşar. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  timeout: 75_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    locale: 'tr-TR',
    actionTimeout: 8000,
    trace: 'on-first-retry',
    launchOptions: {
      // Ekran kartı olmayan makinede de 3B sahne açılsın.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  ...(process.env.E2E_URL
    ? {}
    : {
        webServer: {
          command: 'npm run build && npm start',
          url: `${baseURL}/healthz`,
          env: { PORT: String(port), DATABASE_PATH: ':memory:' },
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
});
