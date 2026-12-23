import { expect, test } from '@playwright/test';
import { decodeBoard } from '../../src/shared/engine';
import { Player, playUntil } from './player';

test('iki arkadaş linkle buluşup maçı bitirir, puanlar tabloya işlenir', async ({ browser }) => {
  const ayse = await Player.open(browser, 'Ayşe');
  const baris = await Player.open(browser, 'Barış', { viewport: 'phone' });
  await ayse.enterLobby();
  const link = await ayse.createRoom('1');
  await expect(ayse.page.getByRole('heading', { name: 'Arkadaşını masaya çağır' })).toBeVisible();

  await baris.page.goto(link);
  await expect(
    baris.page.getByRole('heading', { name: `${ayse.name} seni tavlaya çağırıyor` }),
  ).toBeVisible();
  await baris.fillName('Masaya otur');
  await expect(ayse.page.locator('.versus')).toContainText(baris.name);

  // Oyun boyunca iki ekran da aynı tahtayı göstermeli.
  let compared = 0;
  const end = await playUntil([ayse, baris], (probe) => {
    if (probe.phase === 'over') return true;
    decodeBoard(probe.board);
    compared++;
    return false;
  });
  expect(compared).toBeGreaterThan(10);
  expect(end.winner).not.toBeNull();
  const other = await baris.until((probe) => probe.winner !== null);
  expect(other.board).toBe(end.board);

  const [winner, loser] = end.winner === 0 ? [ayse, baris] : [baris, ayse];
  await expect(winner.page.getByRole('heading', { name: 'Maç senin!' })).toBeVisible();
  await expect(loser.page.getByRole('heading', { name: 'Bu maç onun oldu' })).toBeVisible();
  // İki ekranda da kazanan artı, kaybeden aynı miktarda eksi yazar.
  for (const { page } of [winner, loser]) {
    const line = (name: string) => page.locator('.score-line > *').filter({ hasText: name });
    await expect(line(winner.name).locator('.rating-change')).toHaveText('+10 puan');
    await expect(line(loser.name).locator('.rating-change')).toHaveText('−10 puan');
  }

  // Rövanş: biri ister, diğeri kabul eder, yeni maç başlar.
  await loser.button('Rövanş').click();
  await winner.button('Rövanşı kabul et').click();
  await ayse.until((probe) => probe.winner === null && probe.no === 1);

  const page = await ayse.page.context().newPage();
  await page.goto('/siralama');
  await expect(page.getByRole('row').filter({ hasText: winner.name })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: loser.name })).toBeVisible();
  expect([...ayse.errors, ...baris.errors]).toEqual([]);
});
