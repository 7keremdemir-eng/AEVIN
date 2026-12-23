import type { Side } from '../../shared/engine';
import type { EndReason } from '../../shared/game';
import {
  type MatchPlayer,
  type MatchRecord,
  nameKey,
  type Store,
  type StoredReplay,
  type UserRecord,
} from './store';

export type SqlValue = string | number | null;
export type SqlRow = Record<string, unknown>;

/** Hem `node:sqlite` hem Cloudflare Durable Object SQL'i bu eşzamanlı arayüze oturur. */
export interface SqlDatabase {
  all(sql: string, ...params: SqlValue[]): SqlRow[];
  run(sql: string, ...params: SqlValue[]): void;
  transaction<T>(fn: () => T): T;
}

/** Sıraya yalnızca ekleme yapılır; yayınlanmış bir adım değiştirilmez. */
const MIGRATIONS: readonly string[][] = [
  [
    `CREATE TABLE users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, avatar TEXT NOT NULL,
      created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL,
      rating REAL NOT NULL, best_rating REAL NOT NULL, experience INTEGER NOT NULL,
      matches INTEGER NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL,
      games_won INTEGER NOT NULL, games_lost INTEGER NOT NULL,
      gammons_won INTEGER NOT NULL, gammons_lost INTEGER NOT NULL,
      streak INTEGER NOT NULL, best_streak INTEGER NOT NULL,
      rolls INTEGER NOT NULL, pips INTEGER NOT NULL, doubles INTEGER NOT NULL, sixes INTEGER NOT NULL
    )`,
    'CREATE INDEX users_rating ON users (rating DESC) WHERE matches > 0',
    `CREATE TABLE tokens (
      hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users (id), created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE matches (
      id TEXT PRIMARY KEY, code TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL,
      target INTEGER NOT NULL, ranked INTEGER NOT NULL, reason TEXT NOT NULL, winner INTEGER NOT NULL,
      score0 INTEGER NOT NULL, score1 INTEGER NOT NULL, players TEXT NOT NULL, replay TEXT
    )`,
    `CREATE TABLE results (
      match_id TEXT NOT NULL REFERENCES matches (id), user_id TEXT NOT NULL, rival_id TEXT NOT NULL,
      side INTEGER NOT NULL, ended_at INTEGER NOT NULL, ranked INTEGER NOT NULL, won INTEGER NOT NULL,
      gammons INTEGER NOT NULL, rating_before REAL NOT NULL, change REAL,
      PRIMARY KEY (match_id, side)
    )`,
    'CREATE INDEX results_user ON results (user_id, ended_at DESC)',
    'CREATE INDEX results_time ON results (ended_at) WHERE ranked = 1',
    'CREATE TABLE rooms (code TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at INTEGER NOT NULL)',
  ],
];

const USER_COLUMNS = [
  ['id', 'id'],
  ['name', 'name'],
  ['avatar', 'avatar'],
  ['createdAt', 'created_at'],
  ['lastSeen', 'last_seen'],
  ['rating', 'rating'],
  ['bestRating', 'best_rating'],
  ['experience', 'experience'],
  ['matches', 'matches'],
  ['wins', 'wins'],
  ['losses', 'losses'],
  ['gamesWon', 'games_won'],
  ['gamesLost', 'games_lost'],
  ['gammonsWon', 'gammons_won'],
  ['gammonsLost', 'gammons_lost'],
  ['streak', 'streak'],
  ['bestStreak', 'best_streak'],
  ['rolls', 'rolls'],
  ['pips', 'pips'],
  ['doubles', 'doubles'],
  ['sixes', 'sixes'],
] as const satisfies readonly (readonly [keyof UserRecord, string])[];

const toUser = (row: SqlRow): UserRecord =>
  Object.fromEntries(USER_COLUMNS.map(([key, column]) => [key, row[column]])) as unknown as UserRecord;

const UPSERT_USER = (() => {
  const columns = [...USER_COLUMNS.map(([, column]) => column), 'name_key'];
  const updates = columns.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
  return `INSERT INTO users (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
    ON CONFLICT (id) DO UPDATE SET ${updates.join(', ')}`;
})();

export class SqlStore implements Store {
  constructor(private readonly db: SqlDatabase) {
    db.run('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    const done = Number(this.getValue('schema') ?? 0);
    for (let i = done; i < MIGRATIONS.length; i++) {
      db.transaction(() => {
        for (const sql of MIGRATIONS[i]!) db.run(sql);
        this.setValue('schema', String(i + 1));
      });
    }
  }

  getUser(id: string) {
    const row = this.db.all('SELECT * FROM users WHERE id = ?', id)[0];
    return row ? toUser(row) : null;
  }

  getUserByName(name: string) {
    const row = this.db.all('SELECT * FROM users WHERE name_key = ?', nameKey(name))[0];
    return row ? toUser(row) : null;
  }

  saveUser(user: UserRecord) {
    this.db.run(UPSERT_USER, ...USER_COLUMNS.map(([key]) => user[key]), nameKey(user.name));
  }

  position(id: string) {
    const user = this.getUser(id);
    if (!user || user.matches === 0) return null;
    const row = this.db.all(
      `SELECT COUNT(*) AS n FROM users WHERE matches > 0 AND (rating > ?1
         OR (rating = ?1 AND (wins > ?2 OR (wins = ?2 AND created_at < ?3))))`,
      user.rating,
      user.wins,
      user.createdAt,
    )[0]!;
    return Number(row.n) + 1;
  }

  leaders(limit: number) {
    return this.db
      .all('SELECT * FROM users WHERE matches > 0 ORDER BY rating DESC, wins DESC, created_at LIMIT ?', limit)
      .map(toUser);
  }

  periodLeaders(since: number, limit: number) {
    return this.db
      .all(
        `SELECT user_id, SUM(won) AS wins, SUM(1 - won) AS losses, SUM(gammons) AS gammons,
           SUM(COALESCE(change, 0)) AS change
         FROM results WHERE ranked = 1 AND ended_at >= ?
         GROUP BY user_id ORDER BY change DESC, wins DESC LIMIT ?`,
        since,
        limit,
      )
      .map((row) => ({
        userId: String(row.user_id),
        wins: Number(row.wins),
        losses: Number(row.losses),
        gammons: Number(row.gammons),
        change: Number(row.change),
      }));
  }

  addToken(hash: string, userId: string, now: number) {
    this.db.run(
      'INSERT OR REPLACE INTO tokens (hash, user_id, created_at) VALUES (?, ?, ?)',
      hash,
      userId,
      now,
    );
  }

  userIdByToken(hash: string) {
    const row = this.db.all('SELECT user_id FROM tokens WHERE hash = ?', hash)[0];
    return row ? String(row.user_id) : null;
  }

  deleteToken(hash: string) {
    this.db.run('DELETE FROM tokens WHERE hash = ?', hash);
  }

  addMatch(match: MatchRecord) {
    this.transaction(() => {
      this.db.run(
        `INSERT INTO matches (id, code, started_at, ended_at, target, ranked, reason, winner, score0, score1,
           players, replay) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        match.id,
        match.code,
        match.startedAt,
        match.endedAt,
        match.target,
        match.ranked ? 1 : 0,
        match.reason,
        match.winner,
        match.score[0],
        match.score[1],
        JSON.stringify(match.players),
        match.replay ? JSON.stringify(match.replay) : null,
      );
      for (const side of [0, 1] as const) {
        this.db.run(
          `INSERT INTO results (match_id, user_id, rival_id, side, ended_at, ranked, won, gammons,
             rating_before, change) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          match.id,
          match.players[side].id,
          match.players[side === 0 ? 1 : 0].id,
          side,
          match.endedAt,
          match.ranked ? 1 : 0,
          match.winner === side ? 1 : 0,
          match.gammons[side],
          match.ratingBefore[side],
          match.ratingChange?.[side] ?? null,
        );
      }
    });
  }

  private toMatch(row: SqlRow, withReplay: boolean): MatchRecord {
    const sides = this.db.all(
      'SELECT gammons, rating_before, change FROM results WHERE match_id = ? ORDER BY side',
      String(row.id),
    );
    const pair = (column: string): [number, number] => [
      Number(sides[0]?.[column]),
      Number(sides[1]?.[column]),
    ];
    return {
      id: String(row.id),
      code: String(row.code),
      startedAt: Number(row.started_at),
      endedAt: Number(row.ended_at),
      target: Number(row.target),
      ranked: row.ranked === 1,
      reason: row.reason as EndReason,
      winner: Number(row.winner) as Side,
      score: [Number(row.score0), Number(row.score1)],
      players: JSON.parse(String(row.players)) as [MatchPlayer, MatchPlayer],
      ratingBefore: pair('rating_before'),
      ratingChange: sides[0]?.change == null ? null : pair('change'),
      gammons: pair('gammons'),
      replay: withReplay && row.replay ? (JSON.parse(String(row.replay)) as StoredReplay) : null,
    };
  }

  getMatch(id: string) {
    const row = this.db.all('SELECT * FROM matches WHERE id = ?', id)[0];
    return row ? this.toMatch(row, true) : null;
  }

  matchesOf(userId: string, limit: number) {
    return this.db
      .all(
        `SELECT m.id, m.code, m.started_at, m.ended_at, m.target, m.ranked, m.reason, m.winner,
           m.score0, m.score1, m.players
         FROM results r JOIN matches m ON m.id = r.match_id
         WHERE r.user_id = ? ORDER BY r.ended_at DESC LIMIT ?`,
        userId,
        limit,
      )
      .map((row) => this.toMatch(row, false));
  }

  ratingHistory(userId: string, limit: number) {
    return this.db
      .all(
        `SELECT ended_at, rating_before + change AS rating FROM results
         WHERE user_id = ? AND change IS NOT NULL ORDER BY ended_at DESC LIMIT ?`,
        userId,
        limit,
      )
      .map((row) => ({ at: Number(row.ended_at), rating: Number(row.rating) }))
      .reverse();
  }

  rivals(userId: string, limit: number) {
    return this.db
      .all(
        `SELECT rival_id, SUM(won) AS wins, SUM(1 - won) AS losses FROM results
         WHERE user_id = ? GROUP BY rival_id ORDER BY COUNT(*) DESC LIMIT ?`,
        userId,
        limit,
      )
      .map((row) => ({ userId: String(row.rival_id), wins: Number(row.wins), losses: Number(row.losses) }));
  }

  headToHead(a: string, b: string): [number, number] {
    const row = this.db.all(
      `SELECT COALESCE(SUM(won), 0) AS wins, COUNT(*) AS total FROM results
       WHERE user_id = ? AND rival_id = ?`,
      a,
      b,
    )[0]!;
    return [Number(row.wins), Number(row.total) - Number(row.wins)];
  }

  saveRoom(code: string, state: string, now: number) {
    this.db.run('INSERT OR REPLACE INTO rooms (code, state, updated_at) VALUES (?, ?, ?)', code, state, now);
  }

  deleteRoom(code: string) {
    this.db.run('DELETE FROM rooms WHERE code = ?', code);
  }

  loadRooms() {
    return this.db.all('SELECT state FROM rooms').map((row) => String(row.state));
  }

  getValue(key: string) {
    const row = this.db.all('SELECT value FROM kv WHERE key = ?', key)[0];
    return row ? String(row.value) : null;
  }

  setValue(key: string, value: string) {
    this.db.run('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, value);
  }

  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn);
  }
}
