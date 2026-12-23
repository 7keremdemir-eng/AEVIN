/*
 * Kazaross-XG2 maç tablosu, yüzde birin onda birine yuvarlanmış ilk 11 puanı.
 *
 * Copyright (C) 2011 Neil Kazaross
 * Copying and distribution of this file, with or without modification,
 * are permitted in any medium without royalty provided the copyright
 * notice and this notice are preserved. This file is offered as-is,
 * without any warranty.
 */

/**
 * Öndekinin maçı kazanma yüzdesi. Satır: öndekine kalan puan (1, 2, …); sütun:
 * rakibine kalan puan, öndekininkinden başlayarak. İlk satır Crawford oyunudur.
 */
const LEADER = [
  [50, 67.7, 75.1, 81.4, 84.2, 88.7, 90.7, 93.2, 94.4, 95.9, 96.6],
  [50, 59.9, 66.9, 74.4, 79.9, 84.2, 87.5, 90.2, 92.3, 93.9],
  [50, 57.1, 64.8, 71.1, 76.2, 80.5, 84, 87.1, 89.4],
  [50, 57.7, 64.3, 69.9, 74.6, 78.8, 82.4, 85.4],
  [50, 56.6, 62.6, 67.8, 72.5, 76.7, 80.3],
  [50, 56.3, 61.6, 66.8, 71.3, 75.3],
  [50, 55.5, 60.9, 65.6, 70],
  [50, 55.4, 60.4, 65],
  [50, 55, 59.8],
  [50, 54.9],
  [50],
];

/** Crawford oyunu geçtikten sonra, rakibine tek puan kalmışken gerideki; sütun: ona kalan puan. */
const POST_CRAWFORD = [50, 48.8, 32.3, 31, 19, 18.1, 11.6, 10.9, 7, 6.5, 4.2];

/**
 * Yeni oyuna başlarken maçı kazanma olasılığı. `mine` ve `theirs` tarafların
 * maçı bitirmek için almaları gereken puanlardır.
 */
export function matchEquity(mine: number, theirs: number, crawfordPlayed: boolean): number {
  if (mine <= 0) return 1;
  if (theirs <= 0) return 0;
  if (mine > theirs) return 1 - matchEquity(theirs, mine, crawfordPlayed);
  if (crawfordPlayed && mine === 1) return 1 - POST_CRAWFORD[theirs - 1]! / 100;
  return LEADER[mine - 1]![theirs - mine]! / 100;
}
