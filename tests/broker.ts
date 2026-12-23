import type { Server } from 'node:http';
import { Aedes } from 'aedes';
import { createWebSocketStream, WebSocketServer } from 'ws';

/**
 * Herkese açık aktarıcıların yerine geçen gerçek bir MQTT aracısı. Her adres
 * ayrı bir aracıdır; testler birbirinin kıraathanesine karışmaz.
 * `?kapali=9000` eklenen adres ilk 9 saniye kimseyi kabul etmez.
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
    const broker = brokers.get(path) ?? Aedes.createBroker();
    brokers.set(path, broker);
    sockets.handleUpgrade(request, socket, head, async (ws) => {
      const stream = createWebSocketStream(ws);
      stream.on('error', () => {});
      (await broker).handle(stream);
    });
  });
}
