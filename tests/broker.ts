import type { Server } from 'node:http';
import { Aedes } from 'aedes';
import { createWebSocketStream, WebSocketServer } from 'ws';

/**
 * Herkese açık aktarıcıların yerine geçen gerçek bir MQTT aracısı. Her adres
 * ayrı bir aracıdır; testler birbirinin kıraathanesine karışmaz.
 * `?kapali=9000` eklenen adres ilk 9 saniye kimseyi kabul etmez; `?sinir=10`
 * eklenen, bir saniyede aynı kişiden gelen onuncudan sonraki mesajları atar.
 */
export function attachBrokers(server: Server): void {
  const brokers = new Map<string, Promise<Aedes>>();
  const firstSeen = new Map<string, number>();
  const sockets = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const { pathname: path, searchParams } = new URL(request.url!, 'ws://localhost');
    const since = firstSeen.get(path) ?? Date.now();
    firstSeen.set(path, since);
    const closed = Date.now() - since < Number(searchParams.get('kapali') ?? 0);
    if (closed || !path.startsWith('/aktarici/')) {
      socket.destroy();
      return;
    }
    const limit = Number(searchParams.get('sinir') ?? Infinity);
    const broker = brokers.get(path) ?? createBroker(limit);
    brokers.set(path, broker);
    sockets.handleUpgrade(request, socket, head, async (ws) => {
      const stream = createWebSocketStream(ws);
      stream.on('error', () => {});
      (await broker).handle(stream);
    });
  });
}

async function createBroker(limit: number): Promise<Aedes> {
  const broker = await Aedes.createBroker();
  // Numarası olan aedes, saklanan mesajı ardından gelenlerden geç yayınlayınca kopya
  // sanıp atıyor. Gerçek aracılar atmaz.
  broker.id = '';
  const windows = new Map<string, { from: number; count: number }>();
  broker.authorizePublish = (client, packet, done) => {
    if (client) {
      let window = windows.get(client.id);
      if (!window || Date.now() - window.from >= 1000) window = { from: Date.now(), count: 0 };
      windows.set(client.id, window);
      if (++window.count > limit) packet.topic = 'atildi';
    }
    done(null);
  };
  return broker;
}
