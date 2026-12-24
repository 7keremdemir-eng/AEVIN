import { expect, test } from '@playwright/test';
import { Player, playUntil, seatTwo } from './player';

test('izleyici maçı lobiden bulup canlı izler; laflar ve şakalar bütün masaya ulaşır', async ({
  browser,
}) => {
  const { a, b } = await seatTwo(browser, { target: '3', second: { viewport: 'phone' } });
  const fan = await Player.open(browser, 'Seyirci', { calm: false });
  await fan.page.goto('/');
  await fan.page.getByRole('link', { name: `${a.name} – ${b.name} maçını izle` }).click();
  await fan.boardReady();
  await expect(a.page.getByTitle('1 izleyici')).toBeVisible();

  const played = await playUntil([a, b], (now) => now.turnNo >= 3);
  const seen = await fan.until((now) => now.turnNo >= 3);
  expect(seen.board).toBe(played.board);
  await expect(fan.button('Oto zar')).toHaveCount(0);

  // Oyuncunun lafı rakibinin ekranında balon olur, izleyicide sohbete düşer.
  await a.say('Kapıları kapattım');
  await expect(b.bubble(a)).toHaveText('Kapıları kapattım');
  await expect(fan.line(a, 'Kapıları kapattım')).toBeVisible();

  // Adı olmayan izleyici yazmak isteyince önce takma ad seçer.
  await fan.say('Zar tutuyor bu!');
  await fan.fillName('Devam et');
  await expect(b.line(fan, 'Zar tutuyor bu!')).toBeVisible();

  // Domatesi herkes görür: hareketi azaltan ekranda da, animasyonlu ekranda da.
  await b.button('Emoji, laf ve şaka').click();
  await b.page.getByRole('tab', { name: 'Şaka yap' }).click();
  await b.button('Domates').click();
  await Promise.all([
    ...[a, b, fan].map(({ page }) =>
      expect(page.locator('.fx-caption')).toHaveText(`${b.name} domates fırlattı`),
    ),
    expect(fan.page.locator('.fx-splat')).toBeVisible(),
  ]);

  // Hazır laf ve emoji
  await b.page.getByRole('tab', { name: 'Laf at' }).click();
  await b.button('Çaylar senden').click();
  await expect(a.bubble(b)).toHaveText('Çaylar senden');
  await a.button('Emoji, laf ve şaka').click();
  await a.button('Alkış').click();
  await expect(b.page.locator('.fx-react img[src$="/clap.webp"]')).toBeVisible();

  expect([...a.errors, ...b.errors, ...fan.errors]).toEqual([]);
});

test('yazmak izleyicilere kapalıysa kutu kapanır; şakaları kapatana şaka gelmez', async ({ browser }) => {
  const { a, b, link } = await seatTwo(browser, {
    setup: async (dialog) => {
      await dialog.getByRole('switch', { name: 'İzleyiciler sohbete yazabilsin' }).uncheck();
    },
    second: { settings: { fx: false } },
  });
  const fan = await Player.open(browser, 'Seyirci');
  await fan.page.goto(link);
  await expect(fan.page.getByPlaceholder('Bu odada yalnızca oyuncular yazıyor')).toBeDisabled();

  await a.button('Emoji, laf ve şaka').click();
  await a.page.getByRole('tab', { name: 'Şaka yap' }).click();
  await a.button('Çay').click();
  await expect(fan.page.locator('.fx-caption')).toHaveText(`${a.name} çay ısmarladı`);
  await expect(b.page.locator('.effects > *')).toHaveCount(0);
});

test('lobideki oyuncu masaya çağrılır, davet kartından tek dokunuşla oturur', async ({ browser }) => {
  const [host, friend] = await Promise.all([
    Player.open(browser, 'Kerem'),
    Player.open(browser, 'Ali', { viewport: 'phone' }),
  ]);
  await Promise.all([host.enterLobby(), friend.enterLobby()]);
  await friend.page.getByPlaceholder('Lobiye yaz…').fill('Kim var?');
  await friend.page.keyboard.press('Enter');
  await expect(host.line(friend, 'Kim var?')).toBeVisible();

  await host.page
    .getByRole('listitem')
    .filter({ hasText: friend.name })
    .getByRole('button', { name: 'Çağır' })
    .click();
  await host.boardReady();
  await friend.page
    .getByRole('dialog', { name: `${host.name} seni tavlaya çağırıyor` })
    .getByRole('button', { name: 'Masaya otur' })
    .click();
  await friend.boardReady();
  await friend.until((now) => now.phase === 'move');
  expect([...host.errors, ...friend.errors]).toEqual([]);
});
