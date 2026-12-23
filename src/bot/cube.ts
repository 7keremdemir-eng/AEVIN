import { decodeBoard, other } from '../shared/engine';
import { type GameState, MAX_CUBE } from '../shared/game';
import type { RoomRules } from '../shared/options';
import type { BotLevel } from '.';
import { matchEquity } from './match-equity';
import { evaluate, type Outcome } from './net';

/** Küpü tutan, onu zamanında kullanmaktan kazandığının bu kadarını gerçekten alır (Janowski). */
const EFFICIENCY = 0.68;

/** Robotun kazanma olasılığını yanlış tarttığı en büyük pay. */
const SLIP: Record<BotLevel, number> = { easy: 0.12, medium: 0.04, hard: 0 };

/** Küp kararının dayandığı her şey; sıra (`game.turn`) katlayacak ya da katlamış olandadır. */
export interface CubeSpot {
  game: Pick<GameState, 'board' | 'turn' | 'cube' | 'cubeOwner'>;
  score: readonly [number, number];
  target: number;
  crawfordPlayed: boolean;
}

/** Katlayanın maçı kazanma olasılığı: hiç katlamazsa, teklifi kabul edilirse, bırakılırsa. */
export interface CubeWorth {
  hold: number;
  take: number;
  drop: number;
  /** Bu oyunu bugünkü puanıyla kazanmakla kaybetmek arasındaki fark. */
  stake: number;
}

type Holder = 'mine' | 'theirs' | 'centre';

/**
 * Küpün üç sonucunu maç skoruna göre tartar. İki uç arasında bir yerdedir: küpün
 * bir daha hiç kullanılmadığı oyun ile tam zamanında kullanıldığı oyun.
 */
export function weighCube(
  { win, winGammon, winBackgammon, loseGammon, loseBackgammon }: Outcome,
  { game, score, target, crawfordPlayed }: CubeSpot,
  rules: Pick<RoomRules, 'tripleGame'>,
): CubeWorth {
  const mine = target - score[game.turn];
  const theirs = target - score[other(game.turn)];
  /** Ben `points` puan alınca (eksiyse rakip alınca) maçı kazanma olasılığım. */
  const after = (points: number): number =>
    matchEquity(mine - Math.max(0, points), theirs + Math.min(0, points), crawfordPlayed);
  /** Küp `value` iken oyun sonuna kadar oynanırsa: tek, mars ve katmerli marsın ortalaması. */
  const average = (value: number, total: number, gammon: number, backgammon: number): number => {
    if (total <= 0) return after(value);
    const triple = rules.tripleGame ? backgammon : 0;
    return (
      ((total - gammon) * after(value) + (gammon - triple) * after(2 * value) + triple * after(3 * value)) /
      total
    );
  };
  const won = (value: number) => average(value, win, winGammon, winBackgammon);
  const lost = (value: number) => average(-value, 1 - win, loseGammon, loseBackgammon);

  // Kazanmaya yeten küpü katlamanın anlamı yoktur; o küp sahibine ölüdür.
  const iCanUse = (value: number) => mine > value && value < MAX_CUBE;
  const theyCanUse = (value: number) => theirs > value && value < MAX_CUBE;
  /** Ben katlayınca rakibin kabul ile bırakma arasında kaldığı kazanma olasılığım. */
  const myCash = (value: number): number => {
    const low = theyCanUse(2 * value) ? theirCash(2 * value) : 0;
    const floor = low > 0 ? after(-2 * value) : lost(2 * value);
    return low + ((1 - low) * (after(value) - floor)) / (won(2 * value) - floor);
  };
  /** Rakip katlayınca benim kabul ile bırakma arasında kaldığım kazanma olasılığım. */
  const theirCash = (value: number): number => {
    const high = iCanUse(2 * value) ? myCash(2 * value) : 1;
    const ceiling = high < 1 ? after(2 * value) : won(2 * value);
    return (high * (after(-value) - lost(2 * value))) / (ceiling - lost(2 * value));
  };

  const worth = (value: number, holder: Holder): number => {
    const dead = lost(value) + win * (won(value) - lost(value));
    const high = holder !== 'theirs' && iCanUse(value) ? myCash(value) : 1;
    const low = holder !== 'mine' && theyCanUse(value) ? theirCash(value) : 0;
    const ceiling = high < 1 ? after(value) : won(value);
    const floor = low > 0 ? after(-value) : lost(value);
    let live: number;
    if (win > high) live = ceiling + ((win - high) / (1 - high)) * (won(value) - ceiling);
    else if (win < low) live = lost(value) + (win / low) * (floor - lost(value));
    else live = floor + ((win - low) / (high - low)) * (ceiling - floor);
    return EFFICIENCY * live + (1 - EFFICIENCY) * dead;
  };

  return {
    hold: worth(game.cube, game.cubeOwner === null ? 'centre' : 'mine'),
    take: worth(2 * game.cube, 'theirs'),
    drop: after(game.cube),
    stake: after(game.cube) - after(-game.cube),
  };
}

export interface CubeOptions {
  level: BotLevel;
  rules: RoomRules;
  random?: () => number;
}

function weigh(spot: CubeSpot, { level, rules, random = Math.random }: CubeOptions): CubeWorth {
  const seen = evaluate(decodeBoard(spot.game.board), spot.game.turn);
  const win = Math.min(0.99, Math.max(0.01, seen.win + (random() - 0.5) * 2 * SLIP[level]));
  // Kazanma payı değişince marsların payı da aynı oranda değişir.
  const up = seen.win > 0 ? win / seen.win : 0;
  const down = seen.win < 1 ? (1 - win) / (1 - seen.win) : 0;
  const judged: Outcome = {
    win,
    winGammon: seen.winGammon * up,
    winBackgammon: seen.winBackgammon * up,
    loseGammon: seen.loseGammon * down,
    loseBackgammon: seen.loseBackgammon * down,
  };
  return weighCube(judged, spot, rules);
}

/**
 * Şimdi katlamanın kazancı, oyunun değerine oranla. Eksiyse zar atmalı: ya
 * erkendir ya da marsa gitmek daha kârlıdır.
 */
export function doublingGain(spot: CubeSpot, options: CubeOptions): number {
  const { hold, take, drop, stake } = weigh(spot, options);
  return (Math.min(take, drop) - hold) / stake;
}

/** Rakibin (`game.turn`) katlama teklifini kabul etmeli mi? */
export function shouldTake(spot: CubeSpot, options: CubeOptions): boolean {
  const { take, drop } = weigh(spot, options);
  return take <= drop;
}
