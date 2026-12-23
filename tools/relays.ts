/**
 * Pages sürümünün kullandığı herkese açık aktarıcıları gerçek ağda yoklar:
 * bağlanma, gecikme, peş peşe mesajlar, 30 KB'a kadar saklanan kayıtlar ve vasiyet.
 *
 *   npx tsx tools/relays.ts            uygulamanın kullandıkları
 *   npx tsx tools/relays.ts wss://…    denenecek başka bir aktarıcı
 */
import { randomUUID } from 'node:crypto';
import { PUBLIC_RELAYS, Relay } from '../src/client/salon/relay';
import { steadyTimer } from '../src/client/salon/timer';

const later = steadyTimer();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Peer {
  readonly got: { topic: string; data: unknown; at: number }[] = [];
  readonly relay: Relay;
  private linked = false;

  constructor(url: string, name: string, id: string, topics = ['salon']) {
    this.relay = new Relay({
      urls: [url],
      name,
      clientId: `tavla-${id}-${randomUUID().slice(0, 8)}`,
      topics,
      will: { topic: 'salon', data: `gitti:${id}` },
      later,
      onLink: () => {
        this.linked = true;
      },
      onMessage: (topic, data) => this.got.push({ topic, data, at: performance.now() }),
    });
    void this.relay.start();
  }

  async ready(): Promise<number> {
    const from = performance.now();
    await until(() => this.linked, 10_000, 'bağlanamadı');
    return performance.now() - from;
  }

  async receive(match: (data: unknown, topic: string) => boolean, what: string, ms = 6000): Promise<number> {
    let found: number | undefined;
    await until(
      () => (found = this.got.find(({ data, topic }) => match(data, topic))?.at) !== undefined,
      ms,
      `${what} gelmedi`,
    );
    return found!;
  }

  drop(): void {
    for (const { mqtt } of (this.relay as unknown as { links: { mqtt: { end(): void } | null }[] }).links)
      mqtt?.end();
  }
}

async function until(test: () => boolean, ms: number, error: string): Promise<void> {
  for (const end = performance.now() + ms; !test(); await pause(5))
    if (performance.now() > end) throw new Error(error);
}

async function check(url: string): Promise<string> {
  const name = `yoklama ${randomUUID()}`;
  const [a, b] = [new Peer(url, name, 'a'), new Peer(url, name, 'b')];
  const connect = Math.max(...(await Promise.all([a.ready(), b.ready()])));

  const trips: number[] = [];
  for (let i = 0; i < 10; i++) {
    const from = performance.now();
    a.relay.send('salon', `selam ${i}`);
    trips.push((await b.receive((data) => data === `selam ${i}`, 'mesaj')) - from);
  }
  trips.sort((x, y) => x - y);

  // Kalabalık masa: peş peşe altmış mesaj sırasıyla ve eksiksiz gelmeli.
  const series = Array.from({ length: 60 }, (_, i) => i);
  for (const i of series) a.relay.send('salon', { i });
  await pause(3000);
  const came = b.got.flatMap(({ data }) => (data as { i?: number }).i ?? []);
  if (came.join() !== series.join()) throw new Error(`peş peşe 60 mesajdan gelenler: ${came}`);

  // Skor tablosu büyüdükçe saklanan kayıt da büyür: hangi boya kadar saklıyor?
  const noise = (kb: number) =>
    Array.from({ length: kb * 1550 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
  const sizes = [1, 10, 30].map((kb) => ({ kb, text: noise(kb) }));
  for (const { kb, text } of sizes) a.relay.send(`boy/${kb}`, text, true);
  a.relay.send('oda/BIR', 'ilk', true);
  a.relay.send('oda/BIR', 'son', true);
  a.relay.send('oda/IKI', 'silinecek', true);
  a.relay.forget('oda/IKI');
  await pause(500);
  const late = new Peer(url, name, 'c', ['boy/+', 'oda/+']);
  await late.ready();
  await late.receive((data, topic) => topic === 'oda/BIR' && data === 'son', 'saklanan oda');
  await pause(1500);
  const kept = sizes.filter(({ kb, text }) =>
    late.got.some(({ topic, data }) => topic === `boy/${kb}` && data === text),
  );
  const ghost = late.got.some(({ topic, data }) => topic === 'oda/IKI' && data !== undefined);
  for (const topic of [...sizes.map(({ kb }) => `boy/${kb}`), 'oda/BIR']) a.relay.forget(topic);
  await pause(300);

  const from = performance.now();
  b.drop();
  const will = (await a.receive((data) => data === 'gitti:b', 'vasiyet', 30_000)) - from;
  return [
    `bağlanma ${Math.round(connect)} ms`,
    `gecikme ortanca ${Math.round(trips[5]!)} ms, en çok ${Math.round(trips[9]!)} ms`,
    `saklanan kayıtlar ${kept.map(({ kb }) => kb).join('+') || 0} KB`,
    ghost ? 'SİLİNEN KAYIT GERİ GELDİ' : 'silme tamam',
    `vasiyet ${Math.round(will)} ms`,
  ].join(' · ');
}

const urls = process.argv.length > 2 ? process.argv.slice(2) : PUBLIC_RELAYS;
let working = 0;
await Promise.all(
  urls.map(async (url) => {
    try {
      const report = await check(url);
      working++;
      console.log(`✓ ${url}\n  ${report}`);
    } catch (error) {
      console.log(`✗ ${url}\n  ${(error as Error).message}`);
    }
  }),
);
console.log(`${urls.length} aktarıcının ${working} tanesi çalışıyor.`);
process.exit(working > 0 ? 0 : 1);
