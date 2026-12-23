import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { type Bytes, Mqtt } from './mqtt';
import type { Later } from './timer';

/**
 * Üyelik istemeyen herkese açık aktarma sunucuları. Birinin çalışması yeter.
 * `#8`: bir saniyede sekizden çok mesaj yollama, fazlasını atıyor.
 */
export const PUBLIC_RELAYS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://public:public@public.cloud.shiftr.io',
  'wss://broker.emqx.io:8084/mqtt#8',
];

/**
 * Bir sitenin kıraathanesi. Ad sürümle değişmez: yeni sekme, eskilerle ve
 * aracılarda saklanan defterle aynı yerde buluşur.
 */
export const salonName = (site: string): string => `${site} 1`;

export interface RelayOptions {
  urls: string[];
  /** Aynı adı kullananlar buluşur; konu öneki ve şifre bundan türer. */
  name: string;
  clientId: string;
  topics: string[];
  will: { topic: string; data: unknown };
  later: Later;
  /** Bir aracı hazır: abonelikler kuruldu, saklananlar geliyor. */
  onLink(): void;
  /** `data` yoksa saklanan mesaj silinmiştir. */
  onMessage(topic: string, data: unknown): void;
}

interface Link {
  readonly url: string;
  /** Bir saniyede yollanabilecek mesaj sayısı. */
  readonly limit: number;
  mqtt: Mqtt | null;
  ready: boolean;
  failures: number;
  /** Sırası gelmemiş yayınlar: aynı konuya gidenler tek mesajda birleşir. */
  readonly waiting: Map<string, { parts: Bytes[]; keep: boolean }>;
  /** Sınırlı aracıya son yollananların zamanı. */
  readonly sentAt: number[];
  paused: boolean;
}

const PACK_ABOVE = 700;
/** Aracının saydığı bir saniye; yolda sıkışan mesajlar için payı vardır. */
const SECOND = 1200;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Mesajların her birinin başına dört baytlık uzunluğunu koyup birleştirir. */
function join(parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + 4 + part.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of parts) {
    view.setUint32(at, part.length);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return out;
}

function split(payload: Bytes): Bytes[] {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const parts: Bytes[] = [];
  for (let at = 0; at + 4 <= payload.length; ) {
    const end = at + 4 + view.getUint32(at);
    parts.push(payload.slice(at + 4, end));
    at = end;
  }
  return parts;
}

async function through(data: Bytes, stream: CompressionStream | DecompressionStream): Promise<Bytes> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
}

/**
 * Her mesajı bütün aracılara birden yollar: biri çökse ya da mesajı kaybetse de
 * oyun sürer. Alıcı aynı mesajı birkaç kez görebilir.
 */
export class Relay {
  private readonly links: Link[];
  private readonly prefix: string;
  private key!: CryptoKey;
  private will!: Bytes;
  /** Şifreleme eşzamansız; sıra bozulmasın diye işler ardışık yürür. */
  private outbox: Promise<void> = Promise.resolve();
  private inbox: Promise<void> = Promise.resolve();
  /** Bu oturumda en az bir kez bağlanıldı mı? */
  reached = false;

  constructor(private readonly options: RelayOptions) {
    this.links = options.urls.map((address) => {
      const [url, limit] = address.split('#') as [string, string?];
      return {
        url,
        limit: Number(limit ?? Infinity),
        mqtt: null,
        ready: false,
        failures: 0,
        waiting: new Map(),
        sentAt: [],
        paused: false,
      };
    });
    this.prefix = `tavla/${bytesToHex(sha256(utf8ToBytes(`konu:${options.name}`))).slice(0, 20)}/`;
  }

  get online(): boolean {
    return this.links.some((link) => link.ready);
  }

  /** Bütün aracılar ya bağlandı ya da denenip olmadı. */
  get settled(): boolean {
    return this.links.every((link) => link.ready || link.failures > 0);
  }

  async start(): Promise<void> {
    const secret = Uint8Array.from(sha256(utf8ToBytes(`anahtar:${this.options.name}`)));
    this.key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt', 'decrypt']);
    this.will = join([await this.seal(this.options.will.data)]);
    for (const link of this.links) this.open(link);
  }

  send(topic: string, data: unknown, keep = false): void {
    this.enqueue(async () => {
      if (this.online) this.publish(topic, await this.seal(data), keep);
    });
  }

  /** Saklanan mesajı siler. */
  forget(topic: string): void {
    this.enqueue(async () => this.publish(topic, null, true));
  }

  /** Telefon uykudan döndü: açık görünen hatları yokla, bekleyenleri hemen dene. */
  wake(): void {
    for (const link of this.links) {
      link.failures = 0;
      if (link.ready) link.mqtt!.probe();
      else this.open(link);
    }
  }

  private enqueue(job: () => Promise<void>): void {
    this.outbox = this.outbox.then(job).catch((error) => console.error('Yayınlanamadı', error));
  }

  private publish(topic: string, message: Bytes | null, keep: boolean): void {
    for (const link of this.links) {
      if (!link.ready) continue;
      const queued = link.waiting.get(topic);
      // Saklanan kaydın yalnızca son hâli gerekir; ötekilerin hepsi gitmeli.
      if (queued && !keep) queued.parts.push(message!);
      else if (queued) queued.parts = message ? [message] : [];
      else link.waiting.set(topic, { parts: message ? [message] : [], keep });
      if (!link.paused) this.flush(link);
    }
  }

  /** Bekleyenleri aracının sınırını aşmadan yollar. */
  private flush(link: Link): void {
    link.paused = false;
    for (const [topic, { parts, keep }] of link.waiting) {
      if (link.limit < Infinity) {
        const now = Date.now();
        const wait = link.sentAt.length < link.limit ? 0 : link.sentAt[0]! + SECOND - now;
        if (wait > 0) {
          link.paused = true;
          this.options.later(wait, () => this.flush(link));
          return;
        }
        if (link.sentAt.push(now) > link.limit) link.sentAt.shift();
      }
      link.waiting.delete(topic);
      link.mqtt?.publish(this.prefix + topic, join(parts), keep);
    }
  }

  private open(link: Link): void {
    if (link.mqtt) return;
    const { clientId, topics, will, later, onLink } = this.options;
    link.mqtt = new Mqtt({
      url: link.url,
      clientId,
      will: { topic: this.prefix + will.topic, payload: this.will },
      topics: topics.map((topic) => this.prefix + topic),
      later,
      onReady: () => {
        link.ready = true;
        link.failures = 0;
        this.reached = true;
        onLink();
      },
      onMessage: (topic, payload) => this.receive(topic.slice(this.prefix.length), payload),
      onClose: () => {
        link.mqtt = null;
        link.ready = false;
        link.waiting.clear();
        const wait = Math.min(15_000, 600 * 2 ** link.failures++) * (0.7 + Math.random() * 0.6);
        later(wait, () => this.open(link));
      },
    });
  }

  private receive(topic: string, payload: Bytes): void {
    this.inbox = this.inbox.then(async () => {
      let messages: unknown[] = [undefined];
      if (payload.length > 0) {
        try {
          messages = await Promise.all(split(payload).map((part) => this.unseal(part)));
        } catch {
          // Bizim şifremizle yazılmamış: herkese açık kanala düşen yabancı mesaj.
          return;
        }
      }
      for (const data of messages) {
        try {
          this.options.onMessage(topic, data);
        } catch (error) {
          console.error('Mesaj işlenemedi', topic, error);
        }
      }
    });
  }

  private async seal(data: unknown): Promise<Bytes> {
    let body: Bytes = encoder.encode(JSON.stringify(data));
    const packed = body.length > PACK_ABOVE;
    if (packed) body = await through(body, new CompressionStream('deflate-raw'));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, body);
    const out = new Uint8Array(13 + sealed.byteLength);
    out[0] = packed ? 1 : 0;
    out.set(iv, 1);
    out.set(new Uint8Array(sealed), 13);
    return out;
  }

  private async unseal(payload: Bytes): Promise<unknown> {
    const iv = payload.slice(1, 13);
    const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, this.key, payload.slice(13));
    let body: Bytes = new Uint8Array(opened);
    if (payload[0] === 1) body = await through(body, new DecompressionStream('deflate-raw'));
    return JSON.parse(decoder.decode(body));
  }
}
