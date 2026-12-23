import type { Later } from './timer';

export interface Frame {
  /** Hattın adı. */
  wire: string;
  from: string;
  /** Hattın bu yönündeki sıra numarası. */
  n: number;
  k: 'open' | 'ok' | 'msg' | 'bye';
  d?: unknown;
}

/** Eksik mesaj bu sürede hiçbir aracıdan gelmezse kaybolmuştur. */
const GAP = 1500;

/**
 * İki tarayıcı arasında sıralı ve tekrarsız hat. Mesajlar birkaç aracıdan
 * birden gelir: ilki işlenir, kopyaları atılır. Kaybolan mesaj hattı kapatır;
 * karşı taraf yeniden bağlanıp masanın tam durumunu alır.
 */
export class Wire {
  private sent = 0;
  private expected = 0;
  private readonly early = new Map<number, Frame>();
  private giveUp: (() => void) | null = null;
  private closed = false;

  constructor(
    readonly id: string,
    readonly peer: string,
    private readonly post: (frame: Omit<Frame, 'from'>) => void,
    private readonly later: Later,
    private readonly on: { frame(kind: Frame['k'], data: unknown): void; close(): void },
  ) {}

  send(k: Frame['k'], d?: unknown): void {
    if (!this.closed) this.post({ wire: this.id, n: this.sent++, k, d });
  }

  receive(frame: Frame): void {
    if (this.closed || frame.n < this.expected) return;
    this.early.set(frame.n, frame);
    if (frame.n > this.expected) {
      this.giveUp ??= this.later(GAP, () => this.close());
      return;
    }
    this.giveUp?.();
    this.giveUp = null;
    for (;;) {
      const next = this.early.get(this.expected);
      if (!next || this.closed) break;
      this.early.delete(this.expected++);
      if (next.k === 'bye') this.drop();
      else this.on.frame(next.k, next.d);
    }
    if (this.early.size > 0 && !this.closed) this.giveUp = this.later(GAP, () => this.close());
  }

  close(): void {
    this.send('bye');
    this.drop();
  }

  /** Karşı tarafa haber vermeden kapatır. */
  drop(): void {
    if (this.closed) return;
    this.closed = true;
    this.giveUp?.();
    this.on.close();
  }
}
