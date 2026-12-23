import { DurableObject } from 'cloudflare:workers';
import { type Conn, Hub } from '../core/hub';
import { renderPage, roomCodeOf, SECURITY_HEADERS } from '../core/page';
import { type SqlDatabase, type SqlRow, SqlStore, type SqlValue } from '../store/sql-store';

interface Env {
  HUB: DurableObjectNamespace<TavlaHub>;
  ASSETS: Fetcher;
}

function openDatabase(storage: DurableObjectStorage): SqlDatabase {
  return {
    all: (sql: string, ...params: SqlValue[]) => storage.sql.exec(sql, ...params).toArray() as SqlRow[],
    run: (sql: string, ...params: SqlValue[]) => {
      storage.sql.exec(sql, ...params);
    },
    transaction: (fn) => storage.transactionSync(fn),
  };
}

/**
 * Bütün lobi ve odalar tek bir Durable Object'te yaşar: tek iş parçacığı,
 * yerleşik kalıcı SQLite ve WebSocket. Bir arkadaş grubu için fazlasıyla yeterli.
 */
export class TavlaHub extends DurableObject<Env> {
  private readonly hub: Hub;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.hub = new Hub(new SqlStore(openDatabase(ctx.storage)), {
      now: Date.now,
      random: Math.random,
      randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
      // Bağlı kimse yokken nesne uyur; durum veritabanında olduğundan bir şey kaybolmaz.
      wakeAt: (at) => {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = at === null ? null : setTimeout(() => this.hub.tick(), Math.max(0, at - Date.now()));
      },
      log: (message, error) => console.error(message, error ?? ''),
    });
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const conn: Conn = this.hub.open(
      (data) => {
        if (server.readyState === WebSocket.OPEN) server.send(data);
      },
      (code, reason) => server.close(code, reason),
    );
    server.addEventListener('message', ({ data }) => {
      if (typeof data === 'string') this.hub.message(conn, data);
    });
    server.addEventListener('close', () => this.hub.closed(conn));
    server.addEventListener('error', () => this.hub.closed(conn));
    return new Response(null, { status: 101, webSocket: client });
  }

  preview(code: string) {
    return this.hub.preview(code);
  }

  stats() {
    return this.hub.stats();
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const hub = env.HUB.get(env.HUB.idFromName('kiraathane'));

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket')
        return new Response('WebSocket bekleniyor', { status: 426 });
      return hub.fetch(request);
    }
    if (url.pathname === '/healthz') return Response.json({ ok: true, ...(await hub.stats()) });

    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
    if (!headers.get('Content-Type')?.startsWith('text/html') || asset.status !== 200)
      return new Response(asset.body, { status: asset.status, headers });

    const code = roomCodeOf(url.pathname);
    const preview = code ? await hub.preview(code) : null;
    headers.delete('ETag');
    headers.delete('Content-Length');
    headers.set('Cache-Control', 'no-cache');
    return new Response(renderPage(await asset.text(), url, preview), { headers });
  },
} satisfies ExportedHandler<Env>;
