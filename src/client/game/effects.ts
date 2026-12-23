import { PRANKS, type PrankId } from '../../shared/social';
import { asset } from '../base';
import { type SoundName, sound } from '../sound/sound';
import type { Effect } from './table';

/**
 * Tepkiler ve şakalar: DOM üstünde kısa animasyonlar. Hedefteki oyuncu kendi
 * ekranında domatesi yüzüne yer, diğerleri kartına isabet ettiğini görür.
 */

interface Point {
  x: number;
  y: number;
}

const center = (rect: DOMRect): Point => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const between = (min: number, max: number) => min + Math.random() * (max - min);

const seatRect = (side: number): DOMRect | undefined =>
  document.querySelector(`[data-seat="${side}"] .avatar`)?.getBoundingClientRect();

function sprite(layer: HTMLElement, id: string, size: number): HTMLImageElement {
  const image = new Image(size, size);
  image.src = asset(`emoji/${id}.webp`);
  image.alt = '';
  image.className = 'fx-sprite';
  image.style.width = image.style.height = `${size}px`;
  layer.append(image);
  return image;
}

/** Nesneyi bir yay çizerek uçurur; vardığı an biter. */
function fly(
  node: HTMLElement,
  from: Point,
  to: Point,
  size: number,
  ms: number,
  turns: number,
): Promise<unknown> {
  const height = Math.min(260, 90 + Math.hypot(to.x - from.x, to.y - from.y) * 0.25);
  const steps = 14;
  const frames = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const x = from.x + (to.x - from.x) * t - size / 2;
    const y = from.y + (to.y - from.y) * t - height * 4 * t * (1 - t) - size / 2;
    return { transform: `translate(${x}px, ${y}px) rotate(${turns * 360 * t}deg) scale(${0.5 + 0.7 * t})` };
  });
  return node.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' }).finished;
}

// ------------------------------------------------------------- leke

/**
 * Çarpınca dağılmış leke: ortada bir yığın, dışa doğru ucu damla damla biten
 * kollar, etrafa sıçrayanlar ve aşağı süzülenler. Hepsi aynı renkte olduğu
 * için tek parça görünür.
 */
function splatter(size: number, body: string, shine: string, detail: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'fx-splat';
  box.style.width = box.style.height = `${size}px`;
  const arms = Array.from({ length: 15 }, (_, i) => {
    const angle = ((i + between(-0.35, 0.35)) / 15) * Math.PI * 2;
    const reach = i % 3 === 0 ? between(82, 112) : between(54, 80);
    const width = between(9, 21);
    const [x, y] = [Math.cos(angle) * reach, Math.sin(angle) * reach];
    return `<path d="M0 0L${x} ${y}" stroke-width="${width}"/><circle cx="${x}" cy="${y}" r="${width * between(0.55, 0.85)}"/>`;
  }).join('');
  const drops = Array.from({ length: 13 }, () => {
    const angle = between(0, Math.PI * 2);
    const r = between(92, 126);
    return `<circle cx="${Math.cos(angle) * r}" cy="${Math.sin(angle) * r}" r="${between(1.5, 6)}"/>`;
  }).join('');
  const drips = Array.from({ length: 5 }, (_, i) => {
    const x = (i - 2) * 21 + between(-7, 7);
    const width = between(6, 11);
    return `<rect class="fx-drip" x="${x - width / 2}" y="20" width="${width}" height="${between(55, 105)}" rx="${width / 2}" style="animation-delay:${between(120, 420)}ms"/>`;
  }).join('');
  box.innerHTML = `<svg viewBox="-130 -130 260 260" width="100%" height="100%"><g fill="${body}" stroke-linecap="round"><g stroke="${body}">${arms}</g>${drops}${drips}<circle r="52"/></g><path d="M-34 -14Q-26 -40 4 -40" fill="none" stroke="${shine}" stroke-width="7" stroke-linecap="round" opacity=".6"/>${detail}</svg>`;
  return box;
}

/** Domatesin çekirdekleri. */
const seeds = () =>
  Array.from({ length: 9 }, () => {
    const angle = between(0, Math.PI * 2);
    const r = between(8, 58);
    const [x, y] = [Math.cos(angle) * r, Math.sin(angle) * r];
    return `<ellipse cx="${x}" cy="${y}" rx="4.6" ry="2.7" transform="rotate(${between(0, 180)} ${x} ${y})" fill="#f7cf73"/>`;
  }).join('');

const YOLK =
  '<circle r="24" fill="#f6b21b"/><ellipse cx="-8" cy="-9" rx="7" ry="5" fill="#fff" opacity=".75"/>';

async function splat(layer: HTMLElement, at: Point, size: number, kind: 'tomato' | 'egg', hold: number) {
  const node =
    kind === 'tomato'
      ? splatter(size, '#c62a1a', '#f78a72', seeds())
      : splatter(size, 'rgb(250 246 232 / 0.94)', '#ffffff', YOLK);
  node.style.left = `${at.x}px`;
  node.style.top = `${at.y}px`;
  layer.append(node);
  await node.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.2)' },
      { transform: 'translate(-50%, -50%) scale(1.12)', offset: 0.6 },
      { transform: 'translate(-50%, -50%) scale(1)' },
    ],
    { duration: 170, easing: 'ease-out', fill: 'forwards' },
  ).finished;
  await wait(hold);
  await node.animate([{ opacity: 1 }, { opacity: 0, translate: '0 40px' }], {
    duration: 900,
    fill: 'forwards',
  }).finished;
}

// ------------------------------------------------------------- isabet

/** Vurulan oyuncunun kartını (hedef bensem bütün masayı) sarsar. */
function shake(side: number, mine: boolean): void {
  const node = document.querySelector(mine ? '.room' : `[data-seat="${side}"]`);
  const px = mine ? 9 : 6;
  node?.animate(
    [0, -px, px * 0.8, -px * 0.5, px * 0.3, 0].map((x) => ({ translate: `${x}px ${x / 3}px` })),
    { duration: 380, easing: 'ease-out' },
  );
}

async function burst(
  layer: HTMLElement,
  at: Point,
  id: string,
  count: number,
  spread: number,
): Promise<void> {
  await Promise.all(
    Array.from({ length: count }, async () => {
      const size = between(18, 34);
      const node = sprite(layer, id, size);
      const angle = between(0, Math.PI * 2);
      const distance = between(0.4, 1) * spread;
      const x = at.x - size / 2;
      const y = at.y - size / 2;
      await node.animate(
        [
          { transform: `translate(${x}px, ${y}px) scale(0.3)`, opacity: 1 },
          {
            transform: `translate(${x + Math.cos(angle) * distance}px, ${y + Math.sin(angle) * distance}px) rotate(${between(-180, 180)}deg)`,
            opacity: 1,
            offset: 0.5,
          },
          {
            transform: `translate(${x + Math.cos(angle) * distance}px, ${y + Math.sin(angle) * distance + 90}px) rotate(${between(-260, 260)}deg)`,
            opacity: 0,
          },
        ],
        { duration: between(900, 1400), easing: 'cubic-bezier(.1,.7,.4,1)', fill: 'forwards' },
      ).finished;
      node.remove();
    }),
  );
}

/** Nesne hedefte büyüyüp kısa süre kalır, sonra söner. */
async function linger(
  node: HTMLElement,
  at: Point,
  size: number,
  scale: number,
  hold: number,
): Promise<void> {
  const still = `translate(${at.x - size / 2}px, ${at.y - size / 2}px)`;
  await node.animate(
    [
      { transform: `${still} scale(1.2)` },
      { transform: `${still} scale(${scale})` },
      { transform: `${still} scale(${scale * 0.92})` },
    ],
    { duration: 320, easing: 'ease-out', fill: 'forwards' },
  ).finished;
  await wait(hold);
  await node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, fill: 'forwards' }).finished;
}

const cross = async (
  layer: HTMLElement,
  id: PrankId,
  ms: number,
  size: number,
  hop: number,
  voice: SoundName,
) => {
  const node = sprite(layer, id, size);
  const width = innerWidth + size * 2;
  const y = innerHeight * between(0.45, 0.68);
  const steps = 24;
  const timer = setInterval(() => sound.play(voice), Math.max(700, ms / 4));
  sound.play(voice);
  // Emojiler sola bakar; bu yüzden sağdan sola geçerler.
  await node.animate(
    Array.from({ length: steps + 1 }, (_, i) => ({
      transform: `translate(${innerWidth + size - (width * i) / steps}px, ${y - (i % 2) * hop}px) rotate(${i % 2 ? -7 : 7}deg)`,
    })),
    { duration: ms, easing: 'linear', fill: 'forwards' },
  ).finished;
  clearInterval(timer);
  node.remove();
};

const HITS: Partial<Record<PrankId, SoundName>> = {
  tomato: 'splat',
  egg: 'crack',
  slipper: 'slap',
  tea: 'glass',
  rose: 'chime',
  nazar: 'chime',
  ice: 'glass',
  kiss: 'smooch',
};

async function prank(
  layer: HTMLElement,
  effect: Extract<Effect, { kind: 'prank' }>,
  mine: boolean,
): Promise<void> {
  const { id, target, side } = effect;
  if (id === 'turtle') return cross(layer, id, 7000, mine ? 150 : 96, 3, 'bloop');
  if (id === 'chicken') return cross(layer, id, 2600, mine ? 150 : 96, 26, 'cluck');

  const card = seatRect(target);
  if (!card) return;
  const origin = side === null ? undefined : seatRect(side);
  const from = origin ? center(origin) : { x: innerWidth * 0.5, y: innerHeight + 60 };
  // Hedef bensem ekranımın ortasına gelir, değilse oyuncunun kartına.
  const to = mine
    ? { x: innerWidth * between(0.36, 0.6), y: innerHeight * between(0.36, 0.52) }
    : center(card);
  const size = 72;
  const node = sprite(layer, id, size);
  const gentle = id === 'rose' || id === 'tea' || id === 'nazar' || id === 'kiss';
  sound.play('throw');
  await fly(node, from, to, size, gentle ? 850 : 560, gentle ? 0 : id === 'slipper' ? 3 : 2);
  const voice = HITS[id];
  if (voice) sound.play(voice);

  switch (id) {
    case 'tomato':
    case 'egg':
      node.remove();
      shake(target, mine);
      await splat(layer, to, mine ? Math.min(innerWidth, innerHeight) * 0.85 : 170, id, mine ? 1700 : 1300);
      return;
    case 'slipper':
      shake(target, mine);
      await linger(node, to, size, mine ? 3 : 1.5, 250);
      return;
    case 'ice': {
      const frost = document.createElement('div');
      frost.className = 'fx-frost';
      const rect = document
        .querySelector(mine ? '.room' : `[data-seat="${target}"]`)!
        .getBoundingClientRect();
      Object.assign(frost.style, {
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
      layer.append(frost);
      await linger(node, to, size, mine ? 2.4 : 1.4, 1500);
      await frost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: 'forwards' }).finished;
      return;
    }
    case 'rose':
      await Promise.all([
        burst(layer, to, 'rose', 9, mine ? 220 : 110),
        linger(node, to, size, mine ? 2 : 1.3, 700),
      ]);
      return;
    case 'kiss':
      await Promise.all([
        burst(layer, to, 'heart', 9, mine ? 200 : 100),
        linger(node, to, size, mine ? 2.6 : 1.5, 700),
      ]);
      return;
    default:
      await linger(node, to, size, mine ? 2.4 : 1.5, 1100);
  }
}

async function react(layer: HTMLElement, id: string, side: number | null, name: string): Promise<void> {
  const card = side === null ? undefined : seatRect(side);
  const size = side === null ? 44 : 84;
  // İzleyicilerin tepkisi sağ alttan süzülür, oyuncununki kartından tahtaya fırlar.
  const start = card ? center(card) : { x: innerWidth - between(70, 210), y: innerHeight - 110 };
  const lift = card ? (start.y > innerHeight / 2 ? -150 : 130) : -between(200, 320);
  const drift = card ? (start.x > innerWidth / 2 ? -between(90, 150) : between(70, 130)) : between(-40, 40);
  const box = document.createElement('div');
  box.className = 'fx-react';
  box.append(sprite(box, id, size));
  if (side === null) {
    const label = document.createElement('span');
    label.textContent = name;
    box.append(label);
  }
  layer.append(box);
  sound.play('bloop', 0.4);
  const at = (x: number, y: number, scale: number) =>
    `translate(${start.x + x - size / 2}px, ${start.y + y - size / 2}px) scale(${scale})`;
  await box.animate(
    [
      { transform: at(0, 0, 0.2), opacity: 0 },
      { transform: at(drift * 0.6, lift * 0.7, 1.25), opacity: 1, offset: 0.16 },
      { transform: at(drift * 0.7, lift * 0.8, 1), opacity: 1, offset: 0.26 },
      { transform: at(drift, lift, 1), opacity: 1, offset: 0.8 },
      { transform: at(drift, lift * 1.25, 0.8), opacity: 0 },
    ],
    { duration: 2300, easing: 'ease-out', fill: 'forwards' },
  ).finished;
}

/** "Zeynep domates fırlattı": şakayı kimin yaptığı, özellikle izleyiciler atınca anlaşılsın. */
function caption(layer: HTMLElement, text: string, row: number): void {
  const stage = document.querySelector('.stage')!.getBoundingClientRect();
  const node = document.createElement('p');
  node.className = 'fx-caption';
  node.textContent = text;
  node.style.left = `${stage.left + stage.width / 2}px`;
  node.style.top = `${stage.top + 10 + row * 36}px`;
  layer.append(node);
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Efekti oynatır; bitince ekranda iz bırakmaz. */
export async function playEffect(root: HTMLElement, effect: Effect, mySeat: number | null): Promise<void> {
  // Aynı anda onlarca izleyici tepki verirse ekran boğulmasın.
  if (document.hidden || root.childElementCount > 14) return;
  const { id, user } = effect;
  const layer = document.createElement('div');
  const row = root.childElementCount % 4;
  root.append(layer);
  try {
    if (effect.kind === 'react') return await react(layer, id, effect.side, user.name);
    caption(layer, `${user.name} ${PRANKS.find((p) => p.id === id)?.text}`, row);
    if (calm.matches) await react(layer, id, effect.target, user.name);
    else await prank(layer, effect, effect.target === mySeat);
  } finally {
    layer.remove();
  }
}
