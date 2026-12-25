import { isBotId } from '../../server/core/bots';
import { MemoryStore } from '../../server/store/memory-store';
import { applyMatch } from '../../server/store/standing';
import { type MatchRecord, newUser, type UserRecord } from '../../server/store/store';
import { other } from '../../shared/engine';

/** Kıraathanenin defteri: herkesin tarayıcısında bir kopyası durur. */
export interface Ledger {
  users: UserRecord[];
  /** [anahtar özeti, oyuncu] */
  tokens: [string, string][];
  matches: MatchRecord[];
  /** [ad, değer, yazıldığı an] */
  values: [string, string, number][];
}

const KEY = 'tavla.defter';
const KEEP_RANKED = 400;
const KEEP_CASUAL = 60;
const KEEP_REPLAYS = 40;

/** Aynı oyuncunun iki kaydından hangisi ileride: çok maç, eşitlikte geç görülen. */
const ahead = (a: UserRecord, b: UserRecord): number => a.matches - b.matches || a.lastSeen - b.lastSeen;

const sameExceptSeen = (a: UserRecord, b: UserRecord): boolean =>
  JSON.stringify({ ...a, lastSeen: 0 }) === JSON.stringify({ ...b, lastSeen: 0 });

/** Oyuncunun hiç maç yapmamış hâli; maç kaydından hesaplanamayan sayaçlar kalır. */
const unplayed = (user: UserRecord): UserRecord => {
  const { id, name, avatar, createdAt, lastSeen, gamesWon, gamesLost, rolls, pips, doubles, sixes } = user;
  const fresh = newUser(id, name, avatar, createdAt);
  return { ...fresh, lastSeen, gamesWon, gamesLost, rolls, pips, doubles, sixes };
};

/** İlk sürüm, maçı yarıda bırakanı önde olsa bile yenik yazıyordu. */
const misjudged = ({ winner, score, replay }: MatchRecord): boolean => {
  // O sürümde 0 puanla saklanan yarım oyun, kalkmayanın hakkıdır.
  const open = replay?.games.some((game) => game.result.points === 0) ? 1 : 0;
  return score[other(winner)] > score[winner] + open;
};

/** Bot maçları artık yazılmıyor; eskiden yazılanlar da deftere alınmaz. */
const againstBot = ({ players }: MatchRecord): boolean => players.some(({ id }) => isBotId(id));

const isLedger = (data: unknown): data is Ledger => {
  const { users, tokens, matches, values } = (data ?? {}) as Partial<Ledger>;
  return [users, tokens, matches, values].every(Array.isArray);
};

/**
 * Tarayıcıda saklanan ve başkalarınınkiyle birleşebilen depo. Kayıtlar yalnızca
 * büyüdüğü için kopyalar hangi sırayla birleşirse birleşsin aynı sonuca varır.
 */
export class LedgerStore extends MemoryStore {
  /** Deftere yeni bir şey yazıldı. */
  onChange: (() => void) | null = null;
  /** Oda değişti ya da silindi. */
  onRoom: ((code: string) => void) | null = null;
  private readonly stamps = new Map<string, number>();

  constructor(private readonly disk: Pick<Storage, 'getItem' | 'setItem'>) {
    super();
    try {
      this.merge(JSON.parse(disk.getItem(KEY) ?? 'null'), true);
    } catch {
      // Bozuk kopya: arkadaşlarınkinden yeniden dolar.
    }
  }

  // ------------------------------------------------------------- hub'ın yazdıkları

  override saveUser(user: UserRecord): void {
    const before = this.users.get(user.id);
    super.saveUser(user);
    // Yalnızca "son görülme" değiştiyse herkese duyurmaya değmez.
    if (!before || !sameExceptSeen(before, user)) this.changed();
  }

  override addToken(hash: string, userId: string): void {
    super.addToken(hash, userId);
    this.changed();
  }

  override addMatch(match: MatchRecord): void {
    super.addMatch(match);
    this.trim();
    this.changed();
  }

  override setValue(key: string, value: string): void {
    super.setValue(key, value);
    this.stamps.set(key, Date.now());
    this.changed();
  }

  override saveRoom(code: string, state: string): void {
    super.saveRoom(code, state);
    this.onRoom?.(code);
  }

  override deleteRoom(code: string): void {
    super.deleteRoom(code);
    this.onRoom?.(code);
  }

  // ------------------------------------------------------------- odalar

  room(code: string): string | undefined {
    return this.rooms.get(code);
  }

  get roomCodes(): string[] {
    return [...this.rooms.keys()];
  }

  replaceRooms(rooms: Map<string, string>): void {
    this.rooms = new Map(rooms);
  }

  // ------------------------------------------------------------- defter

  ledger(): Ledger {
    return {
      users: [...this.users.values()],
      tokens: [...this.tokens],
      matches: this.matches,
      values: [...this.values].map(([key, value]) => [key, value, this.stamps.get(key) ?? 0]),
    };
  }

  /** Bir oyuncunun kimliğini tanımayan ev sahibine göstereceği kayıt. */
  passport(tokenHash: string): Ledger | null {
    const user = this.users.get(this.tokens.get(tokenHash) ?? '');
    return user ? { users: [user], tokens: [[tokenHash, user.id]], matches: [], values: [] } : null;
  }

  /** Başka bir kopyayı ekler. `trusted`: eşitlikte karşı tarafın yazdığı geçerlidir. */
  merge(other: unknown, trusted: boolean): boolean {
    if (!isLedger(other)) return false;
    let news = false;
    for (const user of other.users) {
      const mine = this.users.get(user.id);
      const lead = mine ? ahead(user, mine) : 1;
      if (lead < 0 || (lead === 0 && (!trusted || sameExceptSeen(user, mine!)))) continue;
      this.users.set(user.id, user);
      news = true;
    }
    for (const [hash, userId] of other.tokens) {
      if (this.tokens.has(hash)) continue;
      this.tokens.set(hash, userId);
      news = true;
    }
    const known = new Set(this.matches.map((match) => match.id));
    const fresh = other.matches.filter((match) => !known.has(match.id) && !againstBot(match));
    if (fresh.length > 0) {
      this.matches = [...this.matches, ...fresh].sort((a, b) => a.endedAt - b.endedAt);
      this.trim();
      news = true;
    }
    for (const [key, value, at] of other.values) {
      if (at <= (this.stamps.get(key) ?? 0)) continue;
      this.values.set(key, value);
      this.stamps.set(key, at);
      news = true;
    }
    if (news) {
      this.recount();
      this.persist();
    }
    return news;
  }

  /**
   * Sıralamayı maçlardan baştan hesaplar: ayrı akşamların defterleri birleşince ya da
   * yanlış yazılmış bir sonuç düzelince puanlar da ona uyar.
   */
  private recount(): void {
    for (const match of this.matches) if (misjudged(match)) match.winner = other(match.winner);
    const users = new Map([...this.users].map(([id, user]) => [id, unplayed(user)]));
    const ranked = this.matches.filter((match) => match.ranked);
    const rated = ranked.flatMap((match) => {
      const [a, b] = match.players.map(({ id }) => users.get(id));
      if (!a || !b) return [];
      const ratingBefore: [number, number] = [a.rating, b.rating];
      return { match, rating: { ratingBefore, ratingChange: applyMatch([a, b], match) } };
    });
    // Eski maçları silinmiş ya da henüz gelmemiş biri varsa eldeki puanlar geçerlidir.
    if (rated.length < ranked.length) return;
    for (const [id, { matches }] of this.users) if (users.get(id)!.matches < matches) return;
    for (const { match, rating } of rated) Object.assign(match, rating);
    this.users = users;
  }

  /** Bizde olup `other` defterinde olmayanlar. */
  missingFrom(other: Ledger): Ledger | null {
    const users = new Map(other.users.map((user) => [user.id, user]));
    const tokens = new Map(other.tokens);
    const matches = new Set(other.matches.map((match) => match.id));
    const stamps = new Map(other.values.map(([key, , at]) => [key, at]));
    const mine = this.ledger();
    const extra: Ledger = {
      users: mine.users.filter((user) => {
        const theirs = users.get(user.id);
        return !theirs || ahead(user, theirs) > 0;
      }),
      tokens: mine.tokens.filter(([hash]) => !tokens.has(hash)),
      matches: mine.matches.filter((match) => !matches.has(match.id)),
      values: mine.values.filter(([key, , at]) => at > (stamps.get(key) ?? 0)),
    };
    return Object.values(extra).some((rows) => rows.length > 0) ? extra : null;
  }

  private changed(): void {
    this.persist();
    this.onChange?.();
  }

  /** Defter sonsuza dek büyümesin: eski maçların önce tekrarı, sonra kendisi silinir. */
  private trim(): void {
    const keep = (ranked: boolean, limit: number) =>
      this.matches.filter((match) => match.ranked === ranked).slice(-limit);
    const kept = new Set([...keep(true, KEEP_RANKED), ...keep(false, KEEP_CASUAL)]);
    this.matches = this.matches.filter((match) => kept.has(match));
    for (const match of this.matches.slice(0, -KEEP_REPLAYS)) match.replay = null;
  }

  private persist(): void {
    try {
      this.disk.setItem(KEY, JSON.stringify(this.ledger()));
    } catch {
      // Gizli sekme ya da dolu depolama: defter diğer tarayıcılarda duruyor.
    }
  }
}
