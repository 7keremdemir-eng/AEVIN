import { expect, test } from '@playwright/test';
import { at, decodeBoard, OFF } from '../../src/shared/engine';
import { isBearingOff } from '../../src/shared/game';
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
  const race = await playUntil(
    [ayse, baris],
    ({ phase, turn, board }) =>
      phase === 'over' || (phase === 'roll' && isBearingOff(decodeBoard(board), turn)),
  );
  expect((await baris.until((probe) => probe.turnNo >= race.turnNo)).board).toBe(race.board);
  expect(race.turnNo).toBeGreaterThan(10);

  // Toplamaya geçen, oto zar ve oto toplamayı açar: bir eli hiç dokunmadan oynanır.
  if (race.phase !== 'over') {
    const player = [ayse, baris][race.turn]!;
    const collected = (board: string) => at(decodeBoard(board), race.turn, OFF);
    await player.button('Oto toplama').click();
    await player.button('Oto zar').click();
    const after = await player.until((probe) => probe.turnNo > race.turnNo || probe.phase === 'over');
    expect(collected(after.board)).toBeGreaterThanOrEqual(collected(race.board));
    expect(after.board).not.toBe(race.board);
    if (after.phase !== 'over') {
      await player.button('Oto toplama').click();
      await player.button('Oto zar').click();
    }
  }

  const end = await playUntil([ayse, baris], (probe) => probe.phase === 'over');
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
