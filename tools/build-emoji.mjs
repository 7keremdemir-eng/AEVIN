// Fluent Emoji (MIT, Microsoft) setinden kullandıklarımızı 224 px WebP'ye çevirir.
//   node tools/build-emoji.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { icons } = require('@iconify-json/fluent-emoji/icons.json');

const SIZE = 224;
const SOURCES = {
  // avatarlar
  lion: 'lion',
  wolf: 'wolf',
  fox: 'fox',
  bear: 'bear',
  panda: 'panda',
  tiger: 'tiger-face',
  cat: 'cat-face',
  dog: 'dog-face',
  owl: 'owl',
  eagle: 'eagle',
  rooster: 'rooster',
  frog: 'frog',
  octopus: 'octopus',
  penguin: 'penguin',
  monkey: 'monkey-face',
  unicorn: 'unicorn',
  dragon: 'dragon-face',
  ghost: 'ghost',
  robot: 'robot',
  alien: 'alien',
  ninja: 'ninja',
  detective: 'detective',
  tophat: 'top-hat',
  sunglasses: 'smiling-face-with-sunglasses',
  pepper: 'hot-pepper',
  lemon: 'lemon',
  football: 'soccer-ball',
  crown: 'crown',
  nazar: 'nazar-amulet',
  // tepkiler
  joy: 'face-with-tears-of-joy',
  cool: 'smiling-face-with-sunglasses',
  love: 'smiling-face-with-heart-eyes',
  clap: 'clapping-hands',
  fire: 'fire',
  party: 'partying-face',
  think: 'thinking-face',
  shock: 'face-screaming-in-fear',
  cry: 'loudly-crying-face',
  angry: 'pouting-face',
  sleep: 'sleeping-face',
  pray: 'folded-hands',
  eyes: 'eyes',
  clown: 'clown-face',
  muscle: 'flexed-biceps',
  skull: 'skull',
  // şakalar
  tomato: 'tomato',
  egg: 'egg',
  friedegg: 'cooking',
  slipper: 'thong-sandal',
  rose: 'rose',
  ice: 'ice',
  turtle: 'turtle',
  chicken: 'chicken',
  kiss: 'kiss-mark',
  // arayüz
  trophy: 'trophy',
};

const tea = readFileSync(new URL('./assets/tea.svg', import.meta.url), 'utf8');
const list = Object.entries(SOURCES).map(([id, name]) => {
  const icon = icons[name];
  if (!icon) throw new Error(`Simge yok: ${name}`);
  return [
    id,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${SIZE}" height="${SIZE}">${icon.body}</svg>`,
  ];
});
for (const id of ['tea', 'teacup'])
  list.push([id, tea.replace('<svg ', `<svg width="${SIZE}" height="${SIZE}" `)]);

const target = new URL('../public/emoji/', import.meta.url);
mkdirSync(target, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
const images = await page.evaluate(
  ([items, size]) =>
    Promise.all(
      items.map(async ([id, svg]) => {
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(image, 0, 0, size, size);
        return [id, canvas.toDataURL('image/webp', 0.88)];
      }),
    ),
  [list, SIZE],
);
await browser.close();
let total = 0;
for (const [id, url] of images) {
  const data = Buffer.from(url.split(',')[1], 'base64');
  total += data.length;
  writeFileSync(new URL(`${id}.webp`, target), data);
}
console.log(`${images.length} görsel, ${(total / 1024).toFixed(0)} kB`);
