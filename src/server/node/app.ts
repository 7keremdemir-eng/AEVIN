import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer } from 'ws';
import { Hub } from '../core/hub';
import { SqlStore } from '../store/sql-store';
import { openDatabase } from './sqlite';

const MAX_CONNECTIONS = 2000;
/** Yavaş bir istemci belleği şişirmesin: bu kadar veri birikirse bağlantı kesilir. */
const MAX_BUFFERED = 1024 * 1024;

export interface App {
  server: Server;
  hub: Hub;
  close(): Promise<void>;
}

export type Handler = (req: IncomingMessage, res: ServerResponse, hub: Hub) => void | Promise<void>;

/** İsteğin dışarıdan görünen adresi (ters vekil arkasında da doğru). */
export function requestUrl(req: IncomingMessage): URL {
  const first = (value: string | string[] | undefined) =>
    String(value ?? '')
      .split(',')[0]!
      .trim();
  const protocol = first(req.headers['x-forwarded-proto']) || 'http';
  const host = first(req.headers['x-forwarded-host']) || req.headers.host || 'localhost';
  try {
    return new URL(req.url ?? '/', `${protocol}://${host}`);
  } catch {
    return new URL('/', 'http://localhost');
  }
}

export function createApp(options: { database: string; handler: Handler }): App {
  const db = openDatabase(options.database);
  let timer: NodeJS.Timeout | null = null;
  const hub: Hub = new Hub(new SqlStore(db), {
    now: Date.now,
    random: Math.random,
    randomBytes: (n) => new Uint8Array(randomBytes(n)),
    wakeAt(at) {
      if (timer) clearTimeout(timer);
      timer =
        at === null
          ? null
          : setTimeout(() => hub.tick(), Math.max(0, Math.min(at - Date.now(), 2 ** 31 - 1)));
    },
    log: (message, error) => console.error(`[tavla] ${message}`, error ?? ''),
  });

  const server = createServer((req, res) => {
    const { pathname } = requestUrl(req);
    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, ...hub.stats() }));
      return;
    }
    Promise.resolve(options.handler(req, res, hub)).catch((error) => {
      console.error('[tavla] İstek işlenemedi', error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });
  // Kimlik çerezle değil ilk mesajdaki anahtarla doğrulandığından siteler arası
  // istek sahteciliği mümkün değildir; ayrıca Origin denetimi gerekmez.
  server.on('upgrade', (req, socket, head) => {
    if (requestUrl(req).pathname !== '/ws') return;
    if (sockets.clients.size >= MAX_CONNECTIONS) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      const conn = hub.open(
        (data) => {
          if (ws.readyState !== ws.OPEN) return;
          if (ws.bufferedAmount > MAX_BUFFERED) ws.terminate();
          else ws.send(data);
        },
        (code, reason) => ws.close(code, reason),
      );
      ws.on('message', (data, isBinary) => {
        if (!isBinary) hub.message(conn, data.toString());
      });
      ws.on('close', () => hub.closed(conn));
      ws.on('error', () => ws.terminate());
    });
  });

  return {
    server,
    hub,
    async close() {
      if (timer) clearTimeout(timer);
      // 1012: hizmet yeniden başlıyor → istemciler hemen yeniden bağlanmayı dener.
      for (const ws of sockets.clients) ws.close(1012, 'Sunucu yenileniyor');
      server.close();
      server.closeIdleConnections();
      await new Promise((resolve) => setTimeout(resolve, 300));
      for (const ws of sockets.clients) ws.terminate();
      if (timer) clearTimeout(timer);
      db.close();
    },
  };
}
