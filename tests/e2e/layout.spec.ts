import { expect, type Locator, type Page, test } from '@playwright/test';
import { Player, VIEWPORTS } from './player';

/** Öğe (açılış hareketi bitince) bütünüyle ekranın içinde mi? */
async function expectInside(page: Page, target: Locator): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await expect(async () => {
    const box = (await target.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(-0.5);
    expect(box.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(height + 0.5);
  }).toPass({ timeout: 3000 });
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const viewport of Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[])
  test(`${viewport}: sayfalar yana taşmaz, masa ekrana sığar`, async ({ browser }) => {
    const me = await Player.open(browser, 'Ekran', { viewport });
    const { page } = me;
    await me.enterLobby();
    for (const path of ['/', '/siralama', '/kurallar']) {
      await page.goto(path);
      await expect(page.getByRole('heading').first()).toBeVisible();
      expect(await overflow(page), path).toBeLessThanOrEqual(0);
    }

    await page.goto('/');
    await me.button('Oda kur').first().click();
    await expectInside(page, page.getByRole('dialog'));
    await expectInside(page, me.button('Odayı kur, linki al'));
    await page.keyboard.press('Escape');
    await me.createRoom('3');
    await expectInside(page, me.button('Kopyala'));

    await me.button('Kalfa').click();
    await me.until((now) => now.turn === 0 && now.phase === 'roll', 30_000);
    await expectInside(page, me.button('Zar at'));
    for (const name of ['Lobiye dön', 'Oto zar', 'Oto toplama', 'Diğer'])
      await expectInside(page, me.button(name));
    const board = (await page.locator('.stage').boundingBox())!;
    const { width, height } = VIEWPORTS[viewport];
    // Tahta neredeyse karedir: ekranın kısa kenarını doldurmalı.
    expect(Math.min(board.width, board.height)).toBeGreaterThan(Math.min(width, height) * 0.7);

    // Yan telefonda sohbet düğmeyle açılır, diğerlerinde hep görünür.
    const chat = page.getByPlaceholder('Mesaj yaz…');
    if (viewport === 'landscape') await me.button('Sohbet, emoji ve şaka').click();
    await expectInside(page, chat);
    expect(me.errors).toEqual([]);
  });
