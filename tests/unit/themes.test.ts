import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEMES, themeById } from '../../src/client/board/themes';

/** Rengin parlaklığı (WCAG): 0 siyah, 1 beyaz. */
const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

describe('tahtalar', () => {
  it('her tahtanın ayarlarda gösterilen resmi vardır', () => {
    for (const { id } of THEMES)
      expect(existsSync(new URL(`../../public/themes/${id}.webp`, import.meta.url)), id).toBe(true);
  });

  it('iki oyuncunun pulları renk körü için de ayırt edilir', () => {
    for (const { id, checkers } of THEMES)
      expect(contrast(checkers[0].color, checkers[1].color), id).toBeGreaterThan(4);
  });

  it('Beşiktaş, Galatasaray ve Fenerbahçe tahtaları vardır, bilinmeyen tahta ilkine düşer', () => {
    expect(THEMES.filter((theme) => theme.team).map((theme) => theme.name)).toEqual([
      'Beşiktaş',
      'Galatasaray',
      'Fenerbahçe',
    ]);
    expect(themeById('kaldirilmis')).toBe(THEMES[0]);
  });
});
