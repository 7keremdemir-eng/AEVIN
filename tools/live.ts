/**
 * Yayındaki siteyi gerçek tarayıcıda açar: sayfa geliyor mu, lobiye giriliyor
 * mu, aktarıcılara bağlanılıyor mu? Hesap açmaz, skor tablosuna dokunmaz.
 *
 *   npx tsx tools/live.ts https://…github.io/…/
 */
import { chromium } from '@playwright/test';

const url = process.argv[2]!;

// İlk yayında adresin dünyaya yayılması bir iki dakika sürebilir.
const deadline = Date.now() + 120_000;
for (;;) {
  const status = await fetch(url).then(
    (response) => response.status,
    () => 0,
  );
  if (status === 200) break;
  if (Date.now() > deadline) throw new Error(`${url} açılmadı (${status})`);
  await new Promise((resolve) => setTimeout(resolve, 3000));
}

const browser = await chromium.launch();
const page = await browser.newPage({ locale: 'tr-TR' });
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
const from = performance.now();
await page.goto(url);
await page.getByRole('button', { name: 'Takma ad seç' }).waitFor({ timeout: 30_000 });
const took = Math.round(performance.now() - from);
const alone = await page.getByText('Arkadaşlarına şu an ulaşılamıyor').isVisible();
await browser.close();

if (alone) errors.push('Aktarıcılara bağlanılamadı');
if (errors.length > 0) throw new Error(errors.join('\n'));
console.log(`✓ ${url} açıldı, ${took} ms içinde lobiye girildi.`);
