import {
  allPlays,
  at,
  type Board,
  CHECKERS,
  hasContact,
  type Move,
  type MoveRules,
  OFF,
  other,
  type Play,
  pipCount,
  type Side,
} from '../shared/engine';
import { bearoffRolls } from './bearoff';
import { equity, evaluate } from './net';

export type BotLevel = 'easy' | 'medium' | 'hard';

interface Style {
  /** Değerlendirmeye eklenen rastgele hata (puan cinsinden). */
  noise: number;
  /** İkinci adım aramaya giren aday sayısı (0 = arama yok). */
  search: number;
}

const STYLES: Record<BotLevel, Style> = {
  easy: { noise: 0.45, search: 0 },
  medium: { noise: 0.09, search: 0 },
  hard: { noise: 0, search: 5 },
};

/** Sıra rakipteyken `side` için beklenen puan. */
function valueAfter(board: Board, side: Side): number {
  const foe = other(side);
  if (at(board, side, OFF) === CHECKERS) return at(board, foe, OFF) === 0 ? 2 : 1;
  return -equity(evaluate(board, foe));
}

/** Rakibin 21 farklı zarının hepsine en iyi cevabını hesaba katan değer. */
function searchValue(board: Board, side: Side, rules: MoveRules): number {
  if (at(board, side, OFF) === CHECKERS) return valueAfter(board, side);
  const foe = other(side);
  let total = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= a; b++) {
      const left = a === b ? [a, a, a, a] : [a, b];
      let best = Number.NEGATIVE_INFINITY;
      for (const reply of allPlays(board, foe, left, 0, rules)) {
        const v = valueAfter(reply.board, foe);
        if (v > best) best = v;
      }
      total += (a === b ? 1 : 2) * best;
    }
  }
  return -total / 36;
}

/** Temas kalmadıysa oyun yalnızca hızdır: beklenen el sayısını (yoksa pip'i) en aza indir. */
function raceValue(play: Play, side: Side): number {
  const rolls = bearoffRolls(play.board, side);
  if (rolls !== null) return -rolls;
  const outside = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24].reduce(
    (n, p) => n + at(play.board, side, p) * Math.ceil((p - 6) / 6),
    0,
  );
  return -100 - outside * 3 - pipCount(play.board, side) / 8.167;
}

function pickMax(plays: Play[], score: (play: Play) => number): Play {
  let best = plays[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const play of plays) {
    const s = score(play);
    if (s > bestScore) {
      bestScore = s;
      best = play;
    }
  }
  return best;
}

export interface ChooseOptions {
  level: BotLevel;
  rules: MoveRules;
  frozen?: number;
  random?: () => number;
}

/** Eldeki zarlar için oynanacak hamle dizisi (oynanacak hamle yoksa boş). */
export function choosePlay(
  board: Board,
  side: Side,
  left: readonly number[],
  { level, rules, frozen = 0, random = Math.random }: ChooseOptions,
): Move[] {
  const plays = allPlays(board, side, left, frozen, rules);
  if (plays.length <= 1) return plays[0]?.moves ?? [];
  if (!hasContact(board)) return pickMax(plays, (p) => raceValue(p, side)).moves;

  const { noise, search } = STYLES[level];
  const scored = plays
    .map((play) => ({ play, value: valueAfter(play.board, side) + (random() - 0.5) * 2 * noise }))
    .sort((x, y) => y.value - x.value);
  if (search === 0) return scored[0]!.play.moves;
  const cutoff = scored[0]!.value - 0.16;
  const finalists = scored.slice(0, search).filter((s) => s.value >= cutoff);
  if (finalists.length === 1) return finalists[0]!.play.moves;
  return pickMax(
    finalists.map((s) => s.play),
    (p) => searchValue(p.board, side, rules),
  ).moves;
}

/** Zar atmadan önce katlamalı mı? (Küp açık odalarda bot için.) */
export function shouldDouble(board: Board, side: Side): boolean {
  const o = evaluate(board, side);
  const e = equity(o);
  return o.win > 0.68 && o.win < 0.86 && e < 0.95;
}

/** Katlama teklifini kabul etmeli mi? `side` = teklifi alan taraf; zarı rakip atacak. */
export function shouldTake(board: Board, side: Side): boolean {
  return -equity(evaluate(board, other(side))) > -0.52;
}

/** Tarafın o anki kazanma olasılığı (izleyicilere gösterilen tahmin için). */
export function winChance(board: Board, sideOnRoll: Side): number {
  if (at(board, sideOnRoll, OFF) === CHECKERS) return 1;
  if (at(board, other(sideOnRoll), OFF) === CHECKERS) return 0;
  return evaluate(board, sideOnRoll).win;
}
