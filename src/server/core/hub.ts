import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { DEFAULT_OPTIONS, describeOptions } from '../../shared/options';
import type {
  ChatMessage,
  ErrorCode,
  LeaderRow,
  MatchRow,
  Me,
  OnlineUser,
  Period,
  Profile,
  PublicUser,
  Replay,
  ServerMessage,
} from '../../shared/protocol';
import { PROTOCOL_VERSION } from '../../shared/protocol';
import { ratingChange } from '../../shared/rating';
import { type MatchRecord, newUser, type Store, type UserRecord } from '../store/store';
import { BOTS } from './bots';
import { Bucket } from './limits';
import { type ParsedNotice, type ParsedRequest, parseMessage } from './messages';
import { type FinishedMatch, Room, RoomError, type RoomHost, type RoomState } from './room';

const MAX_MESSAGE = 4096;
const MAX_ROOMS = 500;
const LOBBY_CHAT_KEEP = 60;
const RECENT_KEEP = 12;
/** İstemci 20 sn'de bir ping atar; bu süre ses çıkmazsa bağlantı ölmüştür. */
const DEAD_AFTER = 55_000;
const LOBBY_FLUSH = 350;
const SWEEP_EVERY = 15_000;
const EMPTY_ROOM_TTL = 30 * 60_000;
const PAUSED_MATCH_TTL = 48 * 3_600_000;
const LINK_CODE_TTL = 10 * 60_000;
const DAY = 86_400_000;

/** Karıştırılabilen karakterler (0/O, 1/I/L) yok. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export interface HubEnv {
  now(): number;
  random(): number;
  randomBytes(length: number): Uint8Array;
  /** Platform, bu anda `tick()` çağırmalı (null: bekleyen iş yok). */
  wakeAt(at: number | null): void;
  log?(message: string, error?: unknown): void;
}

export interface Conn {
  readonly id: number;
  readonly send: (data: string) => void;
  readonly close: (code: number, reason: string) => void;
  user: UserRecord | null;
  tokenHash: string | null;
  room: Room | null;
  lobby: boolean;
  greeted: boolean;
  lastSeen: number;
  requests: Bucket;
  chat: Bucket;
  fx: Bucket;
  guesses: Bucket;
}

class RequestError extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode = 'invalid',
  ) {
    super(message);
  }
}

const hashToken = (token: string): string => bytesToHex(sha256(utf8ToBytes(token)));

const toPublic = (u: UserRecord): PublicUser => ({
  id: u.id,
  name: u.name,
  avatar: u.avatar,
  rating: Math.round(u.rating),
  matches: u.matches,
});

const toMe = (u: UserRecord): Me => ({ ...toPublic(u), createdAt: u.createdAt });

/**
 * Bütün oyunun merkezi: bağlantılar, lobi, odalar, kullanıcılar ve puanlama.
 *
 * Platformdan habersizdir. Node, Cloudflare Durable Object ve tarayıcıdan yürüyen
 * sürüm yalnızca `open/message/closed/tick` çağırır.
 */
export class Hub implements RoomHost {
  private conns = new Set<Conn>();
  private rooms = new Map<string, Room>();
  private members = new Map<Room, Set<Conn>>();
  private nextConnId = 1;
  private nextSweep = 0;

  private lobbyChat: ChatMessage[] = [];
  private lobbyChatId = 0;
  private recent: MatchRow[];
  private dirtyRooms = new Set<Room>();
  private goneRooms = new Set<string>();
  private listed = new Set<string>();
  private onlineDirty = false;
  private flushAt: number | null = null;

  private linkCodes = new Map<string, { userId: string; expires: number }>();
  /** Sunucu genelinde yeni hesap açma hızı (kötüye kullanıma karşı). */
  private signups: Bucket;

  constructor(
    private readonly store: Store,
    private readonly env: HubEnv,
  ) {
    for (const text of store.loadRooms()) {
      try {
        const room = Room.restore(this, JSON.parse(text) as RoomState);
        this.rooms.set(room.code, room);
      } catch (error) {
        env.log?.('Oda geri yüklenemedi', error);
      }
    }
    const chat = store.getValue('lobby-chat');
    if (chat) {
      this.lobbyChat = JSON.parse(chat) as ChatMessage[];
      this.lobbyChatId = this.lobbyChat.at(-1)?.id ?? 0;
    }
    this.recent = JSON.parse(store.getValue('recent') ?? '[]') as MatchRow[];
    this.nextSweep = env.now() + SWEEP_EVERY;
    this.signups = new Bucket(40, 0.5, env.now());
  }

  // -------------------------------------------------------------- RoomHost

  now(): number {
    return this.env.now();
  }

  random(): number {
    return this.env.random();
  }

  randomHex(bytes: number): string {
    return bytesToHex(this.env.randomBytes(bytes));
  }

  broadcast(room: Room, message: ServerMessage): void {
    const members = this.members.get(room);
    if (!members || members.size === 0) return;
    const data = JSON.stringify(message);
    for (const conn of members) conn.send(data);
  }

  touched(room: Room, persist: boolean): void {
    if (persist && this.rooms.has(room.code))
      this.store.saveRoom(room.code, JSON.stringify(room.state), this.now());
    this.dirtyRooms.add(room);
    this.requestFlush();
  }

  headToHead(a: string, b: string): [number, number] {
    return this.store.headToHead(a, b);
  }

  finished(room: Room, match: FinishedMatch): [number, number] | null {
    const now = this.now();
    const seats = room.state.seats.map((s) => s!) as [
      NonNullable<RoomState['seats'][0]>,
      NonNullable<RoomState['seats'][0]>,
    ];
    const records = seats.map((s) => (s.user.bot ? null : this.store.getUser(s.user.id)));
    const winner = match.winner!;
    const human = records.every((r) => r !== null);
    const ranked = room.state.options.ranked && human;
    let change: [number, number] | null = null;
    let saved: MatchRecord;

    this.store.transaction(() => {
      if (ranked) {
        const pair = records as [UserRecord, UserRecord];
        change = [0, 1].map((side) =>
          ratingChange(pair[side]!, pair[1 - side]!, match.target, winner === side),
        ) as [number, number];
        for (const side of [0, 1] as const) this.applyResult(pair[side], match, side, change[side]);
      }
      saved = {
        id: match.id,
        code: room.code,
        startedAt: match.startedAt,
        endedAt: now,
        target: match.target,
        ranked,
        reason: match.endReason!,
        winner,
        score: match.score,
        players: seats.map(({ user }) => ({ id: user.id, name: user.name, avatar: user.avatar })) as [
          MatchRecord['players'][0],
          MatchRecord['players'][0],
        ],
        ratingBefore: seats.map((s, i) =>
          change && records[i] ? records[i].rating - change[i]! : s.user.rating,
        ) as [number, number],
        ratingChange: change,
        gammons: match.gammons,
        replay: { options: room.state.options, games: match.games, fair: match.fair },
      };
      this.store.addMatch(saved);
    });

    if (human && room.isPublic) {
      const row = this.toRow(saved!, true);
      this.recent = [row, ...this.recent].slice(0, RECENT_KEEP);
      this.store.setValue('recent', JSON.stringify(this.recent));
      this.toLobby({ t: 'lobby+', recent: row });
    }

    if (ranked) {
      records.forEach((record, side) => {
        if (!record) return;
        seats[side]!.user = toPublic(record);
        for (const conn of this.connsOf(record.id)) {
          conn.user = record;
          this.sendMe(conn);
        }
      });
      this.onlineDirty = true;
    }
    return change;
  }

  private applyResult(user: UserRecord, match: FinishedMatch, side: 0 | 1, change: number): void {
    const won = match.winner === side;
    const rival = side === 0 ? 1 : 0;
    user.rating += change;
    user.bestRating = Math.max(user.bestRating, user.rating);
    user.experience += match.target;
    user.matches++;
    if (won) user.wins++;
    else user.losses++;
    // Pozitif seri galibiyet, negatif seri mağlubiyet serisidir.
    user.streak = won ? Math.max(1, user.streak + 1) : Math.min(-1, user.streak - 1);
    user.bestStreak = Math.max(user.bestStreak, user.streak);
    user.gamesWon += match.games.filter((g) => g.result.winner === side).length;
    user.gamesLost += match.games.filter((g) => g.result.winner === rival).length;
    user.gammonsWon += match.gammons[side];
    user.gammonsLost += match.gammons[rival];
    user.rolls += match.stats[side].rolls;
    user.pips += match.stats[side].pips;
    user.doubles += match.stats[side].doubles;
    user.sixes += match.stats[side].sixes;
    this.store.saveUser(user);
  }

  // -------------------------------------------------------------- bağlantılar

  open(send: (data: string) => void, close: (code: number, reason: string) => void): Conn {
    const now = this.now();
    const conn: Conn = {
      id: this.nextConnId++,
      send,
      close,
      user: null,
      tokenHash: null,
      room: null,
      lobby: false,
      greeted: false,
      lastSeen: now,
      requests: new Bucket(60, 20, now),
      chat: new Bucket(6, 0.6, now),
      fx: new Bucket(5, 0.6, now),
      guesses: new Bucket(6, 0.05, now),
    };
    this.conns.add(conn);
    this.reschedule();
    return conn;
  }

  closed(conn: Conn): void {
    if (!this.conns.delete(conn)) return;
    this.leaveRoom(conn);
    if (conn.user) {
      const user = this.store.getUser(conn.user.id);
      if (user) this.store.saveUser({ ...user, lastSeen: this.now() });
    }
    this.onlineDirty = true;
    this.requestFlush();
    this.reschedule();
  }

  message(conn: Conn, raw: string): void {
    const now = this.now();
    conn.lastSeen = now;
    if (raw.length > MAX_MESSAGE) {
      conn.close(1009, 'Mesaj çok büyük');
      return;
    }
    if (!conn.requests.take(now)) return;
    const parsed = parseMessage(raw);
    if (parsed.kind === 'invalid') {
      if (parsed.id !== null) this.reply(conn, parsed.id, new RequestError(parsed.error));
      return;
    }
    try {
      if (parsed.kind === 'notice') this.onNotice(conn, parsed.body);
      else this.send(conn, { t: 'r', id: parsed.id, ok: true, d: this.onRequest(conn, parsed.body) });
    } catch (error) {
      const known = error instanceof RequestError || error instanceof RoomError;
      if (!known) this.env.log?.(`İstek işlenemedi: ${parsed.body.t}`, error);
      const shown = known ? (error as Error) : new RequestError('Beklenmeyen bir hata oldu.');
      if (parsed.kind === 'request') this.reply(conn, parsed.id, shown);
      else this.send(conn, { t: 'toast', level: 'error', text: shown.message });
    }
    this.reschedule();
  }

  private send(conn: Conn, message: ServerMessage): void {
    conn.send(JSON.stringify(message));
  }

  private reply(conn: Conn, id: number, error: Error): void {
    const code = error instanceof RequestError ? error.code : undefined;
    this.send(conn, { t: 'r', id, ok: false, e: error.message, ...(code && { c: code }) });
  }

  private *connsOf(userId: string): Iterable<Conn> {
    for (const conn of this.conns) if (conn.user?.id === userId) yield conn;
  }

  private seatedRoom(userId: string): Room | null {
    for (const room of this.rooms.values()) if (room.sideOf(userId) !== null) return room;
    return null;
  }

  private activeRoom(userId: string | undefined): string | null {
    if (!userId) return null;
    const room = this.seatedRoom(userId);
    return room && room.state.status !== 'finished' ? room.code : null;
  }

  private sendMe(conn: Conn): void {
    this.send(conn, {
      t: 'me',
      me: conn.user && toMe(conn.user),
      activeRoom: this.activeRoom(conn.user?.id),
    });
  }

  private requireUser(conn: Conn): UserRecord {
    if (!conn.user) throw new RequestError('Önce bir takma ad seçmelisin.', 'auth');
    return conn.user;
  }

  // -------------------------------------------------------------- bildirimler (cevapsız mesajlar)

  private onNotice(conn: Conn, body: ParsedNotice): void {
    const now = this.now();
    switch (body.t) {
      case 'hello':
        this.hello(conn, body.token);
        return;
      case 'ping':
        this.send(conn, { t: 'pong', at: body.at, now });
        return;
      case 'lobby.watch':
        conn.lobby = body.on;
        if (body.on) this.sendLobby(conn);
        return;
      case 'lobby.chat': {
        const user = this.requireUser(conn);
        if (!conn.chat.take(now)) throw new RequestError('Biraz yavaş, mesajlar sırada.');
        const msg: ChatMessage = {
          id: ++this.lobbyChatId,
          at: now,
          kind: 'text',
          user: { id: user.id, name: user.name, avatar: user.avatar },
          text: body.text,
        };
        this.lobbyChat.push(msg);
        if (this.lobbyChat.length > LOBBY_CHAT_KEEP) this.lobbyChat.shift();
        this.store.setValue('lobby-chat', JSON.stringify(this.lobbyChat));
        this.toLobby({ t: 'lobby+', chat: msg });
        return;
      }
      case 'room.exit':
        this.leaveRoom(conn);
        return;
    }

    const room = conn.room;
    if (!room) return;
    const user = this.requireUser(conn);
    switch (body.t) {
      case 'room.stand':
        room.stand(user.id);
        this.sendMe(conn);
        return;
      case 'room.bot':
        room.addBot(user.id, body.level);
        return;
      case 'auto':
        room.setAuto(user.id, body.auto);
        return;
      case 'roll':
        room.roll(user.id);
        return;
      case 'move':
        // Reddedilen hamlede istemcinin tahmini yanlıştır; tam durumla düzeltilir.
        if (!room.move(user.id, body.from, body.die, body.cid)) this.send(conn, room.snapshot());
        return;
      case 'undo':
        if (!room.undo(user.id, body.cid)) this.send(conn, room.snapshot());
        return;
      case 'commit':
        room.commit(user.id);
        return;
      case 'double':
        room.double(user.id);
        return;
      case 'answer':
        room.answerDouble(user.id, body.take);
        return;
      case 'resign':
        room.resign(user.id, body.kind);
        return;
      case 'resign.answer':
        room.answerResign(user.id, body.accept);
        return;
      case 'forfeit':
        room.forfeit(user.id);
        this.sendMe(conn);
        return;
      case 'claim':
        room.claim(user.id);
        return;
      case 'ready':
        room.ready(user.id, body.seed);
        return;
      case 'chat':
        if (!conn.chat.take(now)) throw new RequestError('Biraz yavaş, mesajlar sırada.');
        room.chat(toPublic(user), body.text);
        return;
      case 'react':
      case 'prank': {
        if (!conn.fx.take(now)) throw new RequestError('Elin çok hızlı, biraz soluklan.');
        const from = { user: { id: user.id, name: user.name }, side: room.sideOf(user.id) };
        if (body.t === 'react') this.broadcast(room, { t: 'fx', kind: 'react', id: body.id, ...from });
        else if (room.state.seats[body.target])
          this.broadcast(room, { t: 'fx', kind: 'prank', id: body.id, target: body.target, ...from });
        return;
      }
    }
  }

  // -------------------------------------------------------------- istekler (cevaplı mesajlar)

  private onRequest(conn: Conn, body: ParsedRequest): unknown {
    switch (body.t) {
      case 'register':
        return this.register(conn, body.name, body.avatar);
      case 'profile.update':
        return this.updateProfile(this.requireUser(conn), body.name, body.avatar);
      case 'device.code':
        return this.createLinkCode(this.requireUser(conn));
      case 'device.link':
        return this.linkDevice(conn, body.code);
      case 'logout':
        if (conn.tokenHash) this.store.deleteToken(conn.tokenHash);
        this.identify(conn, null, null);
        return null;
      case 'room.create': {
        const user = this.requireUser(conn);
        const room = this.createRoom(user, body.options, body.seed);
        this.joinRoom(conn, room);
        if (body.bot) room.addBot(user.id, body.bot);
        return { code: room.code };
      }
      case 'room.quick':
        return this.quickMatch(conn, body.seed);
      case 'room.enter': {
        const room = this.rooms.get(body.code);
        if (!room) throw new RequestError('Böyle bir oda yok ya da kapanmış.', 'not-found');
        this.joinRoom(conn, room);
        return { code: room.code };
      }
      case 'room.sit': {
        const user = this.requireUser(conn);
        if (!conn.room) throw new RequestError('Önce odaya girmelisin.');
        if (conn.room.sideOf(user.id) === null) this.freeSeat(user.id);
        const side = conn.room.sit(toPublic(user), body.seed);
        this.sendMe(conn);
        return { side };
      }
      case 'room.invite':
        return this.invite(conn, body.to);
      case 'leaderboard':
        return this.leaderboard(body.period);
      case 'profile':
        return this.profile(body.user);
      case 'replay':
        return this.replay(body.match);
      case 'hint': {
        const user = this.requireUser(conn);
        if (!conn.room) throw new RequestError('Önce odaya girmelisin.');
        return conn.room.hint(user.id);
      }
    }
  }

  // -------------------------------------------------------------- kimlik

  private hello(conn: Conn, token: string | undefined): void {
    conn.greeted = true;
    if (token) {
      const hash = hashToken(token);
      const userId = this.store.userIdByToken(hash);
      const user = userId ? this.store.getUser(userId) : null;
      if (user) {
        conn.user = user;
        conn.tokenHash = hash;
      }
    }
    this.onlineDirty = true;
    this.requestFlush();
    this.send(conn, {
      t: 'welcome',
      v: PROTOCOL_VERSION,
      now: this.now(),
      me: conn.user && toMe(conn.user),
      activeRoom: this.activeRoom(conn.user?.id),
    });
  }

  /** Bağlantının kimliğini değiştirir ve bulunduğu odayı bilgilendirir. */
  private identify(conn: Conn, user: UserRecord | null, tokenHash: string | null): void {
    conn.user = user;
    conn.tokenHash = tokenHash;
    this.onlineDirty = true;
    this.requestFlush();
    if (conn.room) this.refreshPresence(conn.room);
    this.sendMe(conn);
  }

  private issueToken(userId: string): { token: string; hash: string } {
    const token = this.randomHex(32);
    const hash = hashToken(token);
    this.store.addToken(hash, userId, this.now());
    return { token, hash };
  }

  private assertNameFree(name: string, exceptId?: string): void {
    const taken = this.store.getUserByName(name);
    const bot = Object.values(BOTS).some((b) => b.name.toLowerCase() === name.toLowerCase());
    if (bot || (taken && taken.id !== exceptId))
      throw new RequestError(`"${name}" alınmış, başka bir takma ad dene.`);
  }

  private register(conn: Conn, name: string, avatar: string) {
    if (conn.user) return { token: null };
    this.assertNameFree(name);
    if (!this.signups.take(this.now()))
      throw new RequestError('Şu anda çok fazla yeni oyuncu var, birazdan tekrar dene.', 'limit');
    const user = newUser(this.randomHex(8), name, avatar, this.now());
    const { token, hash } = this.store.transaction(() => {
      this.store.saveUser(user);
      return this.issueToken(user.id);
    });
    this.identify(conn, user, hash);
    return { token };
  }

  private updateProfile(current: UserRecord, name: string, avatar: string): null {
    this.assertNameFree(name, current.id);
    const user = { ...(this.store.getUser(current.id) ?? current), name, avatar };
    this.store.saveUser(user);
    for (const conn of this.connsOf(user.id)) {
      conn.user = user;
      this.sendMe(conn);
    }
    for (const room of this.rooms.values())
      if (room.sideOf(user.id) !== null || this.isPresent(room, user.id)) {
        room.updateUser(toPublic(user));
        this.refreshPresence(room);
      }
    this.onlineDirty = true;
    this.requestFlush();
    return null;
  }

  private createLinkCode(user: UserRecord): { code: string; expiresAt: number } {
    for (const [code, entry] of this.linkCodes) if (entry.userId === user.id) this.linkCodes.delete(code);
    const bytes = this.env.randomBytes(8);
    const code = [...bytes].map((b) => String(b % 10)).join('');
    const expires = this.now() + LINK_CODE_TTL;
    this.linkCodes.set(code, { userId: user.id, expires });
    return { code, expiresAt: expires };
  }

  private linkDevice(conn: Conn, input: string): { token: string } {
    if (!conn.guesses.take(this.now()))
      throw new RequestError('Çok fazla deneme yaptın, birkaç dakika sonra tekrar dene.', 'limit');
    const code = input.replace(/\D/g, '');
    const entry = this.linkCodes.get(code);
    const user = entry && entry.expires > this.now() ? this.store.getUser(entry.userId) : null;
    if (!user) throw new RequestError('Kod yanlış ya da süresi dolmuş.', 'not-found');
    this.linkCodes.delete(code);
    const { token, hash } = this.issueToken(user.id);
    this.identify(conn, user, hash);
    return { token };
  }

  // -------------------------------------------------------------- odalar

  private newCode(): string {
    for (;;) {
      const bytes = this.env.randomBytes(6);
      const code = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }

  /** Bir oyuncu aynı anda tek masada oturur: boş bekleyen/bitmiş masadan kaldırır. */
  private freeSeat(userId: string): void {
    const seated = this.seatedRoom(userId);
    if (!seated) return;
    if (seated.playing)
      throw new RequestError('Devam eden bir maçın var. Önce onu bitir ya da terk et.', 'busy');
    seated.stand(userId);
    this.dropIfAbandoned(seated);
  }

  private createRoom(user: UserRecord, options: RoomState['options'], seed: string): Room {
    if (this.rooms.size >= MAX_ROOMS)
      throw new RequestError('Kıraathane dolu, birazdan tekrar dene.', 'limit');
    this.freeSeat(user.id);
    const room = Room.create(this, this.newCode(), toPublic(user), options, seed);
    this.rooms.set(room.code, room);
    this.touched(room, true);
    return room;
  }

  private quickMatch(conn: Conn, seed: string): { code: string } {
    const user = this.requireUser(conn);
    const seated = this.seatedRoom(user.id);
    if (seated?.playing) {
      this.joinRoom(conn, seated);
      return { code: seated.code };
    }
    const open = [...this.rooms.values()]
      .filter((r) => r.isListed && r.hasFreeSeat && r.sideOf(user.id) === null)
      .filter((r) => r.state.status === 'waiting' && r.state.seats.some((s) => s && !s.user.bot))
      .sort((a, b) => {
        const gap = (r: Room) => Math.abs((r.state.seats.find((s) => s)?.user.rating ?? 1500) - user.rating);
        return gap(a) - gap(b) || a.state.createdAt - b.state.createdAt;
      });
    const room = open[0];
    if (room) {
      this.freeSeat(user.id);
      this.joinRoom(conn, room);
      room.sit(toPublic(user), seed);
      this.sendMe(conn);
      return { code: room.code };
    }
    if (seated && seated.state.status === 'waiting') {
      this.joinRoom(conn, seated);
      return { code: seated.code };
    }
    const created = this.createRoom(user, DEFAULT_OPTIONS, seed);
    this.joinRoom(conn, created);
    return { code: created.code };
  }

  private joinRoom(conn: Conn, room: Room): void {
    if (conn.room !== room) {
      this.leaveRoom(conn);
      conn.room = room;
      const members = this.members.get(room) ?? new Set<Conn>();
      members.add(conn);
      this.members.set(room, members);
      this.refreshPresence(room);
    }
    this.send(conn, room.snapshot());
    this.sendMe(conn);
  }

  private leaveRoom(conn: Conn): void {
    const room = conn.room;
    if (!room) return;
    conn.room = null;
    this.members.get(room)?.delete(conn);
    if (this.members.get(room)?.size === 0) this.members.delete(room);
    // Maç bittikten sonra çıkan oyuncu masadan da kalkar; yer izleyicilere açılır.
    const gone = conn.user && !this.isPresent(room, conn.user.id);
    if (gone && room.state.status === 'finished') room.stand(conn.user!.id);
    this.refreshPresence(room);
    this.dropIfAbandoned(room);
  }

  private isPresent(room: Room, userId: string): boolean {
    for (const conn of this.members.get(room) ?? []) if (conn.user?.id === userId) return true;
    return false;
  }

  private refreshPresence(room: Room): void {
    const users = new Map<string, PublicUser>();
    let guests = 0;
    for (const conn of this.members.get(room) ?? []) {
      if (conn.user) users.set(conn.user.id, toPublic(conn.user));
      else guests++;
    }
    room.setPresence(users, guests);
    this.onlineDirty = true;
    this.requestFlush();
  }

  private dropIfAbandoned(room: Room): void {
    const nobodySeated = room.state.seats.every((s) => s === null || s.user.bot);
    if (room.isEmpty && nobodySeated) this.dropRoom(room);
  }

  private dropRoom(room: Room, text?: string): void {
    if (!this.rooms.delete(room.code)) return;
    if (text) this.broadcast(room, { t: 'closed', code: room.code, text });
    for (const conn of this.members.get(room) ?? []) conn.room = null;
    this.members.delete(room);
    this.dirtyRooms.delete(room);
    if (this.listed.delete(room.code)) this.goneRooms.add(room.code);
    this.store.deleteRoom(room.code);
    this.onlineDirty = true;
    this.requestFlush();
  }

  private invite(conn: Conn, to: string): null {
    const user = this.requireUser(conn);
    const room = conn.room;
    if (!room || room.sideOf(user.id) === null) throw new RequestError('Davet için önce masaya otur.');
    if (!room.hasFreeSeat) throw new RequestError('Masada boş yer yok.');
    if (to === user.id) throw new RequestError('Kendini davet edemezsin.');
    if (!conn.fx.take(this.now())) throw new RequestError('Çok sık davet yolladın, biraz bekle.');
    const targets = [...this.connsOf(to)];
    if (targets.length === 0) throw new RequestError('Oyuncu artık çevrimiçi değil.', 'not-found');
    const { id, name, avatar } = user;
    for (const target of targets)
      this.send(target, {
        t: 'invite',
        invite: { from: { id, name, avatar }, code: room.code, options: room.state.options },
      });
    return null;
  }

  /** Paylaşılan linkin WhatsApp vb. önizlemesi için. */
  preview(input: string): { title: string; description: string } | null {
    const room = this.rooms.get(input.toUpperCase());
    if (!room) return null;
    const names = room.state.seats.map((s) => s?.user.name ?? null);
    const description = describeOptions(room.state.options);
    const alone = names.find((n) => n !== null);
    if (names[0] && names[1])
      return {
        title: `${names[0]} – ${names[1]} canlı tavla maçı`,
        description: `${description} · İzlemek için dokun`,
      };
    if (!alone) return { title: 'Tavla masası seni bekliyor', description };
    return { title: `${alone} seni tavlaya çağırıyor`, description: `${description} · Katılmak için dokun` };
  }

  // -------------------------------------------------------------- lobi

  private online(): { users: OnlineUser[]; guests: number } {
    const users = new Map<string, OnlineUser>();
    let guests = 0;
    for (const conn of this.conns) {
      if (!conn.greeted) continue;
      if (!conn.user) {
        guests++;
        continue;
      }
      const { room } = conn;
      const seated = room !== null && room.sideOf(conn.user.id) !== null;
      const presence = !room
        ? 'lobby'
        : !seated
          ? 'watching'
          : room.state.status === 'waiting'
            ? 'waiting'
            : 'playing';
      const known = users.get(conn.user.id);
      if (known && known.presence !== 'lobby') continue;
      users.set(conn.user.id, {
        ...toPublic(conn.user),
        presence,
        ...(room?.isPublic && { room: room.code }),
      });
    }
    const list = [...users.values()].sort((a, b) => b.rating - a.rating);
    return { users: list, guests };
  }

  private sendLobby(conn: Conn): void {
    const { users, guests } = this.online();
    this.send(conn, {
      t: 'lobby',
      rooms: [...this.rooms.values()].filter((r) => r.isListed).map((r) => r.summary()),
      online: users,
      guests,
      chat: this.lobbyChat,
      recent: this.recent,
    });
  }

  private toLobby(message: ServerMessage): void {
    let data: string | null = null;
    for (const conn of this.conns) {
      if (!conn.lobby) continue;
      data ??= JSON.stringify(message);
      conn.send(data);
    }
  }

  private requestFlush(): void {
    this.flushAt ??= this.now() + LOBBY_FLUSH;
  }

  private flushLobby(): void {
    this.flushAt = null;
    const rooms = [];
    for (const room of this.dirtyRooms) {
      if (room.isListed) {
        rooms.push(room.summary());
        this.listed.add(room.code);
        this.goneRooms.delete(room.code);
      } else if (this.listed.delete(room.code)) this.goneRooms.add(room.code);
    }
    const message: Extract<ServerMessage, { t: 'lobby+' }> = { t: 'lobby+' };
    if (rooms.length > 0) message.rooms = rooms;
    if (this.goneRooms.size > 0) message.gone = [...this.goneRooms];
    if (this.onlineDirty) {
      const { users, guests } = this.online();
      message.online = users;
      message.guests = guests;
    }
    this.dirtyRooms.clear();
    this.goneRooms.clear();
    this.onlineDirty = false;
    if (message.rooms || message.gone || message.online) this.toLobby(message);
  }

  // -------------------------------------------------------------- tablolar

  private leaderboard(period: Period): LeaderRow[] {
    if (period === 'all')
      return this.store.leaders(100).map((u) => ({
        ...toPublic(u),
        wins: u.wins,
        losses: u.losses,
        gammons: u.gammonsWon,
        change: 0,
        streak: u.streak,
      }));
    const since = this.now() - (period === 'week' ? 7 : 30) * DAY;
    return this.store.periodLeaders(since, 100).flatMap((row) => {
      const user = this.store.getUser(row.userId);
      if (!user) return [];
      const { wins, losses, gammons } = row;
      const change = Math.round(row.change * 10) / 10;
      return [{ ...toPublic(user), wins, losses, gammons, change, streak: user.streak }];
    });
  }

  private publicById(id: string, fallback?: { name: string; avatar: string }): PublicUser {
    const bot = Object.values(BOTS).find((b) => b.id === id);
    if (bot) return bot;
    const user = this.store.getUser(id);
    if (user) return toPublic(user);
    return {
      id,
      name: fallback?.name ?? 'Eski oyuncu',
      avatar: fallback?.avatar ?? 'ghost',
      rating: 1500,
      matches: 0,
    };
  }

  private toRow(match: MatchRecord, hasReplay: boolean): MatchRow {
    return {
      id: match.id,
      endedAt: match.endedAt,
      target: match.target,
      ranked: match.ranked,
      reason: match.reason,
      players: match.players.map((p) => this.publicById(p.id, p)) as [PublicUser, PublicUser],
      winner: match.winner,
      score: match.score,
      ratingChange: match.ratingChange,
      hasReplay,
    };
  }

  private profile(id: string): Profile {
    const user = this.store.getUser(id);
    if (!user) throw new RequestError('Oyuncu bulunamadı.', 'not-found');
    return {
      user: { ...toPublic(user), createdAt: user.createdAt, lastSeen: user.lastSeen },
      position: this.store.position(id),
      wins: user.wins,
      losses: user.losses,
      gamesWon: user.gamesWon,
      gamesLost: user.gamesLost,
      gammonsWon: user.gammonsWon,
      gammonsLost: user.gammonsLost,
      streak: user.streak,
      bestStreak: user.bestStreak,
      bestRating: Math.round(user.bestRating),
      dice: { rolls: user.rolls, pips: user.pips, doubles: user.doubles, sixes: user.sixes },
      history: this.store.ratingHistory(id, 60),
      rivals: this.store
        .rivals(id, 8)
        .map((r) => ({ user: this.publicById(r.userId), wins: r.wins, losses: r.losses })),
      matches: this.store.matchesOf(id, 20).map((m) => this.toRow(m, true)),
    };
  }

  private replay(id: string): Replay {
    const match = this.store.getMatch(id);
    if (!match?.replay) throw new RequestError('Bu maçın kaydı bulunamadı.', 'not-found');
    return { match: this.toRow(match, true), ...match.replay };
  }

  // -------------------------------------------------------------- zaman

  private reschedule(): void {
    // Kimse bağlı değilken yapılacak iş yoktur: barındırıcı süreci uyutabilir.
    if (this.conns.size === 0) {
      this.env.wakeAt(null);
      return;
    }
    const times: number[] = [this.nextSweep];
    if (this.flushAt !== null) times.push(this.flushAt);
    for (const room of this.rooms.values()) {
      const at = room.nextWake();
      if (at !== null) times.push(at);
    }
    this.env.wakeAt(Math.min(...times));
  }

  tick(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      const at = room.nextWake();
      if (at === null || at > now) continue;
      try {
        room.tick(now);
      } catch (error) {
        this.env.log?.(`Oda ilerletilemedi: ${room.code}`, error);
      }
    }
    if (now >= this.nextSweep) this.sweep(now);
    if (this.flushAt !== null && now >= this.flushAt) this.flushLobby();
    this.reschedule();
  }

  private sweep(now: number): void {
    this.nextSweep = now + SWEEP_EVERY;
    for (const conn of [...this.conns]) {
      if (now - conn.lastSeen > DEAD_AFTER) {
        conn.close(4000, 'Bağlantı zaman aşımı');
        this.closed(conn);
      }
    }
    for (const room of [...this.rooms.values()]) {
      if (!room.isEmpty) continue;
      const idle = now - room.state.lastActive;
      if (idle > (room.playing ? PAUSED_MATCH_TTL : EMPTY_ROOM_TTL)) this.dropRoom(room, 'Oda kapandı.');
    }
    for (const [code, entry] of this.linkCodes) if (entry.expires <= now) this.linkCodes.delete(code);
  }

  stats(): { connections: number; rooms: number; playing: number } {
    let playing = 0;
    for (const room of this.rooms.values()) if (room.playing) playing++;
    return { connections: this.conns.size, rooms: this.rooms.size, playing };
  }

  /** Başka bir tarayıcının yürüttüğü masayı devralır; aynı kodlu masa varsa o geçerlidir. */
  adopt(state: string): void {
    const room = Room.restore(this, JSON.parse(state) as RoomState);
    if (this.rooms.has(room.code)) return;
    this.rooms.set(room.code, room);
    this.touched(room, true);
    this.reschedule();
  }

  /** Testler için. */
  roomByCode(code: string): Room | null {
    return this.rooms.get(code) ?? null;
  }
}
