import { at, BAR, type Board, isBlocked, isBlot, OFF, rearmost, type Side, shift, unshift } from './board';

export interface Move {
  from: number;
  to: number;
  die: number;
  hit: boolean;
}

export interface MoveRules {
  /**
   * Türk usulü "vur-kaç yasağı": oyuncu kendi evinde (1-6) vurduğu pulu aynı
   * elde oynatmaya devam edemez.
   */
  noHitAndRun: boolean;
}

export const DEFAULT_MOVE_RULES: MoveRules = { noHitAndRun: false };

/**
 * `frozen`: bu elde kendi evimizde vurduğumuz hanelerin bit maskesi. Vuran pul
 * yerinde kalmak zorunda olduğundan o hanede en az bir pul bırakılmalıdır.
 */
const isFrozen = (board: Board, side: Side, point: number, frozen: number): boolean =>
  ((frozen >> point) & 1) === 1 && at(board, side, point) <= 1;

export function nextFrozen(frozen: number, move: Move, rules: MoveRules): number {
  if (!rules.noHitAndRun || !move.hit || move.to < 1 || move.to > 6) return frozen;
  return frozen | (1 << move.to);
}

/** Tek bir zarla, bütünlüğe (iki zarı da oynama zorunluluğu) bakmadan oynanabilecek hamleler. */
export function singleMoves(board: Board, side: Side, die: number, frozen = 0): Move[] {
  const moves: Move[] = [];
  if (at(board, side, BAR) > 0) {
    const to = BAR - die;
    if (!isBlocked(board, side, to)) moves.push({ from: BAR, to, die, hit: isBlot(board, side, to) });
    return moves;
  }
  const back = rearmost(board, side);
  for (let from = back; from >= 1; from--) {
    if (at(board, side, from) === 0 || isFrozen(board, side, from, frozen)) continue;
    const to = from - die;
    if (to >= 1) {
      if (!isBlocked(board, side, to)) moves.push({ from, to, die, hit: isBlot(board, side, to) });
    } else if (back <= 6 && (to === OFF || from === back)) {
      moves.push({ from, to: OFF, die, hit: false });
    }
  }
  return moves;
}

/** Aynı zardan `count` tane varken en fazla kaç tanesi oynanabilir? */
function maxDoubles(
  board: Board,
  side: Side,
  die: number,
  count: number,
  frozen: number,
  rules: MoveRules,
): number {
  if (count === 0) return 0;
  let best = 0;
  for (const move of singleMoves(board, side, die, frozen)) {
    shift(board, side, move.from, move.to);
    const depth = 1 + maxDoubles(board, side, die, count - 1, nextFrozen(frozen, move, rules), rules);
    unshift(board, side, move.from, move.to, move.hit);
    if (depth > best) best = depth;
    if (best === count) break;
  }
  return best;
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
  frozen = 0,
  rules: MoveRules = DEFAULT_MOVE_RULES,
): Move[] {
  if (left.length === 0) return [];
  const board = source.slice();
  const [a, b] = left as [number, number | undefined];
  if (b === undefined) return singleMoves(board, side, a, frozen);

  if (a === b) {
    const scored = singleMoves(board, side, a, frozen).map((move) => {
      shift(board, side, move.from, move.to);
      const rest = maxDoubles(board, side, a, left.length - 1, nextFrozen(frozen, move, rules), rules);
      unshift(board, side, move.from, move.to, move.hit);
      return { move, depth: 1 + rest };
    });
    const best = scored.reduce((max, s) => Math.max(max, s.depth), 0);
    return scored.filter((s) => s.depth === best).map((s) => s.move);
  }

  const keepsOther = (move: Move, rest: number): boolean => {
    shift(board, side, move.from, move.to);
    const ok = singleMoves(board, side, rest, nextFrozen(frozen, move, rules)).length > 0;
    unshift(board, side, move.from, move.to, move.hit);
    return ok;
  };
  const withA = singleMoves(board, side, a, frozen);
  const withB = singleMoves(board, side, b, frozen);
  const both = [...withA.filter((m) => keepsOther(m, b)), ...withB.filter((m) => keepsOther(m, a))];
  if (both.length > 0) return both;
  const [high, low] = a > b ? [withA, withB] : [withB, withA];
  return high.length > 0 ? high : low;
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
  frozen = 0,
  rules: MoveRules = DEFAULT_MOVE_RULES,
): Map<number, Move[]> {
  const found = new Map<number, Move[]>();
  const hits = (path: Move[]) => path.reduce((n, m) => n + (m.hit ? 1 : 0), 0);

  const walk = (b: Board, dice: readonly number[], point: number, mask: number, path: Move[]) => {
    for (const move of legalMoves(b, side, dice, mask, rules)) {
      if (move.from !== point) continue;
      const next = [...path, move];
      const known = found.get(move.to);
      // Aynı yere iki yol varsa: az zar harcayan, eşitse pul kıran yol tercih edilir.
      if (!known || next.length < known.length || (next.length === known.length && hits(next) > hits(known)))
        found.set(move.to, next);
      if (move.to === OFF) continue;
      const after = b.slice();
      shift(after, side, move.from, move.to);
      walk(after, removeDie(dice, move.die), move.to, nextFrozen(mask, move, rules), next);
    }
  };
  walk(board, left, from, frozen, []);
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
  frozen = 0,
  rules: MoveRules = DEFAULT_MOVE_RULES,
): Play[] {
  const results = new Map<string, Play>();
  const seen = new Set<string>();
  const walk = (board: Board, dice: readonly number[], mask: number, path: Move[]) => {
    const moves = legalMoves(board, side, dice, mask, rules);
    if (moves.length === 0) {
      const key = board.join();
      if (!results.has(key)) results.set(key, { moves: path, board });
      return;
    }
    for (const move of moves) {
      const after = board.slice();
      shift(after, side, move.from, move.to);
      const rest = removeDie(dice, move.die);
      const nextMask = nextFrozen(mask, move, rules);
      const key = `${after.join()}|${rest.join()}|${nextMask}`;
      if (seen.has(key)) continue;
      seen.add(key);
      walk(after, rest, nextMask, [...path, move]);
    }
  };
  walk(start.slice(), left, frozen, []);
  return [...results.values()];
}
