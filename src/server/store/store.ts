import type { Side } from '../../shared/engine';
import type { EndReason } from '../../shared/game';
import type { RoomOptions } from '../../shared/options';
import type { ReplayGame } from '../../shared/protocol';
import { START_RATING } from '../../shared/rating';

export interface UserRecord {
  id: string;
  name: string;
  avatar: string;
  createdAt: number;
  lastSeen: number;
  rating: number;
  bestRating: number;
  experience: number;
  /** Aşağıdaki sayaçlar yalnızca puanlı maçları kapsar. */
  matches: number;
  wins: number;
  losses: number;
  gamesWon: number;
  gamesLost: number;
  gammonsWon: number;
  gammonsLost: number;
  streak: number;
  bestStreak: number;
  rolls: number;
  pips: number;
  doubles: number;
  sixes: number;
}

export interface MatchPlayer {
  id: string;
  name: string;
  avatar: string;
}

export interface MatchRecord {
  id: string;
  code: string;
  startedAt: number;
  endedAt: number;
  target: number;
  ranked: boolean;
  reason: EndReason;
  winner: Side;
  score: [number, number];
  players: [MatchPlayer, MatchPlayer];
  ratingBefore: [number, number];
  ratingChange: [number, number] | null;
  /** Her oyuncunun bu maçta yaptığı mars sayısı. */
  gammons: [number, number];
  replay: StoredReplay | null;
}

export interface StoredReplay {
  options: RoomOptions;
  games: ReplayGame[];
  fair: { commit: string; client: string; server: string };
}

export interface PeriodRow {
  userId: string;
  wins: number;
  losses: number;
  gammons: number;
  change: number;
}

export interface Store {
  getUser(id: string): UserRecord | null;
  getUserByName(name: string): UserRecord | null;
  saveUser(user: UserRecord): void;
  /** `rating` sırasındaki yeri (1'den başlar); hiç puanlı maçı yoksa null. */
  position(id: string): number | null;
  leaders(limit: number): UserRecord[];
  periodLeaders(since: number, limit: number): PeriodRow[];

  /** Token'ların yalnızca özeti saklanır. */
  addToken(hash: string, userId: string, now: number): void;
  userIdByToken(hash: string): string | null;
  deleteToken(hash: string): void;

  addMatch(match: MatchRecord): void;
  getMatch(id: string): MatchRecord | null;
  /** Yeniden eskiye; tekrar verisi olmadan. */
  matchesOf(userId: string, limit: number): MatchRecord[];
  ratingHistory(userId: string, limit: number): { at: number; rating: number }[];
  rivals(userId: string, limit: number): { userId: string; wins: number; losses: number }[];
  headToHead(a: string, b: string): [number, number];

  saveRoom(code: string, state: string, now: number): void;
  deleteRoom(code: string): void;
  loadRooms(): string[];

  getValue(key: string): string | null;
  setValue(key: string, value: string): void;

  transaction<T>(fn: () => T): T;
}

/** Takma ad benzersizliği: büyük/küçük harf, Türkçe karakter ve boşluk farkı sayılmaz. */
export function nameKey(name: string): string {
  return name
    .replace(/[İIı]/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function newUser(id: string, name: string, avatar: string, now: number): UserRecord {
  return {
    id,
    name,
    avatar,
    createdAt: now,
    lastSeen: now,
    rating: START_RATING,
    bestRating: START_RATING,
    experience: 0,
    matches: 0,
    wins: 0,
    losses: 0,
    gamesWon: 0,
    gamesLost: 0,
    gammonsWon: 0,
    gammonsLost: 0,
    streak: 0,
    bestStreak: 0,
    rolls: 0,
    pips: 0,
    doubles: 0,
    sixes: 0,
  };
}
