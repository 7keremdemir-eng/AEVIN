import { type BotLevel, choosePlay } from '../../bot';
import { doublingGain, shouldTake } from '../../bot/cube';
import { evaluate } from '../../bot/net';
import { torpilDice } from '../../bot/torpil';
import {
  allPlays,
  commitment,
  type Dice,
  decodeBoard,
  diceAt,
  isShutOut,
  type Move,
  other,
  type Side,
} from '../../shared/engine';
import {
  beginTurn,
  canDouble,
  createGame,
  currentMoves,
  type EndReason,
  type GameState,
  hasWon,
  isBearingOff,
  kindValue,
  playMove,
  setDice,
  type TurnLog,
  trailOf,
  undoMove,
  type WinKind,
  winKind,
} from '../../shared/game';
import type { RoomOptions, RoomRules } from '../../shared/options';
import type {
  AutoPrefs,
  ChatMessage,
  DiceStats,
  GameEvent,
  MatchView,
  PublicUser,
  ReplayGame,
  RoomStatus,
  RoomSummary,
  RoomView,
  SeatView,
  ServerMessage,
  Settlement,
} from '../../shared/protocol';
import { DEFAULT_AUTO } from '../../shared/protocol';
import { BOT_LINES, BOTS } from './bots';

/** İstemcideki animasyon süreleriyle uyumlu sunucu temposu (ms). */
export const PACE = {
  start: 3000,
  opening: 1900,
  dice: 1300,
  step: 460,
  pass: 1500,
  done: 1600,
  /** Oto zar da, kapılar kapalıyken geçen el de bu kadar bekler. */
  autoRoll: 550,
  /** Katlamanın düşünüleceği yerde oto zar bu kadar bekler. */
  cubeChoice: 2500,
  nextGame: 15_000,
} as const;

/** Rakip bu kadar süre yoksa kalan oyuncu galibiyeti isteyebilir. */
export const CLAIM_AFTER = 60_000;
/** Üst üste bu kadar kez süresini dolduran oyuncu maçı bırakmış sayılır. */
export const MAX_TIMEOUTS = 3;
const CHAT_KEEP = 100;
/** Katlamak bundan pahalıya geliyorsa (oyunun değerine oranla) oto zar durup beklemez. */
const WORTH_ASKING = 0.12;

interface Seat {
  user: PublicUser;
  auto: AutoPrefs;
  seed: string;
  awaySince: number | null;
  timeouts: number;
  ready: boolean;
  /** Robota karşı torpil: zarlar bu oyuncudan yana. */
  torpil?: boolean;
}

interface Match {
  id: string;
  target: number;
  score: [number, number];
  game: GameState;
  games: ReplayGame[];
  startedAt: number;
  winner: Side | null;
  endReason: EndReason | null;
  /** Maçı yarıda bırakan taraf. */
  quitter?: Side;
  lastWinner: Side | null;
  crawfordPlayed: boolean;
  fair: { server: string; commit: string; client: string };
  /** Bu maçta kaçıncı zardayız (adil zar sırası). */
  diceIndex: number;
  /** En az bir zar torpille geldi. */
  rigged?: boolean;
  stats: [DiceStats, DiceStats];
  gammons: [number, number];
  ratingChange: [number, number] | null;
  turnEndsAt: number | null;
  pausedAt: number | null;
  resignOffer: { by: Side; kind: WinKind } | null;
  nextGameAt: number | null;
}

export type FinishedMatch = Match;

/** Veritabanına yazılan ve sunucu yeniden başlayınca geri yüklenen oda durumu. */
export interface RoomState {
  code: string;
  hostId: string;
  createdAt: number;
  lastActive: number;
  options: RoomOptions;
  status: RoomStatus;
  startsAt: number | null;
  seats: [Seat | null, Seat | null];
  match: Match | null;
  chat: ChatMessage[];
  chatId: number;
  next: { server: string; commit: string };
  seq: number;
}

/** Odanın dış dünyayla (Hub) konuştuğu arayüz. */
export interface RoomHost {
  now(): number;
  random(): number;
  randomHex(bytes: number): string;
  broadcast(room: Room, message: ServerMessage): void;
  /** Lobi kartı değişti; `persist` ise durum diske de yazılmalı. */
  touched(room: Room, persist: boolean): void;
  /** Maç bitti: kaydet, puanları işle; puan değişimini döndür. */
  finished(room: Room, match: FinishedMatch): [number, number] | null;
  headToHead(a: string, b: string): [number, number];
}

export class RoomError extends Error {}

/**
 * `quitter` maçı şimdi bırakırsa: bir el olsun oynadığı oyun rakibine en olası
 * değeriyle (tek, mars, katmerli) yazılır, sonra önde olan kazanır. Eşitlikte bırakan kaybeder.
 */
function settle({ score, game }: Match, quitter: Side, { tripleGame }: RoomRules) {
  const rival = other(quitter);
  let kind: WinKind = 'single';
  let points = 0;
  if (game.phase !== 'over' && game.log.some((entry) => entry.s === quitter)) {
    const odds = evaluate(decodeBoard(game.start), game.turn);
    const [loss, mars, triple] =
      quitter === game.turn
        ? [1 - odds.win, odds.loseGammon, odds.loseBackgammon]
        : [odds.win, odds.winGammon, odds.winBackgammon];
    // Katlamaya cevap vermeden kalkan, teklifi geri çevirmiş sayılır.
    const refused = game.phase === 'double' && quitter !== game.turn;
    if (!refused && mars > loss / 2) kind = tripleGame && triple > loss / 2 ? 'backgammon' : 'gammon';
    points = kindValue(kind) * game.cube;
  }
  const final: [number, number] = [...score];
  final[rival] += points;
  const winner = final[quitter] > final[rival] ? quitter : rival;
  const outcome: Settlement = { winner: final[winner] > 0 ? winner : null, score: final };
  return { outcome, kind, points };
}

const emptyStats = (): DiceStats => ({ rolls: 0, pips: 0, doubles: 0, sixes: 0, hits: 0, passes: 0 });

export class Room {
  /** Odaya bağlı kullanıcılar (kimliği olanlar) ve takma adsız izleyici sayısı. */
  private present = new Map<string, PublicUser>();
  private guests = 0;

  private auto: { at: number; run: () => void; countdown: boolean } | null = null;
  private script: Move[] | null = null;
  private rolledAt = 0;
  /** Süresi dolan oyuncunun elini sistem tamamlıyor. */
  private takeover = false;
  /** Oyuncu bu elde "geri al" dedi: otomatik hamleler bu el için susar. */
  private manual = false;
  private h2h: { key: string; value: [number, number] } | null = null;

  constructor(
    private readonly host: RoomHost,
    readonly state: RoomState,
  ) {}

  static create(host: RoomHost, code: string, creator: PublicUser, options: RoomOptions, seed: string): Room {
    const now = host.now();
    const room = new Room(host, {
      code,
      hostId: creator.id,
      createdAt: now,
      lastActive: now,
      options,
      status: 'waiting',
      startsAt: null,
      seats: [Room.seat(creator, seed), null],
      match: null,
      chat: [],
      chatId: 0,
      next: Room.newSeed(host),
      seq: 0,
    });
    room.state.seats[0]!.awaySince = now;
    return room;
  }

  /** Sunucu yeniden başladı: herkes "uzakta" sayılır, dönünce kaldığı yerden sürer. */
  static restore(host: RoomHost, state: RoomState): Room {
    const now = host.now();
    for (const seat of state.seats) if (seat && !seat.user.bot) seat.awaySince ??= now;
    if (state.status === 'starting') {
      state.status = 'waiting';
      state.startsAt = null;
    }
    if (state.match && state.match.winner === null) state.match.pausedAt ??= now;
    return new Room(host, state);
  }

  private static seat(user: PublicUser, seed: string): Seat {
    return { user, auto: { ...DEFAULT_AUTO }, seed, awaySince: null, timeouts: 0, ready: false };
  }

  private static newSeed(host: RoomHost) {
    const server = host.randomHex(32);
    return { server, commit: commitment(server) };
  }

  // -------------------------------------------------------------- bilgi

  get code(): string {
    return this.state.code;
  }

  get playing(): boolean {
    return this.state.status === 'playing';
  }

  get isPublic(): boolean {
    return this.state.options.visibility === 'public';
  }

  sideOf(userId: string | undefined): Side | null {
    if (userId === undefined) return null;
    if (this.state.seats[0]?.user.id === userId) return 0;
    if (this.state.seats[1]?.user.id === userId) return 1;
    return null;
  }

  get hasFreeSeat(): boolean {
    return !this.playing && this.state.seats.some((s) => s === null);
  }

  get isEmpty(): boolean {
    return this.present.size === 0 && this.guests === 0;
  }

  /** Bekleyen odanın lobide görünmesi için kurucusu gerçekten orada olmalı. */
  get isListed(): boolean {
    if (!this.isPublic) return false;
    const humans = this.state.seats.filter((s) => s && !s.user.bot) as Seat[];
    return humans.some((s) => s.awaySince === null);
  }

  private seatConnected(seat: Seat): boolean {
    return seat.user.bot !== undefined || seat.awaySince === null;
  }

  summary(): RoomSummary {
    const { state } = this;
    const game = state.match?.game;
    return {
      code: state.code,
      status: state.status,
      options: state.options,
      seats: [state.seats[0]?.user ?? null, state.seats[1]?.user ?? null],
      score: state.match?.score ?? [0, 0],
      board: game?.board ?? null,
      turn: game && game.phase !== 'over' ? game.turn : null,
      dice: game?.dice ?? null,
      watchers: this.watcherList().length + this.guests,
      createdAt: state.createdAt,
    };
  }

  private watcherList(): PublicUser[] {
    return [...this.present.values()].filter((u) => this.sideOf(u.id) === null);
  }

  view(): RoomView {
    const { state } = this;
    const [a, b] = state.seats;
    let headToHead: [number, number] | null = null;
    if (a && b) {
      const key = `${a.user.id}|${b.user.id}`;
      if (this.h2h?.key !== key) this.h2h = { key, value: this.host.headToHead(a.user.id, b.user.id) };
      headToHead = this.h2h.value;
    }
    const seatView = (seat: Seat | null): SeatView | null =>
      seat && {
        ...seat.user,
        connected: this.seatConnected(seat),
        awaySince: seat.awaySince,
        ready: seat.ready,
        auto: seat.auto,
        torpil: seat.torpil ?? false,
      };
    return {
      code: state.code,
      hostId: state.hostId,
      createdAt: state.createdAt,
      options: state.options,
      status: state.status,
      startsAt: state.startsAt,
      seats: [seatView(a), seatView(b)],
      watchers: this.watcherList(),
      guests: this.guests,
      headToHead,
      commit: state.next.commit,
    };
  }

  matchView(): MatchView | null {
    const match = this.state.match;
    if (!match) return null;
    const { rules } = this.state.options;
    const { log: _log, ...game } = match.game;
    return {
      id: match.id,
      target: match.target,
      score: match.score,
      game,
      games: match.games.map((g) => ({ no: g.no, result: g.result, turns: g.log.length })),
      startedAt: match.startedAt,
      winner: match.winner,
      endReason: match.endReason,
      quitter: match.quitter ?? null,
      ifLeft: [settle(match, 0, rules).outcome, settle(match, 1, rules).outcome],
      turnEndsAt: match.turnEndsAt,
      paused: match.pausedAt !== null,
      resignOffer: match.resignOffer,
      nextGameAt: match.nextGameAt,
      autoAt: this.auto?.countdown ? this.auto.at : null,
      ratingChange: match.ratingChange,
      stats: match.stats,
      rigged: match.rigged ?? false,
      fair: {
        commit: match.fair.commit,
        client: match.fair.client,
        // Tohum maç bitmeden asla açıklanmaz; yoksa gelecek zarlar hesaplanabilirdi.
        server: match.winner === null ? null : match.fair.server,
      },
    };
  }

  snapshot(): ServerMessage {
    return {
      t: 'room',
      seq: this.state.seq,
      room: this.view(),
      match: this.matchView(),
      log: this.state.match?.game.log ?? [],
      chat: this.state.chat,
    };
  }

  // -------------------------------------------------------------- yayın

  private emit(ev: GameEvent, persist = true): void {
    const m = this.matchView();
    if (!m) return;
    this.state.seq++;
    this.state.lastActive = this.host.now();
    this.host.broadcast(this, { t: 'g', seq: this.state.seq, ev, m });
    this.host.touched(this, persist);
  }

  private emitMeta(): void {
    this.state.lastActive = this.host.now();
    this.host.broadcast(this, { t: 'meta', room: this.view() });
    this.host.touched(this, true);
  }

  private say(message: Omit<ChatMessage, 'id' | 'at'>): void {
    const msg: ChatMessage = { id: ++this.state.chatId, at: this.host.now(), ...message };
    this.state.chat.push(msg);
    if (this.state.chat.length > CHAT_KEEP) this.state.chat.splice(0, this.state.chat.length - CHAT_KEEP);
    this.host.broadcast(this, { t: 'chat', msg });
  }

  private system(text: string): void {
    this.say({ kind: 'system', text });
  }

  private botSays(side: Side, group: keyof typeof BOT_LINES, chance: number): void {
    const seat = this.state.seats[side];
    if (!seat?.user.bot || this.host.random() > chance) return;
    const lines = BOT_LINES[group];
    const text = lines[Math.floor(this.host.random() * lines.length)]!;
    const { id, name, avatar } = seat.user;
    this.say({ kind: 'text', user: { id, name, avatar }, side, text });
  }

  // -------------------------------------------------------------- giriş çıkış

  /** Hub, odadaki bağlantılar her değiştiğinde güncel listeyi verir. */
  setPresence(users: Map<string, PublicUser>, guests: number): void {
    const now = this.host.now();
    this.present = users;
    this.guests = guests;
    for (const seat of this.state.seats) {
      if (!seat || seat.user.bot) continue;
      const here = users.has(seat.user.id);
      if (here) seat.awaySince = null;
      else seat.awaySince ??= now;
    }
    this.refreshPause(now);
    this.refreshStart(now);
    this.emitMeta();
  }

  updateUser(user: PublicUser): void {
    if (this.present.has(user.id)) this.present.set(user.id, user);
    const side = this.sideOf(user.id);
    if (side !== null) this.state.seats[side]!.user = user;
    this.emitMeta();
  }

  sit(user: PublicUser, seed: string): Side {
    const seated = this.sideOf(user.id);
    if (seated !== null) return seated;
    if (this.playing) throw new RoomError('Maç başladı; izleyebilirsin.');
    const side = this.state.seats[0] === null ? 0 : this.state.seats[1] === null ? 1 : null;
    if (side === null) throw new RoomError('Oda dolu; izleyebilirsin.');
    this.state.seats[side] = Room.seat(user, seed);
    if (!this.present.has(user.id)) this.state.seats[side]!.awaySince = this.host.now();
    if (!this.state.seats[other(side)]) this.state.hostId = user.id;
    this.state.status = 'waiting';
    this.system(`${user.name} masaya oturdu`);
    this.refreshStart(this.host.now());
    this.emitMeta();
    return side;
  }

  addBot(userId: string, level: BotLevel): void {
    if (userId !== this.state.hostId) throw new RoomError('Botu yalnızca oda kurucusu çağırabilir.');
    if (!this.hasFreeSeat) throw new RoomError('Boş yer yok.');
    const side = this.state.seats[0] === null ? 0 : 1;
    this.state.seats[side] = Room.seat(BOTS[level], this.host.randomHex(16));
    this.state.seats[side]!.ready = true;
    this.state.status = 'waiting';
    this.refreshStart(this.host.now());
    this.emitMeta();
  }

  stand(userId: string): void {
    const side = this.sideOf(userId);
    if (side === null) return;
    if (this.playing) throw new RoomError('Maç sürerken kalkamazsın; önce maçı bitir ya da terk et.');
    const { name } = this.state.seats[side]!.user;
    this.state.seats[side] = null;
    const rival = this.state.seats[other(side)];
    // Karşısında bot varsa bot da kalkar; oda sahipsiz kalmasın.
    if (rival?.user.bot) this.state.seats[other(side)] = null;
    else if (rival) this.state.hostId = rival.user.id;
    this.state.status = 'waiting';
    this.state.startsAt = null;
    for (const seat of this.state.seats) if (seat && !seat.user.bot) seat.ready = false;
    this.system(`${name} masadan kalktı`);
    this.emitMeta();
  }

  setAuto(userId: string, auto: AutoPrefs): void {
    const side = this.sideOf(userId);
    if (side === null) return;
    this.state.seats[side]!.auto = auto;
    this.plan();
    if (this.state.match && this.playing) this.emit({ k: 'sync' });
    this.emitMeta();
  }

  /** Yalnızca robota karşı ve herkesin göreceği şekilde: zarlar bu oyuncudan yana gelir. */
  setTorpil(userId: string, on: boolean): void {
    const side = this.sideOf(userId);
    if (side === null) return;
    const seat = this.state.seats[side]!;
    if (on && !this.state.seats[other(side)]?.user.bot)
      throw new RoomError('Torpil yalnızca robota karşı açılır.');
    if ((seat.torpil ?? false) === on) return;
    seat.torpil = on;
    this.system(
      on ? `${seat.user.name} torpil yaptı: zarlar ondan yana` : `${seat.user.name} torpili kapattı`,
    );
    this.emitMeta();
  }

  /** Torpil açıksa zarların kayırdığı taraf. */
  private get favoured(): Side | null {
    const { seats } = this.state;
    for (const side of [0, 1] as const) if (seats[side]?.torpil && seats[other(side)]?.user.bot) return side;
    return null;
  }

  chat(user: PublicUser, text: string): void {
    const side = this.sideOf(user.id);
    if (side === null && !this.state.options.spectatorChat)
      throw new RoomError('Bu odada yalnızca oyuncular yazabiliyor.');
    this.say({
      kind: 'text',
      user: { id: user.id, name: user.name, avatar: user.avatar },
      ...(side !== null && { side }),
      text,
    });
  }

  // -------------------------------------------------------------- başlama / duraklama

  /** İki koltuk dolu ve iki oyuncu da buradaysa geri sayımı başlatır, değilse iptal eder. */
  private refreshStart(now: number): void {
    const { state } = this;
    if (state.status !== 'waiting' && state.status !== 'starting') return;
    const ok = state.seats.every((s) => s !== null && this.seatConnected(s));
    if (ok && state.status === 'waiting') {
      state.status = 'starting';
      state.startsAt = now + PACE.start;
    } else if (!ok && state.status === 'starting') {
      state.status = 'waiting';
      state.startsAt = null;
    }
  }

  /** Masada hiç insan yoksa saat durur; biri dönünce kaldığı yerden devam eder. */
  private refreshPause(now: number): void {
    const match = this.state.match;
    if (!match || match.winner !== null) return;
    const anyHuman = this.state.seats.some((s) => s && !s.user.bot && s.awaySince === null);
    if (!anyHuman && match.pausedAt === null) {
      match.pausedAt = now;
      this.auto = null;
      this.emit({ k: 'sync' });
    } else if (anyHuman && match.pausedAt !== null) {
      const slept = now - match.pausedAt;
      match.pausedAt = null;
      if (match.turnEndsAt !== null) match.turnEndsAt += slept;
      if (match.nextGameAt !== null) match.nextGameAt = Math.max(match.nextGameAt + slept, now + 3000);
      this.plan();
      this.emit({ k: 'sync' });
    }
  }

  private startMatch(): void {
    const { state } = this;
    const now = this.host.now();
    const [a, b] = state.seats as [Seat, Seat];
    state.match = {
      id: this.host.randomHex(8),
      target: state.options.target,
      score: [0, 0],
      game: createGame(1, false),
      games: [],
      startedAt: now,
      winner: null,
      endReason: null,
      lastWinner: null,
      crawfordPlayed: false,
      fair: { ...state.next, client: `${a.seed}:${b.seed}` },
      diceIndex: 0,
      stats: [emptyStats(), emptyStats()],
      gammons: [0, 0],
      ratingChange: null,
      turnEndsAt: null,
      pausedAt: null,
      resignOffer: null,
      nextGameAt: null,
    };
    state.next = Room.newSeed(this.host);
    state.status = 'playing';
    state.startsAt = null;
    for (const seat of [a, b]) seat.timeouts = 0;
    this.startGame();
    this.emitMeta();
    this.botSays(0, 'start', 0.8);
    this.botSays(1, 'start', 0.8);
  }

  private startGame(): void {
    const match = this.state.match!;
    const { rules } = this.state.options;
    const crawford =
      rules.cube &&
      !match.crawfordPlayed &&
      match.target > 1 &&
      match.score.some((s) => s === match.target - 1);
    if (crawford) match.crawfordPlayed = true;
    match.game = createGame(match.games.length + 1, crawford);
    match.nextGameAt = null;
    match.resignOffer = null;
    for (const seat of this.state.seats) if (seat) seat.ready = seat.user.bot !== undefined;
    this.emit({ k: 'start', no: match.game.no });

    if (rules.winnerStarts && match.lastWinner !== null) {
      this.beginTurnFor(match.lastWinner);
      this.emit({ k: 'turn', side: match.lastWinner });
      return;
    }
    const rolls: Dice[] = [];
    let dice: Dice;
    do {
      dice = this.nextDice(null);
      rolls.push(dice);
    } while (dice[0] === dice[1]);
    const starter: Side = dice[0] > dice[1] ? 0 : 1;
    match.game.opening = rolls;
    match.game.turn = starter;
    this.schedule(PACE.opening * rolls.length + 700, () => this.finishOpening());
    this.emit({ k: 'opening', rolls, starter });
  }

  private finishOpening(): void {
    const match = this.state.match!;
    const { game } = match;
    const starter = game.turn;
    this.beginTurnFor(starter, false);
    if (this.state.options.rules.playOpeningDice) {
      const dice = game.opening[game.opening.length - 1]!;
      setDice(game, dice);
      this.countDice(starter, dice);
      this.rolledAt = 0;
    }
    this.plan();
    this.emit({ k: 'turn', side: starter });
  }

  // -------------------------------------------------------------- el akışı

  /** Sıradaki zar; açılışta (`null`) iki taraf birer zar atar. */
  private nextDice(side: Side | null): Dice {
    const match = this.state.match!;
    const { favoured } = this;
    if (favoured !== null) {
      match.rigged = true;
      const board = decodeBoard(match.game.board);
      const options = { rules: this.state.options.rules, random: () => this.host.random() };
      if (side !== null) return torpilDice(board, side, side === favoured, options);
      const [a, b] = torpilDice(board, favoured, true, { ...options, opening: true });
      const [high, low] = a > b ? [a, b] : [b, a];
      return favoured === 0 ? [high, low] : [low, high];
    }
    return diceAt(match.fair.server, match.fair.client, match.diceIndex++);
  }

  private countDice(side: Side, [a, b]: Dice): void {
    const stats = this.state.match!.stats[side];
    stats.rolls++;
    stats.pips += a === b ? a * 4 : a + b;
    if (a === b) stats.doubles++;
    if (a === 6 && b === 6) stats.sixes++;
  }

  private setDeadline(seconds = this.state.options.turnSeconds): void {
    this.state.match!.turnEndsAt = seconds > 0 ? this.host.now() + seconds * 1000 : null;
  }

  private beginTurnFor(side: Side, planNow = true): void {
    beginTurn(this.state.match!.game, side);
    this.takeover = false;
    this.manual = false;
    this.script = null;
    this.setDeadline();
    if (planNow) this.plan();
  }

  private require(userId: string, ...phases: GameState['phase'][]): { match: Match; side: Side } {
    const match = this.state.match;
    const side = this.sideOf(userId);
    if (!match || side === null || !this.playing) throw new RoomError('Şu anda oyunda değilsin.');
    if (phases.length > 0 && !phases.includes(match.game.phase))
      throw new RoomError('Bu hamle şu anda yapılamaz.');
    return { match, side };
  }

  private requireTurn(userId: string, phase: GameState['phase']) {
    const ctx = this.require(userId, phase);
    if (ctx.match.game.turn !== ctx.side) throw new RoomError('Sıra sende değil.');
    if (this.takeover) throw new RoomError('Süren doldu; bu eli sistem oynuyor.');
    this.state.seats[ctx.side]!.timeouts = 0;
    return ctx;
  }

  roll(userId: string): void {
    this.requireTurn(userId, 'roll');
    this.doRoll();
  }

  private doRoll(): void {
    const match = this.state.match!;
    const { game } = match;
    const side = game.turn;
    // Hangi zar gelse giremeyecek: boşuna attırılmaz, el geçer.
    if (isShutOut(decodeBoard(game.board), side)) {
      this.doCommit();
      return;
    }
    const dice = this.nextDice(side);
    setDice(game, dice);
    this.countDice(side, dice);
    match.resignOffer = null;
    this.rolledAt = this.host.now();
    // Son saniyede atılan zar oynanabilsin.
    if (match.turnEndsAt !== null)
      match.turnEndsAt = Math.max(match.turnEndsAt, this.rolledAt + PACE.dice + 10_000);
    this.plan();
    this.emit({ k: 'roll', side, dice });
    if (dice[0] === dice[1] && dice[0] >= 5) this.botSays(side, 'double', 0.5);
  }

  move(userId: string, from: number, die: number, cid: number): boolean {
    const { match, side } = this.requireTurn(userId, 'move');
    const move = playMove(match.game, from, die, this.state.options.rules);
    if (!move) return false;
    this.script = null;
    this.afterMove(side, move, cid);
    return true;
  }

  private afterMove(side: Side, move: Move, cid?: number): void {
    const { game } = this.state.match!;
    const won = hasWon(decodeBoard(game.board), side);
    if (!won) this.plan();
    this.emit({ k: 'move', side, move, ...(cid !== undefined && { cid }) }, false);
    if (won) this.doCommit();
  }

  undo(userId: string, cid: number): boolean {
    const { match, side } = this.requireTurn(userId, 'move');
    const move = undoMove(match.game);
    if (!move) return false;
    this.manual = true;
    this.script = null;
    this.plan();
    this.emit({ k: 'undo', side, move, cid }, false);
    return true;
  }

  commit(userId: string): void {
    const { match } = this.requireTurn(userId, 'move');
    if (currentMoves(match.game, this.state.options.rules).length > 0)
      throw new RoomError('Oynanacak zarın var.');
    this.doCommit();
  }

  private doCommit(): void {
    const match = this.state.match!;
    const { game } = match;
    const side = game.turn;
    const entry: TurnLog = {
      s: side,
      ...(game.dice && { d: game.dice }),
      m: game.moves.map((m) => [m.from, m.to] as [number, number]),
    };
    game.log.push(entry);
    game.turnNo++;
    const hits = game.moves.filter((m) => m.hit).length;
    match.stats[side].hits += hits;
    const passed = game.moves.length === 0;
    if (passed && game.dice) match.stats[side].passes++;

    const board = decodeBoard(game.board);
    if (hasWon(board, side)) {
      this.auto = null;
      this.emit({ k: 'commit', side, entry, passed });
      this.finishGame(side, winKind(board, side, this.state.options.rules), 'normal');
      return;
    }
    this.beginTurnFor(other(side));
    this.emit({ k: 'commit', side, entry, passed });
    if (hits > 0) {
      this.botSays(side, 'hit', 0.18);
      this.botSays(other(side), 'gotHit', 0.18);
    }
  }

  // -------------------------------------------------------------- katlama

  double(userId: string): void {
    const { side } = this.requireTurn(userId, 'roll');
    this.doDouble(side);
  }

  private doDouble(side: Side): void {
    const match = this.state.match!;
    const { options } = this.state;
    if (!canDouble(match.game, side, options.rules, match.score, match.target))
      throw new RoomError('Şu anda katlayamazsın.');
    // Oyunun değeri değişiyor: eski değerle verilen pes teklifi düşer.
    match.resignOffer = null;
    match.game.phase = 'double';
    match.game.log.push({ s: side, c: 'double' });
    this.setDeadline(options.turnSeconds > 0 ? Math.max(20, options.turnSeconds) : 0);
    this.plan();
    this.emit({ k: 'double', side });
    this.botSays(side, 'offer', 0.7);
  }

  answerDouble(userId: string, take: boolean): void {
    const { match, side } = this.require(userId, 'double');
    if (match.game.turn === side) throw new RoomError('Cevap sırası rakibinde.');
    this.state.seats[side]!.timeouts = 0;
    this.doAnswer(take);
  }

  private doAnswer(take: boolean): void {
    const match = this.state.match!;
    const { game } = match;
    const responder = other(game.turn);
    game.log.push({ s: responder, c: take ? 'take' : 'drop' });
    match.resignOffer = null;
    if (!take) {
      this.auto = null;
      this.emit({ k: 'drop', side: responder });
      this.finishGame(game.turn, 'single', 'drop');
      if (match.winner === null) this.botSays(responder, 'drop', 0.7);
      return;
    }
    game.cube *= 2;
    game.cubeOwner = responder;
    game.phase = 'roll';
    this.setDeadline();
    this.plan();
    this.emit({ k: 'take', side: responder });
    this.botSays(responder, 'take', 0.7);
  }

  // -------------------------------------------------------------- pes / terk

  resign(userId: string, kind: WinKind): void {
    const { match, side } = this.require(userId, 'roll', 'move', 'double');
    const { game } = match;
    const rival = other(side);
    const board = decodeBoard(game.board);
    const worst = winKind(board, rival, this.state.options.rules);
    if (kindValue(kind) > kindValue(worst)) kind = worst;
    // Mars tehlikesi yoksa ya da zaten en ağırını veriyorsa rakibe sormaya gerek yok.
    if (kindValue(kind) >= kindValue(worst)) {
      this.finishGame(rival, kind, 'resign');
      return;
    }
    if (this.state.seats[rival]!.user.bot) {
      const odds = evaluate(board, rival);
      const more = kind === 'single' ? odds.winGammon : odds.winBackgammon;
      if (more > 0.3) {
        this.emit({ k: 'refuse', side: rival });
        this.botSays(rival, 'refuse', 1);
      } else {
        this.finishGame(rival, kind, 'resign');
      }
      return;
    }
    match.resignOffer = { by: side, kind };
    this.plan();
    this.emit({ k: 'resign', side, kind });
  }

  answerResign(userId: string, accept: boolean): void {
    const { match, side } = this.require(userId);
    const offer = match.resignOffer;
    if (!offer || offer.by === side) return;
    match.resignOffer = null;
    if (accept) {
      this.finishGame(side, offer.kind, 'resign');
      return;
    }
    this.plan();
    this.emit({ k: 'refuse', side });
  }

  /** Maçı yarıda bırakır. */
  forfeit(userId: string): void {
    const { side } = this.require(userId);
    this.cutShort(side, 'left');
  }

  /** Uzun süredir dönmeyen rakip maçı bırakmış sayılır. */
  claim(userId: string): void {
    const { side } = this.require(userId);
    const away = this.state.seats[other(side)]?.awaySince;
    if (away == null || this.host.now() - away < CLAIM_AFTER)
      throw new RoomError('Rakibin dönmesi için biraz daha beklemelisin.');
    this.cutShort(other(side), 'left');
  }

  /** İki oyuncu da dönmedi: süren oyun sayılmaz, maçı önde olan kazanır. */
  abandon(): void {
    const { score, game } = this.state.match!;
    if (score[0] === score[1]) return;
    const winner = score[0] > score[1] ? 0 : 1;
    if (game.phase !== 'over') this.closeGame(winner, 'single', 0, 'left');
    this.finishMatch(winner, 'left');
  }

  private cutShort(quitter: Side, reason: 'left' | 'timeout'): void {
    const match = this.state.match!;
    const { outcome, kind, points } = settle(match, quitter, this.state.options.rules);
    match.quitter = quitter;
    if (match.game.phase !== 'over') this.closeGame(other(quitter), kind, points, reason);
    this.finishMatch(outcome.winner ?? other(quitter), reason);
  }

  // -------------------------------------------------------------- bitiş

  /** Süren oyunu kapatır, sayısını yazar. Sayısız kapanan oyun hiç oynanmamış gibidir. */
  private closeGame(winner: Side, kind: WinKind, points: number, reason: EndReason): void {
    const match = this.state.match!;
    const { no, opening, turn, log } = match.game;
    const result = { winner, kind, points, reason };
    match.game.phase = 'over';
    match.game.result = result;
    if (points === 0) return;
    match.score[winner] += points;
    if (kind !== 'single') match.gammons[winner]++;
    match.games.push({ no, opening, starter: log[0]?.s ?? turn, log, result });
  }

  private finishGame(winner: Side, kind: WinKind, reason: EndReason): void {
    const match = this.state.match!;
    this.closeGame(winner, kind, kindValue(kind) * match.game.cube, reason);
    match.lastWinner = winner;
    match.turnEndsAt = null;
    match.resignOffer = null;
    this.auto = null;
    if (match.score[winner] >= match.target) {
      this.finishMatch(winner, reason);
      return;
    }
    match.nextGameAt = this.host.now() + PACE.nextGame;
    this.emit({ k: 'over', result: match.game.result! });
    this.emitMeta();
  }

  private finishMatch(winner: Side, reason: EndReason): void {
    const { state } = this;
    const match = state.match!;
    match.winner = winner;
    match.endReason = reason;
    match.turnEndsAt = null;
    match.nextGameAt = null;
    match.pausedAt = null;
    match.resignOffer = null;
    this.auto = null;
    state.status = 'finished';
    for (const seat of state.seats) if (seat) seat.ready = seat.user.bot !== undefined;
    // Bir oyunu bile oynanmamış maç sayılmaz.
    const counts = match.score[winner] > 0;
    if (counts) match.ratingChange = this.host.finished(this, match);
    this.h2h = null;
    this.emit({ k: 'over', result: match.game.result! });
    const { quitter } = match;
    const name = (side: Side) => state.seats[side]!.user.name;
    const score = `${match.score[winner]}-${match.score[other(winner)]}`;
    const why = reason === 'timeout' ? 'süreyi üç kez doldurdu' : 'masayı bıraktı';
    this.system(
      quitter === undefined
        ? `${name(winner)} maçı ${score} kazandı`
        : `${name(quitter)} ${why}, maç ${counts ? `${score} ${name(winner)} adına yazıldı` : 'sayılmadı'}`,
    );
    this.emitMeta();
    if (!counts) return;
    this.botSays(winner, 'win', 0.9);
    this.botSays(other(winner), 'lose', 0.9);
  }

  /** Oyun arasında "devam", maç bitince "rövanş". */
  ready(userId: string, seed: string): void {
    const side = this.sideOf(userId);
    if (side === null) return;
    const seat = this.state.seats[side]!;
    const { match, status } = this.state;
    if (status === 'playing' && match?.nextGameAt != null) {
      seat.ready = true;
      if (this.state.seats.every((s) => s?.ready)) this.startGame();
      this.emitMeta();
    } else if (status === 'finished') {
      seat.ready = true;
      seat.seed = seed;
      if (this.state.seats.every((s) => s?.ready)) this.startMatch();
      else this.emitMeta();
    }
  }

  // -------------------------------------------------------------- otomatik oynatma

  private schedule(delay: number, run: () => void, countdown = false): void {
    this.auto = { at: this.host.now() + Math.max(0, delay), run, countdown };
  }

  /** Mevcut duruma göre sıradaki otomatik adımı (bot, oto zar, oto toplama…) planlar. */
  private plan(): void {
    const { match, seats, options } = this.state;
    if (!match || match.winner !== null || match.pausedAt !== null) return;
    const { game } = match;
    if (game.phase === 'opening') {
      // Duraklamadan dönüldüyse açılış zarlarını yeniden bekletme.
      if (!this.auto) this.schedule(PACE.opening, () => this.finishOpening());
      return;
    }
    this.auto = null;
    if (game.phase === 'over') return;
    const seat = seats[game.turn]!;
    const bot = seat.user.bot;
    const board = decodeBoard(game.board);
    const collecting = seat.auto.bearOff && isBearingOff(board, game.turn);

    if (game.phase === 'double') {
      const answering = seats[other(game.turn)]!.user.bot;
      if (answering) this.schedule(1500, () => this.doAnswer(this.botTakes(answering)));
      return;
    }

    if (game.phase === 'roll') {
      const mayDouble = canDouble(game, game.turn, options.rules, match.score, match.target);
      // Rakip pes teklifine cevap vermeden oto zar oyunu sürdürmez.
      const rolls = (seat.auto.roll || collecting) && !match.resignOffer;
      if (bot) {
        if (mayDouble && doublingGain(match, this.judge(bot)) > 0)
          this.schedule(1100, () => this.doDouble(game.turn));
        else this.schedule(650 + this.host.random() * 550, () => this.doRoll());
      } else if (this.takeover) {
        this.schedule(300, () => this.doRoll());
      } else if (rolls || isShutOut(board, game.turn)) {
        const ask = mayDouble && doublingGain(match, this.judge('hard')) > -WORTH_ASKING;
        this.schedule(ask ? PACE.cubeChoice : PACE.autoRoll, () => this.doRoll(), ask);
      }
      return;
    }

    // Hamle aşaması: önce zar animasyonunun bitmesi beklenir.
    const settle = Math.max(0, this.rolledAt + PACE.dice - this.host.now());
    const legal = currentMoves(game, options.rules);
    const driven = bot !== undefined || this.takeover || collecting || this.script !== null;
    if (legal.length === 0) {
      if (game.moves.length === 0) this.schedule(settle + PACE.pass, () => this.doCommit());
      else if (driven && !this.manual) this.schedule(PACE.step + 120, () => this.doCommit());
      else if (seat.auto.done) this.schedule(PACE.done, () => this.doCommit(), true);
      return;
    }
    if (this.script?.length === 0) this.script = null;
    if (!this.script) this.script = this.makeScript(bot, collecting);
    if (!this.script) return;
    const first = game.moves.length === 0;
    const thinking = first && bot ? 350 + this.host.random() * 700 : 0;
    this.schedule(first ? settle + 150 + thinking : PACE.step, () => this.stepScript());
  }

  /** Robotun pul ve küp kararlarına ortak ayarlar. */
  private judge(level: BotLevel) {
    return { level, rules: this.state.options.rules, random: () => this.host.random() };
  }

  /** Cevap sırası olanın yerine: katlama kabul edilir mi? */
  private botTakes(level: BotLevel): boolean {
    return shouldTake(this.state.match!, this.judge(level));
  }

  private makeScript(bot: BotLevel | undefined, collecting: boolean): Move[] | null {
    const { game } = this.state.match!;
    const { rules } = this.state.options;
    const board = decodeBoard(game.board);
    const choose = (level: BotLevel) =>
      choosePlay(board, game.turn, game.left, { ...this.judge(level), trail: trailOf(game, rules) });
    if (bot) return choose(bot);
    if (this.takeover) return choose('medium');
    if (this.manual) return null;
    if (collecting) return choose('hard');
    if (this.state.seats[game.turn]!.auto.forced && game.moves.length === 0) {
      const plays = allPlays(board, game.turn, game.left, [], rules);
      if (plays.length === 1) return plays[0]!.moves;
    }
    return null;
  }

  private stepScript(): void {
    const { game } = this.state.match!;
    const planned = this.script?.shift();
    if (!planned) return;
    const move = playMove(game, planned.from, planned.die, this.state.options.rules);
    if (!move) {
      this.script = null;
      this.plan();
      return;
    }
    this.afterMove(game.turn, move);
  }

  private onTimeout(): void {
    const match = this.state.match!;
    const { game } = match;
    const side = game.phase === 'double' ? other(game.turn) : game.turn;
    const seat = this.state.seats[side]!;
    seat.timeouts++;
    match.turnEndsAt = null;
    this.emit({ k: 'timeout', side, count: seat.timeouts });
    if (seat.timeouts >= MAX_TIMEOUTS) {
      this.cutShort(side, 'timeout');
      return;
    }
    if (game.phase === 'double') {
      this.doAnswer(this.botTakes('hard'));
      return;
    }
    this.takeover = true;
    this.script = null;
    this.plan();
  }

  // -------------------------------------------------------------- zaman

  nextWake(): number | null {
    const { startsAt, match } = this.state;
    const running = match && match.pausedAt === null && match.winner === null;
    const times = [
      startsAt,
      this.auto?.at ?? null,
      running ? match.turnEndsAt : null,
      running ? match.nextGameAt : null,
    ].filter((t): t is number => t !== null);
    return times.length > 0 ? Math.min(...times) : null;
  }

  tick(now: number): void {
    const { state } = this;
    if (state.startsAt !== null && now >= state.startsAt) this.startMatch();
    if (this.auto && now >= this.auto.at) {
      const { run } = this.auto;
      this.auto = null;
      run();
    }
    const match = state.match;
    if (!match || match.winner !== null || match.pausedAt !== null) return;
    if (match.turnEndsAt !== null && now >= match.turnEndsAt) this.onTimeout();
    if (match.nextGameAt !== null && now >= match.nextGameAt) {
      this.startGame();
      this.emitMeta();
    }
  }

  /** Antrenman ipucu: yalnızca bota karşı oynarken verilir. */
  hint(userId: string): Move[] {
    const { match, side } = this.requireTurn(userId, 'move');
    if (!this.state.seats[other(side)]?.user.bot)
      throw new RoomError('İpucu yalnızca bota karşı oynarken kullanılabilir.');
    const { game } = match;
    const { rules } = this.state.options;
    return choosePlay(decodeBoard(game.board), side, game.left, {
      level: 'hard',
      rules,
      trail: trailOf(game, rules),
    });
  }

  /** Yalnızca testler için: tahtayı ve sırayı elle kurar. */
  arrange(patch: Partial<GameState>): void {
    Object.assign(this.state.match!.game, patch);
    this.script = null;
    this.plan();
    this.emit({ k: 'sync' });
  }
}
