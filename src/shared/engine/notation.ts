import { BAR, OFF } from './board';
import type { Move } from './moves';

const pointName = (point: number): string =>
  point === BAR ? 'bar' : point === OFF ? 'topla' : String(point);

/** Hamleleri yaygın tavla gösterimiyle yazar: "24/18 13/11*", "6/4(2)". */
export function formatMoves(moves: readonly Move[]): string {
  // Aynı pulun art arda hamlelerini birleştir: 24/18 18/13 → 24/13 (arada vuruş varsa yazılır).
  const chains: { path: number[]; hits: boolean[] }[] = [];
  for (const move of moves) {
    const chain = chains.find((c) => c.path[c.path.length - 1] === move.from && move.from !== BAR);
    if (chain) {
      chain.path.push(move.to);
      chain.hits.push(move.hit);
    } else {
      chains.push({ path: [move.from, move.to], hits: [move.hit] });
    }
  }
  const texts = chains.map(({ path, hits }) => {
    let text = pointName(path[0]!);
    for (let i = 1; i < path.length; i++) {
      const last = i === path.length - 1;
      if (last || hits[i - 1]) text += `/${pointName(path[i]!)}${hits[i - 1] ? '*' : ''}`;
    }
    return { text, from: path[0]! };
  });
  texts.sort((a, b) => b.from - a.from);
  const grouped: { text: string; count: number }[] = [];
  for (const { text } of texts) {
    const same = grouped.find((g) => g.text === text);
    if (same) same.count++;
    else grouped.push({ text, count: 1 });
  }
  return grouped.map((g) => (g.count > 1 ? `${g.text}(${g.count})` : g.text)).join(' ');
}
