import { type Board, OFF, other, type Side } from '../shared/engine';
import type { RoomRules } from '../shared/options';
import { createSparse, encodeFeatures, INPUTS } from './features';
import { HIDDEN, WEIGHTS } from './weights';

const OUTPUTS = 5;

/** Zar atacak tarafın gözünden olasılıklar. */
export interface Outcome {
  win: number;
  winGammon: number;
  winBackgammon: number;
  loseGammon: number;
  loseBackgammon: number;
}

interface Layers {
  w1: Float32Array;
  b1: Float32Array;
  w2: Float32Array;
  b2: Float32Array;
}

let layers: Layers | null = null;

/** Ağırlıklar int16 + katman ölçeği olarak base64 saklanır; ilk kullanımda açılır. */
function load(): Layers {
  if (layers) return layers;
  const text = atob(WEIGHTS);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const read = (length: number): Float32Array => {
    const scale = view.getFloat32(offset, true);
    offset += 4;
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++, offset += 2) out[i] = view.getInt16(offset, true) * scale;
    return out;
  };
  layers = {
    w1: read(INPUTS * HIDDEN),
    b1: read(HIDDEN),
    w2: read(HIDDEN * OUTPUTS),
    b2: read(OUTPUTS),
  };
  return layers;
}

const input = createSparse();
const hidden = new Float32Array(HIDDEN);
const output = new Float32Array(OUTPUTS);

/** Ağın ham çıktısı (maskesiz): doğrulama testleri de bunu kullanır. */
export function rawOutputs(board: Board, side: Side): Float32Array {
  const { w1, b1, w2, b2 } = load();
  encodeFeatures(board, side, input);
  hidden.set(b1);
  for (let k = 0; k < input.n; k++) {
    const v = input.val[k]!;
    const row = input.idx[k]! * HIDDEN;
    for (let j = 0; j < HIDDEN; j++) hidden[j]! += v * w1[row + j]!;
  }
  for (let o = 0; o < OUTPUTS; o++) {
    let z = b2[o]!;
    const row = o * HIDDEN;
    for (let j = 0; j < HIDDEN; j++) {
      const h = hidden[j]!;
      if (h > 0) z += w2[row + j]! * h;
    }
    output[o] = 1 / (1 + Math.exp(-z));
  }
  return output;
}

export function evaluate(board: Board, side: Side): Outcome {
  const o = rawOutputs(board, side);
  const canWinGammon = board[other(side) * 26 + OFF] === 0;
  const canLoseGammon = board[side * 26 + OFF] === 0;
  const win = o[0]!;
  const winGammon = canWinGammon ? Math.min(o[1]!, win) : 0;
  const loseGammon = canLoseGammon ? Math.min(o[3]!, 1 - win) : 0;
  return {
    win,
    winGammon,
    winBackgammon: Math.min(o[2]!, winGammon),
    loseGammon,
    loseBackgammon: Math.min(o[4]!, loseGammon),
  };
}

/** Beklenen puan: tek oyun 1, mars 2, kuralda varsa katmerli mars 3. */
export const equity = (o: Outcome, { tripleGame }: Pick<RoomRules, 'tripleGame'>): number =>
  2 * o.win - 1 + o.winGammon - o.loseGammon + (tripleGame ? o.winBackgammon - o.loseBackgammon : 0);
