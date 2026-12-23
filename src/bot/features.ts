/**
 * Tahtayı sinir ağının girdilerine çevirir.
 * tools/bot-trainer/train.cpp içindeki `encode` ile BİREBİR aynı olmalıdır.
 */
import { type Board, rearmost, type Side } from '../shared/engine';

const RAW = 196;
export const INPUTS = RAW + 18;

export interface Sparse {
  n: number;
  idx: Int16Array;
  val: Float32Array;
}

export const createSparse = (): Sparse => ({ n: 0, idx: new Int16Array(96), val: new Float32Array(96) });

function push(out: Sparse, index: number, value: number): void {
  if (value === 0) return;
  out.idx[out.n] = index;
  out.val[out.n] = value;
  out.n++;
}

const BAR_BIT = 1 << 25;
const FIELD = 0x01fffffe;

/** Saldıranın 36 zardan kaçında en az bir açık pulu kırabildiği (yaklaşık). */
export function shots(board: Board, attacker: Side): number {
  const A = attacker * 26;
  const D = (1 - attacker) * 26;
  let own = 0;
  let blots = 0;
  let blocks = 0;
  for (let p = 1; p <= 25; p++) if (board[A + p]! > 0) own |= 1 << p;
  for (let p = 1; p <= 24; p++) {
    const n = board[D + p]!;
    if (n === 1) blots |= 1 << (25 - p);
    else if (n >= 2) blocks |= 1 << (25 - p);
  }
  if (blots === 0) return 0;
  const open = ~blocks & FIELD;
  const bar = board[A + 25]!;
  const field = own & ~BAR_BIT;
  let total = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= a; b++) {
      let hit = 0;
      if (a === b) {
        if (bar === 0) {
          let m = own;
          for (let k = 0; k < 4 && !hit; k++) {
            m = (m >> a) & open;
            hit = m & blots;
          }
        } else {
          const m = (BAR_BIT >> a) & open;
          hit = m & blots;
          if (m && !hit && bar <= 3) {
            let all = bar === 1 ? field | m : m;
            for (let k = bar; k < 4 && !hit; k++) {
              all = (all >> a) & open;
              hit = all & blots;
            }
          }
        }
      } else if (bar === 0) {
        const ma = (own >> a) & open;
        const mb = (own >> b) & open;
        hit = (ma | mb | (ma >> b) | (mb >> a)) & blots & open;
      } else {
        const ea = (BAR_BIT >> a) & open;
        const eb = (BAR_BIT >> b) & open;
        hit = (ea | eb) & blots;
        if (!hit && bar === 1) {
          if (ea) hit = ((field | ea) >> b) & open & blots;
          if (!hit && eb) hit = ((field | eb) >> a) & open & blots;
        }
      }
      if (hit) total += a === b ? 1 : 2;
    }
  }
  return total;
}

const pip = [0, 0];
const home = [0, 0];
const prime = [0, 0];
const back = [0, 0];
const inHome = [0, 0];
const anchor = [0, 0];

/** `side` zar atmak üzereyken tahtanın özellikleri. */
export function encodeFeatures(board: Board, side: Side, out: Sparse): void {
  out.n = 0;
  for (let k = 0; k < 2; k++) {
    const X = (k === 0 ? side : 1 - side) * 26;
    const base = k * 98;
    let pips = 25 * board[X + 25]!;
    let homePoints = 0;
    let run = 0;
    let longest = 0;
    let homeCount = board[X]!;
    let anchors = 0;
    for (let p = 1; p <= 24; p++) {
      const n = board[X + p]!;
      pips += p * n;
      if (p <= 6) homeCount += n;
      if (n >= 2) {
        run++;
        if (run > longest) longest = run;
        if (p <= 6) homePoints++;
        if (p >= 19) anchors++;
      } else run = 0;
      if (n > 0) {
        const o = base + (p - 1) * 4;
        push(out, o, 1);
        if (n >= 2) push(out, o + 1, 1);
        if (n >= 3) push(out, o + 2, 1);
        if (n > 3) push(out, o + 3, (n - 3) * 0.5);
      }
    }
    push(out, base + 96, board[X + 25]! * 0.5);
    push(out, base + 97, board[X]! / 15);
    pip[k] = pips / 167;
    home[k] = homePoints / 6;
    prime[k] = Math.min(longest, 6) / 6;
    back[k] = rearmost(board, (X / 26) as Side) / 25;
    inHome[k] = homeCount / 15;
    anchor[k] = anchors / 6;
  }
  const me = side * 26;
  const foe = (1 - side) * 26;
  const contact = rearmost(board, 0) + rearmost(board, 1) > 24;
  let i = RAW;
  for (const pair of [pip, home, prime]) for (const v of pair) push(out, i++, v);
  push(out, i++, contact ? 1 : 0);
  push(out, i++, contact ? shots(board, side) / 36 : 0);
  push(out, i++, contact ? shots(board, (1 - side) as Side) / 36 : 0);
  for (const pair of [back, inHome, anchor]) for (const v of pair) push(out, i++, v);
  push(out, i++, board[me + 25]! > 0 ? home[1]! * home[1]! : 0);
  push(out, i++, board[foe + 25]! > 0 ? home[0]! * home[0]! : 0);
  push(out, i++, contact ? 0 : Math.max(-1, Math.min(1, (pip[1]! - pip[0]!) * 3.34)));
}
