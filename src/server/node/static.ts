import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt']);

const brotli = promisify(brotliCompress);
const zip = promisify(gzip);

interface Asset {
  body: Buffer;
  type: string;
  etag: string;
  compressible: boolean;
  immutable: boolean;
  /** Sıkıştırılmış hâller ilk istekte üretilip saklanır. */
  encoded: Map<string, Promise<Buffer>>;
}

export type StaticFiles = Map<string, Asset>;

export function loadStatic(root: string): StaticFiles {
  const files: StaticFiles = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const url = `/${relative(root, path).split(sep).join('/')}`;
    const body = readFileSync(path);
    const ext = extname(path);
    files.set(url, {
      body,
      type: TYPES[ext] ?? 'application/octet-stream',
      etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 20)}"`,
      compressible: COMPRESSIBLE.has(ext) && body.length > 1024,
      immutable: url.startsWith('/assets/'),
      encoded: new Map(),
    });
  }
  return files;
}

function encode(asset: Asset, encoding: 'br' | 'gzip'): Promise<Buffer> {
  let job = asset.encoded.get(encoding);
  if (!job) {
    job =
      encoding === 'br'
        ? brotli(asset.body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })
        : zip(asset.body, { level: 9 });
    asset.encoded.set(encoding, job);
  }
  return job;
}

export async function sendAsset(req: IncomingMessage, res: ServerResponse, asset: Asset): Promise<void> {
  res.setHeader('ETag', asset.etag);
  res.setHeader('Cache-Control', asset.immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (req.headers['if-none-match'] === asset.etag) {
    res.writeHead(304).end();
    return;
  }
  res.setHeader('Content-Type', asset.type);
  let { body } = asset;
  if (asset.compressible) {
    res.setHeader('Vary', 'Accept-Encoding');
    const accepts = String(req.headers['accept-encoding'] ?? '');
    const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
    if (encoding) {
      body = await encode(asset, encoding);
      res.setHeader('Content-Encoding', encoding);
    }
  }
  res.setHeader('Content-Length', body.length);
  res.writeHead(200).end(req.method === 'HEAD' ? undefined : body);
}
