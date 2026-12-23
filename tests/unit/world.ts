import { Hub } from '../../src/server/core/hub';
import { MemoryStore } from '../../src/server/store/memory-store';
import type { Store } from '../../src/server/store/store';
import { DEFAULT_OPTIONS, type RoomOptions } from '../../src/shared/options';
import type { ClientMessage, ClientRequest, ServerMessage } from '../../src/shared/protocol';
import { seeded } from './helpers';

type Of<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

/** Sahte saatli dünya: gerçek zaman beklemeden dakikalarca süren maçları oynatır. */
export class World {
  time = 1_800_000_000_000;
  hub: Hub;
  errors: unknown[] = [];
  clients: Client[] = [];
  private wake: number | null = null;
  private random: () => number;

  constructor(
    seed = 1,
    readonly store: Store = new MemoryStore(),
  ) {
    this.random = seeded(seed);
    this.hub = this.boot();
  }

  private boot(): Hub {
    return new Hub(this.store, {
      now: () => this.time,
      random: () => this.random(),
      randomBytes: (n) => Uint8Array.from({ length: n }, () => Math.floor(this.random() * 256)),
      wakeAt: (at) => {
        this.wake = at;
      },
      log: (message, error) => this.errors.push([message, error]),
    });
  }

  /** Sunucuyu aynı veritabanıyla yeniden başlatır. */
  restart(): void {
    this.wake = null;
    this.hub = this.boot();
  }

  /** Zamanı ilerletir; bağlı istemciler gerçekte olduğu gibi düzenli ping atar. */
  advance(ms: number): void {
    for (let rest = ms; rest > 0; rest -= 20_000) {
      for (const client of this.clients) if (client.open && !client.silent) client.send({ t: 'ping', at: 0 });
      this.step(Math.min(rest, 20_000));
    }
  }

  private step(ms: number): void {
    const end = this.time + ms;
    while (this.wake !== null && this.wake <= end) {
      this.time = Math.max(this.time, this.wake);
      this.wake = null;
      this.hub.tick();
    }
    this.time = end;
  }

  client(): Client {
    return new Client(this);
  }

  player(name: string): Client {
    const client = new Client(this);
    client.register(name);
    return client;
  }
}

let requestId = 0;
const hex = (n: number) => n.toString(16).padStart(32, '0');

export class Client {
  inbox: ServerMessage[] = [];
  open = true;
  /** Ping atmayan (donmuş) istemci. */
  silent = false;
  token = '';
  id = '';
  private conn;

  constructor(readonly world: World) {
    world.clients.push(this);
    this.conn = this.connect();
  }

  private connect() {
    this.open = true;
    const conn = this.world.hub.open(
      (data) => this.inbox.push(JSON.parse(data) as ServerMessage),
      () => {
        this.open = false;
      },
    );
    this.world.hub.message(
      conn,
      JSON.stringify({ t: 'hello', v: 1, ...(this.token && { token: this.token }) }),
    );
    return conn;
  }

  drop(): void {
    this.open = false;
    this.world.hub.closed(this.conn);
  }

  reconnect(): void {
    this.inbox = [];
    this.conn = this.connect();
  }

  send(message: ClientMessage): void {
    this.world.hub.message(this.conn, JSON.stringify(message));
  }

  raw(data: string): void {
    this.world.hub.message(this.conn, data);
  }

  request<T = unknown>(body: ClientRequest): T {
    const id = ++requestId;
    this.world.hub.message(this.conn, JSON.stringify({ ...body, id }));
    const reply = this.inbox.find((m) => m.t === 'r' && m.id === id) as Of<'r'> | undefined;
    if (!reply) throw new Error('Cevap yok');
    if (!reply.ok) throw new Error(reply.e);
    return reply.d as T;
  }

  register(name: string): void {
    const { token } = this.request<{ token: string }>({ t: 'register', name, avatar: 'lion' });
    this.token = token;
    this.id = this.last('me')!.me!.id;
  }

  create(options: Partial<RoomOptions> = {}, bot?: 'easy' | 'medium' | 'hard'): string {
    return this.request<{ code: string }>({
      t: 'room.create',
      options: { ...DEFAULT_OPTIONS, ...options },
      seed: hex(1),
      ...(bot && { bot }),
    }).code;
  }

  enter(code: string): void {
    this.request({ t: 'room.enter', code });
  }

  sit(): number {
    return this.request<{ side: number }>({ t: 'room.sit', seed: hex(2) }).side;
  }

  last<T extends ServerMessage['t']>(type: T): Of<T> | undefined {
    return this.inbox.findLast((m) => m.t === type) as Of<T> | undefined;
  }

  all<T extends ServerMessage['t']>(type: T): Of<T>[] {
    return this.inbox.filter((m) => m.t === type) as Of<T>[];
  }

  /** İstemcinin gördüğü son maç durumu. */
  get match() {
    const last = this.inbox.findLast((m) => m.t === 'g' || m.t === 'room');
    if (last?.t === 'g') return last.m;
    if (last?.t === 'room') return last.match!;
    throw new Error('Maç yok');
  }

  get room() {
    const last = this.inbox.findLast((m) => m.t === 'meta' || m.t === 'room');
    if (last?.t === 'meta' || last?.t === 'room') return last.room;
    throw new Error('Oda yok');
  }
}
