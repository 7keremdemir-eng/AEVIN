import type { BotLevel } from '../bot';
import type { Dice, Move, Side } from './engine';
import type { EndReason, GameResult, GameState, TurnLog, WinKind } from './game';
import type { RoomOptions } from './options';
import type { PrankId, ReactionId } from './social';

export type { ClientMessage, ClientNotice, ClientRequest } from '../server/core/messages';

/** Uyumsuz istemciler (eski sekme) sayfayı yenilemeye yönlendirilir. */
export const PROTOCOL_VERSION = 9;

export interface AutoPrefs {
  /** Sıra gelince zarı kendiliğinden at. */
  roll: boolean;
  /** Temas bitip pullar eve girince en iyi şekilde topla. */
  bearOff: boolean;
  /** Oynanacak tek seçenek varsa kendiliğinden oyna. */
  forced: boolean;
  /** Zarlar bitince eli kendiliğinden bitir. */
  done: boolean;
}

export const DEFAULT_AUTO: AutoPrefs = { roll: false, bearOff: false, forced: true, done: true };

export interface PublicUser {
  id: string;
  name: string;
  avatar: string;
  rating: number;
  matches: number;
  bot?: BotLevel;
}

export interface Me extends PublicUser {
  createdAt: number;
}

export type Presence = 'lobby' | 'waiting' | 'playing' | 'watching';

export interface OnlineUser extends PublicUser {
  presence: Presence;
  /** Yalnızca herkese açık odalarda doludur. */
  room?: string;
}

export interface ChatMessage {
  id: number;
  at: number;
  kind: 'text' | 'system';
  user?: { id: string; name: string; avatar: string };
  /** Oyuncuysa oturduğu taraf; izleyicide boştur. */
  side?: Side;
  text: string;
}

export type RoomStatus = 'waiting' | 'starting' | 'playing' | 'finished';

/** Lobide listelenen oda kartı. */
export interface RoomSummary {
  code: string;
  status: RoomStatus;
  options: RoomOptions;
  seats: [PublicUser | null, PublicUser | null];
  score: [number, number];
  board: string | null;
  turn: Side | null;
  dice: Dice | null;
  watchers: number;
  createdAt: number;
}

export interface SeatView extends PublicUser {
  connected: boolean;
  awaySince: number | null;
  /** Rövanş / sonraki oyun için hazır. */
  ready: boolean;
  auto: AutoPrefs;
  /** Robota karşı torpil açtı: zarlar ondan yana. */
  torpil: boolean;
}

export interface GameSummary {
  no: number;
  result: GameResult;
  turns: number;
}

export interface DiceStats {
  rolls: number;
  pips: number;
  doubles: number;
  /** Düşeş (6-6) sayısı. */
  sixes: number;
  /** Kırdığı pul sayısı. */
  hits: number;
  /** Zar atıp hiç oynayamadığı el (gele). */
  passes: number;
}

/** Yarıda bırakılan maçın sonucu. */
export interface Settlement {
  /** Hiç oynanmadıysa null: maç sayılmaz. */
  winner: Side | null;
  score: [number, number];
}

/** Her oyun olayıyla birlikte gönderilen tam maç durumu (hamle geçmişi hariç). */
export interface MatchView {
  id: string;
  target: number;
  score: [number, number];
  game: Omit<GameState, 'log'>;
  games: GameSummary[];
  startedAt: number;
  winner: Side | null;
  endReason: EndReason | null;
  /** Maçı yarıda bırakan taraf. */
  quitter: Side | null;
  /** Taraf 0 ya da taraf 1 maçı şimdi bırakırsa ne olur? */
  ifLeft: [Settlement, Settlement];
  /** Hamle süresinin dolacağı an (sunucu saati); süresizde null. */
  turnEndsAt: number | null;
  paused: boolean;
  resignOffer: { by: Side; kind: WinKind } | null;
  nextGameAt: number | null;
  /** Oto bitirme / oto zar geri sayımı için planlanan an. */
  autoAt: number | null;
  ratingChange: [number, number] | null;
  stats: [DiceStats, DiceStats];
  /** Bu maçta torpilli zar atıldı; zarlar kilitten doğrulanamaz. */
  rigged: boolean;
  fair: { commit: string; client: string; server: string | null };
}

export interface RoomView {
  code: string;
  hostId: string;
  createdAt: number;
  options: RoomOptions;
  status: RoomStatus;
  startsAt: number | null;
  seats: [SeatView | null, SeatView | null];
  watchers: PublicUser[];
  /** Takma ad seçmeden izleyenler. */
  guests: number;
  /** Aranızdaki geçmiş maçlar: [koltuk 0'ın, koltuk 1'in galibiyeti]. */
  headToHead: [number, number] | null;
  /** Bir sonraki maçın zar tohumu taahhüdü. */
  commit: string;
}

export type GameEvent =
  | { k: 'start'; no: number }
  | { k: 'opening'; rolls: Dice[]; starter: Side }
  | { k: 'turn'; side: Side }
  | { k: 'roll'; side: Side; dice: Dice }
  | { k: 'move'; side: Side; move: Move; cid?: number }
  | { k: 'undo'; side: Side; move: Move; cid?: number }
  | { k: 'commit'; side: Side; entry: TurnLog; passed: boolean }
  | { k: 'double'; side: Side }
  | { k: 'take'; side: Side }
  | { k: 'drop'; side: Side }
  | { k: 'resign'; side: Side; kind: WinKind }
  | { k: 'refuse'; side: Side }
  | { k: 'timeout'; side: Side; count: number }
  | { k: 'over'; result: GameResult }
  | { k: 'sync' };

export interface Invite {
  from: { id: string; name: string; avatar: string };
  code: string;
  options: RoomOptions;
}

export type ServerMessage =
  | {
      t: 'welcome';
      v: number;
      now: number;
      me: Me | null;
      /** Devam eden maçın odası (varsa "geri dön" gösterilir). */
      activeRoom: string | null;
    }
  | { t: 'r'; id: number; ok: true; d?: unknown }
  | { t: 'r'; id: number; ok: false; e: string; c?: ErrorCode }
  | { t: 'pong'; at: number; now: number }
  | { t: 'me'; me: Me | null; activeRoom: string | null }
  | {
      t: 'lobby';
      rooms: RoomSummary[];
      online: OnlineUser[];
      guests: number;
      chat: ChatMessage[];
      /** Herkese açık masalarda son biten maçlar, yeniden eskiye. */
      recent: MatchRow[];
    }
  | {
      t: 'lobby+';
      rooms?: RoomSummary[];
      gone?: string[];
      online?: OnlineUser[];
      guests?: number;
      chat?: ChatMessage;
      recent?: MatchRow;
    }
  | {
      t: 'room';
      seq: number;
      room: RoomView;
      match: MatchView | null;
      log: TurnLog[];
      chat: ChatMessage[];
    }
  | { t: 'meta'; room: RoomView }
  | { t: 'g'; seq: number; ev: GameEvent; m: MatchView }
  | { t: 'chat'; msg: ChatMessage }
  | {
      t: 'fx';
      kind: 'react';
      id: ReactionId;
      user: { id: string; name: string };
      side: Side | null;
    }
  | {
      t: 'fx';
      kind: 'prank';
      id: PrankId;
      user: { id: string; name: string };
      side: Side | null;
      target: Side;
    }
  | { t: 'invite'; invite: Invite }
  | { t: 'closed'; code: string; text: string }
  | { t: 'toast'; level: 'info' | 'error'; text: string };

export type ErrorCode = 'auth' | 'not-found' | 'limit' | 'busy' | 'invalid';

// ---------------------------------------------------------------- sorgu cevapları

export type Period = 'all' | 'month' | 'week';

export interface LeaderRow extends PublicUser {
  wins: number;
  losses: number;
  /** Kazandığı mars sayısı. */
  gammons: number;
  /** Dönem tablolarında dönem içindeki puan değişimi. */
  change: number;
  streak: number;
}

export interface MatchRow {
  id: string;
  endedAt: number;
  target: number;
  ranked: boolean;
  reason: EndReason;
  players: [PublicUser, PublicUser];
  winner: Side;
  score: [number, number];
  ratingChange: [number, number] | null;
  hasReplay: boolean;
}

export interface Profile {
  user: PublicUser & { createdAt: number; lastSeen: number };
  position: number | null;
  wins: number;
  losses: number;
  gamesWon: number;
  gamesLost: number;
  gammonsWon: number;
  gammonsLost: number;
  streak: number;
  bestStreak: number;
  bestRating: number;
  dice: { rolls: number; pips: number; doubles: number; sixes: number };
  /** Eskiden yeniye puan geçmişi. */
  history: { at: number; rating: number }[];
  rivals: { user: PublicUser; wins: number; losses: number }[];
  matches: MatchRow[];
}

export interface ReplayGame {
  no: number;
  opening: Dice[];
  starter: Side;
  log: TurnLog[];
  result: GameResult;
}

export interface Replay {
  match: MatchRow;
  options: RoomOptions;
  games: ReplayGame[];
  fair: { commit: string; client: string; server: string };
}
