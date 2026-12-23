import { expect, test } from '@playwright/test';
import { other } from '../../src/shared/engine';
import { Player, playUntil, seatTwo } from './player';

test('küp açık gelir, tek oyunda kullanılmaz, kapatılınca öyle hatırlanır', async ({ browser }) => {
  const me = await Player.open(browser, 'Kerem', { viewport: 'phone' });
  // Önceki sürümün sakladığı ayarda küp, seçilmediği hâlde kapalı görünür.
  await me.page.addInitScript(() => {
    if (!localStorage.getItem('tavla.oda'))
      localStorage.setItem('tavla.oda', JSON.stringify({ target: 5, rules: { cube: false } }));
  });
  await me.enterLobby();
  await me.button('Oda kur').first().click();
  const cube = me.page.getByRole('switch', { name: 'Katlama küpü' });
  await expect(cube).toBeChecked();
  await me.page.getByRole('radio', { name: '1', exact: true }).check();
  await expect(cube).not.toBeChecked();
  await expect(cube).toBeDisabled();
  await me.page.getByRole('radio', { name: '5', exact: true }).check();
  await expect(cube).toBeChecked();
  await cube.uncheck();
  await me.button('Odayı kur, linki al').click();
  await expect(me.page.getByText('5 puanlık maç · Türk usulü · Süresiz')).toBeVisible();

  await me.button('Masadan kalk').click();
  await expect(me.page.getByRole('heading', { name: 'Masa boş, ilk sen otur' })).toBeVisible();
  await me.button('Lobiye dön').click();
  await me.button('Oda kur').first().click();
  await expect(cube).toBeEnabled();
  await expect(cube).not.toBeChecked();
});

test('küp katlanır, pes edilir; önde olan kalksa da maç onundur, kalkmayan yeni rakip çağırır', async ({
  browser,
}) => {
  const { a, b } = await seatTwo(browser, {
    target: '5',
    second: { viewport: 'phone' },
  });
  const starter = (await a.probe())!.turn;
  await expect([a, b][starter]!.button('Zar at')).toBeVisible();
  await expect([a, b][starter]!.button(/^Katla/)).toHaveCount(0);
  const { turn } = await playUntil([a, b], (now) => now.phase === 'roll' && now.turnNo >= 2);
  const players = [a, b] as const;
  const me = players[turn];
  const rival = players[other(turn)];

  await me.button('Katla oyun 2 puan olur').click();
  const offer = rival.page.getByRole('alertdialog', { name: `${me.name} katladı` });
  await expect(offer).toContainText('2 puan olur');
  await offer.getByRole('button', { name: 'Kabul et' }).click();
  // Küp rakibe geçti: sırası gelince yalnızca o yeniden katlayabilir.
  await expect(me.page.getByRole('heading', { name: /Küp 2$/ })).toBeVisible();
  await expect(me.button(/^Katla/)).toHaveCount(0);
  await me.playTurn(turn);
  await expect(rival.button('Katla oyun 4 puan olur')).toBeVisible();

  await me.button('Diğer').click();
  await me.page.getByRole('menuitem', { name: 'Pes et' }).click();
  await me.button('Teklif et').click();
  await rival.page
    .getByRole('alertdialog', { name: `${me.name} pes ediyor` })
    .getByRole('button', { name: 'Kabul et' })
    .click();
  await expect(rival.page.getByRole('heading', { name: 'Oyunu aldın +2' })).toBeVisible();
  await expect(rival.page.getByText('Küp 2 olduğu için puan 2 ile çarpıldı.')).toBeVisible();
  await expect(me.page.getByText(`${me.name} pes etti.`)).toBeVisible();
  await me.button('Devam').click();
  await rival.button('Devam').click();
  const next = await rival.until((now) => now.no === 2 && now.phase !== 'over');
  expect(next.score[other(turn)]).toBe(2);

  await me.until((now) => now.no === 2);
  await rival.button('Diğer').click();
  await rival.page.getByRole('menuitem', { name: 'Masadan ayrıl' }).click();
  await expect(rival.page.getByText('Maçı şimdi bitirirsen maç 2-0 senin olur.')).toBeVisible();
  await rival.button('Maçı bitir').click();
  await expect(rival.page.getByRole('heading', { name: 'Maç senin!' })).toBeVisible();
  await expect(me.page.getByRole('heading', { name: 'Bu maç onun oldu' })).toBeVisible();
  await expect(me.page.getByText('Maç yarım kaldı, önde olan kazandı.')).toBeVisible();
  await expect(
    rival.page.getByText(`${rival.name} masayı bıraktı, maç 2-0 ${rival.name} adına yazıldı`),
  ).toBeVisible();

  // Rakip kalkınca sonuç kartı kaybolmaz, yeni rakip çağırmayı önerir.
  await me.button('Lobiye dön').click();
  await expect(rival.page.getByText(`${me.name} masadan kalktı.`).first()).toBeVisible();
  await rival.button('Yeni rakip çağır').click();
  await expect(rival.page.getByRole('heading', { name: 'Arkadaşını masaya çağır' })).toBeVisible();
  expect([...a.errors, ...b.errors]).toEqual([]);
});
