import { expect, test } from '@playwright/test';
import { other } from '../../src/shared/engine';
import type { AutoPrefs } from '../../src/shared/protocol';
import { Player, seatTwo } from './player';

/** Hiçbir şey kendiliğinden olmasın: her adımı oyuncu atsın. */
const MANUAL: AutoPrefs = { roll: false, bearOff: false, forced: false, done: false };

test('hamle geri alınır, sürüklenerek oynanır, el oyuncu isteyince biter', async ({ browser }) => {
  const manual = { settings: { auto: MANUAL } };
  const { a, b } = await seatTwo(browser, { first: manual, second: manual });
  const start = (await a.probe())!;
  const players = [a, b] as const;
  const me = players[start.turn];
  const rival = players[other(start.turn)];
  // Büyük atan başlar: zar atmadan, açılıştaki iki zarı oynar.
  const rolled = await me.until((now) => now.phase === 'move' && !now.rolling);
  for (const player of players) await expect(player.button('Zar at')).toHaveCount(0);
  const [move] = Player.legal(rolled);

  await me.playMove(rolled, move!);
  await rival.until((now) => now.board !== rolled.board);
  await me.button('Geri al').click();
  await me.until((now) => now.board === rolled.board && now.left.length === rolled.left.length);
  await rival.until((now) => now.board === rolled.board);

  // Geçersiz yere bırakılan pul yerine döner, geçerli yere bırakılan oynanır.
  await me.drag(move!.from, move!.from === 24 ? 1 : 24);
  expect((await me.probe())!.board).toBe(rolled.board);
  await me.drag(move!.from, move!.to);
  await me.until((now) => now.board !== rolled.board);
  await me.page.keyboard.press('z');
  await me.until((now) => now.board === rolled.board);

  await me.playTurn(start.turn);
  await rival.until((now) => now.turn === other(start.turn) && now.phase === 'roll');
  await expect(rival.button('Zar at')).toBeVisible();
  expect([...a.errors, ...b.errors]).toEqual([]);

  // Arkadaşlar arasında zara karışılamaz.
  await a.button('Diğer').click();
  await expect(a.page.getByRole('menuitem', { name: 'Zar raporu' })).toBeVisible();
  await expect(a.page.getByRole('menuitem', { name: /Torpil/ })).toHaveCount(0);
});

test('oto zar açık olan oyuncunun zarı kendiliğinden atılır', async ({ browser }) => {
  const { a, b } = await seatTwo(browser);
  await a.button('Oto zar').click();
  await b.button('Oto zar').click();
  await expect(a.button('Oto zar')).toHaveAttribute('aria-pressed', 'true');
  await expect(a.page.getByRole('region', { name: b.name }).getByLabel('Oto zar açık')).toBeVisible();
  for (let i = 0; i < 2; i++) {
    const { turn, turnNo } = await a.until((now) => now.phase === 'move' && !now.rolling);
    await expect(a.button('Zar at')).toHaveCount(0);
    await [a, b][turn]!.playTurn(turn);
    await a.until((now) => now.turnNo > turnNo);
  }
});

test('bota karşı oynanır, ipucu istenip önerilen el oynanır', async ({ browser }) => {
  const me = await Player.open(browser, 'Deniz', { viewport: 'phone' });
  await me.enterLobby();
  await me.button('Bota karşı').click();
  const dialog = me.page.getByRole('dialog', { name: 'Bota karşı oyna' });
  await dialog.getByRole('radio', { name: /Çırak Temel/ }).check();
  // Bot araya katlama teklifi sokmasın.
  await dialog.getByRole('switch', { name: 'Katlama küpü' }).uncheck();
  await dialog.getByRole('button', { name: 'Masaya otur' }).click();
  await me.boardReady();
  await expect(me.page.getByRole('region', { name: 'Çırak Temel' })).toBeVisible();

  const mine = await me.toRoll(0);
  await me.button('Zar at').click();
  await me.until((now) => now.phase === 'move' && !now.rolling && Player.legal(now).length > 0);
  await me.button('İpucu').click();
  await me.button('Öneriyi oyna').click();
  await me.until((now) => now.turnNo > mine.turnNo || Player.legal(now).length === 0);
  await me.until((now) => now.turn === 1);
  await me.until((now) => now.turn === 0 && now.phase === 'roll', 30_000);

  await me.button('Diğer').click();
  await me.page.getByRole('menuitem', { name: 'Torpil yap' }).click();
  await expect(me.page.getByRole('region', { name: me.name }).getByText('Torpilli')).toBeVisible();
  await me.button('Diğer').click();
  await expect(me.page.getByRole('menuitem', { name: 'Torpili kapat' })).toBeVisible();
  await me.page.getByRole('menuitem', { name: 'Zar raporu' }).click();
  await expect(me.page.getByRole('dialog', { name: 'Zar raporu' })).toBeVisible();
  await me.page.keyboard.press('Escape');

  // Bot maçı geçmişte tutulmaz: sonunda tekrarı da önerilmez.
  await me.button('Diğer').click();
  await me.page.getByRole('menuitem', { name: 'Masadan ayrıl' }).click();
  await me.button('Maçı bitir').click();
  await expect(me.page.getByRole('heading', { name: 'Bu maç onun oldu' })).toBeVisible();
  await expect(me.page.getByRole('link', { name: 'Tekrarını izle' })).toHaveCount(0);
  expect(me.errors).toEqual([]);
});

test('3B masada pul dokunuşla oynanır', async ({ browser }) => {
  const me = await Player.open(browser, 'Derya', { viewport: 'phone', settings: { view: '3d' } });
  await me.enterLobby();
  await me.button('Bota karşı').click();
  await me.page.getByRole('dialog').getByRole('button', { name: 'Masaya otur' }).click();
  await me.boardReady();
  await expect(me.page.locator('.board-host canvas')).toHaveCount(1);
  // Boş ya da kapkara bir tuval bu kadar yer tutmaz.
  expect((await me.page.locator('.stage').screenshot()).length).toBeGreaterThan(60_000);

  await me.toRoll(0);
  await me.button('Zar at').click();
  const rolled = await me.until(
    (now) => now.phase === 'move' && !now.rolling && Player.legal(now).length > 0,
  );
  await me.playMove(rolled, Player.legal(rolled)[0]!);

  // Maç sürerken takım tahtasına geçilir; oyun kaldığı yerden sürer, seçim kalıcıdır.
  const before = (await me.probe())!.board;
  await me.button('Diğer').click();
  await me.page.getByRole('menuitem', { name: 'Ayarlar' }).click();
  const settings = me.page.getByRole('dialog', { name: 'Ayarlar' });
  const teams = settings.getByRole('group', { name: 'Takım tahtası' });
  await expect(teams.getByRole('radio')).toHaveCount(3);
  await teams.getByText('Fenerbahçe').click();
  await expect(teams.getByRole('radio', { name: 'Fenerbahçe' })).toBeChecked();
  await expect
    .poll(() =>
      teams
        .locator('img')
        .evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth === 400)),
    )
    .toBe(true);
  await me.page.keyboard.press('Escape');
  await expect(me.page.getByRole('region', { name: me.name }).locator('.disc')).toHaveCSS(
    'background-color',
    'rgb(255, 226, 26)',
  );
  expect((await me.probe())!.board).toBe(before);
  await me.page.reload();
  await me.boardReady();
  expect(await me.page.evaluate(() => JSON.parse(localStorage.getItem('tavla.ayarlar')!).state.theme)).toBe(
    'fenerbahce',
  );
  expect(me.errors).toEqual([]);
});
