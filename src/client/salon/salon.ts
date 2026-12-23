import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { type Conn, Hub } from '../../server/core/hub';
import { PROTOCOL_VERSION } from '../../shared/protocol';
import type { Dial } from '../net/connection';
import { type Ledger, LedgerStore } from './ledger';
import { PUBLIC_RELAYS, Relay } from './relay';
import { steadyTimer } from './timer';
import { type Frame, Wire } from './wire';

/** Masaları yürüten tarayıcı. */
interface Host {
  /** Sekmedeki sürüm; ilk sürüm bunu yazmıyordu. */
  v?: number;
  id: string;
  /** Her devirde büyür; büyük olan geçerlidir. */
  epoch: number;
  since: number;
  /** Odalar yüklendi, bağlanılabilir. */
  ready: boolean;
}

/** Herkesin duyduğu haberler. */
type Note =
  | ({ t: 'host' } & Host)
  /** Ev sahibi var mı? */
  | { t: 'who'; from: string }
  /** Ev sahibi arka plana geçti, masaları isteyen alsın. */
  | { t: 'yield'; from: string }
  /** Bir aracı bu tarayıcının koptuğunu bildirdi. */
  | { t: 'gone'; from: string };

/** Tek bir tarayıcıya giden mesajlar. */
type Direct =
  | Frame
  | { k: 'lost'; from: string; wire: string }
  | { k: 'echo'; from: string; d: string }
  | { k: 'ask' | 'here'; from: string }
  | { k: 'extra'; from: string; d: Ledger }
  | { k: 'rooms'; from: string; d: string[] };

interface Version {
  epoch: number;
  at: number;
}

interface KeptLedger extends Version {
  ledger: Ledger;
  /** O an açık olan odalar: silinmiş odaların eski kopyası geri gelmesin. */
  rooms: string[];
}

interface KeptRoom extends Version {
  state: string;
}

type Call = Parameters<Dial>[0] & {
  state: 'waiting' | 'opening' | 'live';
  send(text: string): void;
  hangUp(): void;
};

interface Line {
  wire: Wire;
  conn: Conn;
}

export interface SalonOptions {
  /** Aynı kıraathanede buluşacakların ortak adı. */
  name: string;
  relays?: string[];
  token(): string | undefined;
  /** Hiçbir aracıya ulaşılamadı: yalnızca bu tarayıcıda oynanabilir. */
  onSolo(solo: boolean): void;
}

const STEP = 200;
const BEAT = 2000;
/** Bu kadar ses çıkmazsa ev sahibi gitmiş sayılır. */
const LOST = 6500;
/** Adımlar arası bu kadar açıldıysa cihaz uyumuştur. */
const ASLEEP = 4000;
/** Var olduğu bilinen ev sahibinin cevabı için tanınan süre. */
const ANSWER = 2400;
/** Kimse duyulmadıysa masaları açmadan önceki kısa bekleme. */
const QUIET = 450;
const DOUBT = 1500;
const SOLO = 6000;
const SETTLE = 3000;
const ROOMS_KEY = 'tavla.masalar';

const randomHex = (bytes: number): string => bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));

const stronger = (a: Host, b: Host): boolean => {
  if (a.epoch !== b.epoch) return a.epoch > b.epoch;
  return a.since !== b.since ? a.since < b.since : a.id < b.id;
};

const newer = (a: Version, b: Version): boolean =>
  a.epoch - b.epoch > 0 || (a.epoch === b.epoch && a.at > b.at);

/**
 * Sunucusuz kıraathane. Site yalnızca dosyalardan oluşur; oyunun sunucusunu o an
 * sayfası açık olanlardan birinin tarayıcısı ("ev sahibi") yürütür, diğerleri
 * herkese açık aktarıcılar üstünden ona bağlanır.
 *
 * Ev sahibi giderse bir başkası masaları kaldığı yerden devralır: her odanın son
 * hâli aracılarda saklanır, oyuncuların defteri herkesin tarayıcısında durur.
 */
export class Salon {
  private readonly id = randomHex(8);
  private readonly later = steadyTimer();
  private readonly store = new LedgerStore(localStorage);
  private readonly relay: Relay;

  private role: 'seek' | 'guest' | 'host' = 'seek';
  private host: Host | null = null;
  private heard = 0;
  private epoch = 0;
  private claimAt: number | null = null;
  private beatAt = 0;
  private stepAt = Date.now();
  private readonly startedAt = Date.now();

  private call: Call | null = null;
  private wire: Wire | null = null;

  private hub: Hub | null = null;
  private readonly lines = new Map<string, Line>();
  private readonly endedWires = new Set<string>();
  private readonly doubted = new Map<string, () => void>();

  /** Aracılarda saklanan son defter ve odaların son hâli; ev sahibi giderse oyun buradan sürer. */
  private kept: KeptLedger | null = null;
  private readonly rooms = new Map<string, KeptRoom>();
  private rumour = false;
  private linkedAt: number | null = null;
  private readonly echoes = new Map<string, () => void>();
  private readonly dirtyRooms = new Set<string>();
  private roomsDue = false;
  private ledgerDue = false;
  private extraAt = 0;
  private readonly inherited: string[] = [];
  private repairing = false;
  private cutAt: number | null = null;

  constructor(private readonly options: SalonOptions) {
    this.epoch = this.localRooms().epoch;
    this.relay = new Relay({
      urls: options.relays ?? PUBLIC_RELAYS,
      name: options.name,
      clientId: `tavla-${this.id}`,
      topics: ['ev', 'defter', 'oda/+', 'salon', `kisi/${this.id}`],
      will: { topic: 'salon', data: { t: 'gone', from: this.id } satisfies Note },
      later: this.later,
      onLink: () => this.onLink(),
      onMessage: (topic, data) => this.onMessage(topic, data),
    });
    void this.relay.start();
    this.step();
    document.addEventListener('visibilitychange', () => this.onVisibility());
  }

  /** `Connection` için hat: ev sahibi kim olursa olsun ona bağlanır. */
  readonly dial: Dial = (on) => {
    const call: Call = { ...on, state: 'waiting', send: () => {}, hangUp: () => {} };
    this.call = call;
    this.connect();
    return {
      send: (text) => call.send(text),
      close: () => {
        if (this.call === call) this.call = null;
        call.hangUp();
      },
    };
  };

  // ------------------------------------------------------------- ev sahibi seçimi

  private step(): void {
    const now = Date.now();
    const slept = now - this.stepAt > ASLEEP;
    this.stepAt = now;
    if (this.role === 'host') {
      // Telefon uyurken masaları başkası devralmış olabilir; eski hâli yaymadan önce sor.
      if (slept && this.relay.reached) this.seek(ANSWER, false);
      else if (now - this.beatAt >= BEAT) this.beat();
      this.watchCut(now);
    } else if (this.role === 'guest' && now - this.heard > LOST) this.seek(slept ? ANSWER : 0);

    if (this.role === 'seek' && !this.relay.reached) {
      if (now - this.startedAt > SOLO) this.goSolo();
    } else if (this.claimAt !== null && now >= this.claimAt && this.canClaim(now)) void this.claim();
    this.later(STEP, () => this.step());
  }

  private goSolo(): void {
    this.options.onSolo(true);
    // Arkadaşının masasına gelen, tek başına bir kıraathane açıp "oda yok" dememeli: beklesin.
    if (!/^#\/(oda|tekrar)\//.test(location.hash)) void this.claim();
  }

  /** Yavaş aracılar da bağlanmadan karar verme: ev sahibi onlardan birinde olabilir. */
  private canClaim(now: number): boolean {
    return this.relay.online && (this.relay.settled || now - this.linkedAt! > SETTLE);
  }

  /** Masaları yürüten bu tarayıcının interneti kesildi mi? */
  private watchCut(now: number): void {
    if (this.relay.online || !this.relay.reached) {
      this.cutAt = null;
      return;
    }
    this.cutAt ??= now;
    if (now - this.cutAt < 4000 || !this.hub) return;
    this.options.onSolo(true);
    for (const { wire } of [...this.lines.values()]) wire.close();
  }

  /** Ev sahibi kalmadı: duyulan olmazsa `wait` sonra masaları üstlen. */
  private seek(wait: number, publish = true): void {
    this.closeHub(publish);
    this.role = 'seek';
    this.host = null;
    this.hangUp();
    this.relay.send('salon', { t: 'who', from: this.id } satisfies Note);
    this.planClaim(wait);
  }

  private planClaim(wait: number): void {
    // Arka plandaki sekme, görünür olanlara öncelik tanır.
    this.claimAt = Date.now() + wait + Math.random() * 400 + (document.hidden ? 2500 : 0);
  }

  private onLink(): void {
    this.options.onSolo(false);
    this.linkedAt ??= Date.now();
    if (this.role === 'host') {
      if (this.hub) this.publishAll();
      return;
    }
    this.relay.send('salon', { t: 'who', from: this.id } satisfies Note);
    if (this.role === 'seek') this.planClaim(ANSWER);
  }

  private beat(): void {
    const now = Date.now();
    if (!this.host || now - this.beatAt < 120) return;
    this.beatAt = now;
    this.relay.send('salon', { t: 'host', ...this.host } satisfies Note);
  }

  private onNote(note: Note): void {
    switch (note.t) {
      case 'host':
        this.onHost(note);
        return;
      case 'who':
        if (this.role === 'host') this.beat();
        // Kendi sorumuz geri geldi: aracı elindekileri vermiştir ve kimse kayıtlı değil.
        else if (note.from === this.id && this.role === 'seek' && !this.rumour && this.claimAt !== null)
          this.claimAt = Math.min(this.claimAt, Date.now() + QUIET + Math.random() * 300);
        return;
      case 'yield':
        if (this.role === 'guest' && note.from === this.host?.id && !document.hidden) this.planClaim(0);
        return;
      case 'gone':
        if (note.from === this.id) return;
        // Yalnızca bir aracıyla bağı kopmuş olabilir; öldü saymadan önce yokla.
        if (this.role === 'guest' && note.from === this.host?.id) {
          this.heard = Math.min(this.heard, Date.now() - LOST + DOUBT);
          this.relay.send('salon', { t: 'who', from: this.id } satisfies Note);
        } else if (this.role === 'host') this.doubt(note.from);
        return;
    }
  }

  private onHost(note: Host): void {
    if (note.id === this.id) return;
    this.epoch = Math.max(this.epoch, note.epoch);
    const { host } = this;
    const changed = host?.id !== note.id || host.since !== note.since;
    if (host && changed && !stronger(note, host)) {
      // Daha zayıf bir ev sahibi: sesimizi duyunca masalarını devreder.
      if (this.role === 'host') {
        this.beat();
        this.repair();
      }
      return;
    }
    if (this.role === 'host') this.handOver(note.id);
    this.host = note;
    this.heard = Date.now();
    this.role = 'guest';
    if (changed) {
      this.claimAt = null;
      this.hangUp();
    }
    // Masaları eski sürümde kalmış bir sekme yürütüyor: ekranı açık olan yeni sürüm devralsın.
    if ((note.v ?? 1) < PROTOCOL_VERSION && !document.hidden && this.claimAt === null) this.planClaim(0);
    this.connect();
  }

  private async claim(): Promise<void> {
    this.claimAt = null;
    const self: Host = {
      v: PROTOCOL_VERSION,
      id: this.id,
      epoch: this.epoch + 1,
      since: Date.now(),
      ready: false,
    };
    this.epoch = self.epoch;
    this.host = self;
    this.role = 'host';
    this.hangUp();
    this.beat();
    if (this.relay.online) await this.echo();
    if (this.host !== self) return;
    const rooms = this.lastRooms();
    self.ready = true;
    this.openHub(rooms);
    this.publishAll();
    this.connect();
  }

  private onVisibility(): void {
    if (!document.hidden) {
      this.relay.wake();
      if (this.role === 'guest') this.relay.send('salon', { t: 'who', from: this.id } satisfies Note);
      return;
    }
    // Telefonda arkaya geçen sekme birazdan donar: masaları ekranı açık birine bırak.
    if (this.hub && matchMedia('(pointer: coarse)').matches) {
      this.publishRooms();
      this.relay.send('salon', { t: 'yield', from: this.id } satisfies Note);
    }
  }

  // ------------------------------------------------------------- mesajlar

  private onMessage(topic: string, data: unknown): void {
    if (topic === 'salon') this.onNote(data as Note);
    else if (topic === 'ev') {
      if (data) this.epoch = Math.max(this.epoch, (data as Host).epoch);
      this.rumour = data !== undefined && (data as Host).id !== this.id;
    } else if (topic === 'defter') {
      if (data) this.onLedger(data as KeptLedger);
    } else if (topic.startsWith('oda/')) {
      const code = topic.slice(4);
      const room = data as KeptRoom | undefined;
      const known = this.rooms.get(code);
      if (!room) this.rooms.delete(code);
      else if (!known || newer(room, known)) this.rooms.set(code, room);
    } else this.onDirect(data as Direct);
  }

  private onDirect(message: Direct): void {
    this.doubted.get(message.from)?.();
    switch (message.k) {
      case 'echo':
        this.echoes.get(message.d)?.();
        return;
      case 'ask':
        this.post(message.from, { k: 'here' });
        return;
      case 'here':
        return;
      case 'extra':
        if (this.hub && this.store.merge(message.d, false)) this.ledgerSoon();
        return;
      case 'rooms':
        if (this.role !== 'host') return;
        this.inherited.push(...message.d);
        this.adoptInherited();
        return;
      case 'lost':
        if (this.wire?.id === message.wire) this.wire.drop();
        return;
    }
    if (this.wire?.id === message.wire) this.wire.receive(message);
    else if (this.hub) this.onGuestFrame(this.hub, message);
  }

  private post(to: string, message: Omit<Frame, 'from'> | { k: string; d?: unknown; wire?: string }): void {
    this.relay.send(`kisi/${to}`, { ...message, from: this.id });
  }

  // ------------------------------------------------------------- bağlanan taraf

  private connect(): void {
    const { call, host } = this;
    if (call?.state !== 'waiting' || !host?.ready) return;
    if (this.hub) this.connectHere(call, this.hub);
    else if (this.role === 'guest') this.connectTo(call, host.id);
  }

  /** Masaları bu tarayıcı yürütüyor: araya ağ girmez. */
  private connectHere(call: Call, hub: Hub): void {
    call.state = 'live';
    // Gerçek ağdaki gibi: mesajlar gönderenin işi bitmeden ulaşmaz.
    const conn = hub.open(
      (text) =>
        setTimeout(() => {
          if (this.call === call) call.message(text);
        }),
      () => setTimeout(() => this.call === call && this.hangUp()),
    );
    call.send = (text) => {
      setTimeout(() => this.hub === hub && hub.message(conn, text));
    };
    call.hangUp = () => {
      if (this.hub === hub) hub.closed(conn);
    };
    setTimeout(() => this.call === call && call.open());
  }

  private connectTo(call: Call, hostId: string): void {
    call.state = 'opening';
    const ended = () => {
      cancel();
      if (this.wire === wire) this.wire = null;
      if (this.call !== call) return;
      this.call = null;
      call.close();
    };
    const wire: Wire = new Wire(randomHex(6), hostId, (frame) => this.post(hostId, frame), this.later, {
      frame: (kind, data) => {
        if (kind === 'msg') call.message(data as string);
        else if (kind === 'ok') {
          cancel();
          call.state = 'live';
          call.open();
          this.offerExtra();
        }
      },
      close: ended,
    });
    const cancel = this.later(4000, () => wire.close());
    this.wire = wire;
    call.send = (text) => wire.send('msg', text);
    call.hangUp = () => wire.close();
    // Ev sahibi bu oyuncuyu hiç görmemiş olabilir; kaydını yanında getirir.
    const token = this.options.token();
    wire.send('open', token ? this.store.passport(bytesToHex(sha256(utf8ToBytes(token)))) : null);
  }

  /** Kurulmuş hattı kapatır; `Connection` birazdan yeniden arar. Bekleyen arama durur. */
  private hangUp(): void {
    const { call } = this;
    if (!call || call.state === 'waiting') return;
    this.call = null;
    call.hangUp();
    call.close();
  }

  /** Bizde olup ev sahibinin defterinde olmayan kayıtları yollar. */
  private offerExtra(): void {
    const { kept, host } = this;
    const now = Date.now();
    if (this.role !== 'guest' || !host || !kept || now - this.extraAt < 5000) return;
    const extra = this.store.missingFrom(kept.ledger);
    if (!extra) return;
    this.extraAt = now;
    this.post(host.id, { k: 'extra', d: extra });
  }

  // ------------------------------------------------------------- masaları yürüten taraf

  private openHub(rooms: Map<string, string>): void {
    this.store.replaceRooms(rooms);
    this.store.onRoom = (code) => {
      this.dirtyRooms.add(code);
      if (this.roomsDue) return;
      this.roomsDue = true;
      // Aynı anda değişenler tek yayın olsun; ama sekme her an kapanabilir, bekletme.
      this.later(20, () => this.publishRooms());
    };
    this.store.onChange = () => this.ledgerSoon();
    let cancel = () => {};
    const hub: Hub = new Hub(this.store, {
      now: Date.now,
      random: Math.random,
      randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
      wakeAt: (at) => {
        cancel();
        if (at !== null && this.hub === hub)
          cancel = this.later(at - Date.now(), () => this.hub === hub && hub.tick());
      },
      log: (message, error) => console.error(message, error ?? ''),
    });
    this.hub = hub;
    this.adoptInherited();
  }

  private adoptInherited(): void {
    if (!this.hub) return;
    for (const state of this.inherited.splice(0)) this.hub.adopt(state);
  }

  /** Zayıf ev sahibi saklanan kayıtların üstüne yazmış olabilir: doğrusunu yeniden yayınla. */
  private repair(): void {
    if (this.repairing) return;
    this.repairing = true;
    this.later(1500, () => {
      this.repairing = false;
      if (this.hub) this.publishAll();
    });
  }

  private closeHub(publish: boolean): void {
    if (!this.hub) return;
    if (publish) this.publishRooms();
    this.store.onRoom = null;
    this.store.onChange = null;
    this.dirtyRooms.clear();
    this.hangUp();
    this.hub = null;
    for (const { wire } of [...this.lines.values()]) wire.close();
  }

  /** Daha güçlü bir ev sahibi çıktı: onda olmayan masaları ona bırak. */
  private handOver(to: string): void {
    const rooms = this.store.roomCodes.map((code) => this.store.room(code)!);
    if (this.hub && rooms.length > 0) this.post(to, { k: 'rooms', d: rooms });
    this.closeHub(true);
  }

  private onGuestFrame(hub: Hub, frame: Frame): void {
    const line = this.lines.get(frame.wire);
    if (line) {
      line.wire.receive(frame);
      return;
    }
    // Kapanmış hattın yavaş aracıdan geç gelen kopyası.
    if (this.endedWires.has(frame.wire) || frame.k === 'bye') return;
    if (frame.k !== 'open') {
      this.post(frame.from, { k: 'lost', wire: frame.wire });
      return;
    }
    if (frame.d && this.store.merge(frame.d, false)) this.ledgerSoon();
    const wire: Wire = new Wire(frame.wire, frame.from, (reply) => this.post(frame.from, reply), this.later, {
      frame: (kind, data) => {
        if (kind === 'msg') hub.message(conn, String(data));
      },
      close: () => {
        this.lines.delete(wire.id);
        this.endedWires.add(wire.id);
        if (this.hub === hub) hub.closed(conn);
      },
    });
    const conn = hub.open(
      (text) => wire.send('msg', text),
      () => wire.close(),
    );
    this.lines.set(wire.id, { wire, conn });
    wire.receive(frame);
    wire.send('ok');
  }

  /** Bir oyuncunun koptuğu söylendi; cevap vermezse hatlarını kapat. */
  private doubt(peer: string): void {
    const lines = [...this.lines.values()].filter(({ wire }) => wire.peer === peer);
    if (lines.length === 0 || this.doubted.has(peer)) return;
    const cancel = this.later(DOUBT, () => {
      this.doubted.delete(peer);
      for (const { wire } of lines) wire.close();
    });
    this.doubted.set(peer, () => {
      this.doubted.delete(peer);
      cancel();
    });
    this.post(peer, { k: 'ask' });
  }

  // ------------------------------------------------------------- saklanan durum

  private publishAll(): void {
    this.beatAt = 0;
    this.beat();
    this.relay.send('ev', this.host, true);
    for (const code of this.store.roomCodes) this.dirtyRooms.add(code);
    this.publishRooms();
    this.publishLedger();
  }

  private publishRooms(): void {
    this.roomsDue = false;
    if (!this.hub || this.dirtyRooms.size === 0) return;
    const version: Version = { epoch: this.host!.epoch, at: Date.now() };
    const listed = new Set(this.kept?.rooms);
    let moved = false;
    for (const code of this.dirtyRooms) {
      const state = this.store.room(code);
      if (state) this.relay.send(`oda/${code}`, { ...version, state } satisfies KeptRoom, true);
      else this.relay.forget(`oda/${code}`);
      moved ||= listed.has(code) !== (state !== undefined);
    }
    this.dirtyRooms.clear();
    if (moved) this.ledgerSoon();
    const rooms = this.store.roomCodes.map((code) => [code, this.store.room(code)!]);
    try {
      localStorage.setItem(ROOMS_KEY, JSON.stringify({ ...version, rooms }));
    } catch {
      // Saklanamazsa odaların aracılardaki kopyası yeter.
    }
  }

  private ledgerSoon(): void {
    if (this.ledgerDue) return;
    this.ledgerDue = true;
    this.later(300, () => {
      this.ledgerDue = false;
      this.publishLedger();
    });
  }

  private publishLedger(): void {
    if (!this.hub) return;
    const { host, store } = this;
    this.kept = { epoch: host!.epoch, at: Date.now(), rooms: store.roomCodes, ledger: store.ledger() };
    this.relay.send('defter', this.kept, true);
  }

  private onLedger(kept: KeptLedger): void {
    this.epoch = Math.max(this.epoch, kept.epoch);
    this.store.merge(kept.ledger, this.role !== 'host');
    if (this.role === 'host' && this.hub) return;
    if (!this.kept || newer(kept, this.kept)) this.kept = kept;
    if (this.call?.state === 'live') this.offerExtra();
  }

  private localRooms(): Version & { rooms: [string, string][] } {
    const none = { epoch: 0, at: 0, rooms: [] };
    try {
      return JSON.parse(localStorage.getItem(ROOMS_KEY)!) ?? none;
    } catch {
      return none;
    }
  }

  /** Devralınacak masalar: aracılardan duyulanlar ve gerekirse bu tarayıcıda kalanlar. */
  private lastRooms(): Map<string, string> {
    const rooms = new Map<string, string>();
    // Bizden sonra kimse ev sahipliği yapmadıysa bu tarayıcıdaki kopya da geçerlidir.
    const local = this.localRooms();
    if (local.epoch >= this.epoch - 1) for (const [code, state] of local.rooms) rooms.set(code, state);
    const { kept } = this;
    for (const [code, room] of this.rooms) {
      const alive = !kept || kept.rooms.includes(code) || newer(room, kept);
      if (alive && (!rooms.has(code) || newer(room, local))) rooms.set(code, room.state);
    }
    return rooms;
  }

  /** Kendimize yolladığımız mesaj dönünce, ondan önce istenenler de gelmiştir. */
  private echo(): Promise<void> {
    const nonce = randomHex(4);
    return new Promise((resolve) => {
      const done = () => {
        this.echoes.delete(nonce);
        resolve();
      };
      this.echoes.set(nonce, done);
      this.post(this.id, { k: 'echo', d: nonce });
      this.later(1500, done);
    });
  }
}
