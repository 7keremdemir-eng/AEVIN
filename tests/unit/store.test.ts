import { describe, expect, it } from 'vitest';
import { openDatabase } from '../../src/server/node/sqlite';
import { MemoryStore } from '../../src/server/store/memory-store';
import { SqlStore } from '../../src/server/store/sql-store';
import { type MatchRecord, nameKey, newUser, type Store } from '../../src/server/store/store';
import { DEFAULT_OPTIONS } from '../../src/shared/options';
import { World } from './world';

const stores: [string, () => Store][] = [
  ['bellek', () => new MemoryStore()],
  ['sqlite', () => new SqlStore(openDatabase(':memory:'))],
];

const match = (id: string, endedAt: number, winner: 0 | 1, ranked = true): MatchRecord => ({
  id,
  code: 'ABCDEF',
  startedAt: endedAt - 1000,
  endedAt,
  target: 5,
  ranked,
  reason: 'normal',
  winner,
  score: winner === 0 ? [5, 2] : [2, 5],
  players: [
    { id: 'a', name: 'Kerem', avatar: 'lion' },
    { id: 'b', name: 'Ali', avatar: 'fox' },
  ],
  ratingBefore: [1500, 1500],
  ratingChange: ranked ? (winner === 0 ? [20, -20] : [-20, 20]) : null,
  gammons: [1, 0],
  replay: { options: DEFAULT_OPTIONS, games: [], fair: { commit: 'c', client: 'x:y', server: 's' } },
});

describe.each(stores)('%s deposu', (_name, open) => {
  const filled = () => {
    const store = open();
    const a = { ...newUser('a', 'Kerem', 'lion', 1), rating: 1540, matches: 3, wins: 2, losses: 1 };
    store.saveUser(a);
    store.saveUser({ ...newUser('b', 'Şule', 'fox', 2), rating: 1460, matches: 3, wins: 1, losses: 2 });
    store.saveUser(newUser('c', 'Yeni', 'owl', 3));
    store.addMatch(match('m1', 1000, 0));
    store.addMatch(match('m2', 2000, 1));
    store.addMatch(match('m3', 3000, 0));
    store.addMatch(match('m4', 4000, 0, false));
    return store;
  };

  it('kullanıcıyı saklar, günceller ve ada göre bulur', () => {
    const store = filled();
    expect(store.getUser('a')).toMatchObject({ name: 'Kerem', rating: 1540 });
    expect(store.getUserByName('SULE')?.id).toBe('b');
    expect(store.getUserByName('yok')).toBeNull();
    store.saveUser({ ...store.getUser('a')!, name: 'Kerem Usta' });
    expect(store.getUserByName('kerem usta')?.id).toBe('a');
    expect(store.getUserByName('Kerem')).toBeNull();
  });

  it('sıralama yalnızca puanlı oynayanları içerir', () => {
    const store = filled();
    expect(store.leaders(10).map((u) => u.id)).toEqual(['a', 'b']);
    expect(store.position('b')).toBe(2);
    expect(store.position('c')).toBeNull();
  });

  it('dönem tablosu ve karşılıklı skor', () => {
    const store = filled();
    expect(store.periodLeaders(1500, 10)).toEqual([
      { userId: 'a', wins: 1, losses: 1, gammons: 2, change: 0 },
      { userId: 'b', wins: 1, losses: 1, gammons: 0, change: 0 },
    ]);
    expect(store.headToHead('a', 'b')).toEqual([3, 1]);
    expect(store.headToHead('b', 'a')).toEqual([1, 3]);
    expect(store.headToHead('a', 'c')).toEqual([0, 0]);
    expect(store.rivals('a', 5)).toEqual([{ userId: 'b', wins: 3, losses: 1 }]);
  });

  it('maç geçmişi yeniden eskiye, puan geçmişi eskiden yeniye gelir', () => {
    const store = filled();
    expect(store.matchesOf('b', 2).map((m) => m.id)).toEqual(['m4', 'm3']);
    expect(store.matchesOf('b', 2)[0]).toMatchObject({ replay: null, ranked: false, ratingChange: null });
    expect(store.getMatch('m1')).toEqual(match('m1', 1000, 0));
    expect(store.ratingHistory('a', 2)).toEqual([
      { at: 2000, rating: 1480 },
      { at: 3000, rating: 1520 },
    ]);
  });

  it('token, oda ve değerler', () => {
    const store = filled();
    store.addToken('h', 'a', 1);
    expect(store.userIdByToken('h')).toBe('a');
    store.deleteToken('h');
    expect(store.userIdByToken('h')).toBeNull();
    store.saveRoom('X', '{"a":1}', 1);
    store.saveRoom('X', '{"a":2}', 2);
    expect(store.loadRooms()).toEqual(['{"a":2}']);
    store.deleteRoom('X');
    expect(store.loadRooms()).toEqual([]);
    store.setValue('k', 'v');
    expect(store.getValue('k')).toBe('v');
  });

  it('sunucu çekirdeği bu depoyla tam bir maç kaydeder', () => {
    const world = new World(2, open());
    const a = world.player('Kerem');
    const b = world.player('Ali');
    const code = a.create({ target: 1 });
    b.enter(code);
    b.sit();
    world.advance(20_000);
    b.send({ t: 'resign', kind: 'backgammon' });
    expect(a.match.winner).toBe(0);
    const rows = a.request<{ name: string }[]>({ t: 'leaderboard', period: 'all' });
    expect(rows.map((r) => r.name)).toEqual(['Kerem', 'Ali']);
    expect(world.errors).toEqual([]);
  });
});

describe('ad anahtarı', () => {
  it('Türkçe harfleri ve boşlukları eşitler', () => {
    expect(nameKey('IŞIK Çağ')).toBe(nameKey('ışık çağ'));
    expect(nameKey('İsmail')).toBe('ismail');
    expect(nameKey('a.b_c')).toBe('abc');
  });
});

describe('sqlite dosyası', () => {
  it('şema iki kez açılınca bozulmaz', () => {
    const db = openDatabase(':memory:');
    new SqlStore(db).saveUser(newUser('a', 'Kerem', 'lion', 1));
    expect(new SqlStore(db).getUser('a')?.name).toBe('Kerem');
  });
});
