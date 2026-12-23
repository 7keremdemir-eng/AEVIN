import { BAR, mirror, OFF, type Side } from '../../shared/engine';

/**
 * Tahtanın birim ölçüsü bir pulun çapıdır. Merkez (0,0); x sağa, z oyuncuya
 * (ekranın altına) doğru artar. 3B sahne de 2B görünüm de bu ölçüleri kullanır.
 */
export interface Layout {
  compact: boolean;
  /** Toplama tepsisi solda mı? */
  flipped: boolean;
  point: number;
  bar: number;
  tray: number;
  frame: number;
  divider: number;
  /** Alanın ortadan kenara yüksekliği. */
  half: number;
  width: number;
  height: number;
  /** İki oyun alanının ve tepsinin yatay merkezleri. */
  fieldX: [number, number];
  barX: number;
  trayX: number;
  fieldWidth: number;
  die: number;
}

export interface View {
  /** Ekranın altında oturan taraf. */
  bottom: Side;
}

export const CHECKER = { radius: 0.485, height: 0.25 };

export function makeLayout(compact: boolean, flipped: boolean): Layout {
  const point = compact ? 1.03 : 1.07;
  const bar = compact ? 1.12 : 1.36;
  const tray = compact ? 1.1 : 1.24;
  const frame = compact ? 0.24 : 0.66;
  const divider = compact ? 0.16 : 0.3;
  const half = compact ? 6.7 : 6.3;
  const fieldWidth = point * 6;
  const width = frame * 2 + fieldWidth * 2 + bar + divider + tray;
  const sign = flipped ? -1 : 1;
  const left = -width / 2 + frame;
  const at = (x: number) => sign * x;
  return {
    compact,
    flipped,
    point,
    bar,
    tray,
    frame,
    divider,
    half,
    width,
    height: half * 2 + frame * 2,
    // fieldX[0]: tepsiden uzaktaki alan, fieldX[1]: ev (tepsiye bitişik) alan
    fieldX: [at(left + fieldWidth / 2), at(left + fieldWidth * 1.5 + bar)],
    barX: at(left + fieldWidth + bar / 2),
    trayX: at(left + fieldWidth * 2 + bar + divider + tray / 2),
    fieldWidth,
    die: compact ? 0.98 : 0.8,
  };
}

/** `side` için `point`, alttaki oyuncunun numaralandırmasıyla kaçıncı hanedir? */
export const toBottom = (view: View, side: Side, point: number): number =>
  side === view.bottom ? point : mirror(point);

/** Alttaki oyuncuya göre hanenin (1–24) yatay merkezi. */
export function pointX(layout: Layout, q: number): number {
  const column = q <= 12 ? 12 - q : q - 13; // tepsiden uzak uçtan 0..11
  const inField = (column % 6) + 0.5;
  const field = column < 6 ? 0 : 1;
  const sign = layout.flipped ? -1 : 1;
  return layout.fieldX[field]! + sign * (inField * layout.point - layout.fieldWidth / 2);
}

export interface Slot {
  x: number;
  y: number;
  z: number;
  /** Toplanan pullar tepside dik durur. */
  standing: boolean;
}

/** Kalabalık haneler piramit gibi üst üste dizilir: 5 + 4 + 3 + 2 + 1 = 15. */
function stack(index: number): { offset: number; level: number } {
  let level = 0;
  let start = 0;
  for (let size = 5; size > 0; size--) {
    if (index < start + size) return { offset: index - start + level * 0.5, level };
    start += size;
    level++;
  }
  return { offset: 2, level: 5 };
}

export function checkerSlot(
  layout: Layout,
  view: View,
  side: Side,
  point: number,
  index: number,
  cubeInPlay = false,
): Slot {
  const mine = side === view.bottom;
  const away = mine ? 1 : -1;
  if (point === OFF) {
    const pitch = Math.min(0.3, (layout.half - 0.5) / 15);
    return {
      x: layout.trayX,
      y: CHECKER.radius,
      z: away * (layout.half - 0.24 - index * pitch),
      standing: true,
    };
  }
  if (point === BAR) {
    const perRow = 4;
    const level = Math.floor(index / perRow);
    const first = cubeInPlay ? 1.12 : 0.62;
    return {
      x: layout.barX,
      y: BAR_TOP + level * CHECKER.height,
      z: away * (first + (index % perRow) * 1.0 + level * 0.5),
      standing: false,
    };
  }
  const q = toBottom(view, side, point);
  const { offset, level } = stack(index);
  const edge = layout.half - 0.52 - offset;
  return {
    x: pointX(layout, q),
    y: level * CHECKER.height,
    z: q <= 12 ? edge : -edge,
    standing: false,
  };
}

/** Çerçevenin ve barın oyun yüzeyinden yüksekliği. */
export const FRAME_TOP = 0.52;
export const BAR_TOP = 0.4;

/** Zarların duracağı bölge: alttaki oyuncu ev tarafında, rakip karşı alanda atar. */
export const diceField = (view: View, side: Side): 0 | 1 => (side === view.bottom ? 1 : 0);

export type Spot = { kind: 'point'; q: number } | { kind: 'bar' } | { kind: 'off' } | null;

/** Tahta düzlemindeki bir noktanın hangi haneye denk geldiği. */
export function spotAt(layout: Layout, x: number, z: number): Spot {
  if (Math.abs(z) > layout.half + layout.frame) return null;
  if (Math.abs(x - layout.trayX) <= layout.tray / 2 + layout.divider) return { kind: 'off' };
  if (Math.abs(x - layout.barX) <= layout.bar / 2) return { kind: 'bar' };
  for (let field = 0; field < 2; field++) {
    const local = (x - layout.fieldX[field]!) * (layout.flipped ? -1 : 1) + layout.fieldWidth / 2;
    if (local < 0 || local > layout.fieldWidth) continue;
    const column = Math.min(5, Math.floor(local / layout.point)) + field * 6;
    return { kind: 'point', q: z > 0 ? 12 - column : 13 + column };
  }
  return null;
}
