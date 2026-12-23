import { defineConfig } from '@playwright/test';

/** Pages sürümü yereldeki yerine gerçek aktarıcılarla sınanır. */
const realRelays = !!process.env.E2E_REAL_RELAYS;
// Buluşma yeri site adresinden türer: gerçek ağda her koşu kendi adresini kullanır.
process.env.E2E_PAGES_PORT ??= String(realRelays ? 20_000 + Math.floor(Math.random() * 20_000) : 4174);

const port = Number(process.env.E2E_PORT ?? 4173);
const pagesPort = Number(process.env.E2E_PAGES_PORT);
const baseURL = process.env.E2E_URL ?? `http://localhost:${port}`;
const pagesURL = `http://localhost:${pagesPort}/tavla/`;

/** Uçtan uca testler gerçek üretim derlemesine karşı koşar. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // GitHub'ın makinesi yavaş: üç tarayıcıyı birden taşıyan testlere daha çok süre tanı.
  workers: process.env.CI ? 1 : 3,
  timeout: process.env.CI ? 180_000 : 75_000,
  expect: { timeout: process.env.CI ? 25_000 : 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  projects: [
    { name: 'sunucu', testIgnore: 'salon.spec.ts', use: { baseURL } },
    { name: 'pages', testMatch: 'salon.spec.ts', use: { baseURL: pagesURL } },
  ],
  use: {
    locale: 'tr-TR',
    actionTimeout: process.env.CI ? 25_000 : 8000,
    trace: 'on-first-retry',
    launchOptions: {
      // Ekran kartı olmayan makinede de 3B sahne açılsın.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: [
    ...(process.env.E2E_URL || realRelays
      ? []
      : [
          {
            command: 'npm run build && npm start',
            url: `${baseURL}/healthz`,
            env: { PORT: String(port), DATABASE_PATH: ':memory:' },
            reuseExistingServer: !process.env.CI,
            timeout: 120_000,
          },
        ]),
    {
      command: 'npm run build:pages && tsx tests/e2e/pages-server.ts',
      url: pagesURL,
      env: { PORT: String(pagesPort) },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
