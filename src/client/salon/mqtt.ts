import type { Later } from './timer';

export type Bytes = Uint8Array<ArrayBuffer>;

export interface MqttOptions {
  url: string;
  clientId: string;
  /** Bağlantı kopunca aracının bizim adımıza yayınlayacağı mesaj. */
  will: { topic: string; payload: Bytes };
  topics: string[];
  later: Later;
  /** Abonelikler kuruldu. */
  onReady(): void;
  onMessage(topic: string, payload: Bytes): void;
  onClose(): void;
}

const CONNECT = 0x10;
const CONNACK = 0x20;
const PUBLISH = 0x30;
const SUBSCRIBE = 0x82;
const SUBACK = 0x90;
const PINGREQ = 0xc0;

const KEEP_ALIVE = 12;
const CONNECT_TIMEOUT = 9000;
const PROBE_TIMEOUT = 2500;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Başında iki baytlık uzunluğu olan alan. */
function field(data: string | Bytes): Bytes {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  const out = new Uint8Array(bytes.length + 2);
  out[0] = bytes.length >> 8;
  out[1] = bytes.length & 255;
  out.set(bytes, 2);
  return out;
}

function packet(head: number, ...parts: Bytes[]): Bytes {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const size: number[] = [];
  let rest = length;
  do {
    const byte = rest % 128;
    rest = Math.floor(rest / 128);
    size.push(rest > 0 ? byte | 128 : byte);
  } while (rest > 0);
  const out = new Uint8Array(1 + size.length + length);
  out[0] = head;
  out.set(size, 1);
  let at = 1 + size.length;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * WebSocket üstünde küçük bir MQTT 3.1.1 istemcisi (QoS 0). Hazır kütüphaneler
 * yüzlerce kilobayt; burada gereken yalnızca yayın, abonelik, saklanan mesaj ve
 * vasiyet.
 */
export class Mqtt {
  private readonly socket: WebSocket;
  private pending: Bytes = new Uint8Array(0);
  private ready = false;
  private ended = false;
  private heard = Date.now();

  constructor(private readonly options: MqttOptions) {
    // Tarayıcı, içinde kullanıcı adı olan adresi kabul etmez; o bilgi CONNECT paketinde gider.
    const address = new URL(options.url);
    address.username = '';
    address.password = '';
    this.socket = new WebSocket(address, 'mqtt');
    this.socket.binaryType = 'arraybuffer';
    this.socket.onopen = () => this.write(this.hello());
    this.socket.onmessage = ({ data }) => this.receive(new Uint8Array(data as ArrayBuffer));
    this.socket.onclose = () => this.end();
    this.socket.onerror = () => this.end();
    options.later(CONNECT_TIMEOUT, () => {
      if (!this.ready) this.end();
    });
  }

  publish(topic: string, payload: Bytes, keep: boolean): void {
    this.write(packet(PUBLISH | (keep ? 1 : 0), field(topic), payload));
  }

  /** Uykudan dönünce hat açık görünüp ölmüş olabilir: yokla, ses yoksa kapat. */
  probe(): void {
    const before = this.heard;
    this.write(packet(PINGREQ));
    this.options.later(PROBE_TIMEOUT, () => {
      if (this.heard === before) this.end();
    });
  }

  /** Hattı bırakır. Veda paketi yollanmaz ki aracı vasiyeti yayınlasın. */
  end(): void {
    if (this.ended) return;
    this.ended = true;
    this.socket.close();
    this.options.onClose();
  }

  private write(data: Bytes): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(data);
  }

  private subscribe(): void {
    const packetId = Uint8Array.of(0, 1);
    const topics = this.options.topics.flatMap((topic) => [field(topic), Uint8Array.of(0)]);
    this.write(packet(SUBSCRIBE, packetId, ...topics));
  }

  private hello(): Bytes {
    const { clientId, will } = this.options;
    const { username, password } = new URL(this.options.url);
    const version = [...field('MQTT'), 4];
    const cleanSessionWithWill = 0x06;
    const withLogin = username ? 0xc0 : 0;
    const head = Uint8Array.from([...version, cleanSessionWithWill | withLogin, 0, KEEP_ALIVE]);
    const login = username ? [field(username), field(password)] : [];
    return packet(CONNECT, head, field(clientId), field(will.topic), field(will.payload), ...login);
  }

  private stayAlive(): void {
    this.options.later(KEEP_ALIVE * 500, () => {
      if (this.ended) return;
      if (Date.now() - this.heard > KEEP_ALIVE * 1500) {
        this.end();
        return;
      }
      this.write(packet(PINGREQ));
      this.stayAlive();
    });
  }

  /** Paketler WebSocket çerçevelerine bölünmüş ya da birleşmiş gelebilir. */
  private receive(chunk: Bytes): void {
    this.heard = Date.now();
    const data = new Uint8Array(this.pending.length + chunk.length);
    data.set(this.pending);
    data.set(chunk, this.pending.length);
    let at = 0;
    while (!this.ended) {
      let size = 0;
      let unit = 1;
      let cursor = at + 1;
      let byte = 128;
      while (byte & 128 && cursor < data.length) {
        byte = data[cursor++]!;
        size += (byte & 127) * unit;
        unit *= 128;
      }
      if (byte & 128 || cursor + size > data.length) break;
      this.handle(data[at]!, data.slice(cursor, cursor + size));
      at = cursor + size;
    }
    this.pending = data.slice(at);
  }

  private handle(head: number, body: Bytes): void {
    switch (head & 0xf0) {
      case CONNACK:
        if (body[1] !== 0) this.end();
        else this.subscribe();
        return;
      case SUBACK:
        if (this.ready) return;
        this.ready = true;
        this.stayAlive();
        this.options.onReady();
        return;
      case PUBLISH: {
        const length = (body[0]! << 8) | body[1]!;
        this.options.onMessage(decoder.decode(body.subarray(2, 2 + length)), body.slice(2 + length));
        return;
      }
    }
  }
}
