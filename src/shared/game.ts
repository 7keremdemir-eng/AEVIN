import {
  at,
  BAR,
  type Board,
  CHECKERS,
  type Dice,
  decodeBoard,
  diceToLeft,
  encodeBoard,
  hasContact,
  INITIAL_BOARD,
  isAllHome,
  legalMoves,
  type Move,
  nextFrozen,
  OFF,
  other,
  removeDie,
  type Side,
  shift,
} from './engine';
import type { RoomRules } from './options';

/**
 * opening → açılış zarları gösteriliyor
 * roll    → `turn` zar atacak (ya da katlayacak)
 * double  → `turn` katladı, rakibi cevap verecek
 * move    → `turn` zarlarını oynuyor
 * over    → oyun bitti
 */
export type Phase = 'opening' | 'roll' | 'double' | 'move' | 'over';

export type WinKind = 'single' | 'gammon' | 'backgammon';
export type EndReason = 'normal' | 'resign' | 'drop' | 'timeout' | 'left';

export interface GameResult {
  winner: Side;
  kind: WinKind;
  points: number;
  reason: EndReason;
}

/**
 * Oynanmış bir el: tekrar izleme ve hamle listesi bundan kurulur. Ne zarı ne küpü
 * olan satır, kapılar kapalı olduğu için zar atılmadan geçen eldir.
 */
export interface TurnLog {
  s: Side;
  d?: Dice;
  /** [nereden, nereye] çiftleri. */
  m?: [number, number][];
  /** Katlama olayları. */
  c?: 'double' | 'take' | 'drop';
}

export interface GameState {
  no: number;
  phase: Phase;
  turn: Side;
  turnNo: number;
  /** Elin başındaki tahta; geri alma buradan yeniden oynatılarak yapılır. */
  start: string;
  board: string;
  dice: Dice | null;
  left: number[];
  moves: Move[];
  frozen: number;
  cube: number;
  cubeOwner: Side | null;
  crawford: boolean;
  /** Açılış atışları: [taraf 0'ın zarı, taraf 1'in zarı]; eşitlikler dahil. */
  opening: Dice[];
  log: TurnLog[];
  result: GameResult | null;
}

export function createGame(no: number, crawford: boolean): GameState {
  return {
    no,
    phase: 'opening',
    turn: 0,
    turnNo: 0,
    start: INITIAL_BOARD,
    board: INITIAL_BOARD,
    dice: null,
    left: [],
    moves: [],
    frozen: 0,
    cube: 1,
    cubeOwner: null,
    crawford,
    opening: [],
    log: [],
    result: null,
  };
}

export function beginTurn(game: GameState, side: Side): void {
  game.phase = 'roll';
  game.turn = side;
  game.start = game.board;
  game.dice = null;
  game.left = [];
  game.moves = [];
  game.frozen = 0;
}

export function setDice(game: GameState, dice: Dice): void {
  game.phase = 'move';
  game.dice = dice;
  game.left = diceToLeft(dice);
  game.moves = [];
  game.frozen = 0;
  game.start = game.board;
}

type TurnView = Pick<GameState, 'board' | 'turn' | 'left' | 'frozen' | 'phase'>;

export const currentMoves = (game: TurnView, rules: RoomRules): Move[] =>
  game.phase === 'move' ? legalMoves(decodeBoard(game.board), game.turn, game.left, game.frozen, rules) : [];

/** Tek pul oynatır. Hamle kurallara uymuyorsa `null` döner ve hiçbir şey değişmez. */
export function playMove(
  game: Pick<GameState, 'board' | 'turn' | 'left' | 'frozen' | 'phase' | 'moves'>,
  from: number,
  die: number,
  rules: RoomRules,
): Move | null {
  const move = currentMoves(game, rules).find((m) => m.from === from && m.die === die);
  if (!move) return null;
  const board = decodeBoard(game.board);
  shift(board, game.turn, move.from, move.to);
  game.board = encodeBoard(board);
  game.left = removeDie(game.left, move.die);
  game.frozen = nextFrozen(game.frozen, move, rules);
  game.moves = [...game.moves, move];
  return move;
}

/** Eldeki son hamleyi geri alır; elin başından yeniden oynatarak durumu kurar. */
export function undoMove(
  game: Pick<GameState, 'board' | 'start' | 'turn' | 'left' | 'frozen' | 'phase' | 'moves' | 'dice'>,
  rules: RoomRules,
): Move | null {
  if (game.phase !== 'move' || game.moves.length === 0 || !game.dice) return null;
  const last = game.moves[game.moves.length - 1]!;
  const replay = game.moves.slice(0, -1);
  const board = decodeBoard(game.start);
  let left = diceToLeft(game.dice);
  let frozen = 0;
  for (const move of replay) {
    shift(board, game.turn, move.from, move.to);
    left = removeDie(left, move.die);
    frozen = nextFrozen(frozen, move, rules);
  }
  game.board = encodeBoard(board);
  game.left = left;
  game.frozen = frozen;
  game.moves = replay;
  return last;
}

export function winKind(board: Board, winner: Side, rules: RoomRules): WinKind {
  const loser = other(winner);
  if (at(board, loser, OFF) > 0) return 'single';
  if (rules.tripleGame) {
    for (let p = 19; p <= BAR; p++) if (at(board, loser, p) > 0) return 'backgammon';
  }
  return 'gammon';
}

export const kindValue = (kind: WinKind): number => (kind === 'single' ? 1 : kind === 'gammon' ? 2 : 3);

export const hasWon = (board: Board, side: Side): boolean => at(board, side, OFF) === CHECKERS;

/** Rakiple temas bitti ve bütün pullar evde: toplama aşaması. */
export const isBearingOff = (board: Board, side: Side): boolean =>
  !hasContact(board) && isAllHome(board, side);

export const MAX_CUBE = 64;

/** İlk el oynanmadan, Crawford oyununda ve eldeki küp maçı bitirmeye yetiyorken katlanmaz. */
export function canDouble(
  game: Pick<GameState, 'phase' | 'turn' | 'turnNo' | 'cube' | 'cubeOwner' | 'crawford'>,
  side: Side,
  rules: RoomRules,
  score: readonly [number, number],
  target: number,
): boolean {
  return (
    rules.cube &&
    game.phase === 'roll' &&
    game.turn === side &&
    game.turnNo > 0 &&
    !game.crawford &&
    (game.cubeOwner === null || game.cubeOwner === side) &&
    game.cube < MAX_CUBE &&
    score[side] + game.cube < target
  );
}

export const WIN_LABELS: Record<WinKind, string> = {
  single: 'Oyun',
  gammon: 'Mars',
  backgammon: 'Katmerli mars',
};
