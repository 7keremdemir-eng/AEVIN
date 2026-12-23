import { describe, expect, it } from 'vitest';
import {
  allPlays,
  at,
  BAR,
  type Board,
  commitment,
  decodeBoard,
  destinations,
  diceAt,
  diceName,
  diceToLeft,
  encodeBoard,
  formatMoves,
  hasContact,
  INITIAL_BOARD,
  initialBoard,
  isShutOut,
  isValidBoard,
  legalMoves,
  type Move,
  nextFrozen,
  OFF,
  pipCount,
  removeDie,
  type Side,
  shift,
  unshift,
} from '../../src/shared/engine';
import { board, seeded } from './helpers';

const key = (m: Move) => `${m.from}/${m.to}${m.hit ? '*' : ''}`;
const keys = (moves: Move[]) => [...new Set(moves.map(key))].sort();

describe('tahta', () => {
  it('başlangıç dizilişi doğru', () => {
    const b = initialBoard();
    expect(isValidBoard(b)).toBe(true);
    expect(pipCount(b, 0)).toBe(167);
    expect(pipCount(b, 1)).toBe(167);
    expect(hasContact(b)).toBe(true);
  });

  it('metne çevrilip geri okunabiliyor', () => {
    expect(encodeBoard(decodeBoard(INITIAL_BOARD))).toBe(INITIAL_BOARD);
    expect(INITIAL_BOARD).toHaveLength(52);
    expect(() => decodeBoard('abc')).toThrow();
  });

  it('pul kırma rakibi bara gönderir ve geri alınabilir', () => {
    const b = board({ 8: 1 }, { 20: 1 }); // rakibin 20. hanesi = bizim 5. hanemiz
    const before = b.slice();
    expect(shift(b, 0, 8, 5)).toBe(true);
    expect(at(b, 1, BAR)).toBe(1);
    expect(at(b, 1, 20)).toBe(0);
    unshift(b, 0, 8, 5, true);
    expect(b).toEqual(before);
  });
});

describe('hamle üretimi', () => {
  it('bardaki pul girmeden başka pul oynanamaz', () => {
    const b = board({ [BAR]: 1, 13: 2 }, { 1: 2 }); // rakip 24. hanemizi kapatmış
    expect(keys(legalMoves(b, 0, [3, 1]))).toEqual(['25/22']);
  });

  it('altı kapı da kapalıysa kırık pul hiçbir zarla giremez', () => {
    const walls = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 };
    const b = board({ [BAR]: 1, 13: 2 }, walls);
    for (let d = 1; d <= 6; d++) expect(legalMoves(b, 0, [d])).toEqual([]);
    expect(isShutOut(b, 0)).toBe(true);
    expect(isShutOut(b, 1)).toBe(false);
    expect(isShutOut(board(walls, { [BAR]: 2 }), 1)).toBe(true);
    // Kırık yoksa, bir kapı açıksa ya da tek pulla tutuluyorsa zar atılır.
    expect(isShutOut(board({ 24: 0, 13: 2 }, walls), 0)).toBe(false);
    expect(isShutOut(board({ [BAR]: 1 }, { ...walls, 4: 0 }), 0)).toBe(false);
    expect(isShutOut(board({ [BAR]: 1 }, { ...walls, 1: 1 }), 0)).toBe(false);
  });

  it('ikisi birden oynanamıyorsa büyük zar zorunludur', () => {
    // Rakibin 12. hanesi bizim 13. hanemiz: 24/18/13 de 24/19/13 de kapalı.
    // Yalnızca bir zar oynanabildiği için büyüğü (6) zorunludur.
    const b = board({ 24: 1 }, { 12: 2 });
    expect(keys(legalMoves(b, 0, [6, 5]))).toEqual(['24/18']);
  });

  it('büyük zar oynanamıyorsa küçük zar oynanır', () => {
    const b = board({ 24: 1 }, { 12: 2, 7: 2 }); // 13 ve 18 kapalı
    expect(keys(legalMoves(b, 0, [6, 5]))).toEqual(['24/19']);
  });

  it('ilk hamle, ikinci zarı oynanabilir bırakmak zorundadır', () => {
    // 3 ve 1 numaralı haneler kapalı. 12/6 oynanırsa 5 oynanamaz; bu yüzden yasak.
    const b = board({ 12: 1, 8: 1 }, { 22: 2, 24: 2 });
    expect(keys(legalMoves(b, 0, [6, 5]))).toEqual(['12/7', '8/2']);
  });

  it('çift zarda en çok sayıda zarı oynatan hamleler serbesttir', () => {
    const b = board({ 13: 1, 7: 1 }, { 24: 2 }); // 1. hane kapalı
    const moves = legalMoves(b, 0, [6, 6, 6, 6]);
    expect(keys(moves)).toEqual(['13/7']); // 7/1 kapalı
  });

  it('bütün pullar evde değilken toplanamaz', () => {
    const b = board({ 7: 1, 1: 5 }, { 1: 2 });
    expect(keys(legalMoves(b, 0, [1]))).toEqual(['7/6']);
  });

  it('büyük zarla yalnızca en gerideki pul toplanır', () => {
    const b = board({ 5: 1, 3: 2 }, { 1: 2 });
    expect(keys(legalMoves(b, 0, [6]))).toEqual(['5/0']);
    expect(keys(legalMoves(b, 0, [4]))).toEqual(['5/1']);
    expect(keys(legalMoves(b, 0, [3]))).toEqual(['3/0', '5/2']);
  });

  it('6-1 ile zorunlu hamle önce oynanıp sonra toplanabilir', () => {
    const b = board({ 7: 1, 2: 1 }, { 1: 2 });
    const plays = allPlays(b, 0, [6, 1]);
    expect(plays.some((p) => at(p.board, 0, OFF) === 14)).toBe(true);
  });
});

describe('vur-kaç yasağı', () => {
  const rules = { noHitAndRun: true };
  const b = board({ 8: 1, 13: 1 }, { 20: 1, 24: 1 }); // 5. hanede açık pul

  it('kapalıyken vuran pul kaçabilir', () => {
    const dest = destinations(b, 0, [3, 1], 8, 0, { noHitAndRun: false });
    expect(dest.get(4)?.map(key)).toContain('8/5*');
  });

  it('açıkken evinde vuran pul aynı elde kıpırdayamaz', () => {
    const hit = legalMoves(b, 0, [3, 1], 0, rules).find((m) => key(m) === '8/5*')!;
    const after = b.slice();
    shift(after, 0, hit.from, hit.to);
    const frozen = nextFrozen(0, hit, rules);
    expect(keys(legalMoves(after, 0, [1], frozen, rules))).toEqual(['13/12']);
  });

  it('ev dışında vuran pul yoluna devam edebilir', () => {
    const c = board({ 13: 1 }, { 15: 1, 24: 1 }); // 10. hanede açık pul
    expect(destinations(c, 0, [3, 1], 13, 0, rules).has(9)).toBe(true);
  });
});

describe('gidilebilecek haneler', () => {
  it('birleşik hamleleri ve toplamayı gösterir', () => {
    const dest = destinations(initialBoard(), 0, [6, 5], 24);
    expect([...dest.keys()].sort((x, y) => x - y)).toEqual([13, 18]);
    expect(dest.get(13)).toHaveLength(2);
  });

  it('çift zarda dört haneye kadar ilerler', () => {
    const dest = destinations(initialBoard(), 0, [3, 3, 3, 3], 13);
    expect([...dest.keys()].sort((x, y) => x - y)).toEqual([4, 7, 10]);
  });

  it('eşit uzunlukta yollardan pul kıranı seçer', () => {
    const b = board({ 10: 1, 20: 1 }, { 18: 1, 24: 1 }); // 7. hanede açık
    const path = destinations(b, 0, [3, 2], 10).get(5)!;
    expect(path.some((m) => m.hit)).toBe(true);
  });
});

/**
 * Bağımsız ve bilerek "aptal" bir üretici: bütün zar sıralarını sonuna kadar
 * dener, sonra kuralı sonuçlara uygular. Asıl motor bununla aynı sonucu vermeli.
 */
function bruteForce(start: Board, side: Side, dice: [number, number]): Set<string> {
  const orders = dice[0] === dice[1] ? [diceToLeft(dice)] : [dice, [dice[1], dice[0]] as [number, number]];
  const results: { used: number[]; end: string }[] = [];
  const foe = (1 - side) as Side;
  const step = (b: Board, rest: readonly number[], used: number[]) => {
    let moved = false;
    const die = rest[0];
    if (die !== undefined) {
      for (let from = 25; from >= 1; from--) {
        if (at(b, side, from) === 0) continue;
        if (from !== 25 && at(b, side, 25) > 0) continue;
        let to = from - die;
        if (to >= 1 && at(b, foe, 25 - to) >= 2) continue;
        if (to < 1) {
          let behind = 0;
          for (let p = 7; p <= 25; p++) behind += at(b, side, p);
          if (behind > 0) continue;
          let higher = 0;
          for (let p = from + 1; p <= 6; p++) higher += at(b, side, p);
          if (to < 0 && higher > 0) continue;
          to = 0;
        }
        const next = b.slice();
        shift(next, side, from, to);
        moved = true;
        step(next, rest.slice(1), [...used, die]);
      }
    }
    if (!moved) results.push({ used, end: encodeBoard(b) });
  };
  for (const order of orders) step(start.slice(), order, []);
  const most = Math.max(...results.map((r) => r.used.length));
  let valid = results.filter((r) => r.used.length === most);
  if (most === 1 && dice[0] !== dice[1]) {
    const high = Math.max(...valid.map((r) => r.used[0]!));
    valid = valid.filter((r) => r.used[0] === high);
  }
  return new Set(valid.map((r) => r.end));
}

describe('özellik testleri', () => {
  it('rastgele oyunlarda motor, kaba kuvvet üreticisiyle birebir aynı sonuçları verir', () => {
    const random = seeded(20260101);
    const die = () => 1 + Math.floor(random() * 6);
    let positions = 0;
    for (let game = 0; game < 60; game++) {
      const b = initialBoard();
      let side: Side = random() < 0.5 ? 0 : 1;
      for (let turn = 0; turn < 400; turn++) {
        const dice: [number, number] = [die(), die()];
        const plays = allPlays(b, side, diceToLeft(dice));
        const ends = new Set(plays.map((p) => encodeBoard(p.board)));
        expect(ends).toEqual(bruteForce(b, side, dice));
        const pick = plays[Math.floor(random() * plays.length)]!;
        b.set(pick.board);
        expect(isValidBoard(b)).toBe(true);
        positions++;
        if (at(b, side, OFF) === 15) break;
        side = (1 - side) as Side;
      }
      expect(at(b, 0, OFF) === 15 || at(b, 1, OFF) === 15).toBe(true);
    }
    expect(positions).toBeGreaterThan(3000);
  });

  it('adım adım oynanan her yol tam bir oyuna ulaşır (vur-kaç yasağı dahil)', () => {
    const random = seeded(7);
    const die = () => 1 + Math.floor(random() * 6);
    for (const noHitAndRun of [false, true]) {
      const rules = { noHitAndRun };
      const b = initialBoard();
      let side: Side = 0;
      for (let turn = 0; turn < 600; turn++) {
        let left = diceToLeft([die(), die()]);
        const longest = Math.max(...allPlays(b, side, left, 0, rules).map((p) => p.moves.length));
        let frozen = 0;
        let played = 0;
        for (;;) {
          const moves = legalMoves(b, side, left, frozen, rules);
          if (moves.length === 0) break;
          const move = moves[Math.floor(random() * moves.length)]!;
          expect(shift(b, side, move.from, move.to)).toBe(move.hit);
          left = removeDie(left, move.die);
          frozen = nextFrozen(frozen, move, rules);
          played++;
        }
        expect(played).toBe(longest);
        if (at(b, side, OFF) === 15) b.set(initialBoard());
        side = (1 - side) as Side;
      }
    }
  });
});

describe('adil zar', () => {
  const seed = 'a'.repeat(64);

  it('aynı tohum her zaman aynı zarı verir, taahhüt tohuma bağlıdır', () => {
    expect(diceAt(seed, 'x:y', 3)).toEqual(diceAt(seed, 'x:y', 3));
    expect(commitment(seed)).toHaveLength(64);
    expect(commitment(seed)).not.toBe(commitment('b'.repeat(64)));
  });

  it('zarlar eşit dağılır (ki-kare)', () => {
    const faces = new Array(7).fill(0);
    let doubles = 0;
    const n = 12_000;
    for (let i = 0; i < n; i++) {
      const [a, b] = diceAt(seed, 'oyuncu', i);
      faces[a]++;
      faces[b]++;
      if (a === b) doubles++;
    }
    const expected = (2 * n) / 6;
    const chi = faces.slice(1).reduce((s, f) => s + (f - expected) ** 2 / expected, 0);
    expect(chi).toBeLessThan(20.5); // 5 serbestlik derecesi, p ≈ 0.001
    expect(doubles / n).toBeGreaterThan(0.15);
    expect(doubles / n).toBeLessThan(0.184);
  });

  it('zar adları', () => {
    expect(diceName([5, 6])).toBe('Şeş beş');
    expect(diceName([6, 6])).toBe('Düşeş');
    expect(diceName([1, 1])).toBe('Hep yek');
  });
});

describe('gösterim', () => {
  it('ardışık hamleleri birleştirir, vuruşu ve tekrarı işaretler', () => {
    const m = (from: number, to: number, hit = false): Move => ({ from, to, die: from - to, hit });
    expect(formatMoves([m(24, 18), m(18, 13)])).toBe('24/13');
    expect(formatMoves([m(24, 18, true), m(18, 13)])).toBe('24/18*/13');
    expect(formatMoves([m(6, 4), m(6, 4), m(8, 6)])).toBe('8/6 6/4(2)');
    expect(formatMoves([m(25, 20), m(6, 0)])).toBe('bar/20 6/topla');
  });
});
