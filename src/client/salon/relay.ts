import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { type Bytes, Mqtt } from './mqtt';
import type { Later } from './timer';

/** Üyelik istemeyen herkese açık aktarma sunucuları. Biri çalışması yeter. */
export const PUBLIC_RELAYS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://mqtt.eclipseprojects.io/mqtt',
];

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
  mqtt: Mqtt | null;
  ready: boolean;
  failures: number;
}

const PACK_ABOVE = 700;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function through(data: Bytes, stream: CompressionStream | DecompressionStream): Promise<Bytes> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
}

/**
 * Her mesajı bütün aracılara birden yollar: biri çökse ya da mesajı kaybetse de
 * oyun sürer. Alıcı aynı mesajı birkaç kez görebilir.
 */
export class Relay {
  private readonly links: Link[];
  private readonly topics: Set<string>;
  private readonly prefix: string;
  private key!: CryptoKey;
  private will!: Bytes;
  /** Şifreleme eşzamansız; sıra bozulmasın diye işler ardışık yürür. */
  private outbox: Promise<void> = Promise.resolve();
  private inbox: Promise<void> = Promise.resolve();
  /** Bu oturumda en az bir kez bağlanıldı mı? */
  reached = false;

  constructor(private readonly options: RelayOptions) {
    this.links = options.urls.map((url) => ({ url, mqtt: null, ready: false, failures: 0 }));
    this.topics = new Set(options.topics);
    this.prefix = `tavla/${bytesToHex(sha256(utf8ToBytes(`konu:${options.name}`))).slice(0, 20)}/`;
  }

  get online(): boolean {
    return this.links.some((link) => link.ready);
  }

  async start(): Promise<void> {
    const secret = Uint8Array.from(sha256(utf8ToBytes(`anahtar:${this.options.name}`)));
    this.key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt', 'decrypt']);
    this.will = await this.seal(this.options.will.data);
    for (const link of this.links) this.open(link);
  }

  send(topic: string, data: unknown, keep = false): void {
    this.enqueue(async () => {
      if (this.online) this.publish(topic, await this.seal(data), keep);
    });
  }

  /** Saklanan mesajı siler. */
  forget(topic: string): void {
    this.enqueue(async () => this.publish(topic, new Uint8Array(0), true));
  }

  watch(topic: string): void {
    this.topics.add(topic);
    for (const { mqtt, ready } of this.links) if (ready) mqtt!.subscribe([this.prefix + topic]);
  }

  unwatch(topic: string): void {
    this.topics.delete(topic);
    for (const { mqtt, ready } of this.links) if (ready) mqtt!.unsubscribe(this.prefix + topic);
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

  private publish(topic: string, payload: Bytes, keep: boolean): void {
    for (const { mqtt, ready } of this.links) if (ready) mqtt!.publish(this.prefix + topic, payload, keep);
  }

  private open(link: Link): void {
    if (link.mqtt) return;
    const { clientId, will, later, onLink } = this.options;
    link.mqtt = new Mqtt({
      url: link.url,
      clientId,
      will: { topic: this.prefix + will.topic, payload: this.will },
      topics: [...this.topics].map((topic) => this.prefix + topic),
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
        const wait = Math.min(15_000, 600 * 2 ** link.failures++) * (0.7 + Math.random() * 0.6);
        later(wait, () => this.open(link));
      },
    });
  }

  private receive(topic: string, payload: Bytes): void {
    this.inbox = this.inbox.then(async () => {
      let data: unknown;
      if (payload.length > 0) {
        try {
          data = await this.unseal(payload);
        } catch {
          // Bizim şifremizle yazılmamış: herkese açık kanala düşen yabancı mesaj.
          return;
        }
      }
      try {
        this.options.onMessage(topic, data);
      } catch (error) {
        console.error('Mesaj işlenemedi', topic, error);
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
