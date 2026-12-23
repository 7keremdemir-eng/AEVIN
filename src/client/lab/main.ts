import '@fontsource-variable/archivo/wdth.css';
import { decodeBoard, INITIAL_BOARD, type Side } from '../../shared/engine';
import { FlatBoard } from '../board/flat';
import { BoardScene } from '../board/scene';

/**
 * Tahta atölyesi: yalnızca geliştirmede açılır (`npx vite` → /lab.html).
 * Tema denemek ve tanıtım görsellerini üretmek için kullanılır.
 */
const query = new URLSearchParams(location.search);
const flag = (name: string) => query.get(name) === '1';
const inset = Number(query.get('inset') ?? 24);

const scene = new (flag('flat') ? FlatBoard : BoardScene)(
  document.getElementById('stage')!,
  {
    theme: query.get('theme') ?? 'sedef',
    bottom: (Number(query.get('bottom') ?? 0) as Side) || 0,
    flipped: flag('flipped'),
    compact: flag('compact'),
    insets: { top: inset, right: inset, bottom: inset, left: inset },
    quality: flag('low') ? 'low' : 'high',
  },
  {
    canDrag: () => true,
    onTap: (spot) => console.log('tap', JSON.stringify(spot)),
    onDragStart: () => {},
    onDrop: () => false,
    onLayout: () => {},
    onSound: () => {},
    onLost: () => console.warn('bağlam kayboldu'),
  },
);
scene.setPosition(decodeBoard(query.get('board') ?? INITIAL_BOARD));
addEventListener('resize', () => scene.resize());

declare global {
  interface Window {
    lab: BoardScene | FlatBoard;
  }
}
window.lab = scene;
