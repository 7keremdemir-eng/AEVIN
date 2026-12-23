import type { Board, Side } from '../../shared/engine';
import type { Spot } from './layout';

/** Tahta görünümünün ayarları; hem 3B hem 2B çizici aynı arayüzü uygular. */
export interface BoardConfig {
  theme: string;
  /** Ekranın altında oturan taraf. */
  bottom: Side;
  /** Toplama tepsisi solda. */
  flipped: boolean;
  compact: boolean;
  /** Tahtanın çevresinde arayüze bırakılan boşluk (CSS pikseli). */
  insets: { top: number; right: number; bottom: number; left: number };
  quality: 'high' | 'low';
}

export interface DiceThrow {
  side: Side;
  values: number[];
}

export interface CubeState {
  value: number;
  owner: Side | null;
  /** Teklif masadaysa teklif eden taraf. */
  offeredBy: Side | null;
}

export interface Hints {
  /** Oynatılabilir pulların haneleri (oynayan tarafın numaralarıyla). */
  sources: number[];
  selected: number | null;
  targets: number[];
}

export const NO_HINTS: Hints = { sources: [], selected: null, targets: [] };

/** Ekran koordinatları (CSS pikseli, tuvalin sol üstüne göre). */
export interface Anchors {
  /** Alttaki ve üstteki oyuncunun zar bölgeleri. */
  dice: Record<Side, { x: number; y: number }>;
  bar: { x: number; y: number };
  board: { left: number; top: number; right: number; bottom: number };
  /** Bir pulun ekrandaki çapı. */
  unit: number;
}

export interface BoardEvents {
  /** Basılan yerde sürüklenebilir pul varsa `true`. */
  canDrag(spot: Spot): boolean;
  onTap(spot: Spot): void;
  /** Sürükleme başladı: hedefler gösterilsin. */
  onDragStart(spot: Spot): void;
  /** Bırakıldı; hamle geçerliyse `true` döner, değilse pul yerine süzülür. */
  onDrop(from: Spot, to: Spot): boolean;
  onLayout(anchors: Anchors): void;
  onSound(kind: 'dice' | 'checker' | 'hit' | 'off' | 'slide', strength: number): void;
  /** Ekran kartı bağlamı kayboldu: görünüm yeniden kurulmalı. */
  onLost(): void;
}

export interface Step {
  to: number;
  hit: boolean;
}

export interface BoardRenderer {
  readonly kind: '3d' | '2d';
  /** Animasyonları atla: arka plandaki sekme, geride kalma, az hareket tercihi. */
  instant: boolean;
  /** Animasyon hızı (1 = normal). */
  speed: number;
  configure(config: Partial<BoardConfig>): void;
  setPosition(board: Board): void;
  /**
   * Bir pulu adım adım yürütür. `direct`: pul zaten elle hedefe bırakıldı,
   * ara duraklara uğramadan yerine otursun.
   */
  move(side: Side, from: number, steps: readonly Step[], direct?: boolean): Promise<void>;
  /** Oynanan hamleyi geri sarar. */
  unmove(side: Side, from: number, to: number, hit: boolean): Promise<void>;
  roll(throws: DiceThrow[]): Promise<void>;
  /** Zarları animasyonsuz koyar; `used`: her zarın harcanmış oranı (0–1). */
  showDice(throws: DiceThrow[], used?: number[]): void;
  markDice(used: number[]): void;
  clearDice(): void;
  setCube(cube: CubeState | null): void;
  setHints(side: Side, hints: Hints): void;
  /** Süren bütün animasyonları sonuna sarar. */
  finish(): void;
  resize(): void;
  dispose(): void;
}
