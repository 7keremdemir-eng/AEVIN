import { create } from 'zustand';
import { type Board, cloneBoard, initialBoard, other, type Side, shift } from '../../shared/engine';
import type { TurnLog } from '../../shared/game';
import { hasCube } from '../../shared/options';
import type { Replay } from '../../shared/protocol';
import type { BoardRenderer, CubeState } from '../board/renderer';
import type { BoardController } from './board-view';

export interface ReplayState {
  /** Kaçıncı oyun (sıfırdan) ve o oyunda kaç elin oynanmış olduğu. */
  game: number;
  turn: number;
  playing: boolean;
  speed: number;
}

interface Position {
  board: Board;
  cube: CubeState | null;
  score: [number, number];
}

/** Bitmiş maçı el el oynatır: ileri, geri, istenen ele atla, kendiliğinden ak. */
export class Replayer implements BoardController {
  readonly store = create<ReplayState>(() => ({ game: 0, turn: 0, playing: false, speed: 1 }));
  private board: BoardRenderer | null = null;
  /** Yeni bir komut gelince süren canlandırma kendini bırakır. */
  private run = 0;

  constructor(readonly replay: Replay) {}

  attach(board: BoardRenderer): () => void {
    this.board = board;
    board.speed = this.store.getState().speed;
    this.place();
    return () => {
      this.run++;
      if (this.board === board) this.board = null;
    };
  }

  canDrag = () => false;
  dragStart = () => {};
  drop = () => false;
  /** Tahtaya dokunmak bir el ilerletir. */
  tap = () => void this.next();

  get log(): TurnLog[] {
    return this.replay.games[this.store.getState().game]?.log ?? [];
  }

  positionAt(game: number, turn: number): Position {
    const { games, options } = this.replay;
    const score: [number, number] = [0, 0];
    for (const { result } of games.slice(0, game)) score[result.winner] += result.points;
    const current = games[game];
    const board = initialBoard();
    let cube: CubeState | null = hasCube(options) ? { value: 1, owner: null, offeredBy: null } : null;
    const log = current?.log.slice(0, turn) ?? [];
    for (const entry of log) {
      for (const [from, to] of entry.m ?? []) shift(board, entry.s, from, to);
      if (cube) cube = turnCube(cube, entry);
    }
    if (current && turn >= current.log.length) score[current.result.winner] += current.result.points;
    return { board, cube, score };
  }

  /** Tahtayı, animasyonsuz, bulunulan elin sonuna getirir. */
  private place(): void {
    const { board } = this;
    if (!board) return;
    const { game, turn } = this.store.getState();
    const { board: position, cube } = this.positionAt(game, turn);
    board.finish();
    board.setPosition(position);
    board.setCube(cube);
    const last = this.log[turn - 1];
    if (last?.d) board.showDice([{ side: last.s, values: [...last.d] }], [1, 1]);
    else board.clearDice();
  }

  seek(game: number, turn: number): void {
    this.run++;
    this.store.setState({ game, turn, playing: false });
    this.place();
  }

  previous(): void {
    const { game, turn } = this.store.getState();
    if (turn > 0) this.seek(game, turn - 1);
    else if (game > 0) this.seek(game - 1, this.replay.games[game - 1]!.log.length);
  }

  next(): Promise<void> {
    this.store.setState({ playing: false });
    return this.forward(++this.run);
  }

  setSpeed(speed: number): void {
    this.store.setState({ speed });
    if (this.board) this.board.speed = speed;
  }

  toggle(): void {
    if (this.store.getState().playing) {
      this.run++;
      this.store.setState({ playing: false });
      this.place();
    } else void this.play();
  }

  private async play(): Promise<void> {
    const run = ++this.run;
    const { game, turn } = this.store.getState();
    const { games } = this.replay;
    // Sondayken oynat demek baştan başlat demektir.
    if (game === games.length - 1 && turn >= this.log.length) {
      this.store.setState({ game: 0, turn: 0 });
      this.place();
    }
    this.store.setState({ playing: true });
    while (run === this.run) {
      const { game: g, turn: t, speed } = this.store.getState();
      const over = t >= this.log.length;
      if (over && g >= games.length - 1) break;
      await new Promise((resolve) => setTimeout(resolve, (over ? 1600 : 420) / speed));
      if (run !== this.run) return;
      await this.forward(run);
    }
    if (run === this.run) this.store.setState({ playing: false });
  }

  private async forward(run: number): Promise<void> {
    const { board } = this;
    const { game, turn } = this.store.getState();
    const entry = this.log[turn];
    if (!board) return;
    if (!entry) {
      if (game < this.replay.games.length - 1) {
        this.store.setState({ game: game + 1, turn: 0 });
        this.place();
      }
      return;
    }
    // Yarıda kalan bir canlandırma varsa bu elin başından başla.
    const before = this.positionAt(game, turn);
    board.finish();
    board.setPosition(before.board);
    this.store.setState({ turn: turn + 1 });
    if (!entry.d) {
      board.clearDice();
      board.setCube(before.cube && turnCube(before.cube, entry));
      return;
    }
    await board.roll([{ side: entry.s, values: [...entry.d] }]);
    const position = cloneBoard(before.board);
    for (const [from, to] of entry.m ?? []) {
      if (run !== this.run) return;
      const hit = shift(position, entry.s, from, to);
      await board.move(entry.s, from, [{ to, hit }]);
    }
    if (run === this.run) board.markDice([1, 1]);
  }
}

function turnCube(cube: CubeState, { s, c }: TurnLog): CubeState {
  if (c === 'double') return { ...cube, value: cube.value * 2, offeredBy: s };
  if (c === 'take') return { value: cube.value, owner: s, offeredBy: null };
  if (c === 'drop') return { value: cube.value / 2, owner: cube.owner, offeredBy: null };
  return cube;
}

/** Tekrarı izleyen oyunculardan biriyse kendini altta görür. */
export const bottomOf = (replay: Replay, userId: string | undefined): Side =>
  replay.match.players[1].id === userId ? other(0) : 0;
