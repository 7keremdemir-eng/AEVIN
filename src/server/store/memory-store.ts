import { type MatchRecord, nameKey, type PeriodRow, type Store, type UserRecord } from './store';

/** Bellek deposu: tarayıcıdan yürüyen sürüm ve testler için. */
export class MemoryStore implements Store {
  protected users = new Map<string, UserRecord>();
  protected tokens = new Map<string, string>();
  protected matches: MatchRecord[] = [];
  protected rooms = new Map<string, string>();
  protected values = new Map<string, string>();

  getUser(id: string) {
    const user = this.users.get(id);
    return user ? { ...user } : null;
  }

  getUserByName(name: string) {
    const key = nameKey(name);
    for (const user of this.users.values()) if (nameKey(user.name) === key) return { ...user };
    return null;
  }

  saveUser(user: UserRecord) {
    this.users.set(user.id, { ...user });
  }

  private ranked() {
    return [...this.users.values()]
      .filter((u) => u.matches > 0)
      .sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.createdAt - b.createdAt);
  }

  position(id: string) {
    const index = this.ranked().findIndex((u) => u.id === id);
    return index < 0 ? null : index + 1;
  }

  leaders(limit: number) {
    return this.ranked()
      .slice(0, limit)
      .map((u) => ({ ...u }));
  }

  periodLeaders(since: number, limit: number) {
    const rows = new Map<string, PeriodRow>();
    for (const match of this.matches) {
      if (!match.ranked || match.endedAt < since) continue;
      for (const side of [0, 1] as const) {
        const userId = match.players[side].id;
        const row = rows.get(userId) ?? { userId, wins: 0, losses: 0, gammons: 0, change: 0 };
        if (match.winner === side) row.wins++;
        else row.losses++;
        row.gammons += match.gammons[side];
        row.change += match.ratingChange?.[side] ?? 0;
        rows.set(userId, row);
      }
    }
    return [...rows.values()].sort((a, b) => b.change - a.change || b.wins - a.wins).slice(0, limit);
  }

  addToken(hash: string, userId: string) {
    this.tokens.set(hash, userId);
  }

  userIdByToken(hash: string) {
    return this.tokens.get(hash) ?? null;
  }

  deleteToken(hash: string) {
    this.tokens.delete(hash);
  }

  addMatch(match: MatchRecord) {
    this.matches.push(structuredClone(match));
  }

  getMatch(id: string) {
    const match = this.matches.find((m) => m.id === id);
    return match ? structuredClone(match) : null;
  }

  private of(userId: string) {
    return this.matches.filter((m) => m.players.some((p) => p.id === userId));
  }

  matchesOf(userId: string, limit: number) {
    return this.of(userId)
      .slice(-limit)
      .reverse()
      .map((m) => ({ ...structuredClone(m), replay: null }));
  }

  ratingHistory(userId: string, limit: number) {
    return this.of(userId)
      .filter((m) => m.ratingChange)
      .slice(-limit)
      .map((m) => {
        const side = m.players[0].id === userId ? 0 : 1;
        return { at: m.endedAt, rating: m.ratingBefore[side] + m.ratingChange![side] };
      });
  }

  rivals(userId: string, limit: number) {
    const rows = new Map<string, { userId: string; wins: number; losses: number }>();
    for (const match of this.of(userId)) {
      const side = match.players[0].id === userId ? 0 : 1;
      const rival = match.players[side === 0 ? 1 : 0].id;
      const row = rows.get(rival) ?? { userId: rival, wins: 0, losses: 0 };
      if (match.winner === side) row.wins++;
      else row.losses++;
      rows.set(rival, row);
    }
    return [...rows.values()].sort((a, b) => b.wins + b.losses - (a.wins + a.losses)).slice(0, limit);
  }

  headToHead(a: string, b: string): [number, number] {
    const row = this.rivals(a, Number.MAX_SAFE_INTEGER).find((r) => r.userId === b);
    return row ? [row.wins, row.losses] : [0, 0];
  }

  saveRoom(code: string, state: string) {
    this.rooms.set(code, state);
  }

  deleteRoom(code: string) {
    this.rooms.delete(code);
  }

  loadRooms() {
    return [...this.rooms.values()];
  }

  getValue(key: string) {
    return this.values.get(key) ?? null;
  }

  setValue(key: string, value: string) {
    this.values.set(key, value);
  }

  transaction<T>(fn: () => T): T {
    return fn();
  }
}
