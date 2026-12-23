import { expect, test } from '@playwright/test';
import { other } from '../../src/shared/engine';
import { RULESETS } from '../../src/shared/options';
import { playUntil, seatTwo } from './player';

test('küp katlanır, pes edilir; önde olan kalksa da maç onundur, kalkmayan yeni rakip çağırır', async ({
  browser,
}) => {
  const { a, b } = await seatTwo(browser, {
    target: '5',
    setup: (dialog) => dialog.getByRole('radio', { name: 'Uluslararası' }).check(),
    second: { viewport: 'phone' },
  });
  const { turn } = await playUntil(
    [a, b],
    (now) => now.phase === 'roll' && now.turnNo >= 2,
    RULESETS.international,
  );
  const players = [a, b] as const;
  const me = players[turn];
  const rival = players[other(turn)];

  await me.button('Katla ×2').click();
  const offer = rival.page.getByRole('alertdialog', { name: `${me.name} katladı` });
  await expect(offer).toContainText('2 puan olur');
  await offer.getByRole('button', { name: 'Kabul et' }).click();
  // Küp rakibe geçti: sırası gelince yalnızca o yeniden katlayabilir.
  await me.playTurn(turn, RULESETS.international);
  await expect(rival.button('Katla ×4')).toBeVisible();

  await me.button('Diğer').click();
  await me.page.getByRole('menuitem', { name: 'Pes et' }).click();
  await me.button('Teklif et').click();
  await rival.page
    .getByRole('alertdialog', { name: `${me.name} pes ediyor` })
    .getByRole('button', { name: 'Kabul et' })
    .click();
  await expect(rival.page.getByRole('heading', { name: 'Oyunu aldın +2' })).toBeVisible();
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
