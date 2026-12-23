import { type Board, CHECKERS, emptyBoard, OFF, put, type Side } from '../../src/shared/engine';

type Layout = Partial<Record<number, number>>;

/** Okunaklı tahta kurucu: verilmeyen pullar "toplanmış" sayılır. */
export function board(side0: Layout, side1: Layout): Board {
  const b = emptyBoard();
  for (const [side, layout] of [
    [0, side0],
    [1, side1],
  ] as [Side, Layout][]) {
    let used = 0;
    for (const [point, count] of Object.entries(layout)) {
      put(b, side, Number(point), count!);
      used += count!;
    }
    if (used > CHECKERS) throw new Error('Fazla pul');
    if (layout[OFF] === undefined) put(b, side, OFF, CHECKERS - used);
  }
  return b;
}

/** Testler için tekrarlanabilir rastgelelik (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
