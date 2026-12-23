import { expect, test } from '@playwright/test';
import { PUBLIC_RELAYS, Relay } from '../../src/client/salon/relay';
import { PROTOCOL_VERSION } from '../../src/shared/protocol';
import { Player, playUntil, uniqueName } from './player';

/**
 * GitHub Pages sürümü: sunucu yok, masaları oyunculardan birinin tarayıcısı
 * yürütür. Her test kendi aktarıcısını, yani kendi kıraathanesini kullanır.
 */
const port = process.env.E2E_PAGES_PORT;
const REAL = !!process.env.E2E_REAL_RELAYS;
const relays = (test: string, broker = (url: string) => url): string | undefined =>
  REAL ? undefined : broker(`ws://localhost:${port}/aktarici/${uniqueName(test).replace(' ', '-')}`);

// Ücretsiz aktarıcılarda iz bırakma: saklanan kayıtları sil.
test.afterAll(async () => {
  if (!REAL) return;
  const cleaner = new Relay({
    urls: PUBLIC_RELAYS,
    name: `localhost:${port}/tavla/ ${PROTOCOL_VERSION}`,
    clientId: `temizlik-${port}`,
    topics: ['ev', 'defter', 'oda/+'],
    will: { topic: 'salon', data: null },
    later: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    onLink: () => {},
    onMessage: (topic, data) => {
      if (data !== undefined) cleaner.forget(topic);
    },
  });
  await cleaner.start();
  await new Promise((resolve) => setTimeout(resolve, 6000));
});

const playing = (probe: { phase: string }) => probe.phase === 'roll' || probe.phase === 'move';

test('linkle buluşulur, maç biter, sonuç herkesin skor tablosuna yazılır', async ({ browser }) => {
  // İlk aktarıcı kapalı, öteki saniyede on mesajdan fazlasını atıyor: yine de yetmeli.
  const relay = relays('mac', (url) => `${url}?sinir=10#8`);
  const both = relay && `ws://localhost:1/kapali,${relay}`;
  const a = await Player.open(browser, 'Kerem', { relays: both });
  const b = await Player.open(browser, 'Zeynep', { relays: relay, viewport: 'phone' });
  const c = await Player.open(browser, 'Seyirci', { relays: both });
  await a.enterLobby();
  const link = await a.createRoom('1');
  expect(link).toMatch(/\/tavla\/#\/oda\/[A-Z0-9]{6}$/);
  await expect(a.page.getByRole('textbox', { name: 'Oda linki' })).toHaveValue(link.replace('http://', ''));

  await b.joinByLink(link);
  await Promise.all([a, b].map((p) => p.until(playing)));
  await c.page.goto('./');
  await c.page.getByRole('link', { name: /izle/i }).first().click();
  await c.boardReady();
  await b.say('hadi bakalım');
  await expect(a.line(b, 'hadi bakalım')).toBeVisible();
  await expect(c.line(b, 'hadi bakalım')).toBeVisible();

  const { winner } = await playUntil([a, b], (now) => now.winner !== null);
  const [won, lost] = winner === 0 ? [a, b] : [b, a];
  for (const { page } of [a, b, c]) {
    const line = (name: string) => page.locator('.score-line > *').filter({ hasText: name });
    await expect(line(won.name).locator('.rating-change')).toHaveText('+10 puan');
    await expect(line(lost.name).locator('.rating-change')).toHaveText('−10 puan');
  }
  await c.page.goto('./#/siralama');
  const rows = c.page.getByRole('row');
  await expect(rows.filter({ hasText: won.name })).toContainText('1510');
  await expect(rows.filter({ hasText: lost.name })).toContainText('1490');
  for (const player of [a, b, c]) expect(player.errors).toEqual([]);
});

test('masaları yürüten çıkınca öteki devralır, dönen kaldığı yerden sürer', async ({ browser }) => {
  const relay = relays('devir');
  const a = await Player.open(browser, 'Kerem', { relays: relay });
  const b = await Player.open(browser, 'Zeynep', { relays: relay });
  await a.enterLobby();
  const link = await a.createRoom('3');
  await b.joinByLink(link);
  await Promise.all([a, b].map((p) => p.until(playing)));
  const before = await playUntil([a, b], (now) => now.turnNo >= 5 && now.phase === 'roll');
  await b.until((now) => now.turnNo === before.turnNo && now.board === before.board);
  await a.page.waitForTimeout(150);

  // Oyunu yürüten sekme kapanır.
  await a.page.close();
  await expect(b.page.getByText(/bekleniyor|koptu/i).first()).toBeVisible();
  const kept = await b.until((now) => now.turnNo >= before.turnNo);
  expect(kept.board).toBe(before.board);

  await a.reopen(link);
  await a.boardReady();
  await a.until((now) => now.board === before.board && now.turnNo === before.turnNo);
  const after = await playUntil([a, b], (now) => now.turnNo >= before.turnNo + 4);
  expect(after.no).toBe(1);
  for (const player of [a, b]) expect(player.errors).toEqual([]);
});

test('kurucu linki atıp çıksa da arkadaşı odayı bulur', async ({ browser }) => {
  const relay = relays('whatsapp');
  const a = await Player.open(browser, 'Kerem', { relays: relay, viewport: 'phone' });
  const b = await Player.open(browser, 'Zeynep', { relays: relay, viewport: 'phone' });
  await a.enterLobby();
  const link = await a.createRoom('1');
  await a.page.waitForTimeout(700);
  await a.page.close();

  await b.joinByLink(link);
  await a.reopen(link);
  await a.boardReady();
  await Promise.all([a, b].map((p) => p.until(playing)));
});

test('aynı anda açılan sekmeler tek kıraathanede buluşur', async ({ browser }) => {
  const relay = relays('kalabalik');
  const players = await Promise.all(
    ['Ali', 'Ece', 'Can', 'Naz'].map((name) => Player.open(browser, name, { relays: relay })),
  );
  await Promise.all(players.map((player) => player.enterLobby()));
  for (const { page } of players)
    for (const { name } of players)
      await expect(page.locator('.online-list, .people').getByText(name).first()).toBeVisible();
});

test('aktarıcı yoksa bota karşı oynanır, gelince arkadaşlara bağlanılır', async ({ browser }) => {
  const relay = relays('kesinti', (url) => `${url}?kapali=9000`);
  const a = await Player.open(browser, 'Kerem', { relays: relay });
  await a.page.goto('./');
  const notice = a.page.getByText('Arkadaşlarına şu an ulaşılamıyor');
  await expect(notice).toBeVisible();
  await a.button('Takma ad seç').click();
  await a.fillName('Devam et');
  await expect(a.page.locator('.account')).toContainText(a.name);
  const link = await a.createRoom('1');

  // Linkle gelen, aktarıcı açılana dek bekler; "oda yok" denmez.
  const b = await Player.open(browser, 'Zeynep', { relays: relay });
  await expect(notice).toBeHidden({ timeout: 25_000 });
  await b.joinByLink(link);
  await Promise.all([a, b].map((p) => p.until(playing)));
});
