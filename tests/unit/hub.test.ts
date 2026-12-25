import { describe, expect, it } from 'vitest';
import { CLAIM_AFTER } from '../../src/server/core/room';
import {
  allPlays,
  at,
  commitment,
  decodeBoard,
  diceAt,
  diceToLeft,
  encodeBoard,
  initialBoard,
  isValidBoard,
  other,
  type Side,
} from '../../src/shared/engine';
import { currentMoves } from '../../src/shared/game';
import { RULESETS } from '../../src/shared/options';
import type { LeaderRow, Profile, Replay } from '../../src/shared/protocol';
import { board } from './helpers';
import { type Client, World } from './world';

const auto = { roll: true, bearOff: true, forced: true, done: true };
const manual = { roll: false, bearOff: false, forced: false, done: false };

/** İki oyuncuyu masaya oturtup açılış zarlarının sonuna kadar getirir. */
function seat(world: World, options: Parameters<Client['create']>[0] = {}) {
  const a = world.player('Kerem');
  const b = world.player('Ali');
  const code = a.create(options);
  b.enter(code);
  b.sit();
  world.advance(3000);
  open(world, a);
  return { a, b, code, by: (side: Side) => (side === 0 ? a : b) };
}

/** Açılış zarları durana kadar bekler. */
function open(world: World, player: Client) {
  while (player.match.game.phase === 'opening') world.advance(500);
}

/** Oyun arasında iki oyuncu da "Devam" der, sıradaki oyun açılır. */
function nextGame(world: World, { a, b }: { a: Client; b: Client }) {
  for (const p of [a, b]) p.send({ t: 'ready', seed: 'cd'.repeat(16) });
  open(world, a);
}

/** İstemci gibi davranıp ilk yasal hamleleri oynayarak eli bitirir. */
function playTurn(by: (s: Side) => Client) {
  const game = by(0).match.game;
  const player = by(game.turn);
  if (game.phase === 'roll') player.send({ t: 'roll' });
  for (let i = 0; i < 4; i++) {
    const g = player.match.game;
    if (g.phase !== 'move') return;
    const [move] = currentMoves(g, RULESETS.turkish);
    if (!move) break;
    player.send({ t: 'move', from: move.from, die: move.die, cid: i });
  }
  if (player.match.game.phase === 'move') player.send({ t: 'commit' });
}

/** `side`, son pulunu toplayıp süren oyunu mars yapar. */
function winByMars(world: World, { by, code }: { by(s: Side): Client; code: string }, side: Side) {
  const last = board({ 1: 1 }, { 13: 15 });
  const flipped = board({ 13: 15 }, { 1: 1 });
  world.hub.roomByCode(code)!.arrange({
    phase: 'roll',
    turn: side,
    board: encodeBoard(side === 0 ? last : flipped),
  });
  by(side).send({ t: 'roll' });
  const g = by(side).match.game;
  if (g.phase === 'move') by(side).send({ t: 'move', from: 1, die: g.left[0]!, cid: 1 });
  world.advance(2500);
}

describe('oda ve davet', () => {
  it('linkle gelen arkadaş oturur, maç kendiliğinden başlar', () => {
    const world = new World();
    const { a, b } = seat(world);
    expect(a.room.status).toBe('playing');
    expect(b.match.game.phase).toBe('move');
    expect(world.errors).toEqual([]);
  });

  it('oda kurucusu uzaktayken (WhatsApp açıkken) maç başlamaz, dönünce başlar', () => {
    const world = new World();
    const a = world.player('Kerem');
    const code = a.create();
    a.drop();
    const b = world.player('Ali');
    b.enter(code);
    b.sit();
    world.advance(10_000);
    expect(b.room.status).toBe('waiting');
    a.reconnect();
    a.enter(code);
    expect(b.room.status).toBe('starting');
    world.advance(3000);
    expect(b.room.status).toBe('playing');
  });

  it('dolu odaya giren izleyici olur, oturamaz ama canlı izler ve yazar', () => {
    const world = new World();
    const { a, code, by } = seat(world);
    const c = world.player('Yancı');
    c.enter(code);
    expect(() => c.sit()).toThrow(/izleyebilirsin/);
    expect(a.room.watchers.map((w) => w.name)).toEqual(['Yancı']);
    playTurn(by);
    expect(c.match).toEqual(a.match);
    c.send({ t: 'chat', text: 'Kapı yap kapı!' });
    expect(a.last('chat')!.msg.text).toBe('Kapı yap kapı!');
    expect(a.last('chat')!.msg.side).toBeUndefined();
    // Takma adı olmayan ziyaretçi de izleyebilir ama yazamaz.
    const guest = world.client();
    guest.enter(code);
    expect(a.room.guests).toBe(1);
    guest.send({ t: 'chat', text: 'selam' });
    expect(guest.last('toast')!.text).toMatch(/takma ad/i);
  });

  it('gizli oda lobide görünmez, açık oda canlı güncellenir', () => {
    const world = new World();
    const watcher = world.player('Bakan');
    watcher.send({ t: 'lobby.watch', on: true });
    const a = world.player('Kerem');
    const hidden = a.create({ visibility: 'private' });
    world.advance(1000);
    expect(JSON.stringify(watcher.inbox)).not.toContain(hidden);
    const open = a.create();
    world.advance(1000);
    expect(watcher.last('lobby+')!.rooms?.map((r) => r.code)).toEqual([open]);
    a.drop();
    world.advance(1000);
    expect(watcher.last('lobby+')!.gone).toEqual([open]);
  });

  it('biten maç lobideki akışa düşer; gizli odanınki düşmez', () => {
    const world = new World();
    const watcher = world.player('Bakan');
    watcher.send({ t: 'lobby.watch', on: true });
    const a = world.player('Kerem');
    const b = world.player('Ali');
    for (const visibility of ['private', 'public'] as const) {
      const code = a.create({ visibility, target: 1 });
      b.enter(code);
      b.sit();
      world.advance(20_000);
      b.send({ t: 'resign', kind: 'backgammon' });
      world.advance(1000);
      a.send({ t: 'room.exit' });
      b.send({ t: 'room.exit' });
    }
    const rows = watcher.inbox.flatMap((m) => (m.t === 'lobby+' && m.recent ? [m.recent] : []));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      winner: 0,
      reason: 'resign',
      players: [{ name: 'Kerem' }, { name: 'Ali' }],
    });
    world.restart();
    const late = world.player('Geç Gelen');
    late.send({ t: 'lobby.watch', on: true });
    expect(late.last('lobby')!.recent.map((r) => r.id)).toEqual([rows[0]!.id]);
  });

  it('hızlı eşleşme bekleyen odaya oturtur', () => {
    const world = new World();
    const a = world.player('Kerem');
    const code = a.create();
    const b = world.player('Ali');
    expect(b.request<{ code: string }>({ t: 'room.quick', seed: 'ab'.repeat(16) }).code).toBe(code);
    world.advance(3000);
    expect(a.room.status).toBe('playing');
  });

  it('davet hedefe ulaşır, link önizlemesi oyuncunun adını taşır', () => {
    const world = new World();
    const a = world.player('Kerem');
    const b = world.player('Ali');
    const code = a.create();
    a.request({ t: 'room.invite', to: b.id });
    expect(b.last('invite')!.invite).toMatchObject({ code, from: { name: 'Kerem' } });
    expect(world.hub.preview(code)!.title).toBe('Kerem seni tavlaya çağırıyor');
    expect(world.hub.preview('YOKYOK')).toBeNull();
  });
});

describe('oyun akışı', () => {
  it('her oyun birer zarla açılır: büyük atan başlar ve o iki zarı oynar', () => {
    const world = new World();
    const { a, b } = seat(world, { target: 11 });
    const starters = new Set<Side>();
    for (let no = 1; no <= 6; no++) {
      const [mine, theirs] = a.match.game.opening.at(-1)!;
      expect(mine).not.toBe(theirs);
      const turn = mine > theirs ? 0 : 1;
      expect(a.match.game).toMatchObject({ no, turn, turnNo: 0, phase: 'move', dice: [mine, theirs] });
      starters.add(turn);
      // Hep ikinci oyuncu kaybeder; yine de sıradaki oyuna kimin başlayacağını zar belirler.
      b.send({ t: 'resign', kind: 'single' });
      a.send({ t: 'resign.answer', accept: true });
      expect(a.match.score).toEqual([no, 0]);
      nextGame(world, { a, b });
    }
    expect(starters.size).toBe(2);
    expect(world.errors).toEqual([]);
  });

  it('istenirse kazanan başlar, başlayan da zarını yeniden atar', () => {
    const world = new World();
    const rules = { ...RULESETS.turkish, playOpeningDice: false, winnerStarts: true };
    const { a, b, by, code } = seat(world, { rules });
    expect(a.match.game).toMatchObject({ phase: 'roll', dice: null });
    winByMars(world, { by, code }, 1);
    nextGame(world, { a, b });
    expect(a.match.game).toMatchObject({ no: 2, phase: 'roll', turn: 1, opening: [] });
  });

  it('sırası olmayan zar atamaz, kural dışı hamle reddedilip durum düzeltilir', () => {
    const world = new World();
    const { a, by } = seat(world);
    playTurn(by);
    const turn = a.match.game.turn;
    const wrong = by(turn === 0 ? 1 : 0);
    wrong.send({ t: 'roll' });
    expect(wrong.last('toast')!.text).toMatch(/Sıra sende değil/);
    expect(a.match.game.phase).toBe('roll');
    const right = by(turn);
    right.send({ t: 'roll' });
    const before = right.match.game.board;
    right.send({ t: 'move', from: 1, die: 6, cid: 1 });
    expect(right.inbox.at(-1)!.t).toBe('room');
    expect(right.match.game.board).toBe(before);
  });

  it('geri al, elin başına kadar döner; el bitmeden onaylanamaz', () => {
    const world = new World();
    const { a, b, by } = seat(world);
    for (const p of [a, b]) p.send({ t: 'auto', auto: manual });
    const player = by(a.match.game.turn);
    player.send({ t: 'roll' });
    const { board: start, left } = player.match.game;
    player.send({ t: 'commit' });
    expect(player.last('toast')!.text).toMatch(/Oynanacak zarın var/);
    const [move] = currentMoves(player.match.game, RULESETS.turkish);
    player.send({ t: 'move', from: move!.from, die: move!.die, cid: 1 });
    expect(player.match.game.board).not.toBe(start);
    player.send({ t: 'undo', cid: 2 });
    expect(player.match.game.board).toBe(start);
    expect(player.match.game.left).toEqual(left);
  });

  it('evinde vuran pul ikinciyi de kırar, ama kendi kapısına kaçmasına sunucu izin vermez', () => {
    const world = new World();
    const { a, b, by, code } = seat(world);
    for (const p of [a, b]) p.send({ t: 'auto', auto: manual });
    const side = a.match.game.turn;
    const player = by(side);
    const play = (mine: Record<number, number>, theirs: Record<number, number>) => {
      const start = encodeBoard(side === 0 ? board(mine, theirs) : board(theirs, mine));
      world.hub.roomByCode(code)!.arrange({
        phase: 'move',
        dice: [3, 2],
        left: [3, 2],
        moves: [],
        start,
        board: start,
      });
      player.send({ t: 'move', from: 6, die: 3, cid: 1 });
      player.send({ t: 'move', from: 3, die: 2, cid: 2 });
      return player.match.game;
    };
    // 6. kapıdan 3-2 ile 3. ve 1. hanedeki açık pullar art arda kırılır.
    const both = play({ 6: 5, 13: 5 }, { 22: 1, 24: 1, 6: 5 });
    expect(both.moves.map((m) => m.hit)).toEqual([true, true]);
    expect(both.left).toEqual([]);
    // 1. hanede kendi kapısı varsa vuran pul 3. hanede kalır; 2 başka pulla oynanır.
    const stay = play({ 6: 5, 13: 5, 1: 2 }, { 22: 1, 6: 5 });
    expect(stay.moves.map((m) => m.hit)).toEqual([true]);
    expect(stay.left).toEqual([2]);
    player.send({ t: 'move', from: 13, die: 2, cid: 3 });
    expect(player.match.game.left).toEqual([]);
  });

  it('mars 2 puan yazar, maç hedefe ulaşınca biter ve puanlar işlenir', () => {
    const world = new World();
    const { a, b, by, code } = seat(world, { target: 3 });
    winByMars(world, { by, code }, 0);
    expect(a.match.score).toEqual([2, 0]);
    expect(a.match.games[0]!.result).toMatchObject({ kind: 'gammon', points: 2, winner: 0 });
    expect(a.match.fair.server).toBeNull();
    nextGame(world, { a, b });
    winByMars(world, { by, code }, 0);
    expect(a.match).toMatchObject({ winner: 0, score: [4, 0], endReason: 'normal' });
    expect(a.room.status).toBe('finished');
    const [up, down] = a.match.ratingChange!;
    expect(up).toBeGreaterThan(0);
    expect(down).toBeCloseTo(-up);
    expect(a.last('me')!.me!.rating).toBe(Math.round(1500 + up));

    // Zarların tamamı açıklanan tohumdan yeniden hesaplanabilir.
    const { fair } = a.match;
    expect(commitment(fair.server!)).toBe(fair.commit);
    expect(diceAt(fair.server!, fair.client, 0)).toEqual(
      a.all('g').flatMap((m) => (m.ev.k === 'opening' ? m.ev.rolls : []))[0],
    );

    const board1 = a.request<{ name: string; gammons: number }[]>({ t: 'leaderboard', period: 'week' });
    expect(board1.map((r) => r.name)).toEqual(['Kerem', 'Ali']);
    expect(board1[0]!.gammons).toBe(2);
    const profile = a.request<Profile>({ t: 'profile', user: a.id });
    expect(profile).toMatchObject({ position: 1, wins: 1, losses: 0, gammonsWon: 2, streak: 1 });
    expect(profile.rivals[0]).toMatchObject({ wins: 1, losses: 0 });
    const replay = a.request<Replay>({ t: 'replay', match: profile.matches[0]!.id });
    expect(replay.games).toHaveLength(2);

    a.send({ t: 'ready', seed: 'ef'.repeat(16) });
    expect(a.room.status).toBe('finished');
    b.send({ t: 'ready', seed: 'ef'.repeat(16) });
    expect(a.room.status).toBe('playing');
    expect(a.match.score).toEqual([0, 0]);
    expect(a.room.headToHead).toEqual([1, 0]);
    expect(world.errors).toEqual([]);
  });

  it('rakibin evinde ya da kırıkta pulu kalan katmerli mars olur, üç sayı verir', () => {
    for (const [tripleGame, kind, points] of [
      [true, 'backgammon', 3],
      [false, 'gammon', 2],
    ] as const)
      for (const left of [25, 22]) {
        const world = new World();
        const { a, code } = seat(world, { rules: { ...RULESETS.turkish, tripleGame } });
        world.hub.roomByCode(code)!.arrange({
          phase: 'roll',
          turn: 0,
          board: encodeBoard(board({ 1: 1 }, { [left]: 1, 13: 14 })),
        });
        a.send({ t: 'roll' });
        a.send({ t: 'move', from: 1, die: a.match.game.left[0]!, cid: 1 });
        expect(a.match).toMatchObject({ score: [points, 0], games: [{ result: { kind, points } }] });
      }
  });

  it('oto toplama ve oto zar, iki taraf da eve girince oyunu kendiliğinden bitirir', () => {
    const world = new World(5);
    const { a, b, code } = seat(world, { target: 1 });
    for (const p of [a, b]) p.send({ t: 'auto', auto: { ...manual, bearOff: true } });
    world.hub.roomByCode(code)!.arrange({
      phase: 'roll',
      turn: 0,
      board: encodeBoard(board({ 6: 5, 5: 5, 4: 5 }, { 6: 5, 5: 5, 4: 5 })),
    });
    world.advance(120_000);
    expect(a.match.winner).not.toBeNull();
    expect(a.match.games[0]!.turns).toBeGreaterThan(10);
  });

  it('oto toplama, aynı hızda bitiren ellerden en çok pul alanı oynar', () => {
    // Gerçek bir maçtan: 2'de üç, 1'de dört pul varken gelen 1-1.
    const world = new World();
    const { a, code } = seat(world);
    a.send({ t: 'auto', auto: { ...manual, bearOff: true } });
    const home = encodeBoard(board({ 2: 3, 1: 4 }, { 1: 3, 2: 2, 3: 3, 4: 2, 5: 3, 6: 2 }));
    world.hub.roomByCode(code)!.arrange({
      phase: 'move',
      turn: 0,
      dice: [1, 1],
      left: [1, 1, 1, 1],
      moves: [],
      board: home,
      start: home,
    });
    world.advance(8000);
    const played = a.all('g').findLast((m) => m.ev.k === 'commit' && m.ev.side === 0)!;
    expect(played.ev).toMatchObject({ entry: { d: [1, 1], m: Array(4).fill([1, 0]) } });
  });

  it('zarı kapalı kapıya denk gelen kırık pul "gele" sayılıp geçer', () => {
    const world = new World();
    const { a, code } = seat(world);
    const stuck = encodeBoard(board({ 25: 1, 13: 14 }, { 6: 3, 5: 3, 8: 9 }));
    world.hub.roomByCode(code)!.arrange({
      phase: 'move',
      turn: 0,
      dice: [6, 5],
      left: [6, 5],
      moves: [],
      board: stuck,
      start: stuck,
    });
    world.advance(4000);
    const commit = a.all('g').findLast((m) => m.ev.k === 'commit')!;
    expect(commit.ev).toMatchObject({ passed: true, side: 0, entry: { d: [6, 5], m: [] } });
    expect(a.match.game.turn).toBe(1);
    expect(a.match.stats[0].passes).toBe(1);
  });
});

describe('kapılar kapalı', () => {
  /** Birinci oyuncunun kırığı var, ikincisinin altı kapısı da kapalı. */
  const shut = encodeBoard(board({ 25: 1, 13: 14 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 8: 3 }));

  function atGate(world: World, options: Parameters<Client['create']>[0] = {}, layout = shut) {
    const seated = seat(world, options);
    for (const p of [seated.a, seated.b]) p.send({ t: 'auto', auto: manual });
    for (let i = 0; i < 2; i++) playTurn(seated.by);
    world.hub.roomByCode(seated.code)!.arrange({
      phase: 'roll',
      turn: 0,
      turnNo: 2,
      dice: null,
      left: [],
      moves: [],
      board: layout,
      start: layout,
    });
    return seated;
  }

  const events = (client: Client) => client.all('g').map((m) => m.ev);

  it('zar atılmadan sıra kendiliğinden rakibe geçer', () => {
    const world = new World();
    const { a, b } = atGate(world);
    const { rolls } = a.match.stats[0];
    const before = events(a).length;
    world.advance(600);
    expect(events(a).slice(before)).toEqual([{ k: 'commit', side: 0, entry: { s: 0, m: [] }, passed: true }]);
    expect(b.match.game).toMatchObject({ turn: 1, phase: 'roll', turnNo: 3, dice: null });
    // Atılmayan zar ne sayılır ne de gele yazılır; sıradaki zar rakibindir.
    expect(a.match.stats[0]).toMatchObject({ rolls, passes: 0 });
    // Rakip zarını beklemeden atar, bir kapıyı açana kadar sıra hep ona döner.
    playTurn(() => b);
    expect(events(b).findLast((ev) => ev.k === 'roll')).toMatchObject({ side: 1 });
    expect(world.errors).toEqual([]);
  });

  it('kapı açılınca zar yeniden oyuncunundur', () => {
    const world = new World();
    const { a } = atGate(
      world,
      {},
      encodeBoard(board({ 25: 1, 13: 14 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 1, 8: 4 })),
    );
    world.advance(5000);
    expect(a.match.game).toMatchObject({ turn: 0, phase: 'roll', turnNo: 2 });
    a.send({ t: 'roll' });
    expect(events(a).at(-1)).toMatchObject({ k: 'roll', side: 0 });
  });

  it('düğmeye yine de basan zar değil, sıra geçirir', () => {
    const world = new World();
    const { a } = atGate(world);
    a.send({ t: 'roll' });
    expect(events(a).at(-1)).toMatchObject({ k: 'commit', side: 0, entry: { s: 0, m: [] } });
    expect(a.match.game.turn).toBe(1);
    // Zamanlanmış geçiş rakibin elini de götürmesin.
    world.advance(5000);
    expect(a.match.game).toMatchObject({ turn: 1, phase: 'roll', turnNo: 3 });
  });

  it('bot da zar atmadan geçer', () => {
    const world = new World();
    const a = world.player('Deniz');
    const code = a.create({}, 'medium');
    world.advance(3000);
    open(world, a);
    a.send({ t: 'auto', auto: manual });
    const flipped = encodeBoard(board({ 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 8: 3 }, { 25: 1, 13: 14 }));
    world.hub.roomByCode(code)!.arrange({
      phase: 'roll',
      turn: 1,
      dice: null,
      left: [],
      moves: [],
      board: flipped,
      start: flipped,
    });
    world.advance(1500);
    expect(events(a).at(-1)).toMatchObject({ k: 'commit', side: 1, entry: { s: 1, m: [] } });
    expect(a.match.game).toMatchObject({ turn: 0, phase: 'roll' });
  });

  it('öndeyken kapanan, geçmeden önce katlayabilir', () => {
    const world = new World();
    // On dört pulu toplanmış, son pulu kırılmış: rakibin daha on beş pulu var.
    const ahead = encodeBoard(board({ 25: 1 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 5 }));
    const { a, b } = atGate(world, { target: 5 }, ahead);
    expect(a.match.autoAt).toBe(world.time + 2500);
    world.advance(2000);
    expect(a.match.game).toMatchObject({ turn: 0, phase: 'roll' });
    a.send({ t: 'double' });
    b.send({ t: 'answer', take: true });
    expect(a.match.game).toMatchObject({ cube: 2, cubeOwner: 1, turn: 0 });
    // Küp artık rakipte: sorulacak bir şey kalmadı, el hemen geçer.
    expect(a.match.autoAt).toBeNull();
    world.advance(600);
    expect(a.match.game).toMatchObject({ turn: 1, phase: 'roll' });
  });

  it('pes teklifi, el kendiliğinden geçse de cevap bekler', () => {
    const world = new World();
    const { a, b } = atGate(world);
    b.send({ t: 'auto', auto });
    a.send({ t: 'resign', kind: 'single' });
    world.advance(10_000);
    // Sıra karşıya geçti ama onun oto zarı teklifi silip götürmedi.
    expect(b.match).toMatchObject({
      resignOffer: { by: 0, kind: 'single' },
      game: { turn: 1, phase: 'roll' },
    });
    b.send({ t: 'resign.answer', accept: false });
    world.advance(600);
    expect(events(b).findLast((ev) => ev.k === 'roll')).toMatchObject({ side: 1 });
    expect(world.errors).toEqual([]);
  });
});

describe('katlama küpü', () => {
  /** Küpün ortada olduğu, ilk eli oynanmış oyunda sıra `turn` tarafındadır. */
  function atRoll(world: World, options: Parameters<Client['create']>[0], turn: Side, layout?: string) {
    const seated = seat(world, options);
    for (const p of [seated.a, seated.b]) p.send({ t: 'auto', auto: manual });
    for (let i = 0; i < 2; i++) playTurn(seated.by);
    world.hub.roomByCode(seated.code)!.arrange({
      phase: 'roll',
      turn,
      turnNo: 2,
      dice: null,
      left: [],
      moves: [],
      ...(layout && { board: layout, start: layout }),
    });
    return seated;
  }

  /** İlk oyuncu ikincisini mars etmek üzere. */
  const crushing = encodeBoard(board({ 1: 2, 2: 2 }, { 13: 15 }));

  it('yeni odada açık gelir, ilk el oynanmadan katlanmaz', () => {
    for (const [playOpeningDice, refusal] of [
      [true, /yapılamaz/],
      [false, /katlayamazsın/],
    ] as const) {
      const world = new World();
      const { a, by } = seat(world, { target: 5, rules: { ...RULESETS.turkish, playOpeningDice } });
      const double = () => {
        const player = by(a.match.game.turn);
        player.send({ t: 'double' });
        return player.last('toast')?.text;
      };
      expect(double()).toMatch(refusal);
      playTurn(by);
      double();
      expect(a.match.game.phase).toBe('double');
    }
  });

  it('kabul edilince değer ikiye katlanır ve küp el değiştirir', () => {
    const world = new World();
    const { a, b } = atRoll(world, { target: 5 }, 0);
    a.send({ t: 'double' });
    expect(a.match.game.phase).toBe('double');
    a.send({ t: 'answer', take: true });
    expect(a.last('toast')!.text).toMatch(/rakibinde/);
    b.send({ t: 'answer', take: true });
    expect(a.match.game).toMatchObject({ cube: 2, cubeOwner: 1, phase: 'roll', turn: 0 });
    a.send({ t: 'double' });
    expect(a.last('toast')!.text).toMatch(/katlayamazsın/);
  });

  it('reddedilince katlayan eski değer kadar puan alır', () => {
    const world = new World();
    const { a, b } = atRoll(world, { target: 5 }, 1);
    b.send({ t: 'double' });
    a.send({ t: 'answer', take: false });
    expect(b.match.score).toEqual([0, 1]);
    expect(b.match.games[0]!.result.reason).toBe('drop');
  });

  it('marsı da çarpar; maça tek puan kalınca yalnızca bir oyun küpsüz oynanır', () => {
    const world = new World();
    const { a, b, by, code } = atRoll(world, { target: 5 }, 0);
    const next = () => {
      nextGame(world, { a, b });
      playTurn(by);
      return a.match.game;
    };
    a.send({ t: 'double' });
    b.send({ t: 'answer', take: true });
    winByMars(world, { by, code }, 0);
    expect(a.match).toMatchObject({ score: [4, 0], games: [{ result: { kind: 'gammon', points: 4 } }] });

    const crawford = next();
    expect(crawford).toMatchObject({ no: 2, crawford: true, phase: 'roll' });
    by(crawford.turn).send({ t: 'double' });
    expect(a.match.game.phase).toBe('roll');
    a.send({ t: 'resign', kind: 'single' });
    if (b.match.resignOffer) b.send({ t: 'resign.answer', accept: true });
    expect(a.match.score).toEqual([4, 1]);

    next();
    expect(a.match.game).toMatchObject({ no: 3, crawford: false });
    if (a.match.game.turn === 0) playTurn(by);
    b.send({ t: 'double' });
    expect(a.match.game.phase).toBe('double');
    expect(world.errors).toEqual([]);
  });

  it('katlanınca, önceki değerle verilmiş pes teklifi düşer', () => {
    const world = new World();
    const { a, b } = atRoll(world, { target: 5 }, 0);
    b.send({ t: 'resign', kind: 'single' });
    expect(a.match.resignOffer).toEqual({ by: 1, kind: 'single' });
    a.send({ t: 'double' });
    expect(a.match.resignOffer).toBeNull();
    a.send({ t: 'resign', kind: 'single' });
    b.send({ t: 'answer', take: true });
    expect(b.match).toMatchObject({ resignOffer: null, score: [0, 0], game: { cube: 2 } });
  });

  it('oto zar, katlayabilecek oyuncuya öndeyken karar süresi tanır', () => {
    const calm = new World();
    const even = atRoll(calm, { target: 5 }, 0, encodeBoard(initialBoard())).a;
    even.send({ t: 'auto', auto });
    expect(even.match.autoAt).toBeNull();
    calm.advance(600);
    expect(even.match.game.phase).toBe('move');

    const world = new World();
    const ahead = encodeBoard(board({ 6: 3, 5: 3, 4: 3 }, { 6: 4, 5: 4, 4: 3, 3: 3 }));
    const { a, b } = atRoll(world, { target: 5 }, 0, ahead);
    a.send({ t: 'auto', auto });
    expect(a.match.autoAt).toBe(world.time + 2500);
    world.advance(2400);
    expect(a.match.game.phase).toBe('roll');
    a.send({ t: 'double' });
    b.send({ t: 'answer', take: true });
    // Küp artık rakibinde: beklemeye gerek yok.
    expect(a.match).toMatchObject({ autoAt: null, game: { phase: 'roll' } });
    world.advance(600);
    expect(a.match.game.dice).not.toBeNull();
  });

  it('süresi dolanın yerine skora bakılarak cevap verilir', () => {
    for (const [layout, taken] of [
      [undefined, true],
      [crushing, false],
    ] as const) {
      const world = new World();
      const { a } = atRoll(world, { target: 5, turnSeconds: 30 }, 0, layout);
      a.send({ t: 'double' });
      world.advance(34_000);
      expect(a.all('g').some((m) => m.ev.k === (taken ? 'take' : 'drop'))).toBe(true);
    }
  });

  it('teklifi cevaplamadan kalkan onu geri çevirmiş sayılır', () => {
    const world = new World();
    const { a, b } = atRoll(world, { target: 5 }, 0, crushing);
    expect(a.match.ifLeft[1]).toEqual({ winner: 0, score: [2, 0] });
    a.send({ t: 'double' });
    expect(a.match.ifLeft[1]).toEqual({ winner: 0, score: [1, 0] });
    b.send({ t: 'forfeit' });
    expect(a.match).toMatchObject({ winner: 0, score: [1, 0], games: [{ result: { kind: 'single' } }] });
  });

  it('bot sırası gelince katlar, teklife cevap verir; maç takılmadan biter', () => {
    const world = new World(7);
    const a = world.player('Kerem');
    a.create({ target: 7 }, 'medium');
    a.send({ t: 'auto', auto: { ...auto, roll: false } });
    world.advance(3000);
    for (let i = 0; i < 1000 && a.match.winner === null; i++) {
      world.advance(1000);
      const { game } = a.match;
      if (a.match.winner !== null || game.phase === 'opening') continue;
      if (game.phase === 'over') a.send({ t: 'ready', seed: 'cd'.repeat(16) });
      else if (game.phase === 'double' && game.turn === 1) a.send({ t: 'answer', take: true });
      else if (game.phase !== 'double' && game.turn === 0) {
        if (game.phase === 'roll' && game.turnNo % 5 === 0) a.send({ t: 'double' });
        if (a.match.game.phase !== 'double') playTurn(() => a);
      }
    }
    const said = a.all('g').map((m) => `${m.ev.k}${'side' in m.ev ? m.ev.side : ''}`);
    expect(said).toEqual(expect.arrayContaining(['double0', 'take1', 'double1', 'take0']));
    expect(a.match.winner).not.toBeNull();
    expect(a.match.score[a.match.winner!]).toBeGreaterThanOrEqual(7);
    expect(world.errors).toEqual([]);
  });
});

describe('süre ve kopma', () => {
  it('süre dolunca el sistem tarafından oynanır, üçüncüde maç bırakılmış sayılır', () => {
    const world = new World();
    const { a, b } = seat(world, { turnSeconds: 30 });
    for (const p of [a, b]) p.send({ t: 'auto', auto: manual });
    world.advance(34_000);
    expect(a.all('g').some((m) => m.ev.k === 'timeout' && m.ev.count === 1)).toBe(true);
    world.advance(400_000);
    const { endReason, quitter, winner } = a.match;
    expect(endReason).toBe('timeout');
    expect(winner).toBe(other(quitter!));
    expect(a.last('chat')!.msg.text).toMatch(/süreyi üç kez doldurdu, maç [12]-0 (Kerem|Ali) adına yazıldı$/);
    expect(world.errors).toEqual([]);
  });

  it('kopan oyuncu kaldığı yerden devam eder; çok beklerse rakip galibiyeti alabilir', () => {
    const world = new World();
    const { a, b, by, code } = seat(world);
    for (let i = 0; i < 2; i++) playTurn(by);
    b.drop();
    expect(a.room.seats[1]).toMatchObject({ connected: false });
    a.send({ t: 'claim' });
    expect(a.last('toast')!.text).toMatch(/beklemelisin/);
    b.reconnect();
    expect(b.last('welcome')!.activeRoom).toBe(code);
    b.enter(code);
    expect(b.match.game).toEqual(a.match.game);
    b.drop();
    world.advance(CLAIM_AFTER + 1);
    a.send({ t: 'claim' });
    expect(a.match).toMatchObject({ winner: 0, endReason: 'left', quitter: 1, score: [1, 0] });
  });

  it('sunucu yeniden başlasa da maç, zarlar ve puan kaldığı yerden sürer', () => {
    const world = new World();
    const { a, b, by, code } = seat(world, { turnSeconds: 60 });
    for (let i = 0; i < 5; i++) playTurn(by);
    const before = structuredClone(a.match.game);
    world.advance(5000);
    const player = by(before.turn);
    player.send({ t: 'roll' });
    const rolled = a.match.game.dice;
    world.restart();
    for (const p of [a, b]) {
      p.reconnect();
      p.enter(code);
    }
    expect(a.match.game.dice).toEqual(rolled);
    expect(a.match.game.board).toBe(before.board);
    expect(a.match.paused).toBe(false);
    for (let i = 0; i < 5; i++) {
      playTurn(by);
      world.advance(3000);
    }
    expect(world.errors).toEqual([]);
  });

  it('masada kimse kalmayınca saat durur', () => {
    const world = new World();
    const { a, b, code } = seat(world, { turnSeconds: 30 });
    a.drop();
    b.drop();
    world.advance(3_600_000);
    a.reconnect();
    a.enter(code);
    expect(a.match.winner).toBeNull();
    expect(a.match.turnEndsAt! - world.time).toBeGreaterThan(20_000);
  });

  it('daha fazlası mümkünken pes etmek rakibin onayına bağlıdır', () => {
    const world = new World();
    const { a, b } = seat(world);
    for (const kind of ['single', 'gammon'] as const) {
      a.send({ t: 'resign', kind });
      expect(b.match.resignOffer).toEqual({ by: 0, kind });
      b.send({ t: 'resign.answer', accept: false });
      expect(b.match.resignOffer).toBeNull();
    }
    a.send({ t: 'resign', kind: 'backgammon' });
    expect(b.match.score).toEqual([0, 3]);
    // Hiç el oynanmadan verilen oyun da maçın bir oyunudur.
    nextGame(world, { a, b });
    expect(b.match).toMatchObject({ game: { no: 2 }, games: [{ no: 1, turns: 0 }] });
  });

  it('bot pes teklifini, daha fazlasını almaya yakınsa geri çevirir', () => {
    const offer = (mine: Record<number, number>, kind: 'single' | 'gammon') => {
      const world = new World();
      const a = world.player('Deniz');
      const code = a.create({}, 'medium');
      world.advance(3000);
      open(world, a);
      const layout = encodeBoard(board(mine, { 1: 3, 2: 3, 3: 2 }));
      world.hub.roomByCode(code)!.arrange({ phase: 'roll', turn: 0, board: layout, start: layout });
      a.send({ t: 'resign', kind });
      return a.match.score;
    };
    // Tek pul geride: mars kaçmaz ama katmerli olmaz.
    const oneBack = { 19: 1, 13: 14 };
    expect(offer(oneBack, 'single')).toEqual([0, 0]);
    expect(offer(oneBack, 'gammon')).toEqual([0, 2]);
    // Altı pul geride: katmerli mars geliyor.
    expect(offer({ 19: 6, 13: 9 }, 'gammon')).toEqual([0, 0]);
  });
});

describe('yarım kalan maç', () => {
  /** Masada söylenen sonuçla gerçekleşen aynı olmalı. */
  function leave(client: Client, side: Side) {
    const said = client.match.ifLeft[side];
    client.send({ t: 'forfeit' });
    const { winner, score, quitter, endReason, ratingChange } = client.match;
    expect({ quitter, endReason, score }).toEqual({ quitter: side, endReason: 'left', score: said.score });
    if (said.winner === null) expect(ratingChange).toBeNull();
    else expect(winner).toBe(said.winner);
  }

  const standings = (client: Client) =>
    client
      .request<LeaderRow[]>({ t: 'leaderboard', period: 'all' })
      .map((r) => `${r.name} ${r.rating} ${r.wins}-${r.losses}`);

  it('önde olan kazanır, masadan kalkan kendisi olsa da', () => {
    // Gerçek bir maçtan: ilk oyun mars bitti, ikincisi kendiliğinden başladı, kazanan kalktı.
    const world = new World();
    const { a, b, by, code } = seat(world, { target: 3 });
    a.send({ t: 'auto', auto: { ...auto, forced: false } });
    winByMars(world, { by, code }, 0);
    world.advance(17_000);
    open(world, a);
    expect(a.match.game).toMatchObject({ no: 2, turnNo: 0, phase: 'move' });
    leave(a, 0);
    expect(b.match).toMatchObject({ winner: 0, score: [2, 0], ratingChange: [14.1, -14.1] });
    expect(a.last('chat')!.msg.text).toBe('Kerem masayı bıraktı, maç 2-0 Kerem adına yazıldı');
    expect(standings(b)).toEqual(['Kerem 1514 1-0', 'Ali 1486 0-1']);
    const profile = b.request<Profile>({ t: 'profile', user: a.id });
    expect(profile).toMatchObject({ position: 1, wins: 1, gamesWon: 1, gamesLost: 0, streak: 1 });
    expect(b.request<Replay>({ t: 'replay', match: profile.matches[0]!.id }).games).toHaveLength(1);
    expect(world.errors).toEqual([]);
  });

  it('oynadığı yarım oyun kalkanın aleyhine yazılır, eşitlikte kalkan kaybeder', () => {
    const world = new World();
    const { a, b, by, code } = seat(world, { target: 5 });
    winByMars(world, { by, code }, 0);
    nextGame(world, { a, b });
    for (let i = 0; i < 4; i++) playTurn(by);
    // 2-0 öndeyken kalksa 2-1 kazanır; bir sayı daha verince 2-2 olur.
    expect(a.match.ifLeft[0]).toEqual({ winner: 0, score: [2, 1] });
    a.send({ t: 'resign', kind: 'single' });
    b.send({ t: 'resign.answer', accept: true });
    nextGame(world, { a, b });
    for (let i = 0; i < 4; i++) playTurn(by);
    leave(a, 0);
    expect(a.match).toMatchObject({ winner: 1, score: [2, 2] });
    expect(standings(a)[0]).toBe('Ali 1514 1-0');
  });

  it('mars olmak üzere kaçan iki, katmerli mars olmak üzere kaçan üç sayı verir', () => {
    for (const [mine, kind, points] of [
      [{ 13: 15 }, 'gammon', 2],
      [{ 19: 6, 13: 9 }, 'backgammon', 3],
    ] as const) {
      const world = new World();
      const { a, b, by, code } = seat(world, { target: 5 });
      winByMars(world, { by, code }, 0);
      nextGame(world, { a, b });
      for (let i = 0; i < 2; i++) playTurn(by);
      const lost = encodeBoard(board(mine, { 1: 2, 2: 2 }));
      world.hub.roomByCode(code)!.arrange({ phase: 'roll', turn: 0, board: lost, start: lost });
      leave(a, 0);
      expect(a.match).toMatchObject({ winner: 1, score: [2, points] });
      expect(a.match.games.at(-1)!.result).toMatchObject({ winner: 1, kind, points });
    }
  });

  it('hiç oynanmadan bırakılan maç sayılmaz', () => {
    const world = new World();
    const { a, b, by } = seat(world);
    const starter = a.match.game.turn;
    playTurn(by);
    leave(by(other(starter)), other(starter));
    expect(a.last('chat')!.msg.text).toMatch(/masayı bıraktı, maç sayılmadı$/);
    expect(standings(b)).toEqual([]);
    expect(b.request<Profile>({ t: 'profile', user: a.id }).matches).toEqual([]);
  });

  it('iki oyuncu da dönmezse masa kapanırken önde olan kazanır', () => {
    const world = new World();
    const c = world.player('Bakan');
    const { a, b, by, code } = seat(world, { target: 3 });
    winByMars(world, { by, code }, 1);
    for (const p of [a, b]) p.drop();
    world.advance(47 * 3_600_000);
    expect(standings(c)).toEqual([]);
    world.advance(2 * 3_600_000);
    expect(standings(c)).toEqual(['Ali 1514 1-0', 'Kerem 1486 0-1']);
    expect(world.hub.roomByCode(code)).toBeNull();
    expect(world.errors).toEqual([]);
  });
});

describe('botlar', () => {
  it.each(['easy', 'medium', 'hard'] as const)(
    '%s bot oyunu hatasız sonuna kadar oynar',
    (level) => {
      const world = new World(level.length);
      const a = world.player('Kerem');
      a.create({ target: 1 }, level);
      a.send({ t: 'auto', auto });
      for (let i = 0; i < 600 && a.room.status !== 'finished'; i++) {
        world.advance(1000);
        const started = a.inbox.some((m) => m.t === 'g');
        if (started && a.match.game.phase === 'move' && a.match.game.turn === 0) playTurn(() => a);
      }
      expect(a.match.winner).not.toBeNull();
      expect(a.match.ratingChange).toBeNull();
      for (const m of a.all('g')) expect(isValidBoard(decodeBoard(m.m.game.board))).toBe(true);
      expect(world.errors).toEqual([]);
    },
    60_000,
  );

  it('torpil açılınca zarlar oyuncudan yana gelir, herkes görür, puan işlemez', () => {
    const world = new World(11);
    const a = world.player('Kerem');
    const watcher = world.player('Ali');
    const code = a.create({ target: 3 }, 'medium');
    watcher.enter(code);
    a.send({ t: 'auto', auto });
    a.send({ t: 'torpil', on: true });
    expect(watcher.room.seats.map((s) => s!.torpil)).toEqual([true, false]);
    expect(watcher.last('chat')!.msg.text).toBe('Kerem torpil yaptı: zarlar ondan yana');
    for (let i = 0; i < 1500 && a.room.status !== 'finished'; i++) {
      world.advance(1000);
      if (!a.inbox.some((m) => m.t === 'g')) continue;
      const { phase, turn } = a.match.game;
      if (phase === 'move' && turn === 0) playTurn(() => a);
      if (phase === 'over') a.send({ t: 'ready', seed: 'cd'.repeat(16) });
    }
    // İlk yasal hamleyi oynayan biri bile kazanır.
    expect(a.match.winner).toBe(0);
    expect(a.match).toMatchObject({ rigged: true, ratingChange: null });
    expect(a.match.stats[0].hits).toBeGreaterThan(a.match.stats[1].hits);
    for (const { ev } of a.all('g')) if (ev.k === 'opening') expect(ev.starter).toBe(0);
    expect(world.errors).toEqual([]);
  }, 60_000);

  it('süren maçta açılıp kapanır; kapanınca zar kilitli sıradan devam eder', () => {
    const world = new World(12);
    const a = world.player('Kerem');
    const code = a.create({ target: 1 }, 'easy');
    world.advance(3000);
    open(world, a);
    const room = world.hub.roomByCode(code)!;
    const start = board({ 6: 5, 8: 5, 13: 5 }, { 25: 1, 20: 1, 6: 13 });
    const roll = () => {
      room.arrange({ phase: 'roll', turn: 0, board: encodeBoard(start) });
      a.send({ t: 'roll' });
      return a.match.game.dice!;
    };
    expect(a.match.rigged).toBe(false);
    const { diceIndex } = room.state.match!;
    a.send({ t: 'torpil', on: true });
    // Gelen her zar 5'teki pulu kırıp üstüne kapı aldırır.
    for (let i = 0; i < 8; i++) {
      const plays = allPlays(start, 0, diceToLeft(roll()), [], RULESETS.turkish);
      expect(plays.some((p) => p.moves.some((m) => m.hit) && at(p.board, 0, 5) >= 2)).toBe(true);
    }
    expect(a.match.rigged).toBe(true);
    a.send({ t: 'torpil', on: false });
    expect(a.room.seats[0]!.torpil).toBe(false);
    const { server, client } = room.state.match!.fair;
    for (let i = 0; i < 5; i++) expect(roll()).toEqual(diceAt(server, client, diceIndex + i));
  });

  it('bot maçı sıralamaya girmez, geçmişte iz bırakmaz', () => {
    const world = new World(14);
    const a = world.player('Kerem');
    const code = a.create({ target: 1 }, 'easy');
    world.advance(3000);
    open(world, a);
    winByMars(world, { by: () => a, code }, 0);
    expect(a.match.winner).toBe(0);
    const profile = a.request<Profile>({ t: 'profile', user: a.id });
    expect(profile).toMatchObject({ position: null, wins: 0, history: [], rivals: [], matches: [] });
    expect(a.request<LeaderRow[]>({ t: 'leaderboard', period: 'all' })).toEqual([]);
    expect(() => a.request({ t: 'replay', match: a.match.id })).toThrow(/bulunamadı/);
  });

  it('insana karşı torpil olmaz: zar hep kilitli sıradan gelir', () => {
    const world = new World(13);
    const { a, b, by, code } = seat(world);
    a.send({ t: 'torpil', on: true });
    expect(a.last('toast')!.text).toBe('Torpil yalnızca robota karşı açılır.');
    expect(b.room.seats.map((s) => s!.torpil)).toEqual([false, false]);
    // Biri kayda elle torpil yazsa bile zar değişmez.
    const room = world.hub.roomByCode(code)!;
    for (const s of room.state.seats) s!.torpil = true;
    const { fair, diceIndex } = room.state.match!;
    for (let i = 0; i < 40; i++) {
      const turn: Side = i % 2 === 0 ? 0 : 1;
      room.arrange({ phase: 'roll', turn, board: encodeBoard(initialBoard()) });
      by(turn).send({ t: 'roll' });
      expect(a.match.game.dice).toEqual(diceAt(fair.server, fair.client, diceIndex + i));
    }
    expect(a.match.rigged).toBe(false);
  });

  it('bota karşı ipucu verilir, insana karşı verilmez', () => {
    const world = new World(3);
    const { a, by } = seat(world);
    const player = by(a.match.game.turn);
    player.send({ t: 'roll' });
    expect(() => player.request({ t: 'hint' })).toThrow(/bota karşı/);
  });
});

describe('kimlik ve güvenlik', () => {
  it('takma adlar Türkçe harf ve büyük/küçük farkıyla çalınamaz', () => {
    const world = new World();
    world.player('Şükrü');
    expect(() => world.player('sukru')).toThrow(/alınmış/);
    expect(() => world.player('ŞÜKRÜ ')).toThrow(/alınmış/);
    expect(() => world.player('Usta Şevket')).toThrow(/alınmış/);
    expect(() => world.player('x')).toThrow(/en az 2/);
    expect(() => world.player('<script>')).toThrow(/yalnızca harf/);
  });

  it('cihaz koduyla ikinci cihaz aynı hesaba bağlanır, kod tek kullanımlıktır', () => {
    const world = new World();
    const phone = world.player('Kerem');
    const { code } = phone.request<{ code: string }>({ t: 'device.code' });
    const laptop = world.client();
    const { token } = laptop.request<{ token: string }>({ t: 'device.link', code });
    expect(laptop.last('me')!.me!.id).toBe(phone.id);
    expect(token).not.toBe(phone.token);
    expect(() => world.client().request({ t: 'device.link', code })).toThrow(/yanlış/);
  });

  it('bozuk, dev ve hızlı mesajlar sunucuyu düşürmez', () => {
    const world = new World();
    const c = world.player('Kerem');
    for (const junk of ['', '{', '[]', 'null', '{"t":"move"}', '{"t":"__proto__"}', '{"t":"register"}'])
      c.raw(junk);
    c.create();
    for (let i = 0; i < 50; i++) c.send({ t: 'chat', text: `mesaj ${i}` });
    expect(c.all('chat').filter((m) => m.msg.kind === 'text').length).toBeLessThan(10);
    c.raw('x'.repeat(5000));
    expect(c.open).toBe(false);
    expect(world.errors).toEqual([]);
  });

  it('sessiz kalan ölü bağlantı kapatılır', () => {
    const world = new World();
    const c = world.player('Kerem');
    world.advance(90_000);
    expect(c.open).toBe(true);
    c.silent = true;
    world.advance(90_000);
    expect(c.open).toBe(false);
    expect(world.hub.stats().connections).toBe(0);
  });
});
