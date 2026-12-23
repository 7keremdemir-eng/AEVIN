import { existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPage, roomCodeOf, SECURITY_HEADERS } from '../core/page';
import { createApp, requestUrl } from './app';
import { loadStatic, sendAsset } from './static';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.env.STATIC_DIR ?? join(here, '../client'));
if (!existsSync(join(root, 'index.html'))) {
  console.error(`Arayüz derlenmemiş (${root}). Önce "npm run build" çalıştırın.`);
  process.exit(1);
}

const files = loadStatic(root);
const page = files.get('/index.html')!.body.toString('utf8');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

const app = createApp({
  database: process.env.DATABASE_PATH ?? resolve('data/tavla.db'),
  async handler(req, res, hub) {
    const url = requestUrl(req);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const asset = url.pathname === '/index.html' ? undefined : files.get(url.pathname);
    if (asset) {
      await sendAsset(req, res, asset);
      return;
    }
    if (extname(url.pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bulunamadı');
      return;
    }
    const code = roomCodeOf(url.pathname);
    const html = renderPage(page, url, code ? hub.preview(code) : null);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : html);
  },
});

app.server.listen(port, host, () => {
  console.log(`Tavla hazır → http://localhost:${port}`);
});

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (closing) process.exit(1);
    closing = true;
    console.log('Kapanıyor; süren maçlar kaydedildi.');
    app.close().then(() => process.exit(0));
  });
}
