import { at, BAR, type Board, isBlocked, isBlot, OFF, rearmost, type Side, shift, unshift } from './board';

export interface Move {
  from: number;
  to: number;
  die: number;
  hit: boolean;
}

export interface MoveRules {
  /**
   * Türk usulü "vur-kaç yasağı": kendi evinde (1-6) vuran pul aynı elde kendi
   * pulunun ya da kapısının üstüne kaçamaz, toplanamaz da. Açıkta kaldıkça
   * ilerleyebilir, yolda bir pul daha vurabilir; vurduğu yerde üstü kapatılabilir.
   */
  noHitAndRun: boolean;
}

export const DEFAULT_MOVE_RULES: MoveRules = { noHitAndRun: false };

/**
 * Bu elde kendi evimizde vuran pulların izi: her vuran için, durabileceği haneleri
 * gösteren bir bit maskesi. `1 << p` vurduğu hanede kaldığını, `MOVED << p` vurduktan
 * sonra oraya yürüdüğünü söyler. Üst üste gelen pullardan hangisinin yürüdüğü ayırt
 * edilemediğinden birden çok yer işaretli olabilir; birinin kurala uyması yeter.
 */
export type Trail = readonly number[];
const MOVED = 1 << 8;

/** Hamleden sonraki iz; `board` hamlenin oynanmış hâlidir. */
export function follow(
  trail: Trail,
  board: Board,
  side: Side,
  { from, to, hit }: Move,
  rules: MoveRules,
): Trail {
  const hitAtHome = hit && to <= 6;
  if (!rules.noHitAndRun || (trail.length === 0 && !hitAtHome)) return trail;
  const here = from <= 6 ? (1 | MOVED) << from : 0;
  const next: number[] = [];
  for (const places of trail) {
    if ((places & here) === 0) next.push(places);
    // Yürürken yeniden vuran pul için yalnızca son vuruşu önemlidir.
    else if (!hit)
      next.push((at(board, side, from) > 0 ? places : places & ~here) | (to === OFF ? 0 : MOVED << to));
  }
  if (hitAtHome) next.push(1 << to);
  return next;
}

/** El bu tahtayla bitebilir mi? Vuran her pul ya vurduğu hanede ya da tek başına durmalı. */
const isSettled = (board: Board, side: Side, trail: Trail): boolean =>
  trail.every((places) => {
    for (let p = 1; p <= 6; p++) {
      const count = at(board, side, p);
      if ((places & (1 << p) && count > 0) || (places & (MOVED << p) && count === 1)) return true;
    }
    return false;
  });

/** Tek bir zarla oynanabilen hamleler; elin bütününe (zar zorunluluğu, vur-kaç) bakmaz. */
export function singleMoves(board: Board, side: Side, die: number): Move[] {
  const moves: Move[] = [];
  if (at(board, side, BAR) > 0) {
    const to = BAR - die;
    if (!isBlocked(board, side, to)) moves.push({ from: BAR, to, die, hit: isBlot(board, side, to) });
    return moves;
  }
  const back = rearmost(board, side);
  for (let from = back; from >= 1; from--) {
    if (at(board, side, from) === 0) continue;
    const to = from - die;
    if (to >= 1) {
      if (!isBlocked(board, side, to)) moves.push({ from, to, die, hit: isBlot(board, side, to) });
    } else if (back <= 6 && (to === OFF || from === back)) {
      moves.push({ from, to: OFF, die, hit: false });
    }
  }
  return moves;
}

/** Hamleyi dener ve onunla birlikte en çok kaç zar oynanabileceğini söyler; tahtayı eski hâline getirir. */
function reach(
  board: Board,
  side: Side,
  move: Move,
  left: readonly number[],
  trail: Trail,
  rules: MoveRules,
): number {
  shift(board, side, move.from, move.to);
  const total = 1 + mostDice(board, side, left, follow(trail, board, side, move, rules), rules);
  unshift(board, side, move.from, move.to, move.hit);
  return total;
}

/** Buradan en çok kaç zar daha oynanabilir? El kurala uygun bitirilemiyorsa eksi sonsuz. */
function mostDice(board: Board, side: Side, left: readonly number[], trail: Trail, rules: MoveRules): number {
  let most = isSettled(board, side, trail) ? 0 : Number.NEGATIVE_INFINITY;
  for (const die of new Set(left)) {
    const rest = removeDie(left, die);
    for (const move of singleMoves(board, side, die)) {
      most = Math.max(most, reach(board, side, move, rest, trail, rules));
      if (most === left.length) return most;
    }
  }
  return most;
}

/**
 * Şu anda oynanması serbest olan tekil hamleler.
 *
 * Tavla kuralları gereği oyuncu mümkünse bütün zarlarını oynamak zorundadır;
 * yalnızca biri oynanabiliyorsa ve ikisi de tek başına mümkünse büyüğü
 * oynamalıdır. Buradan dönen her hamle bu zorunluluğu koruyan bir hamledir.
 */
export function legalMoves(
  source: Board,
  side: Side,
  left: readonly number[],
  trail: Trail = [],
  rules: MoveRules = DEFAULT_MOVE_RULES,
): Move[] {
  const board = source.slice();
  let best: Move[] = [];
  let most = 1;
  for (const die of new Set(left)) {
    const rest = removeDie(left, die);
    for (const move of singleMoves(board, side, die)) {
      const total = reach(board, side, move, rest, trail, rules);
      if (total > most) best = [];
      if (total >= most) best.push(move);
      most = Math.max(most, total);
    }
  }
  if (most > 1 || left.length !== 2) return best;
  const high = Math.max(...best.map((move) => move.die));
  return best.filter((move) => move.die === high);
}

export function removeDie(left: readonly number[], die: number): number[] {
  const index = left.indexOf(die);
  if (index < 0) return [...left];
  return [...left.slice(0, index), ...left.slice(index + 1)];
}

/** Bir puldan ulaşılabilecek bütün haneler ve oraya giden hamle dizisi. */
export function destinations(
  board: Board,
  side: Side,
  left: readonly number[],
  from: number,
  trail: Trail = [],
  rules: MoveRules = DEFAULT_MOVE_RULES,
): Map<number, Move[]> {
  const found = new Map<number, Move[]>();
  const hits = (path: Move[]) => path.reduce((n, m) => n + (m.hit ? 1 : 0), 0);

  const walk = (b: Board, dice: readonly number[], point: number, seen: Trail, path: Move[]) => {
    for (const move of legalMoves(b, side, dice, seen, rules)) {
      if (move.from !== point) continue;
      const next = [...path, move];
      const known = found.get(move.to);
      // Aynı yere iki yol varsa: az zar harcayan, eşitse pul kıran yol tercih edilir.
      if (!known || next.length < known.length || (next.length === known.length && hits(next) > hits(known)))
        found.set(move.to, next);
      if (move.to === OFF) continue;
      const after = b.slice();
      shift(after, side, move.from, move.to);
      walk(after, removeDie(dice, move.die), move.to, follow(seen, after, side, move, rules), next);
    }
  };
  walk(board, left, from, trail, []);
  return found;
}

export interface Play {
  moves: Move[];
  board: Board;
}

/** Zar atışıyla ulaşılabilecek bütün farklı sonuç tahtaları (bot, ipucu ve oto hamle için). */
export function allPlays(
  start: Board,
  side: Side,
  left: readonly number[],
  trail: Trail = [],
  rules: MoveRules = DEFAULT_MOVE_RULES,
): Play[] {
  const results = new Map<string, Play>();
  const seen = new Set<string>();
  const walk = (board: Board, dice: readonly number[], trail: Trail, path: Move[]) => {
    const moves = legalMoves(board, side, dice, trail, rules);
    if (moves.length === 0) {
      const key = board.join();
      if (!results.has(key)) results.set(key, { moves: path, board });
      return;
    }
    for (const move of moves) {
      const after = board.slice();
      shift(after, side, move.from, move.to);
      const rest = removeDie(dice, move.die);
      const next = follow(trail, after, side, move, rules);
      const key = `${after.join()}|${rest.join()}|${next.join()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      walk(after, rest, next, [...path, move]);
    }
  };
  walk(start.slice(), left, trail, []);
  return [...results.values()];
}
