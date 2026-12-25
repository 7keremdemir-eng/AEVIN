import {
  allPlays,
  at,
  type Board,
  CHECKERS,
  hasContact,
  isAllHome,
  type Move,
  OFF,
  other,
  type Play,
  pipCount,
  type Side,
  type Trail,
} from '../shared/engine';
import { kindValue, winKind } from '../shared/game';
import type { RoomRules } from '../shared/options';
import { bearoffRolls } from './bearoff';
import { equity, evaluate } from './net';

export type BotLevel = 'easy' | 'medium' | 'hard';

/** Hamle seçerken bilinmesi gerekenler: ne oynanabilir, oyun en çok kaç puan eder. */
export type PlayRules = Pick<RoomRules, 'noHitAndRun' | 'tripleGame'>;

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

/** Aradaki fark bundan azsa seçenekler başa baştır: beklenen el sayısı ve beklenen puan. */
const EVEN = { rolls: 0.015, points: 0.01 };

/** Sıra rakipteyken `side` için beklenen puan. */
export function valueAfter(board: Board, side: Side, rules: PlayRules): number {
  if (at(board, side, OFF) === CHECKERS) return kindValue(winKind(board, side, rules));
  return -equity(evaluate(board, other(side)), rules);
}

/** Rakibin 21 farklı zarının hepsine en iyi cevabını hesaba katan değer. */
function searchValue(board: Board, side: Side, rules: PlayRules): number {
  if (at(board, side, OFF) === CHECKERS) return valueAfter(board, side, rules);
  const foe = other(side);
  let total = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= a; b++) {
      const left = a === b ? [a, a, a, a] : [a, b];
      let best = Number.NEGATIVE_INFINITY;
      for (const reply of allPlays(board, foe, left, [], rules)) {
        const v = valueAfter(reply.board, foe, rules);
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

/** Evde geride kalanlar: 6'daki, sonra 5'teki… pullar azaldıkça küçülen sayı. */
const tail = (board: Board, side: Side): number =>
  isAllHome(board, side) ? [6, 5, 4, 3, 2, 1].reduce((n, p) => n * 16 + at(board, side, p), 0) : 0;

/** En hızlı toplayan hamle; başa baş kalanlardan en çok pul alanı, sonra en gerideki pulu oynatanı. */
function fastest(plays: Play[], side: Side): Play {
  const scored = plays.map((play) => ({
    play,
    value: raceValue(play, side),
    off: at(play.board, side, OFF),
    tail: tail(play.board, side),
  }));
  const best = Math.max(...scored.map((s) => s.value));
  return scored
    .filter((s) => s.value >= best - EVEN.rolls)
    .sort((x, y) => y.off - x.off || x.tail - y.tail || y.value - x.value)[0]!.play;
}

export interface ChooseOptions {
  level: BotLevel;
  rules: PlayRules;
  /** Elin başı değilse, bu elde vuran pulların izi. */
  trail?: Trail;
  random?: () => number;
}

/** Eldeki zarlar için oynanacak hamle dizisi (oynanacak hamle yoksa boş). */
export function choosePlay(
  board: Board,
  side: Side,
  left: readonly number[],
  { level, rules, trail = [], random = Math.random }: ChooseOptions,
): Move[] {
  const plays = allPlays(board, side, left, trail, rules);
  if (plays.length <= 1) return plays[0]?.moves ?? [];
  if (!hasContact(board)) return fastest(plays, side).moves;

  const { noise, search } = STYLES[level];
  let options = plays
    .map((play) => ({ play, value: valueAfter(play.board, side, rules), slip: (random() - 0.5) * 2 * noise }))
    .sort((x, y) => y.value + y.slip - x.value - x.slip);
  if (search > 0) {
    const cutoff = options[0]!.value - 0.16;
    options = options.slice(0, search).filter((o) => o.value >= cutoff);
    if (options.length > 1)
      options = options
        .map((o) => ({ ...o, value: searchValue(o.play.board, side, rules) }))
        .sort((x, y) => y.value - x.value);
  }
  const best = options[0]!;
  if (!isAllHome(board, side)) return best.play.moves;
  // Toplarken: seçilenden aşağı kalmayanların içinden pulları en çabuk bitireni.
  const even = options.filter((o) => o.value >= best.value - EVEN.points);
  return fastest(
    even.map((o) => o.play),
    side,
  ).moves;
}
