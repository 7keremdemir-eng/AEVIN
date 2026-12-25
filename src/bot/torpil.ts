import { allPlays, at, type Board, type Dice, diceToLeft, hasContact, type Side } from '../shared/engine';
import { type PlayRules, valueAfter } from './index';

/** Kırmak ve kapı almak, elin beklenen puanına ek olarak bu kadar sayılır. */
const PRIZE = { hit: 1, gate: 0.6 };
/** Çift çok yol aldırdığı için hep öne geçerdi; ancak bu kadar daha iyiyse gelir. */
const DOUBLE = 0.4;
/** Değeri birbirine bu kadar yakın zarlar arasından rastgele biri gelir; hep aynısı gelmesin. */
const CLOSE = 0.25;

const ROLLS: Dice[] = [1, 2, 3, 4, 5, 6].flatMap((a) =>
  [1, 2, 3, 4, 5, 6].filter((b) => b <= a).map((b): Dice => [a, b]),
);

/** Rakibin önünü kesen kapılar: ev ve hemen önü. */
const gates = (board: Board, side: Side): number =>
  [1, 2, 3, 4, 5, 6, 7, 8].filter((point) => at(board, side, point) >= 2).length;

/** Bu zar, en iyi oynanışıyla `side` için ne kadar iyi? */
function worth(board: Board, side: Side, dice: Dice, rules: PlayRules): number {
  const [a, b] = dice;
  // Temas kalmadıysa yalnızca hız önemli. Hep büyük çift gelmesin diye 12'den ötesi aynı sayılır.
  if (!hasContact(board)) return Math.min(a === b ? a * 4 : a + b, 12) / 12;
  const before = gates(board, side);
  const values = allPlays(board, side, diceToLeft(dice), [], rules).map(
    (play) =>
      valueAfter(play.board, side, rules) +
      (play.moves.some((move) => move.hit) ? PRIZE.hit : 0) +
      (gates(play.board, side) > before ? PRIZE.gate : 0),
  );
  return Math.max(...values);
}

export interface TorpilOptions {
  rules: PlayRules;
  random: () => number;
  /** Açılış zarı: iki zar eşit olamaz. */
  opening?: boolean;
}

/** Torpilli zar: `good` ise `side` için en işe yarayanlardan, değilse en işe yaramayanlardan biri. */
export function torpilDice(
  board: Board,
  side: Side,
  good: boolean,
  { rules, random, opening = false }: TorpilOptions,
): Dice {
  const rolls = ROLLS.filter(([a, b]) => !opening || a !== b).map((dice) => {
    const value = worth(board, side, dice, rules);
    return { dice, value: good ? value - (dice[0] === dice[1] ? DOUBLE : 0) : -value };
  });
  const best = Math.max(...rolls.map((r) => r.value));
  // Çiftler tek, ötekiler iki türlü gelir; gerçek zardaki gibi.
  const pool = rolls
    .filter((r) => r.value >= best - CLOSE)
    .flatMap(({ dice: [a, b] }): Dice[] =>
      a === b
        ? [[a, b]]
        : [
            [a, b],
            [b, a],
          ],
    );
  return pool[Math.floor(random() * pool.length)]!;
}
