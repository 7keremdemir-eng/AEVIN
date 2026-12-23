import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { choosePlay } from '../../src/bot';
import { bearoffRolls } from '../../src/bot/bearoff';
import { shots } from '../../src/bot/features';
import { evaluate, rawOutputs } from '../../src/bot/net';
import {
  allPlays,
  at,
  decodeBoard,
  diceToLeft,
  initialBoard,
  OFF,
  other,
  type Side,
} from '../../src/shared/engine';
import { board, seeded } from './helpers';

interface Reference {
  board: string;
  side: Side;
  shots: [number, number];
  out: number[];
}
const reference = JSON.parse(
  readFileSync(new URL('./bot-reference.json', import.meta.url), 'utf8'),
) as Reference[];
const rules = { noHitAndRun: false };

describe('sinir ağı', () => {
  it('TypeScript çıkarımı C++ eğiticisiyle aynı sonucu verir', () => {
    for (const row of reference) {
      const b = decodeBoard(row.board);
      expect([shots(b, row.side), shots(b, other(row.side))]).toEqual(row.shots);
      const out = rawOutputs(b, row.side);
      row.out.forEach((expected, i) => {
        expect(out[i]).toBeCloseTo(expected, 2);
      });
    }
  });

  it('başlangıçta zar atan taraf hafif avantajlıdır', () => {
    const { win } = evaluate(initialBoard(), 0);
    expect(win).toBeGreaterThan(0.48);
    expect(win).toBeLessThan(0.58);
  });

  it.each([
    [[3, 1], { 8: 2, 6: 4, 5: 2 }],
    [[4, 2], { 8: 2, 6: 4, 4: 2 }],
    [[6, 1], { 13: 4, 8: 2, 7: 2 }],
    [[6, 5], { 24: 1, 13: 6 }],
  ] as const)('%j açılışında kitap hamlesini oynar', (dice, expected) => {
    const moves = choosePlay(initialBoard(), 0, dice, { level: 'hard', rules });
    const b = initialBoard();
    for (const m of moves) {
      b[m.from]!--;
      b[m.to]!++;
    }
    for (const [point, count] of Object.entries(expected)) expect(at(b, 0, Number(point))).toBe(count);
  });
});

describe('toplama tablosu', () => {
  it('bilinen değerleri verir', () => {
    expect(bearoffRolls(board({ 1: 1 }, {}), 0)).toBeCloseTo(1);
    expect(bearoffRolls(board({ 1: 2 }, {}), 0)).toBeCloseTo(1);
    // 6. hanedeki tek pul 27/36 olasılıkla ilk elde toplanır.
    expect(bearoffRolls(board({ 6: 1 }, {}), 0)).toBeCloseTo(1 + 9 / 36, 2);
    expect(bearoffRolls(board({ 7: 1 }, {}), 0)).toBeNull();
  });

  it('seçilen hamle hiçbir alternatiften yavaş değildir', () => {
    const random = seeded(11);
    for (let i = 0; i < 40; i++) {
      const layout: Record<number, number> = {};
      for (let k = 0; k < 9; k++) {
        const p = 1 + Math.floor(random() * 6);
        layout[p] = (layout[p] ?? 0) + 1;
      }
      const b = board(layout, { 1: 3 });
      const left = diceToLeft([1 + Math.floor(random() * 6), 1 + Math.floor(random() * 6)]);
      const moves = choosePlay(b, 0, left, { level: 'hard', rules });
      const after = b.slice();
      for (const m of moves) {
        after[m.from]!--;
        after[m.to]!++;
      }
      const best = Math.min(...allPlays(b, 0, left).map((p) => bearoffRolls(p.board, 0)!));
      expect(bearoffRolls(after, 0)).toBeCloseTo(best, 5);
    }
  });
});

describe('seviyeler', () => {
  const duel = (a: 'easy' | 'medium', b: 'easy' | 'medium', games: number, seed: number) => {
    const random = seeded(seed);
    const die = () => 1 + Math.floor(random() * 6);
    let wins = 0;
    for (let g = 0; g < games; g++) {
      let position = initialBoard();
      let side = (g % 2) as Side;
      for (;;) {
        const left = diceToLeft([die(), die()]);
        const level = side === 0 ? a : b;
        const moves = choosePlay(position, side, left, { level, rules, random });
        const target = moves.length;
        const plays = allPlays(position, side, left).find(
          (p) =>
            p.moves.length === target &&
            p.moves.every((m, i) => m.from === moves[i]!.from && m.to === moves[i]!.to),
        );
        if (plays) position = plays.board;
        if (at(position, side, OFF) === 15) break;
        side = other(side);
      }
      if (side === 0) wins++;
    }
    return wins / games;
  };

  it('orta seviye kolayı belirgin biçimde yener', () => {
    expect(duel('medium', 'easy', 120, 4)).toBeGreaterThan(0.68);
  });
});
