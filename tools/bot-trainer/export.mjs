// Eğitilmiş ağı (float32 .bin) int16'ya sıkıştırıp src/bot/weights.ts olarak yazar.
//   node tools/bot-trainer/export.mjs net.bin src/bot/weights.ts
import { readFileSync, writeFileSync } from 'node:fs';

const [, , source, target] = process.argv;
const buffer = readFileSync(source);
const [inputs, hidden, outputs] = new Int32Array(
  buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + 12),
);
const floats = new Float32Array(
  buffer.buffer.slice(buffer.byteOffset + 12, buffer.byteOffset + buffer.length),
);
const sizes = [inputs * hidden, hidden, hidden * outputs, outputs];
const parts = [];
let offset = 0;
for (const size of sizes) {
  const slice = floats.subarray(offset, offset + size);
  offset += size;
  const peak = slice.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  const scale = peak / 32767;
  const out = Buffer.alloc(4 + size * 2);
  out.writeFloatLE(scale, 0);
  for (const [i, v] of slice.entries()) out.writeInt16LE(Math.round(v / scale), 4 + i * 2);
  parts.push(out);
}
if (offset !== floats.length) throw new Error('Boyut uyuşmuyor');
writeFileSync(
  target,
  `// Otomatik üretildi: tools/bot-trainer — elle düzenlemeyin.\nexport const HIDDEN = ${hidden};\nexport const WEIGHTS =\n  '${Buffer.concat(parts).toString('base64')}';\n`,
);
console.log(`${target}: ${inputs}×${hidden}×${outputs}`);
