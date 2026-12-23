import {
  type ClientMessage,
  type ClientNotice,
  type ClientRequest,
  type ErrorCode,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '../../shared/protocol';

export type Status = 'connecting' | 'online' | 'offline';

export interface Pipe {
  send(text: string): void;
  close(): void;
}

/** Bir bağlantı açar: sunucuya WebSocket ya da masaları yürüten tarayıcıya hat. */
export type Dial = (on: { open(): void; message(text: string): void; close(): void }) => Pipe;

export class RequestFailed extends Error {
  constructor(
    message: string,
    readonly code?: ErrorCode,
  ) {
    super(message);
  }
}

interface Handlers {
  /** Sunucuya tanıtılacak anahtar. */
  token(): string | undefined;
  status(status: Status): void;
  message(message: ServerMessage): void;
}

const PING_EVERY = 20_000;
const SILENT_LIMIT = 45_000;
const REQUEST_TIMEOUT = 12_000;

/**
 * Kopunca kendiliğinden yeniden bağlanan hat. Uygulamanın geri kalanı
 * yalnızca `request` (cevap bekler) ve `notify` (beklemez) kullanır.
 */
export class Connection {
  private pipe: Pipe | null = null;
  private live = false;
  private attempts = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private heard = 0;
  private nextId = 1;
  private readonly waiting = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }
  >();
  /** Sunucu saati − cihaz saati; en kısa gecikmeli ölçüm en doğrusudur. */
  private offset = 0;
  private bestTrip = Number.POSITIVE_INFINITY;

  constructor(
    private readonly dial: Dial,
    private readonly handlers: Handlers,
  ) {}

  start(): void {
    this.connect();
    setInterval(() => this.beat(), PING_EVERY);
    addEventListener('online', () => this.wake());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.wake();
    });
  }

  serverNow(): number {
    return Date.now() + this.offset;
  }

  notify(body: ClientNotice): void {
    this.write(body);
  }

  request<T>(body: ClientRequest): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.live) {
        reject(new RequestFailed('Bağlantı yok, yeniden bağlanılıyor…'));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new RequestFailed('Sunucu cevap vermedi, tekrar dene.'));
      }, REQUEST_TIMEOUT);
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      this.write({ ...body, id });
    });
  }

  private write(message: ClientMessage): void {
    if (this.live) this.pipe?.send(JSON.stringify(message));
  }

  private connect(): void {
    clearTimeout(this.retry);
    this.handlers.status('connecting');
    let current = true;
    const pipe = this.dial({
      open: () => {
        if (!current) return;
        this.live = true;
        this.heard = Date.now();
        // Yeni hattın ucundaki saat başka bir cihazın olabilir.
        this.bestTrip = Number.POSITIVE_INFINITY;
        const token = this.handlers.token();
        this.write({ t: 'hello', v: PROTOCOL_VERSION, ...(token && { token }) });
        this.ping();
      },
      message: (text) => {
        if (current) this.receive(JSON.parse(text) as ServerMessage);
      },
      close: () => {
        if (!current) return;
        current = false;
        this.dropped();
      },
    });
    this.pipe = {
      send: (text) => pipe.send(text),
      close: () => {
        current = false;
        pipe.close();
      },
    };
  }

  private receive(message: ServerMessage): void {
    this.heard = Date.now();
    if (message.t === 'pong') {
      const trip = Date.now() - message.at;
      // Eski ölçümü yavaşça unut: cihaz saati ya da ağ değişmiş olabilir.
      this.bestTrip *= 1.05;
      if (trip <= this.bestTrip) {
        this.bestTrip = trip;
        this.offset = message.now + trip / 2 - Date.now();
      }
      return;
    }
    if (message.t === 'r') {
      const entry = this.waiting.get(message.id);
      if (!entry) return;
      this.waiting.delete(message.id);
      clearTimeout(entry.timer);
      if (message.ok) entry.resolve(message.d);
      else entry.reject(new RequestFailed(message.e, message.c));
      return;
    }
    if (message.t === 'welcome') {
      if (this.bestTrip === Number.POSITIVE_INFINITY) this.offset = message.now - Date.now();
      this.attempts = 0;
      this.handlers.message(message);
      this.handlers.status('online');
      return;
    }
    this.handlers.message(message);
  }

  private dropped(): void {
    this.live = false;
    this.pipe = null;
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new RequestFailed('Bağlantı koptu, yeniden bağlanılıyor…'));
    }
    this.waiting.clear();
    this.attempts++;
    this.handlers.status(this.attempts > 2 ? 'offline' : 'connecting');
    const delay = Math.min(8000, 400 * 2 ** (this.attempts - 1)) * (0.7 + Math.random() * 0.6);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), delay);
  }

  private reconnect(): void {
    this.pipe?.close();
    this.live = false;
    this.connect();
  }

  private ping(): void {
    this.write({ t: 'ping', at: Date.now() });
  }

  private beat(): void {
    if (!this.live) return;
    if (Date.now() - this.heard > SILENT_LIMIT) this.reconnect();
    else this.ping();
  }

  /** Telefon uykudan ya da ağ kesintisinden döndü: beklemeden yokla. */
  private wake(): void {
    if (!this.live) {
      this.attempts = 0;
      this.reconnect();
      return;
    }
    const before = this.heard;
    this.ping();
    setTimeout(() => {
      if (this.live && this.heard === before) this.reconnect();
    }, 3500);
  }
}

export const dialSocket: Dial = (on) => {
  const url = new URL('/ws', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url);
  socket.onopen = () => on.open();
  socket.onmessage = (event) => on.message(event.data as string);
  socket.onclose = () => on.close();
  return {
    send: (text) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(text);
    },
    close: () => socket.close(),
  };
};
