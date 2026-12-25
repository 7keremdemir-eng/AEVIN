import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { choosePlay } from '../../src/bot';
import { bearoffRolls } from '../../src/bot/bearoff';
import { type CubeSpot, doublingGain, shouldTake, weighCube } from '../../src/bot/cube';
import { shots } from '../../src/bot/features';
import { matchEquity } from '../../src/bot/match-equity';
import { evaluate, rawOutputs } from '../../src/bot/net';
import { torpilDice } from '../../src/bot/torpil';
import {
  allPlays,
  at,
  decodeBoard,
  diceToLeft,
  encodeBoard,
  initialBoard,
  OFF,
  other,
  type Side,
} from '../../src/shared/engine';
import { RULESETS } from '../../src/shared/options';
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
const rules = { noHitAndRun: false, tripleGame: false };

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

  it('seçilen hamle en hızlısından elle tutulur biçimde yavaş değildir', () => {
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
      expect(bearoffRolls(after, 0)! - best).toBeLessThan(0.0151);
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

  it('fark yok denecek kadarsa arkadaki pulu öne getirip boş kapıyı doldurur', () => {
    // Bir oyuncunun sorusundan: 6-3'te 6'dan bir pul alınınca kalan 3 neden 5'ten oynandı?
    const home = { 1: 3, 2: 2, 3: 3, 4: 2, 5: 3, 6: 2 };
    for (const layout of [
      { 6: 2, 5: 2, 2: 3 },
      { 6: 2, 5: 2, 4: 1, 2: 1, 1: 2 },
      { 6: 2, 5: 2, 4: 1, 2: 1, 1: 6 },
      { 6: 2, 5: 2, 4: 2, 2: 1, 1: 5 },
    ])
      expect(paths(choosePlay(board(layout, home), 0, [6, 3], { level: 'hard', rules }))).toBe('6/0 6/3');
    // Gerçekten daha hızlıysa yine hızlı olan oynanır: burada 1. kapıyı doldurmak kazandırıyor.
    expect(
      paths(choosePlay(board({ 6: 2, 5: 1, 4: 6, 2: 1 }, home), 0, [6, 3], { level: 'hard', rules })),
    ).toBe('6/0 4/1');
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

describe('torpil', () => {
  it('toplarken oyuncuya iki pul aldıran, robota en çok bir pul aldıran zar gelir', () => {
    const b = board({ 6: 1, 5: 1, 2: 3 }, { 1: 3, 2: 2, 3: 3, 4: 2, 5: 3, 6: 2 });
    const taken = (dice: [number, number]) =>
      Math.max(...allPlays(b, 0, diceToLeft(dice), [], rules).map((p) => at(p.board, 0, OFF))) -
      at(b, 0, OFF);
    const random = seeded(3);
    for (let i = 0; i < 60; i++) {
      expect(taken(torpilDice(b, 0, true, { rules, random }))).toBeGreaterThanOrEqual(2);
      expect(taken(torpilDice(b, 0, false, { rules, random }))).toBeLessThanOrEqual(1);
    }
  });

  it('toplarken de çift, gerçek zardaki kadar seyrek gelir', () => {
    const b = board({ 6: 3, 5: 3, 4: 3, 3: 2, 2: 2, 1: 2 }, { 1: 3, 2: 2, 3: 3, 4: 2, 5: 3, 6: 2 });
    const random = seeded(4);
    const doubles = Array.from({ length: 600 }, () => torpilDice(b, 0, true, { rules, random })).filter(
      ([x, y]) => x === y,
    ).length;
    expect(doubles / 600).toBeGreaterThan(0.1);
    expect(doubles / 600).toBeLessThan(0.25);
  });
});

describe('katmerli mars', () => {
  it('sayılıyorsa robot geride pul bırakmaz, sayılmıyorsa evine koşar', () => {
    // Mars nasılsa olacak; iki pul da rakibin evinden çıkarsa üç yerine iki sayı verilir.
    const late = board({ 23: 2, 6: 5, 5: 4, 4: 4 }, { 1: 3, 3: 1 });
    const play = (tripleGame: boolean) =>
      choosePlay(late, 0, [6, 5], { level: 'hard', rules: { noHitAndRun: true, tripleGame } })
        .map((m) => `${m.from}/${m.to}`)
        .join(' ');
    expect(play(true)).toBe('23/17 23/18');
    expect(play(false)).toBe('23/17 17/12');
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

describe('küp kararı', () => {
  it('maç tablosu kendi içinde tutarlıdır', () => {
    for (let mine = 1; mine <= 11; mine++)
      for (let theirs = 1; theirs <= 11; theirs++) {
        for (const crawfordPlayed of [false, true])
          expect(
            matchEquity(mine, theirs, crawfordPlayed) + matchEquity(theirs, mine, crawfordPlayed),
          ).toBeCloseTo(1);
        // Bana bir puan daha gerekse hep daha kötü.
        expect(matchEquity(mine, theirs, false)).toBeGreaterThan(
          mine < 11 ? matchEquity(mine + 1, theirs, false) : 0,
        );
      }
    expect(matchEquity(0, 3, false)).toBe(1);
    expect(matchEquity(3, -1, false)).toBe(0);
  });

  /** Maça bana `mine`, rakibe `theirs` puan kalmışken ortadaki küp. */
  const spot = (mine: number, theirs: number, more: Partial<CubeSpot> = {}): CubeSpot => ({
    game: { board: encodeBoard(initialBoard()), turn: 0, cube: 1, cubeOwner: null },
    score: [11 - mine, 11 - theirs],
    target: 11,
    crawfordPlayed: false,
    ...more,
  });

  /** Kazanma yüzdesi arttıkça kararın değiştiği yerler: katlama ve rakibin bırakması. */
  function thresholds(at: CubeSpot, gammons = 0) {
    const first = (test: (w: ReturnType<typeof weighCube>) => boolean) => {
      for (let percent = 1; percent < 100; percent++) {
        const win = percent / 100;
        const outcome = {
          win,
          winGammon: win * gammons,
          winBackgammon: 0,
          loseGammon: (1 - win) * gammons,
          loseBackgammon: 0,
        };
        if (test(weighCube(outcome, at, RULESETS.turkish))) return percent;
      }
      return 100;
    };
    return {
      double: first((w) => Math.min(w.take, w.drop) > w.hold),
      drop: first((w) => w.take > w.drop),
    };
  }

  it('eşikler bilinen küp kuramıyla örtüşür', () => {
    // Uzun maçta: onda yediye yakın öndeysen katla, dörtte birden azını alacaksan bırak.
    const long = thresholds(spot(11, 11));
    expect(long.double).toBeGreaterThanOrEqual(65);
    expect(long.double).toBeLessThanOrEqual(72);
    expect(long.drop).toBeGreaterThanOrEqual(75);
    expect(long.drop).toBeLessThanOrEqual(80);
    // İkisine de iki puan kala: yarıyı geçen katlar, üçte birden azını alacak olan bırakır.
    expect(thresholds(spot(2, 2))).toEqual({ double: 51, drop: 68 });
    // Rakibe tek puan kalmış, Crawford oyunu geçmiş: geridekinin kaybedeceği bir şey yok.
    expect(thresholds(spot(4, 1, { crawfordPlayed: true })).double).toBe(1);
  });

  it('kazanmaya yeten küp katlanmaz, mars peşindeki katlamayıp oynar', () => {
    const enough = spot(2, 6, { game: { ...spot(2, 6).game, cube: 2, cubeOwner: 0 } });
    expect(thresholds(enough).double).toBe(100);
    const crushing = { win: 0.95, winGammon: 0.7, winBackgammon: 0, loseGammon: 0, loseBackgammon: 0 };
    const doubles = (outcome: typeof crushing) => {
      const { hold, take, drop } = weighCube(outcome, spot(9, 9), RULESETS.turkish);
      return Math.min(take, drop) > hold;
    };
    expect(doubles(crushing)).toBe(false);
    expect(doubles({ ...crushing, winGammon: 0 })).toBe(true);
  });

  it('tahtaya bakıp katlar, kabul eder, bırakır', () => {
    const options = { level: 'hard', rules: RULESETS.turkish } as const;
    const on = (b: ReturnType<typeof board>) => {
      const at = spot(7, 7);
      return { ...at, game: { ...at.game, board: encodeBoard(b) } };
    };
    const even = on(initialBoard());
    const ahead = on(board({ 6: 3, 5: 3, 4: 3, 3: 2 }, { 6: 4, 5: 4, 4: 3, 3: 3 }));
    const lost = on(board({ 1: 2 }, { 6: 5, 5: 3 }));
    const decide = (at: CubeSpot) => [doublingGain(at, options) > 0, shouldTake(at, options)];
    expect(decide(even)).toEqual([false, true]);
    expect(decide(ahead)).toEqual([true, false]);
    expect(decide(lost)).toEqual([true, false]);
  });
});
