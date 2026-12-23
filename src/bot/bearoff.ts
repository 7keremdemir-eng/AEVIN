import { type Board, CHECKERS, isAllHome, type Side } from '../shared/engine';

/**
 * Tek taraflı toplama tablosu.
 *
 * Bütün pullar evdeyken her konum için kalan beklenen el sayısını kesin olarak
 * verir. Oto toplama ve botlar bununla her zaman en hızlı toplayan hamleyi seçer.
 *
 * Konumlar (en çok 15 pul, 6 hane → 54.264 adet) en üst haneden başlayarak
 * sözlük sırasına dizilir. Her hamle bir pulu aşağı indirdiği ya da topladığı
 * için sıra numarası daima küçülür; tablo tek geçişte doldurulabilir.
 */
const POINTS = 6;

/** C(m + k, k): toplamı en çok m olan k'lı dizilerin sayısı. */
const tuples = (k: number, m: number): number => {
  let n = 1;
  for (let i = 1; i <= k; i++) n = (n * (m + i)) / i;
  return Math.round(n);
};

const SIZE = tuples(POINTS, CHECKERS);

/** SKIP[k][m][c]: kalan k hane ve m pul varken, sıradaki hanede c'den az pul olan dizilerin sayısı. */
const SKIP = Array.from({ length: POINTS }, (_, k) =>
  Array.from({ length: CHECKERS + 1 }, (_, m) => {
    const row = new Int32Array(CHECKERS + 2);
    for (let c = 1; c <= m + 1; c++) row[c] = row[c - 1]! + tuples(k, m - c + 1);
    return row;
  }),
);

function rank(counts: Int8Array | Uint8Array): number {
  let budget = CHECKERS;
  let index = 0;
  for (let i = POINTS - 1; i >= 0; i--) {
    index += SKIP[i]![budget]![counts[i]!]!;
    budget -= counts[i]!;
  }
  return index;
}

let table: Float32Array | null = null;

function build(): Float32Array {
  const value = new Float32Array(SIZE);
  // best[n][konum * 6 + zar - 1]: o zardan n tane oynadıktan sonraki en iyi değer
  const best = [1, 2, 3, 4].map(() => new Float32Array(SIZE * 6));
  const [one, two, three, four] = best as [Float32Array, Float32Array, Float32Array, Float32Array];
  const counts = new Uint8Array(POINTS);
  const next: number[][] = [[], [], [], [], [], []];

  for (let index = 1; index < SIZE; index++) {
    // Sözlük sırasında bir sonraki konum: en alttaki uygun haneyi artır.
    let used = 0;
    for (let i = 0; i < POINTS; i++) used += counts[i]!;
    let i = 0;
    if (used === CHECKERS) {
      while (counts[i] === 0) i++;
      counts[i] = 0;
      i++;
    }
    counts[i]!++;

    let highest = POINTS - 1;
    while (counts[highest] === 0) highest--;
    for (let die = 1; die <= 6; die++) {
      const list = next[die - 1]!;
      list.length = 0;
      for (let from = highest; from >= 0; from--) {
        if (counts[from] === 0) continue;
        const to = from - die;
        if (to < -1 && from !== highest) continue;
        counts[from]!--;
        if (to >= 0) counts[to]!++;
        list.push(rank(counts));
        if (to >= 0) counts[to]!--;
        counts[from]!++;
      }
    }

    let sum = 0;
    for (let a = 0; a < 6; a++) {
      let b1 = Infinity;
      let b2 = Infinity;
      let b3 = Infinity;
      let b4 = Infinity;
      for (const to of next[a]!) {
        b1 = Math.min(b1, value[to]!);
        b2 = Math.min(b2, one[to * 6 + a]!);
        b3 = Math.min(b3, two[to * 6 + a]!);
        b4 = Math.min(b4, three[to * 6 + a]!);
      }
      one[index * 6 + a] = b1;
      two[index * 6 + a] = b2;
      three[index * 6 + a] = b3;
      four[index * 6 + a] = b4;
      sum += b4;
      for (let b = 0; b < a; b++) {
        let pair = Infinity;
        for (const to of next[a]!) pair = Math.min(pair, one[to * 6 + b]!);
        for (const to of next[b]!) pair = Math.min(pair, one[to * 6 + a]!);
        sum += 2 * pair;
      }
    }
    value[index] = 1 + sum / 36;
  }
  return value;
}

const scratch = new Uint8Array(POINTS);

/** Kalan beklenen el sayısı; bütün pullar evde değilse `null`. */
export function bearoffRolls(board: Board, side: Side): number | null {
  if (!isAllHome(board, side)) return null;
  table ??= build();
  for (let p = 1; p <= POINTS; p++) scratch[p - 1] = board[side * 26 + p]!;
  return table[rank(scratch)]!;
}
