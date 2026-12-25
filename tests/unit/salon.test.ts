import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { type Ledger, LedgerStore } from '../../src/client/salon/ledger';
import { Relay } from '../../src/client/salon/relay';
import { type Later, steadyTimer } from '../../src/client/salon/timer';
import { type Frame, Wire } from '../../src/client/salon/wire';
import type { MatchRecord } from '../../src/server/store/store';
import { newUser } from '../../src/server/store/store';
import { attachBrokers } from '../broker';

const later: Later = steadyTimer();

describe('aktarıcı', () => {
  let server: Server;
  let base: string;
  let count = 0;
  beforeAll(async () => {
    server = createServer();
    attachBrokers(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `ws://localhost:${(server.address() as AddressInfo).port}/aktarici`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const join = (urls: string[], topics: string[], name = 'deneme') => {
    const got: [string, unknown][] = [];
    const clientId = `test-${count++}`;
    let linked = () => {};
    const ready = new Promise<void>((resolve) => {
      linked = resolve;
    });
    const relay = new Relay({
      urls,
      name,
      clientId,
      topics,
      will: { topic: 'salon', data: { t: 'gone', from: clientId } },
      later,
      onLink: () => linked(),
      onMessage: (topic, data) => got.push([topic, data]),
    });
    void relay.start();
    return { relay, got, clientId, ready };
  };

  test('küçük ve büyük mesajlar sırasıyla ulaşır', async () => {
    const urls = [`${base}/a`];
    const a = join(urls, ['x']);
    const b = join(urls, ['x']);
    await Promise.all([a.ready, b.ready]);
    const noise = Array.from({ length: 60_000 }, () => Math.random().toString(36)[2]).join('');
    a.relay.send('x', { n: 1 });
    a.relay.send('x', { n: 2, noise });
    a.relay.send('x', { n: 3, text: 'ğüşıöç' });
    await vi.waitFor(() => expect(b.got).toHaveLength(3));
    expect(b.got).toEqual([
      ['x', { n: 1 }],
      ['x', { n: 2, noise }],
      ['x', { n: 3, text: 'ğüşıöç' }],
    ]);
  });

  test('saklanan mesaj sonradan gelene verilir, silinince verilmez', async () => {
    const urls = [`${base}/b`];
    const a = join(urls, ['salon']);
    await a.ready;
    a.relay.send('oda/K7', { durum: 'eski' }, true);
    a.relay.send('oda/K7', { durum: 'yeni' }, true);
    a.relay.send('oda/M2', { durum: 'silinecek' }, true);
    a.relay.forget('oda/M2');
    a.relay.send('salon', 'son');
    const b = join(urls, ['salon']);
    await b.ready;
    await vi.waitFor(async () => {
      const late = join(urls, ['oda/+']);
      await late.ready;
      await vi.waitFor(() => expect(late.got).toEqual([['oda/K7', { durum: 'yeni' }]]));
    });
  });

  test('bir aracı kapalıyken öteki yeter; kopanın vasiyeti duyulur', async () => {
    const urls = [`${base.replace('/aktarici', '/yok')}/c`, `${base}/c`];
    const a = join(urls, ['salon']);
    const b = join(urls, ['salon']);
    await Promise.all([a.ready, b.ready]);
    b.relay.send('salon', 'selam');
    await vi.waitFor(() => expect(a.got).toEqual([['salon', 'selam']]));
    for (const link of (b.relay as unknown as { links: { mqtt: { end(): void } | null }[] }).links)
      link.mqtt?.end();
    await vi.waitFor(() => expect(a.got.at(-1)).toEqual(['salon', { t: 'gone', from: b.clientId }]));
  });

  test('hız sınırı olan aracıda da hiçbir mesaj kaybolmaz', async () => {
    const urls = [`${base}/e?sinir=10#8`];
    const a = join(urls, ['salon']);
    const b = join(urls, ['x', 'y']);
    await Promise.all([a.ready, b.ready]);
    for (let n = 0; n < 40; n++) {
      a.relay.send(n % 2 ? 'x' : 'y', n);
      a.relay.send(`oda/${n % 3}`, n, true);
    }
    const heard = (topic: string) => b.got.flatMap(([t, n]) => (t === topic ? [n as number] : []));
    const twenty = (from: number) => Array.from({ length: 20 }, (_, i) => from + i * 2);
    await vi.waitFor(() => expect([heard('y'), heard('x')]).toEqual([twenty(0), twenty(1)]), 5000);
    // Saklanan kayıtların ara hâlleri atlanabilir, sonuncusu atlanamaz.
    const late = join(urls, ['oda/+']);
    const last = { 'oda/0': 39, 'oda/1': 37, 'oda/2': 38 };
    await vi.waitFor(() => expect(Object.fromEntries(late.got)).toEqual(last), 5000);
  });

  test('başka sitenin mesajları duyulmaz', async () => {
    const urls = [`${base}/d`];
    const a = join(urls, ['x'], 'bir');
    const b = join(urls, ['x'], 'iki');
    await Promise.all([a.ready, b.ready]);
    b.relay.send('x', 'yabancı');
    a.relay.send('x', 'bizden');
    await vi.waitFor(() => expect(a.got).toEqual([['x', 'bizden']]));
  });
});

describe('hat', () => {
  const make = () => {
    const got: unknown[] = [];
    const onClose = vi.fn();
    const sent: Omit<Frame, 'from'>[] = [];
    const wire = new Wire('h', 'karsi', (frame) => sent.push(frame), later, {
      frame: (_, data) => got.push(data),
      close: onClose,
    });
    const frame = (n: number, k: Frame['k'] = 'msg'): Frame => ({ wire: 'h', from: 'karsi', n, k, d: n });
    return { wire, got, onClose, sent, frame };
  };

  test('kopyalar atılır, karışık gelenler sıraya girer', () => {
    const { wire, got, frame } = make();
    for (const n of [0, 0, 2, 3, 1, 2, 5, 4, 0, 5]) wire.receive(frame(n));
    expect(got).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test('kayıp mesaj hattı kapatır, karşı tarafa haber verir', async () => {
    const { wire, got, onClose, sent, frame } = make();
    wire.receive(frame(0));
    wire.receive(frame(2));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce(), { timeout: 2500 });
    expect(got).toEqual([0]);
    expect(sent.map((f) => f.k)).toEqual(['bye']);
  });

  test('veda sırasını bekler', () => {
    const { wire, got, onClose, frame } = make();
    wire.receive(frame(1, 'bye'));
    expect(onClose).not.toHaveBeenCalled();
    wire.receive(frame(0));
    expect(got).toEqual([0]);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('defter', () => {
  const disk = () => {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
  };
  const copy = (ledger: Ledger): Ledger => structuredClone(ledger);
  const player = (id: string, extra = {}) => ({ ...newUser(id, id.toUpperCase(), 'tilki', 1000), ...extra });
  const match = (id: string, endedAt: number, ranked = true): MatchRecord => ({
    id,
    code: 'ABCDEF',
    startedAt: endedAt - 1000,
    endedAt,
    target: 1,
    ranked,
    reason: 'normal',
    winner: 0,
    score: [1, 0],
    players: [
      { id: 'ali', name: 'ALI', avatar: 'tilki' },
      { id: 'ece', name: 'ECE', avatar: 'tilki' },
    ],
    ratingBefore: [1500, 1500],
    ratingChange: [10, -10],
    gammons: [0, 0],
    replay: { options: {} as never, games: [], fair: { commit: '', client: '', server: '' } },
  });

  test('ayrı akşamların defterleri hangi yönden birleşirse birleşsin aynı olur', () => {
    const a = new LedgerStore(disk());
    const b = new LedgerStore(disk());
    a.saveUser(player('ali', { matches: 2, rating: 1520 }));
    a.saveUser(player('ece', { matches: 1 }));
    a.addToken('t1', 'ali');
    a.addMatch(match('m1', 5000));
    b.saveUser(player('ali', { matches: 1, rating: 1510 }));
    b.saveUser(player('can', { matches: 4 }));
    b.addMatch(match('m2', 4000));
    const [first, second] = [copy(a.ledger()), copy(b.ledger())];
    expect(a.merge(second, false)).toBe(true);
    expect(b.merge(first, false)).toBe(true);
    for (const store of [a, b]) {
      expect(store.getUser('ali')!.rating).toBe(1520);
      expect(store.getUser('can')!.matches).toBe(4);
      expect(store.userIdByToken('t1')).toBe('ali');
      expect(store.ledger().matches.map((m) => m.id)).toEqual(['m2', 'm1']);
      expect(store.missingFrom((store === a ? b : a).ledger())).toBeNull();
    }
    expect(a.merge(copy(b.ledger()), false)).toBe(false);
  });

  /** İlk sürümün yanlış yazdığı maç: 2-0 öndeki Ali kalkınca galibiyet Ece'ye gitmişti. */
  const misjudged = () => {
    const wrong = match('m1', 5000);
    Object.assign(wrong, { target: 3, reason: 'left', winner: 1, score: [2, 0], gammons: [1, 0] });
    Object.assign(wrong, { ratingChange: [-17.3, 17.3] });
    const lost = { rating: 1482.7, losses: 1, streak: -1 };
    const won = { rating: 1517.3, bestRating: 1517.3, wins: 1, streak: 1, bestStreak: 1 };
    const both = { matches: 1, experience: 3, rolls: 14 };
    return {
      users: [
        player('ali', { ...both, ...lost, gammonsWon: 1 }),
        player('ece', { ...both, ...won, gammonsLost: 1 }),
      ],
      tokens: [],
      matches: [wrong],
      values: [],
    } satisfies Ledger;
  };

  test('ilk sürümün yanlış yazdığı sonuç düzelir, eski kopyayla birleşince geri gelmez', () => {
    const storage = disk();
    storage.setItem('tavla.defter', JSON.stringify(misjudged()));
    const store = new LedgerStore(storage);
    const check = () => {
      expect(store.leaders(10).map(({ id, rating, wins, losses }) => [id, rating, wins, losses])).toEqual([
        ['ali', 1514.1, 1, 0],
        ['ece', 1485.9, 0, 1],
      ]);
      expect(store.getUser('ali')).toMatchObject({ streak: 1, bestStreak: 1, gammonsWon: 1, rolls: 14 });
      expect(store.getUser('ece')).toMatchObject({ bestRating: 1500, streak: -1, bestStreak: 0 });
      expect(store.getMatch('m1')).toMatchObject({ winner: 0, ratingChange: [14.1, -14.1] });
      expect(store.headToHead('ali', 'ece')).toEqual([1, 0]);
    };
    check();
    // Sekmesini yenilememiş arkadaşın kaydı daha geç tarihli olabilir.
    const old = misjudged();
    for (const user of old.users) user.lastSeen = 9000;
    store.merge(old, true);
    check();
    expect(new LedgerStore(storage).getUser('ali')!.rating).toBe(1514.1);
  });

  test('ayrı akşamların maçları birleşince puanlar ikisini de sayar', () => {
    const evening = (id: string, at: number) => {
      const store = new LedgerStore(disk());
      for (const name of ['ali', 'ece']) store.saveUser(player(name, { matches: 1 }));
      store.addMatch(match(id, at));
      return copy(store.ledger());
    };
    const store = new LedgerStore(disk());
    store.merge(evening('m2', 9000), false);
    store.merge(evening('m1', 5000), false);
    expect(store.getUser('ali')).toMatchObject({ matches: 2, wins: 2, streak: 2 });
    expect(store.ratingHistory('ali', 5).map((point) => point.rating)).toEqual([1510, 1519.9]);
    expect(store.getUser('ali')!.rating).toBe(1519.9);
  });

  test('eskiden yazılmış bot maçları silinir, başka kopyadan geri gelmez', () => {
    const withBot = match('b1', 4000, false);
    withBot.players[1] = { id: 'bot:medium', name: 'Kalfa Nuri', avatar: 'robot' };
    const old: Ledger = {
      users: [player('ali'), player('ece')],
      tokens: [],
      matches: [withBot, match('m1', 5000, false)],
      values: [],
    };
    const storage = disk();
    storage.setItem('tavla.defter', JSON.stringify(old));
    const store = new LedgerStore(storage);
    const check = () => {
      expect(store.matchesOf('ali', 10).map((m) => m.id)).toEqual(['m1']);
      expect(store.rivals('ali', 10).map((r) => r.userId)).toEqual(['ece']);
      expect(storage.getItem('tavla.defter')).not.toContain('bot:medium');
    };
    check();
    expect(store.merge(copy(old), true)).toBe(false);
    check();
  });

  test('eşit kayıtta ev sahibinin yazdığı ad geçerlidir', () => {
    const mine = new LedgerStore(disk());
    mine.saveUser(player('ali', { name: 'Eski' }));
    const host = new LedgerStore(disk());
    host.saveUser(player('ali', { name: 'Yeni' }));
    expect(host.merge(copy(mine.ledger()), false)).toBe(false);
    expect(mine.merge(copy(host.ledger()), true)).toBe(true);
    expect(mine.getUser('ali')!.name).toBe('Yeni');
  });

  test('sayfa yenilenince defter tarayıcıdan geri gelir; bozuk kopya açılışı engellemez', () => {
    const storage = disk();
    const first = new LedgerStore(storage);
    first.saveUser(player('ali', { matches: 3 }));
    first.setValue('recent', '[1]');
    const second = new LedgerStore(storage);
    expect(second.getUser('ali')!.matches).toBe(3);
    expect(second.getValue('recent')).toBe('[1]');
    storage.setItem('tavla.defter', '{bozuk');
    expect(new LedgerStore(storage).leaders(10)).toEqual([]);
  });

  test('eski maçlar ayıklanır, son maçların tekrarı kalır, puanlılar öncelikli', () => {
    const store = new LedgerStore(disk());
    for (let i = 0; i < 420; i++) store.addMatch(match(`p${i}`, 1000 + i));
    for (let i = 0; i < 80; i++) store.addMatch(match(`b${i}`, 5000 + i, false));
    const { matches } = store.ledger();
    expect(matches.filter((m) => m.ranked)).toHaveLength(400);
    expect(matches.filter((m) => !m.ranked)).toHaveLength(60);
    expect(matches.filter((m) => m.replay)).toHaveLength(40);
    expect(store.getMatch('b79')!.replay).not.toBeNull();
  });
});
