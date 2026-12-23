import { expect, test } from '@playwright/test';
import { Player, playUntil, seatTwo } from './player';

test('biten maç tekrar izlenir; profilde, skor tablosunda ve lobide görünür', async ({ browser }) => {
  const { a, b } = await seatTwo(browser, { second: { viewport: 'phone' } });
  const end = await playUntil([a, b], (now) => now.turnNo >= 3 && now.phase === 'roll');
  await a.button('Diğer').click();
  await a.page.getByRole('menuitem', { name: 'Masadan ayrıl' }).click();
  await expect(a.page.getByText('bu oyun rakibine yazılır, maçı 1-0 rakibin kazanır.')).toBeVisible();
  await a.button('Maçı bitir').click();
  await expect(b.page.getByRole('heading', { name: 'Maç senin!' })).toBeVisible();
  await expect(b.page.getByText(`${a.name} masayı terk etti.`)).toBeVisible();

  // Tekrar: son ele gidince tahta maçın bittiği andaki gibi.
  await b.page.getByRole('link', { name: 'Tekrarını izle' }).click();
  await b.boardReady();
  await expect(b.page.getByRole('heading', { name: 'Tekrar' })).toBeVisible();
  const slider = b.page.getByRole('slider', { name: 'Oyundaki el' });
  await b.page.getByRole('list').getByRole('button').last().click();
  await expect(slider).toHaveValue(String(end.turnNo));
  await b.button('Önceki el').click();
  await expect(slider).toHaveValue(String(end.turnNo - 1));

  await b.page.goto('/siralama');
  await expect(b.page.getByRole('row').filter({ hasText: b.name })).toContainText('1510');
  await b.page.getByRole('link', { name: b.name }).last().click();
  await expect(b.page.getByRole('heading', { name: b.name })).toBeVisible();
  const row = b.page.getByRole('listitem').filter({ hasText: a.name }).first();
  await expect(row).toContainText('Kazandı');
  await row.getByRole('link', { name: 'İzle' }).click();
  await expect(b.page).toHaveURL(/\/tekrar\//);

  await a.page.goto('/');
  const recent = a.page.getByRole('region', { name: 'Son maçlar' });
  await expect(recent.getByRole('listitem').filter({ hasText: b.name }).first()).toContainText(a.name);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('hesap kodla ikinci cihaza taşınır, ad değişikliği ikisinde de görünür', async ({ browser }) => {
  const pc = await Player.open(browser, 'Nilüfer');
  const phone = await Player.open(browser, 'Telefon', { viewport: 'phone' });
  await pc.enterLobby();
  await pc.button('Ayarlar').click();
  await pc.page.getByRole('tab', { name: 'Hesap' }).click();
  await pc.button('Kod al').click();
  const code = await pc.page.locator('.device-code').innerText();

  await phone.page.goto('/');
  await phone.button('Takma ad seç').click();
  await phone.button('Zaten hesabım var, kodla geç').click();
  await phone.page.getByLabel('8 haneli kod').fill(code);
  await phone.button('Hesabıma geç').click();
  await expect(phone.page.locator('.account')).toContainText(pc.name);

  const renamed = `${pc.name}x`;
  await pc.page.getByLabel('Takma ad', { exact: true }).fill(renamed);
  await pc.button('Kaydet').click();
  await expect(phone.page.locator('.account')).toContainText(renamed);
});

test('ayarlar sayfa yenilenince de durur', async ({ browser }) => {
  const me = await Player.open(browser, 'Ayar');
  await me.page.goto('/');
  await me.button('Ayarlar').click();
  await me.page.getByRole('radio', { name: 'Yeşil çuha' }).check();
  await me.page.getByRole('tab', { name: 'Oyun' }).click();
  await me.page.getByRole('switch', { name: 'Oto zar' }).check();
  await me.page.reload();
  await me.button('Ayarlar').click();
  await expect(me.page.getByRole('radio', { name: 'Yeşil çuha' })).toBeChecked();
  await me.page.getByRole('tab', { name: 'Oyun' }).click();
  await expect(me.page.getByRole('switch', { name: 'Oto zar' })).toBeChecked();
});

test('kapanmış oda ve yanlış adres ziyaretçiyi lobiye yönlendirir', async ({ page }) => {
  await page.goto('/oda/YOKBU2');
  await expect(page.getByRole('heading', { name: 'Bu masa kapalı' })).toBeVisible();
  await page.getByRole('link', { name: 'Lobiye git' }).click();
  await expect(page.getByRole('heading', { name: 'Canlı oyunlar' })).toBeVisible();
  await page.goto('/olmayan-sayfa');
  await expect(page.getByRole('heading', { name: 'Sayfa bulunamadı' })).toBeVisible();
});
