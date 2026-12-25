import type { EmblemId } from './emblems';

/** Yüzey malzemeleri: dokuların tamamı kodla üretilir (bkz. bake.ts). */
export type Surface =
  | { kind: 'wood'; dark: string; mid: string; light: string; gloss?: number }
  | { kind: 'felt'; color: string }
  | { kind: 'leather'; color: string }
  | { kind: 'pearl' }
  | { kind: 'metal'; color: string };

export interface CheckerLook {
  color: string;
  /** Damar/mermer dokusunun rengi. */
  vein: string;
  roughness: number;
  /** Pulun yüzüne kakılmış ince halka. */
  ring?: string;
}

export interface BoardTheme {
  id: string;
  name: string;
  /** Takım renklerindeki tahtalar ayarlarda ayrı durur. */
  team?: boolean;
  frame: Surface;
  field: Surface;
  pointA: Surface;
  pointB: Surface;
  inlay: Surface;
  /** Ortadaki duvarın iki yarısı; verilmezse çerçeveyle aynı. */
  bar?: [Surface, Surface];
  hinge?: string;
  /** Alanların ortasındaki desen; verilmezse Selçuklu yıldızı. */
  emblem?: EmblemId;
  tray: Surface;
  table: string;
  checkers: [CheckerLook, CheckerLook];
  /** 2B görünüm ve lobi önizlemesi için düz renkler. */
  flat: {
    field: string;
    frame: string;
    a: string;
    b: string;
    line: string;
    bar?: [string, string];
    tray?: string;
  };
}

const IVORY: CheckerLook = { color: '#f1e6cf', vein: '#d9c49b', roughness: 0.32 };
const EBONY: CheckerLook = { color: '#241c1a', vein: '#3d2c27', roughness: 0.28 };
const OXBLOOD: CheckerLook = { color: '#6d1418', vein: '#8d2526', roughness: 0.28 };
const NAVY: CheckerLook = { color: '#18263f', vein: '#2b426b', roughness: 0.28 };

export const THEMES: readonly BoardTheme[] = [
  {
    id: 'sedef',
    name: 'Sedefli ceviz',
    frame: { kind: 'wood', dark: '#22110a', mid: '#4a2614', light: '#6d3c20', gloss: 0.9 },
    field: { kind: 'wood', dark: '#4b2b17', mid: '#74482a', light: '#91613a' },
    pointA: { kind: 'wood', dark: '#2f140b', mid: '#5c2614', light: '#7a351c' },
    pointB: { kind: 'wood', dark: '#b58446', mid: '#d3a564', light: '#e6c48a' },
    inlay: { kind: 'pearl' },
    tray: { kind: 'felt', color: '#33180f' },
    table: '#2b524a',
    checkers: [IVORY, EBONY],
    flat: { field: '#744829', frame: '#43220f', a: '#57230f', b: '#d0a262', line: '#e9e2d0' },
  },
  {
    id: 'cuha',
    name: 'Yeşil çuha',
    frame: { kind: 'wood', dark: '#2a140b', mid: '#5b2f18', light: '#824a28', gloss: 0.85 },
    field: { kind: 'felt', color: '#1d5a43' },
    pointA: { kind: 'felt', color: '#0f3427' },
    pointB: { kind: 'felt', color: '#d8c79c' },
    inlay: { kind: 'metal', color: '#d8ab58' },
    tray: { kind: 'felt', color: '#123c2d' },
    table: '#4a382c',
    checkers: [IVORY, OXBLOOD],
    flat: { field: '#1e5b44', frame: '#542b16', a: '#103628', b: '#d5c499', line: '#d8ab58' },
  },
  {
    id: 'lacivert',
    name: 'Lacivert deri',
    frame: { kind: 'wood', dark: '#120d0b', mid: '#271c17', light: '#40302a', gloss: 0.8 },
    field: { kind: 'leather', color: '#22345a' },
    pointA: { kind: 'leather', color: '#101b33' },
    pointB: { kind: 'leather', color: '#c08f5d' },
    inlay: { kind: 'metal', color: '#c9ccd2' },
    tray: { kind: 'felt', color: '#16223d' },
    table: '#4b4037',
    checkers: [IVORY, { color: '#a5301f', vein: '#c44c34', roughness: 0.3 }],
    flat: { field: '#23355b', frame: '#241a15', a: '#111c35', b: '#bd8c5a', line: '#c9ccd2' },
  },
  {
    id: 'zeytin',
    name: 'Zeytin ağacı',
    frame: { kind: 'wood', dark: '#5e3a1c', mid: '#8a5a2e', light: '#ad7d47', gloss: 0.7 },
    field: { kind: 'wood', dark: '#b58a55', mid: '#d5ae76', light: '#e8cb99' },
    pointA: { kind: 'wood', dark: '#3b2313', mid: '#5f3a20', light: '#7b5030' },
    pointB: { kind: 'wood', dark: '#8a4526', mid: '#ab5c33', light: '#c47a4a' },
    inlay: { kind: 'wood', dark: '#2a180d', mid: '#3a2212', light: '#4a2d19' },
    tray: { kind: 'felt', color: '#4e3116' },
    table: '#2b5a5c',
    checkers: [{ color: '#fbf6ea', vein: '#e3d8bf', roughness: 0.3 }, NAVY],
    flat: { field: '#d2ab73', frame: '#83552b', a: '#5a371e', b: '#a85a32', line: '#3a2212' },
  },
  {
    id: 'besiktas',
    name: 'Beşiktaş',
    team: true,
    frame: { kind: 'wood', dark: '#040507', mid: '#0f1319', light: '#1f252f', gloss: 0.95 },
    field: { kind: 'leather', color: '#cbd8ee' },
    pointA: { kind: 'leather', color: '#0b0e15' },
    pointB: { kind: 'leather', color: '#6f7a8d' },
    inlay: { kind: 'metal', color: '#c9ccd2' },
    bar: [
      { kind: 'wood', dark: '#040507', mid: '#0f1319', light: '#1f252f', gloss: 0.95 },
      { kind: 'wood', dark: '#bcc8dc', mid: '#d3ddef', light: '#e8effc', gloss: 0.95 },
    ],
    hinge: '#c9ccd2',
    emblem: 'kartal',
    tray: { kind: 'felt', color: '#232833' },
    table: '#363f4e',
    checkers: [
      { color: '#e9effb', vein: '#ced7e6', roughness: 0.3, ring: '#14171d' },
      { color: '#14171d', vein: '#2b303a', roughness: 0.26, ring: '#e9effb' },
    ],
    flat: {
      field: '#d6d4ce',
      frame: '#17181b',
      a: '#131416',
      b: '#83878e',
      line: '#9ea2a9',
      bar: ['#17181b', '#e4e2dc'],
      tray: '#26282c',
    },
  },
  {
    id: 'galatasaray',
    name: 'Galatasaray',
    team: true,
    frame: { kind: 'wood', dark: '#2a0409', mid: '#5c0b18', light: '#7d1524', gloss: 0.9 },
    field: { kind: 'leather', color: '#650519' },
    pointA: { kind: 'leather', color: '#a80d2a' },
    pointB: { kind: 'leather', color: '#ee9f14' },
    inlay: { kind: 'metal', color: '#e0b050' },
    bar: [
      { kind: 'wood', dark: '#c27a0c', mid: '#eda81f', light: '#ffc74a', gloss: 0.9 },
      { kind: 'wood', dark: '#5e0716', mid: '#980f28', light: '#b81d38', gloss: 0.9 },
    ],
    emblem: 'aslan',
    tray: { kind: 'felt', color: '#2c060d' },
    table: '#3c2a20',
    checkers: [
      { color: '#ffc22e', vein: '#eaa31a', roughness: 0.3, ring: '#8f1127' },
      { color: '#b3122e', vein: '#cc2a40', roughness: 0.28, ring: '#ffc22e' },
    ],
    flat: {
      field: '#4d0c18',
      frame: '#5c0b18',
      a: '#9c122a',
      b: '#eaa520',
      line: '#e0b050',
      bar: ['#e9a51f', '#980f28'],
    },
  },
  {
    id: 'fenerbahce',
    name: 'Fenerbahçe',
    team: true,
    frame: { kind: 'wood', dark: '#050b1c', mid: '#0e1d44', light: '#1a2f63', gloss: 0.9 },
    field: { kind: 'leather', color: '#17357c' },
    pointA: { kind: 'leather', color: '#061650' },
    pointB: { kind: 'leather', color: '#f2d40f' },
    inlay: { kind: 'metal', color: '#e6c65a' },
    bar: [
      { kind: 'wood', dark: '#c9a80a', mid: '#f0d313', light: '#ffe94a', gloss: 0.9 },
      { kind: 'wood', dark: '#071230', mid: '#12275e', light: '#1f3c80', gloss: 0.9 },
    ],
    emblem: 'kanarya',
    tray: { kind: 'felt', color: '#0a1636' },
    table: '#27303f',
    checkers: [
      { color: '#ffe21a', vein: '#ecc90a', roughness: 0.3, ring: '#10265c' },
      { color: '#12275e', vein: '#23408a', roughness: 0.28, ring: '#ffe21a' },
    ],
    flat: {
      field: '#1f3f86',
      frame: '#0e1d44',
      a: '#0b1c47',
      b: '#eccf12',
      line: '#e6c65a',
      bar: ['#eccf12', '#12275e'],
    },
  },
];

export const themeById = (id: string): BoardTheme => THEMES.find((t) => t.id === id) ?? THEMES[0]!;
