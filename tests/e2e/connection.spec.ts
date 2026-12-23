import { expect, test, type WebSocketRoute } from '@playwright/test';
import { Player, playUntil, seatTwo } from './player';

test('sekmeyi kapatan oyuncu geri dönünce maç kaldığı yerden sürer', async ({ browser }) => {
  const { a, b, link } = await seatTwo(browser, { target: '3', second: { viewport: 'phone' } });
  const left = await playUntil([a, b], (now) => now.turnNo >= 2 && now.phase === 'roll');

  await b.page.close();
  await expect(a.page.getByRole('region', { name: b.name })).toContainText('Bağlantısı koptu');
  await b.reopen(link);
  await b.boardReady();
  expect(await b.until((now) => now.board === left.board)).toMatchObject({ turnNo: left.turnNo });
  await expect(a.page.getByRole('region', { name: b.name })).not.toContainText('Bağlantısı koptu');
  await playUntil([a, b], (now) => now.turnNo > left.turnNo);

  // Lobiye çıkan oyuncunun masası bekler, tek dokunuşla geri dönülür.
  await a.button('Lobiye dön').click();
  await a.button('Lobiye çık').click();
  await a.page.getByRole('link', { name: 'Masan seni bekliyor' }).click();
  await a.boardReady();
  const back = await a.until((now) => now.turnNo > left.turnNo);
  expect(back.board).toBe((await b.probe())!.board);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('ağ koparsa uyarı çıkar, kendiliğinden bağlanıp aradaki hamleleri alır', async ({ browser }) => {
  const { a, b, link } = await seatTwo(browser, { target: '3' });
  // b'nin bağlantısını elimize alalım: istediğimiz an koparıp geri gelmesini engelleyebilelim.
  let socket: WebSocketRoute | null = null;
  let down = false;
  await b.page.close();
  await b.reopen(link, (page) =>
    page.routeWebSocket(/\/ws/, (route) => {
      if (down) return void route.close();
      socket = route;
      route.connectToServer();
    }),
  );
  await b.boardReady();
  await playUntil([a, b], (now) => now.turn === 0 && now.phase === 'roll');

  down = true;
  await socket!.close();
  await expect(b.page.getByText('Bağlantı koptu, yeniden bağlanılıyor…')).toBeVisible();
  await a.playTurn(0);
  const played = await a.until((now) => now.turn === 1);
  down = false;
  await b.until((now) => now.board === played.board, 30_000);
  await expect(b.page.getByText('Bağlantı koptu, yeniden bağlanılıyor…')).toBeHidden();
  await b.playTurn(1);
  await a.until((now) => now.turnNo > played.turnNo);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('sayfa daha bağlanmadan oda kuran eski oyuncuya yeniden ad sorulmaz', async ({ browser }) => {
  const a = await Player.open(browser, 'Kerem');
  await a.enterLobby();
  await a.page.close();
  await a.reopen('./', (page) =>
    page.routeWebSocket(/\/ws/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      route.connectToServer();
    }),
  );
  await a.createRoom();
  await expect(a.page.getByRole('region', { name: a.name })).toBeVisible();
  expect(a.errors).toEqual([]);
});
