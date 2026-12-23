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
      expect(bearoffRolls(after, 0)! - best).toBeLessThan(0.005);
    }
  });

  const paths = (moves: { from: number; to: number }[]) => moves.map((m) => `${m.from}/${m.to}`).join(' ');

  it('başa baş seçeneklerden en çok pul toplayanı oynar', () => {
    // Gerçek bir maçtan: 2'den oynayıp üç pul almak da dört pul almak da ortalama 1,86 elde bitirir.
    const home = { 1: 3, 2: 2, 3: 3, 4: 2, 5: 3, 6: 2 };
    for (const layout of [
      { 2: 3, 1: 4 },
      { 2: 2, 1: 4 },
    ])
      for (const level of ['easy', 'medium', 'hard'] as const)
        expect(paths(choosePlay(board(layout, home), 0, [1, 1, 1, 1], { level, rules }))).toBe(
          '1/0 1/0 1/0 1/0',
        );
  });

  it('son altı pulda hiçbir zarda, aynı hızda daha çok pul alan seçeneği kaçırmaz', () => {
    const layouts: number[][] = [[]];
    for (let p = 0; p < 6; p++)
      for (const layout of layouts.splice(0))
        for (let n = 0; n + layout.reduce((a, b) => a + b, 0) <= 6; n++) layouts.push([...layout, n]);
    for (const layout of layouts) {
      const b = board(Object.fromEntries(layout.map((n, i) => [i + 1, n])), { 1: 15 });
      for (let die = 1; die <= 6; die++)
        for (let second = 1; second <= die; second++) {
          const left = diceToLeft([die, second]);
          const plays = allPlays(b, 0, left).map((p) => ({
            key: paths(p.moves),
            off: at(p.board, 0, OFF),
            rolls: bearoffRolls(p.board, 0)!,
          }));
          if (plays.length < 2) continue;
          const key = paths(choosePlay(b, 0, left, { level: 'hard', rules }));
          const played = plays.find((p) => p.key === key)!;
          const better = plays.find((p) => p.off > played.off && p.rolls <= played.rolls + 1e-4);
          if (better) throw new Error(`${layout} zar ${left}: ${key} yerine ${better.key}`);
        }
    }
  });

  it('rakibin kırık pulu varken de toplayabileceği pulu bırakıp pul kaydırmaz', () => {
    const random = seeded(5);
    for (let i = 0; i < 60; i++) {
      const rival: Record<number, number> = { 25: 1 + Math.floor(random() * 2) };
      for (let k = rival[25]!; k < 15; k++) {
        const p = 1 + Math.floor(random() * 18);
        rival[p] = (rival[p] ?? 0) + 1;
      }
      const moves = choosePlay(board({ 2: 2, 1: 4 }, rival), 0, [1, 1, 1, 1], {
        level: 'medium',
        rules,
        random,
      });
      expect(paths(moves)).toBe('1/0 1/0 1/0 1/0');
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
