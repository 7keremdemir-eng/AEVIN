/**
 * Tahta gösterimi.
 *
 * Her oyuncu haneleri KENDİ bakış açısından numaralandırır:
 *   0      → toplanan pullar
 *   1..24  → haneler (1 = kendi evinin en dibi, 24 = rakip evinin en dibi)
 *   25     → kırık pullar (bar)
 *
 * İki oyuncu ters yönde yürüdüğü için aynı fiziksel hane, bir oyuncu için `p`
 * ise diğeri için `25 - p` olur. Bu sayede hamle üretimi iki taraf için de
 * birebir aynı koddur.
 *
 * Tahta tek bir Int8Array(52): taraf 0 → [0..25], taraf 1 → [26..51].
 */
export type Side = 0 | 1;
export type Board = Int8Array;

export const OFF = 0;
export const BAR = 25;
export const CHECKERS = 15;
const STRIDE = 26;

export const other = (side: Side): Side => (side === 0 ? 1 : 0);

export const at = (board: Board, side: Side, point: number): number => board[side * STRIDE + point]!;

export const put = (board: Board, side: Side, point: number, count: number): void => {
  board[side * STRIDE + point] = count;
};

/** Rakibin aynı fiziksel hanedeki numarası. */
export const mirror = (point: number): number => 25 - point;

export function emptyBoard(): Board {
  return new Int8Array(STRIDE * 2);
}

export function initialBoard(): Board {
  const board = emptyBoard();
  for (const side of [0, 1] as const) {
    put(board, side, 24, 2);
    put(board, side, 13, 5);
    put(board, side, 8, 3);
    put(board, side, 6, 5);
  }
  return board;
}

export const cloneBoard = (board: Board): Board => board.slice();

/** 52 karakterlik onaltılık metin: ağda ve veritabanında taşınan biçim. */
export function encodeBoard(board: Board): string {
  let out = '';
  for (let i = 0; i < board.length; i++) out += board[i]!.toString(16);
  return out;
}

export function decodeBoard(text: string): Board {
  if (text.length !== STRIDE * 2) throw new Error('Geçersiz tahta metni');
  const board = emptyBoard();
  for (let i = 0; i < board.length; i++) {
    const n = Number.parseInt(text[i]!, 16);
    if (Number.isNaN(n)) throw new Error('Geçersiz tahta metni');
    board[i] = n;
  }
  return board;
}

export const INITIAL_BOARD = encodeBoard(initialBoard());

/** Kalan toplam pip (toplamak için gereken zar sayısı). */
export function pipCount(board: Board, side: Side): number {
  let pips = 0;
  const base = side * STRIDE;
  for (let p = 1; p <= BAR; p++) pips += p * board[base + p]!;
  return pips;
}

/** En gerideki pulun hanesi; hiç pul kalmadıysa 0. */
export function rearmost(board: Board, side: Side): number {
  const base = side * STRIDE;
  for (let p = BAR; p > 0; p--) if (board[base + p]! > 0) return p;
  return 0;
}

export const isAllHome = (board: Board, side: Side): boolean => rearmost(board, side) <= 6;

/** Pullar hâlâ birbirinin önünde mi? Değilse oyun saf yarıştır. */
export const hasContact = (board: Board): boolean => rearmost(board, 0) + rearmost(board, 1) > 24;

/** Taraf için `point` hanesi rakip tarafından kapatılmış mı (kapı)? */
export const isBlocked = (board: Board, side: Side, point: number): boolean =>
  board[(1 - side) * STRIDE + mirror(point)]! >= 2;

export const isBlot = (board: Board, side: Side, point: number): boolean =>
  board[(1 - side) * STRIDE + mirror(point)]! === 1;

/** Kırık pulu var ve rakibin evindeki altı kapı da kapalı: hangi zar gelse giremez. */
export function isShutOut(board: Board, side: Side): boolean {
  if (at(board, side, BAR) === 0) return false;
  for (let die = 1; die <= 6; die++) if (!isBlocked(board, side, BAR - die)) return false;
  return true;
}

/** Bir pulu oynatır (yerinde değiştirir). Rakip pul kırıldıysa true döner. */
export function shift(board: Board, side: Side, from: number, to: number): boolean {
  const base = side * STRIDE;
  board[base + from]!--;
  board[base + to]!++;
  if (to === OFF) return false;
  const foe = (1 - side) * STRIDE;
  const target = foe + mirror(to);
  if (board[target] !== 1) return false;
  board[target] = 0;
  board[foe + BAR]!++;
  return true;
}

/** `shift` işleminin tam tersi. */
export function unshift(board: Board, side: Side, from: number, to: number, hit: boolean): void {
  const base = side * STRIDE;
  board[base + from]!++;
  board[base + to]!--;
  if (hit) {
    const foe = (1 - side) * STRIDE;
    board[foe + mirror(to)] = 1;
    board[foe + BAR]!--;
  }
}

/** Tahtanın tutarlı olup olmadığını denetler (testler ve bozuk veri için). */
export function isValidBoard(board: Board): boolean {
  if (board.length !== STRIDE * 2) return false;
  for (const side of [0, 1] as const) {
    let total = 0;
    for (let p = 0; p <= BAR; p++) {
      const n = at(board, side, p);
      if (n < 0) return false;
      total += n;
      if (p >= 1 && p <= 24 && n > 0 && at(board, other(side), mirror(p)) > 0) return false;
    }
    if (total !== CHECKERS) return false;
  }
  return true;
}
