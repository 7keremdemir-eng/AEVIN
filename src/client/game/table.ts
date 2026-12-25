import { create } from 'zustand';
import {
  BAR,
  decodeBoard,
  destinations,
  diceName,
  initialBoard,
  isShutOut,
  type Move,
  mirror,
  OFF,
  type Side,
} from '../../shared/engine';
import {
  canDouble,
  currentMoves,
  type GameState,
  playMove,
  type TurnLog,
  trailOf,
  undoMove,
  type WinKind,
} from '../../shared/game';
import { hasCube } from '../../shared/options';
import type {
  AutoPrefs,
  ChatMessage,
  ClientNotice,
  ClientRequest,
  GameEvent,
  MatchView,
  PublicUser,
  RoomView,
  ServerMessage,
} from '../../shared/protocol';
import type { PrankId, ReactionId } from '../../shared/social';
import type { Spot } from '../board/layout';
import type { BoardRenderer, CubeState, DiceThrow } from '../board/renderer';
import { announce, buzz, sound } from '../sound/sound';
import { messageOf, toast, useApp } from '../state/app';
import { setSettings, useSettings } from '../state/settings';

export interface Bubble {
  id: number;
  text: string;
}

export interface Banner {
  id: number;
  text: string;
  tone: 'dice' | 'double' | 'info';
  side: Side | null;
}

export type Effect = Extract<ServerMessage, { t: 'fx' }>;

/** Biten maçın sonuç kartı: rakip masadan hemen kalksa da ekranda kalır. */
export interface Final {
  match: MatchView;
  players: [PublicUser, PublicUser];
}

export interface TableState {
  code: string | null;
  room: RoomView | null;
  /** Sunucudaki en güncel durum: süreler ve teklifler buradan okunur. */
  match: MatchView | null;
  /** Tahtada görünen durum: animasyonlar bittikçe ilerler. */
  shown: MatchView | null;
  log: TurnLog[];
  chat: ChatMessage[];
  unread: number;
  selected: number | null;
  /** Zar havada. */
  rolling: boolean;
  /** Cevabı beklenen istek: düğme iki kez basılmasın. */
  sent: 'roll' | 'commit' | 'double' | null;
  banner: Banner | null;
  bubbles: Record<Side, Bubble | null>;
  hint: Move[] | null;
  /** İzleyici tahtaya karşı taraftan bakıyor. */
  turned: boolean;
  final: Final | null;
}

const EMPTY: TableState = {
  code: null,
  room: null,
  match: null,
  shown: null,
  log: [],
  chat: [],
  unread: 0,
  selected: null,
  rolling: false,
  sent: null,
  banner: null,
  bubbles: { 0: null, 1: null },
  hint: null,
  turned: false,
  final: null,
};

export const useTable = create<TableState>(() => EMPTY);

const playersOf = ({ seats: [a, b] }: RoomView): Final['players'] | null => (a && b ? [a, b] : null);

/** Oturduğum taraf; izleyiciysem null. */
export function seatOf(room: RoomView | null, userId: string | undefined): Side | null {
  if (!room || !userId) return null;
  if (room.seats[0]?.id === userId) return 0;
  if (room.seats[1]?.id === userId) return 1;
  return null;
}

export function useSeat(): Side | null {
  const me = useApp((s) => s.me?.id);
  return useTable((s) => seatOf(s.room, me));
}

/** Ekranın altında gösterilen taraf. */
export function useBottom(): Side {
  const seat = useSeat();
  const turned = useTable((s) => s.turned);
  return seat ?? (turned ? 1 : 0);
}

/** Kapılar kapalı, katlamak da sorulmuyor: el, oyuncunun eline değmeden geçmek üzere. */
export const isPassing = ({ game, autoAt }: MatchView): boolean =>
  game.phase === 'roll' && autoAt === null && isShutOut(decodeBoard(game.board), game.turn);

type Turn = Omit<GameState, 'log'>;
type Queued = { ev: GameEvent; m: MatchView };

/** Bir oyuncunun kendi ekranında önceden oynattığı, onay bekleyen hamlesi. */
interface Pending {
  cid: number;
  apply(game: Turn): boolean;
}

interface Link {
  notify(body: ClientNotice): void;
  request<T>(body: ClientRequest): Promise<T>;
}

export const randomSeed = (): string =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Harcanan zarlar soluklaşır; çiftte her zar iki hamleyi temsil eder. */
export function usedDice(game: Pick<Turn, 'dice' | 'left'>): number[] {
  if (!game.dice) return [];
  const [a, b] = game.dice;
  if (a === b) {
    const spent = 4 - game.left.length;
    return [Math.min(1, spent / 2), Math.min(1, Math.max(0, spent - 2) / 2)];
  }
  return [a, b].map((die) => (game.left.includes(die) ? 0 : 1));
}

function throwsOf(m: MatchView | null): DiceThrow[] {
  if (!m) return [];
  const { game } = m;
  if (game.phase === 'move' && game.dice) return [{ side: game.turn, values: [...game.dice] }];
  const last = game.phase === 'opening' ? game.opening.at(-1) : undefined;
  if (!last) return [];
  return [
    { side: 0, values: [last[0]] },
    { side: 1, values: [last[1]] },
  ];
}

/**
 * Masadaki her şey: sunucu olaylarını sıraya koyup canlandırır, oyuncunun
 * hamlelerini beklemeden oynatır, tutarsızlıkta sunucunun durumuna döner.
 */
class Table {
  private board: BoardRenderer | null = null;
  private link: Link = { notify: () => {}, request: () => Promise.reject(new Error('Bağlantı yok')) };
  private queue: Queued[] = [];
  private pumping = false;
  /** Tam durum gelince artar: yarım kalan animasyon zincirleri kendini bırakır. */
  private epoch = 0;
  private seq = 0;
  private pending: Pending[] = [];
  private nextCid = 1;
  private turnKey = '';
  private nextId = 1;
  /** Masadaki son iki oyuncu: sonuç kartı, biri kalktıktan sonra da adlarını bilsin. */
  private players: Final['players'] | null = null;
  private readonly effects = new Set<(effect: Effect) => void>();

  connect(link: Link): void {
    this.link = link;
  }

  private get state(): TableState {
    return useTable.getState();
  }

  private set(patch: Partial<TableState>): void {
    useTable.setState(patch);
  }

  get seat(): Side | null {
    return seatOf(this.state.room, useApp.getState().me?.id);
  }

  private get bottom(): Side {
    return this.seat ?? (this.state.turned ? 1 : 0);
  }

  // ------------------------------------------------------------- tahta bağlantısı

  attach(board: BoardRenderer): () => void {
    this.board = board;
    this.syncBoard();
    return () => {
      if (this.board === board) this.board = null;
    };
  }

  /** Tahtayı, animasyonsuz, gösterilen durumla eşitler. */
  private syncBoard(): void {
    const { board } = this;
    if (!board) return;
    const { shown } = this.state;
    board.finish();
    board.setPosition(shown ? decodeBoard(shown.game.board) : initialBoard());
    board.setCube(this.cubeOf(shown));
    board.showDice(throwsOf(shown), shown ? usedDice(shown.game) : []);
    this.refreshHints();
  }

  private cubeOf(m: MatchView | null): CubeState | null {
    const { room } = this.state;
    if (!room || !hasCube(room.options) || !m || m.game.crawford) return null;
    const offered = m.game.phase === 'double';
    return {
      value: offered ? m.game.cube * 2 : m.game.cube,
      owner: m.game.cubeOwner,
      offeredBy: offered ? m.game.turn : null,
    };
  }

  // ------------------------------------------------------------- sunucu mesajları

  snapshot(message: Extract<ServerMessage, { t: 'room' }>): void {
    const { room, match, log, chat, seq } = message;
    const same = this.state.code === room.code;
    const over = match !== null && match.winner !== null;
    this.players = playersOf(room);
    const kept = same && over && this.state.final?.match.id === match.id ? this.state.final : null;
    this.epoch++;
    this.queue = [];
    this.pumping = false;
    this.pending = [];
    this.seq = seq;
    this.set({
      ...(same ? {} : EMPTY),
      code: room.code,
      room,
      match,
      shown: match,
      log,
      chat,
      selected: null,
      rolling: false,
      sent: null,
      hint: null,
      final: over && room.status === 'finished' && this.players ? { match, players: this.players } : kept,
    });
    this.pushAuto();
    this.syncBoard();
    this.noticeTurn();
  }

  meta(room: RoomView): void {
    const before = this.state.room;
    this.set({ room });
    this.players = playersOf(room) ?? this.players;
    if (before && before.seats.filter(Boolean).length < room.seats.filter(Boolean).length) sound.play('join');
    this.pushAuto();
    this.refreshHints();
  }

  event(seq: number, ev: GameEvent, m: MatchView): void {
    if (seq <= this.seq) return;
    this.seq = seq;
    this.queue.push({ ev, m });
    this.set({ match: m });
    void this.pump();
  }

  chat(msg: ChatMessage): void {
    const { chat, unread } = this.state;
    const mine = msg.user !== undefined && msg.user.id === useApp.getState().me?.id;
    this.set({ chat: [...chat, msg].slice(-100), unread: unread + (mine || msg.kind === 'system' ? 0 : 1) });
    if (msg.kind === 'system') return;
    if (!mine) sound.play('message');
    if (msg.side !== undefined && useSettings.getState().bubbles) this.bubble(msg.side, msg.text);
  }

  private bubble(side: Side, text: string): void {
    const id = this.nextId++;
    this.set({ bubbles: { ...this.state.bubbles, [side]: { id, text } } });
    setTimeout(
      () => {
        if (this.state.bubbles[side]?.id === id)
          this.set({ bubbles: { ...this.state.bubbles, [side]: null } });
      },
      2800 + text.length * 45,
    );
  }

  effect(effect: Effect): void {
    if (useSettings.getState().fx) for (const listener of this.effects) listener(effect);
  }

  onEffect(listener: (effect: Effect) => void): () => void {
    this.effects.add(listener);
    return () => this.effects.delete(listener);
  }

  /** Kimlik değişti (takma ad seçildi, çıkış yapıldı). */
  identityChanged(): void {
    this.pushAuto();
    this.refreshHints();
  }

  settingsChanged(): void {
    this.refreshHints();
  }

  reset(): void {
    this.epoch++;
    this.queue = [];
    this.pumping = false;
    this.pending = [];
    this.seq = 0;
    this.turnKey = '';
    this.players = null;
    this.set(EMPTY);
    this.syncBoard();
  }

  // ------------------------------------------------------------- canlandırma

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    const { epoch } = this;
    while (this.queue.length > 0) {
      const { board } = this;
      // Sekme arka plandaysa ya da çok geride kaldıysak animasyonları atla.
      if (!board || document.hidden || this.queue.length > 9) {
        this.catchUp();
        break;
      }
      board.instant = reducedMotion.matches;
      board.speed = 1 + 0.6 * Math.max(0, this.queue.length - 1);
      const { ev, m } = this.queue.shift()!;
      await this.play(board, ev, m, () => epoch === this.epoch);
      if (epoch !== this.epoch) return;
    }
    this.pumping = false;
  }

  /** Bekleyen olayları tek hamlede uygular. */
  private catchUp(): void {
    let { log } = this.state;
    for (const { ev } of this.queue) log = record(log, ev);
    const last = this.queue.at(-1);
    this.queue = [];
    this.pending = [];
    if (!last) return;
    this.set({ log, shown: last.m, rolling: false, sent: null, selected: null, hint: null });
    this.syncBoard();
    this.noticeTurn();
  }

  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.board?.instant ? 0 : ms));
  }

  private async play(board: BoardRenderer, ev: GameEvent, m: MatchView, alive: () => boolean): Promise<void> {
    this.set({ log: record(this.state.log, ev) });
    const name = (side: Side) => this.state.room?.seats[side]?.name ?? '';

    switch (ev.k) {
      case 'start':
        this.pending = [];
        this.set({ shown: m, selected: null, hint: null, sent: null, final: null });
        this.syncBoard();
        if (m.target > 1) this.banner(`${ev.no}. oyun${m.game.crawford ? ', küpsüz' : ''}`, 'info');
        return;

      case 'opening': {
        this.set({ rolling: true });
        for (const [i, [a, b]] of ev.rolls.entries()) {
          await board.roll([
            { side: 0, values: [a] },
            { side: 1, values: [b] },
          ]);
          if (!alive()) return;
          if (i < ev.rolls.length - 1) this.banner('Eşit geldi, tekrar', 'info');
          await this.pause(i < ev.rolls.length - 1 ? 420 : 200);
          if (!alive()) return;
        }
        this.set({ rolling: false });
        this.banner(`${name(ev.starter)} başlıyor`, 'info', ev.starter);
        this.show(m);
        return;
      }

      case 'turn': {
        this.show(m);
        const { dice } = m.game;
        if (dice) {
          // Açılış zarları oynanacak: onlar da öteki zarlar gibi adıyla okunur.
          board.showDice(throwsOf(m));
          announce(diceName(dice));
        } else board.clearDice();
        return;
      }

      case 'roll': {
        this.pending = [];
        this.set({ rolling: true, sent: null, selected: null });
        await board.roll([{ side: ev.side, values: [...ev.dice] }]);
        if (!alive()) return;
        this.set({ rolling: false });
        const text = diceName(ev.dice);
        this.banner(text, ev.dice[0] === ev.dice[1] ? 'double' : 'dice', ev.side);
        announce(text);
        this.show(m);
        return;
      }

      case 'move':
      case 'undo': {
        if (ev.cid !== undefined && this.pending[0]?.cid === ev.cid && ev.side === this.seat) {
          // Zaten ekranda oynatılmıştı; sunucu onayladı.
          this.pending.shift();
          this.show(this.withPending(m));
          return;
        }
        if (this.pending.length > 0) {
          this.resync(m);
          return;
        }
        const { from, to, hit } = ev.move;
        const job =
          ev.k === 'move' ? board.move(ev.side, from, [{ to, hit }]) : board.unmove(ev.side, from, to, hit);
        board.markDice(usedDice(m.game));
        this.show(m);
        await job;
        return;
      }

      case 'commit':
        if (this.pending.length > 0) this.resync(m);
        board.clearDice();
        this.set({ selected: null, hint: null, sent: null });
        if (ev.passed) this.banner(ev.entry.d ? 'Gele!' : 'Kapılar kapalı', 'info', ev.side);
        this.show(m);
        return;

      case 'double':
        this.set({ sent: null });
        sound.play('double');
        this.banner(`${name(ev.side)} katladı`, 'info', ev.side);
        this.show(m);
        return;

      case 'take':
        this.banner(`Kabul! Oyun ${m.game.cube} puan`, 'info', ev.side);
        this.show(m);
        return;

      case 'refuse':
        this.banner(`${name(ev.side)} pes teklifini reddetti`, 'info', ev.side);
        this.show(m);
        return;

      case 'timeout':
        this.pending = [];
        this.banner(`${name(ev.side)} süresini doldurdu`, 'info', ev.side);
        this.show(m);
        return;

      case 'over': {
        this.pending = [];
        this.set({ selected: null, hint: null, sent: null });
        board.clearDice();
        const { seat } = this;
        await this.pause(350);
        if (!alive()) return;
        this.show(m);
        if (m.winner !== null && this.players) this.set({ final: { match: m, players: this.players } });
        const winner = m.winner ?? ev.result.winner;
        if (seat === null || m.score[winner] === 0) sound.play('chime');
        else sound.play(winner === seat ? 'win' : 'lose');
        return;
      }

      case 'sync':
        if (m.game.board !== this.state.shown?.game.board && this.pending.length === 0) this.resync(m);
        else this.show(this.withPending(m));
        return;

      default:
        this.show(m);
    }
  }

  private show(m: MatchView): void {
    this.set({ shown: m });
    this.board?.setCube(this.cubeOf(m));
    this.refreshHints();
    this.noticeTurn();
  }

  private resync(m: MatchView): void {
    this.pending = [];
    this.set({ shown: m, selected: null, hint: null });
    this.syncBoard();
  }

  private withPending(m: MatchView): MatchView {
    if (this.pending.length === 0) return m;
    const game = { ...m.game };
    for (const { apply } of this.pending)
      if (!apply(game)) {
        this.pending = [];
        return m;
      }
    return { ...m, game };
  }

  private banner(text: string, tone: Banner['tone'], side: Side | null = null): void {
    const id = this.nextId++;
    this.set({ banner: { id, text, tone, side } });
    setTimeout(() => {
      if (this.state.banner?.id === id) this.set({ banner: null });
    }, 1700);
  }

  /** Sıra bana geçtiyse çay kaşığı bardağa vurur. */
  private noticeTurn(): void {
    const { shown, room } = this.state;
    const { seat } = this;
    if (!shown || !room || seat === null) return;
    const { game } = shown;
    // Açılış zarları oynanıyorsa ilk el zar atılmadan, doğrudan hamleyle başlar.
    const opens =
      game.phase === 'move' && game.turnNo === 0 && game.opening.length > 0 && this.rules.playOpeningDice;
    const mine =
      shown.winner === null &&
      (((opens || (game.phase === 'roll' && !isPassing(shown))) && game.turn === seat) ||
        (game.phase === 'double' && game.turn !== seat));
    const key = mine ? `${shown.id}:${game.no}:${game.turnNo}:${game.phase}` : '';
    if (key && key !== this.turnKey && !room.seats[seat]?.auto.roll) {
      sound.play('turn');
      buzz(25);
    }
    this.turnKey = key;
  }

  // ------------------------------------------------------------- hamle yapma

  private get rules() {
    return this.state.room!.options.rules;
  }

  /** Şu anda pul oynatabilir miyim? */
  private playable(): Turn | null {
    const { shown, rolling } = this.state;
    const { seat } = this;
    if (!shown || rolling || seat === null || shown.paused || shown.winner !== null) return null;
    const { game } = shown;
    return game.phase === 'move' && game.turn === seat ? game : null;
  }

  private legal(): Move[] {
    const game = this.playable();
    return game ? currentMoves(game, this.rules) : [];
  }

  private targets(from: number): Map<number, Move[]> {
    const game = this.playable();
    if (!game) return new Map();
    const { rules } = this;
    return destinations(decodeBoard(game.board), game.turn, game.left, from, trailOf(game, rules), rules);
  }

  private refreshHints(): void {
    const { board } = this;
    const { seat } = this;
    if (!board || seat === null) {
      board?.setHints(0, { sources: [], selected: null, targets: [] });
      return;
    }
    const { selected, hint } = this.state;
    const show = useSettings.getState().hints;
    if (hint?.[0]) {
      board.setHints(seat, { sources: [], selected: hint[0].from, targets: [hint[0].to] });
      return;
    }
    board.setHints(seat, {
      sources: show && selected === null ? [...new Set(this.legal().map((m) => m.from))] : [],
      selected,
      targets: selected === null ? [] : [...this.targets(selected).keys()],
    });
  }

  private pointOf(spot: Spot): number | null {
    if (!spot) return null;
    if (spot.kind === 'bar') return BAR;
    if (spot.kind === 'off') return OFF;
    return this.seat === this.bottom ? spot.q : mirror(spot.q);
  }

  private select(selected: number | null): void {
    this.set({ selected, hint: null });
    this.refreshHints();
  }

  canDrag(spot: Spot): boolean {
    const point = this.pointOf(spot);
    return point !== null && this.legal().some((m) => m.from === point);
  }

  dragStart(spot: Spot): void {
    this.select(this.pointOf(spot));
  }

  drop(from: Spot, to: Spot): boolean {
    const source = this.pointOf(from);
    const target = this.pointOf(to);
    const path = source !== null && target !== null ? this.targets(source).get(target) : undefined;
    if (!path) {
      this.select(null);
      return false;
    }
    this.playPath(path, true);
    return true;
  }

  tap(spot: Spot): void {
    const point = this.pointOf(spot);
    const legal = this.legal();
    if (point === null || legal.length === 0) {
      if (this.state.selected !== null) this.select(null);
      return;
    }
    const { oneTap } = useSettings.getState();
    const { selected } = this.state;
    if (selected !== null) {
      const path = this.targets(selected).get(point);
      if (path || point === selected) {
        if (path) this.playPath(path);
        else this.select(null);
        return;
      }
    }
    if (legal.some((m) => m.from === point)) {
      const options = this.targets(point);
      const only = options.size === 1 ? [...options.values()][0] : undefined;
      if (oneTap && only) this.playPath(only);
      else this.select(point);
      return;
    }
    // Doğrudan hedefe dokunmak: oraya tek zarla gidebilen pul oynar.
    const arriving = legal.filter((m) => m.to === point).sort((a, b) => b.from - a.from);
    const candidates = new Set(arriving.map((m) => m.from));
    if (oneTap && arriving[0] && (candidates.size === 1 || point === OFF)) this.playPath([arriving[0]]);
    else this.select(null);
  }

  private playPath(path: readonly Move[], direct = false): void {
    const { shown } = this.state;
    const { seat } = this;
    if (!shown || seat === null) return;
    const { rules } = this;
    const game: Turn = { ...shown.game };
    const done: Move[] = [];
    for (const step of path) {
      const move = playMove(game, step.from, step.die, rules);
      if (!move) break;
      const cid = this.nextCid++;
      this.pending.push({ cid, apply: (g) => playMove(g, move.from, move.die, rules) !== null });
      this.link.notify({ t: 'move', from: move.from, die: move.die, cid });
      done.push(move);
    }
    if (!done[0]) return;
    this.set({ shown: { ...shown, game }, selected: null, hint: null });
    this.board?.markDice(usedDice(game));
    void this.board?.move(seat, done[0].from, done, direct);
    this.refreshHints();
    buzz(8);
  }

  undo(): void {
    const { shown } = this.state;
    const { seat } = this;
    if (!shown || seat === null || !this.playable()) return;
    const game: Turn = { ...shown.game };
    const move = undoMove(game);
    if (!move) return;
    const cid = this.nextCid++;
    this.pending.push({ cid, apply: (g) => undoMove(g) !== null });
    this.link.notify({ t: 'undo', cid });
    this.set({ shown: { ...shown, game }, selected: null, hint: null });
    this.board?.markDice(usedDice(game));
    void this.board?.unmove(seat, move.from, move.to, move.hit);
    this.refreshHints();
  }

  // ------------------------------------------------------------- düğmeler

  private ask(what: NonNullable<TableState['sent']>): void {
    this.set({ sent: what });
    // Sunucu reddederse ya da mesaj kaybolursa düğme kilitli kalmasın.
    setTimeout(() => {
      if (this.state.sent === what) this.set({ sent: null });
    }, 2500);
  }

  roll(): void {
    const { shown, sent } = this.state;
    if (sent || shown?.game.phase !== 'roll' || shown.game.turn !== this.seat) return;
    this.ask('roll');
    sound.play('slide');
    this.link.notify({ t: 'roll' });
  }

  commit(): void {
    if (this.state.sent || !this.playable() || this.legal().length > 0) return;
    this.ask('commit');
    this.link.notify({ t: 'commit' });
  }

  double(): void {
    const { shown, sent } = this.state;
    const { seat } = this;
    if (sent || !shown || seat === null) return;
    if (!canDouble(shown.game, seat, this.rules, shown.score, shown.target)) return;
    this.ask('double');
    this.link.notify({ t: 'double' });
  }

  answer(take: boolean): void {
    this.link.notify({ t: 'answer', take });
  }

  resign(kind: WinKind): void {
    this.link.notify({ t: 'resign', kind });
  }

  answerResign(accept: boolean): void {
    this.link.notify({ t: 'resign.answer', accept });
  }

  forfeit(): void {
    this.link.notify({ t: 'forfeit' });
  }

  claim(): void {
    this.link.notify({ t: 'claim' });
  }

  /** Sonraki oyuna ya da rövanşa hazırım. */
  ready(): void {
    this.link.notify({ t: 'ready', seed: randomSeed() });
  }

  say(text: string): void {
    this.link.notify({ t: 'chat', text });
  }

  react(id: ReactionId): void {
    this.link.notify({ t: 'react', id });
  }

  prank(id: PrankId, target: Side): void {
    this.link.notify({ t: 'prank', id, target });
  }

  async askHint(): Promise<void> {
    try {
      const hint = await this.link.request<Move[]>({ t: 'hint' });
      this.set({ hint, selected: null });
      this.refreshHints();
    } catch (error) {
      toast(messageOf(error), 'error');
    }
  }

  /** Önerilen eli oynar: art arda aynı pulla yapılan hamleler tek yolculuktur. */
  playHint(): void {
    const chains: Move[][] = [];
    for (const move of this.state.hint ?? []) {
      const chain = chains.at(-1);
      if (chain?.at(-1)?.to === move.from) chain.push(move);
      else chains.push([move]);
    }
    for (const chain of chains) this.playPath(chain);
  }

  turnAround(): void {
    this.set({ turned: !this.state.turned });
  }

  /** Sonuç kartını kapatır; masada tek kalan oyuncu yeni rakip beklemeye geçer. */
  closeFinal(): void {
    this.set({ final: null });
  }

  markRead(): void {
    if (this.state.unread > 0) this.set({ unread: 0 });
  }

  /** Oto zar / oto toplama tercihini hem cihaza hem masaya yazar. */
  setAuto(patch: Partial<AutoPrefs>): void {
    const auto = { ...useSettings.getState().auto, ...patch };
    setSettings({ auto });
    this.pushAuto();
  }

  setTorpil(on: boolean): void {
    this.link.notify({ t: 'torpil', on });
  }

  private pushAuto(): void {
    const { seat } = this;
    if (seat === null) return;
    const { auto } = useSettings.getState();
    const current = this.state.room?.seats[seat]?.auto;
    if (current && (Object.keys(auto) as (keyof AutoPrefs)[]).some((key) => auto[key] !== current[key]))
      this.link.notify({ t: 'auto', auto });
  }
}

/** Olayı hamle geçmişine işler. */
function record(log: TurnLog[], ev: GameEvent): TurnLog[] {
  switch (ev.k) {
    case 'start':
      return [];
    case 'commit':
      return [...log, ev.entry];
    case 'double':
    case 'take':
    case 'drop':
      return [...log, { s: ev.side, c: ev.k }];
    default:
      return log;
  }
}

export const table = new Table();
