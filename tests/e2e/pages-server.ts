import { createServer } from 'node:http';
import { loadStatic, sendAsset } from '../../src/server/node/static';
import { attachBrokers } from '../broker';

/** GitHub Pages gibi: siteyi bir klasör altında, yalnızca dosya olarak sunar. */
const ROOT = '/tavla';
const port = Number(process.env.PORT ?? 4174);
const files = loadStatic('dist/pages');

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url!, 'http://localhost');
  const path = pathname.startsWith(`${ROOT}/`) ? pathname.slice(ROOT.length) : '';
  const file = files.get(path === '/' ? '/index.html' : path);
  if (file) void sendAsset(req, res, file);
  else res.writeHead(404).end('Sayfa yok');
});
attachBrokers(server);
server.listen(port, () => console.log(`Pages sürümü → http://localhost:${port}${ROOT}/`));
