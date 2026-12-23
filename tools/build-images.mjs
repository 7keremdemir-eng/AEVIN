/**
 * public/icons/icon.svg ve public/hero.webp'den uygulama simgelerini ve
 * paylaşım görselini (og.jpg) üretir: node tools/build-images.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const root = new URL('../public/', import.meta.url);
const data = (path, type) => `data:${type};base64,${readFileSync(new URL(path, root)).toString('base64')}`;
const icon = data('icons/icon.svg', 'image/svg+xml');
const font = `data:font/woff2;base64,${readFileSync(
  new URL(
    '../node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2',
    import.meta.url,
  ),
).toString('base64')}`;

const browser = await chromium.launch();

async function render(path, width, height, body, options = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(
    `<style>*{margin:0}body{width:${width}px;height:${height}px;overflow:hidden}</style>${body}`,
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(100);
  writeFileSync(new URL(path, root), await page.screenshot({ omitBackground: true, ...options }));
  await page.close();
}

const image = (size) => `<img src="${icon}" width="${size}" height="${size}" style="display:block">`;
for (const size of [32, 192, 512]) await render(`icons/icon-${size}.png`, size, size, image(size));
// iOS köşeleri kendi yuvarlar, Android maskesi kenarları kırpar: zemin taşırılır.
const bleed = (size, scale) =>
  `<body style="background:#14221f;display:grid;place-items:center">${image(size * scale)}</body>`;
await render('icons/apple-touch-icon.png', 180, 180, bleed(180, 0.94));
await render('icons/maskable-512.png', 512, 512, bleed(512, 0.72));

await render(
  'og.jpg',
  1200,
  630,
  `<style>@font-face{font-family:A;src:url(${font});font-weight:100 900;font-stretch:62% 125%}</style>
  <body style="background:#0d1715;color:#f4ecdd;font-family:A">
    <img src="${data('hero.webp', 'image/webp')}" style="position:absolute;right:-70px;top:-60px;width:1130px;mask-image:linear-gradient(90deg,transparent 4%,#000 48%)">
    <svg viewBox="0 0 98 22" width="236" style="position:absolute;left:64px;top:60px" fill="#f4ecdd">
      <path d="M0 0h18v5H11.6v17H6.4V5H0z"/><path d="M26 0 36.5 22h-21z" fill="#dd4d30"/><path d="M36.5 0h21L47 22z"/>
      <path d="M61 0h5.2v17H77v5H61z"/><path d="M87.5 0 98 22H77z" fill="#dd4d30"/>
    </svg>
    <h1 style="position:absolute;left:60px;bottom:58px;font-size:74px;line-height:1.04;white-space:nowrap;font-weight:780;font-stretch:112%;letter-spacing:-1.5px;text-shadow:0 2px 24px #0d1715">Masa hazır,<br>gel oynayalım.</h1>
  </body>`,
  { type: 'jpeg', quality: 86, omitBackground: false },
);
await browser.close();
