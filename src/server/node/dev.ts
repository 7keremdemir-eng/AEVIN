import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer as createVite, type ViteDevServer } from 'vite';
import { renderPage, roomCodeOf } from '../core/page';
import { createApp, requestUrl } from './app';

/** Tek portta hem oyun sunucusu hem Vite (anında yenileme). */
const port = Number(process.env.PORT ?? 3000);
let vite: ViteDevServer;

const app = createApp({
  database: process.env.DATABASE_PATH ?? resolve('data/dev.db'),
  handler(req, res, hub) {
    const url = requestUrl(req);
    vite.middlewares(req, res, async () => {
      const code = roomCodeOf(url.pathname);
      const source = await readFile(resolve('index.html'), 'utf8');
      const html = await vite.transformIndexHtml(url.pathname, source);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderPage(html, url, code ? hub.preview(code) : null));
    });
  },
});

vite = await createVite({
  appType: 'custom',
  server: { middlewareMode: true, ws: { server: app.server } },
});

app.server.listen(port, () => console.log(`Geliştirme sunucusu → http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    void vite.close();
    void app.close().then(() => process.exit(0));
  });
