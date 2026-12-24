import { type Browser, expect, type Locator, type Page } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';
import { frameCamera } from '../../src/client/board/camera';
import { CHECKER, makeLayout, pointX } from '../../src/client/board/layout';
import type { Settings } from '../../src/client/state/settings';
import { at, BAR, decodeBoard, isShutOut, type Move, OFF, type Side } from '../../src/shared/engine';
import { currentMoves } from '../../src/shared/game';
import { type RoomRules, RULESETS } from '../../src/shared/options';

export const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
  smallPhone: { width: 360, height: 640 },
  landscape: { width: 844, height: 390 },
  tablet: { width: 820, height: 1180 },
} as const;

/** Oda sayfasının test için yayınladığı durum (`useProbe`). */
export interface Probe {
  phase: 'opening' | 'roll' | 'double' | 'move' | 'over';
  turn: Side;
  turnNo: number;
  no: number;
  /** Elin başındaki tahta ve o elde oynananlar. */
  start: string;
  moves: Move[];
  board: string;
  dice: [number, number] | null;
  left: number[];
  score: [number, number];
  winner: Side | null;
  rolling: boolean;
}

export interface Options {
  viewport?: keyof typeof VIEWPORTS;
  settings?: Partial<Settings>;
  /** Animasyonları kapat: uzun maçlar hızlı bitsin. */
  calm?: boolean;
  /** Pages sürümünde kullanılacak aktarıcılar; yoksa gerçekleri. */
  relays?: string | undefined;
}

let counter = 0;
/** Aynı anda koşan testler (işçiler) birbirinin adını almasın. */
export const uniqueName = (name: string): string =>
  `${name} ${[Date.now() % 46656, Number(process.env.TEST_WORKER_INDEX ?? 0), counter++]
    .map((n) => n.toString(36))
    .join('')}`;

/** Bir tarayıcı penceresindeki oyuncu ya da izleyici. */
export class Player {
  readonly errors: string[] = [];

  private constructor(
    public page: Page,
    readonly name: string,
    private readonly view: Settings['view'],
  ) {
    this.watch(page);
  }

  private watch(page: Page): void {
    page.on('pageerror', (error) => this.errors.push(error.message));
  }

  static async open(browser: Browser, name: string, options: Options = {}): Promise<Player> {
    const { viewport = 'desktop', settings, calm = true, relays } = options;
    const mobile = viewport !== 'desktop';
    const context = await browser.newContext({
      viewport: VIEWPORTS[viewport],
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: calm ? 'reduce' : 'no-preference',
    });
    // Sade görünümde haneler tahmin edilebilir yerdedir; 3B ayrıca sınanır.
    const state = { view: '2d' as const, hints: true, oneTap: true, ...settings };
    await context.addInitScript((saved) => {
      if (!localStorage.getItem('tavla.ayarlar'))
        localStorage.setItem('tavla.ayarlar', JSON.stringify({ state: saved, version: 1 }));
    }, state);
    if (relays) await context.addInitScript((list) => localStorage.setItem('tavla.aktarici', list), relays);
    return new Player(await context.newPage(), uniqueName(name), state.view);
  }

  /** Aynı tarayıcıda yeni sekme: sayfayı kapatıp geri dönen oyuncu. */
  async reopen(url: string, before?: (page: Page) => Promise<void>): Promise<void> {
    this.page = await this.page.context().newPage();
    this.watch(this.page);
    await before?.(this.page);
    await this.page.goto(url);
  }

  button(name: string | RegExp): Locator {
    return this.page.getByRole('button', { name, exact: typeof name === 'string' });
  }

  async enterLobby(): Promise<void> {
    await this.page.goto('./');
    await this.button('Takma ad seç').click();
    await this.fillName('Devam et');
    await expect(this.page.locator('.account')).toContainText(this.name);
  }

  /** Davet kartındaki ya da lobideki kimlik formunu doldurur. */
  async fillName(action: string): Promise<void> {
    await this.page.getByLabel('Takma adın').fill(this.name);
    await this.button(action).click();
  }

  /** Oda kurar, linkini döndürür. */
  async createRoom(target = '1', setup?: (dialog: Locator) => Promise<void>): Promise<string> {
    await this.button('Oda kur').first().click();
    const dialog = this.page.getByRole('dialog', { name: 'Oda kur' });
    await dialog.getByRole('radio', { name: target, exact: true }).check();
    await setup?.(dialog);
    await dialog.getByRole('button', { name: 'Odayı kur, linki al' }).click();
    await this.page.waitForURL(/\/oda\/[A-Z0-9]+$/);
    await this.boardReady();
    return this.page.url();
  }

  async boardReady(): Promise<void> {
    await expect(this.page.locator('.board-host')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  }

  async joinByLink(url: string): Promise<void> {
    await this.page.goto(url);
    await this.fillName('Masaya otur');
    await this.boardReady();
  }

  async say(text: string): Promise<void> {
    await this.page.getByPlaceholder('Mesaj yaz…').fill(text);
    await this.page.keyboard.press('Enter');
  }

  /** Bu ekranda `who`nun kartının yanındaki konuşma balonu. */
  bubble(who: Player): Locator {
    return this.page.getByRole('region', { name: who.name }).locator('.bubble');
  }

  /** Bu ekrandaki sohbette `who`nun yazdığı satır. */
  line(who: Player, text: string): Locator {
    return this.page.locator('.chat-line').filter({ hasText: who.name }).filter({ hasText: text });
  }

  async probe(): Promise<Probe | null> {
    const text = await this.page.locator('.room').getAttribute('data-probe');
    return text ? (JSON.parse(text) as Probe) : null;
  }

  async until(test: (probe: Probe) => boolean, timeout = 20_000): Promise<Probe> {
    let last: Probe | null = null;
    await expect
      .poll(
        async () => {
          last = await this.probe();
          return last !== null && test(last);
        },
        { timeout, intervals: [40] },
      )
      .toBe(true);
    return last!;
  }

  /** Hanenin ekrandaki yeri: oyuncu kendini hep altta görür. */
  private async locate(point: number): Promise<{ x: number; y: number }> {
    const stage = (await this.page.locator('.stage').boundingBox())!;
    const layout = makeLayout(stage.width < 640 || stage.height < 460, false);
    const scale = Math.min(stage.width / layout.width, stage.height / layout.height);
    const flat = (x: number, z: number) => ({
      x: stage.x + stage.width / 2 + x * scale,
      y: stage.y + stage.height / 2 + z * scale,
    });
    let spot = flat;
    if (this.view === '3d') {
      // Uygulamanın kamerasını kurup pulun üst yüzünü ekrana izdüşür.
      const host = (await this.page.locator('.board-host').boundingBox())!;
      const camera = new PerspectiveCamera();
      frameCamera(camera, layout, host, {
        top: stage.y - host.y,
        left: stage.x - host.x,
        right: host.x + host.width - stage.x - stage.width,
        bottom: host.y + host.height - stage.y - stage.height,
      });
      spot = (x, z) => {
        const p = new Vector3(x, CHECKER.height, z).project(camera);
        return {
          x: host.x + ((p.x + 1) / 2) * host.width,
          y: host.y + ((1 - p.y) / 2) * host.height,
        };
      };
    }
    if (point === OFF) return spot(layout.trayX, layout.half * 0.6);
    if (point === BAR) return spot(layout.barX, 1.2);
    return spot(pointX(layout, point), (point <= 12 ? 1 : -1) * (layout.half - 1));
  }

  async tap(point: number): Promise<void> {
    const { x, y } = await this.locate(point);
    if (this.page.viewportSize()!.width === VIEWPORTS.desktop.width) await this.page.mouse.click(x, y);
    else await this.page.touchscreen.tap(x, y);
  }

  async drag(from: number, to: number): Promise<void> {
    const a = await this.locate(from);
    const b = await this.locate(to);
    await this.page.mouse.move(a.x, a.y);
    await this.page.mouse.down();
    await this.page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await this.page.mouse.move(b.x, b.y, { steps: 4 });
    await this.page.mouse.up();
  }

  static legal(probe: Probe, rules: RoomRules = RULESETS.turkish): Move[] {
    return currentMoves(probe, rules);
  }

  /** Bir hamleyi parmağıyla oynar: gerekiyorsa önce pulu seçer. */
  async playMove(probe: Probe, move: Move): Promise<Probe> {
    await this.tap(move.from);
    // Gidecek tek yeri varsa pul dokununca kendiliğinden oynanır.
    if ((await this.probe())!.board === probe.board) await this.tap(move.to);
    return this.until(
      (now) => now.board !== probe.board || now.turnNo !== probe.turnNo || now.phase !== 'move',
    );
  }

  /** Zar atacağı ele gelir: oyuna o başladıysa önce açılış zarlarını oynar. */
  async toRoll(side: Side): Promise<Probe> {
    const mine = (now: Probe) => now.turn === side && !now.rolling;
    const now = await this.until((now) => mine(now) && ['roll', 'move'].includes(now.phase), 30_000);
    if (now.phase === 'move') await this.playTurn(side);
    return this.until((now) => mine(now) && now.phase === 'roll', 30_000);
  }

  /** Sırası gelmiş oyuncunun elini baştan sona oynar. */
  async playTurn(side: Side, rules?: RoomRules): Promise<void> {
    let probe = (await this.probe())!;
    const { turnNo, no } = probe;
    const mine = (now: Probe) =>
      now.turnNo === turnNo &&
      now.no === no &&
      now.turn === side &&
      now.phase !== 'over' &&
      now.winner === null;
    // Rakibin ekranı hamleyi canlandırırken geride kalabilir; sıra çoktan geçmişse yapacak iş yok.
    if (mine(probe) && probe.phase === 'roll') {
      // Kapılar kapalıysa zar düğmesi çıkmaz, el kendiliğinden geçer.
      if (isShutOut(decodeBoard(probe.board), side)) {
        await this.until((now) => !mine(now));
        return;
      }
      await this.button('Zar at').click();
      probe = await this.until((now) => !mine(now) || (now.phase === 'move' && !now.rolling));
    }
    while (mine(probe)) {
      const moves = Player.legal(probe, rules);
      if (moves.length === 0) {
        // Oynanan el bitirilir; hiç oynanamadıysa sunucu "gele" deyip kendisi geçer.
        const done = this.button('Bitir');
        if (await done.isVisible()) await done.click({ timeout: 2000 }).catch(() => {});
        probe = await this.until((now) => !mine(now));
        break;
      }
      const board = decodeBoard(probe.board);
      // Pul açmamaya çalışan basit bir seçim: maç makul sürede bitsin.
      const best =
        moves.find((m) => m.to === OFF) ?? moves.find((m) => at(board, side, m.to) > 0) ?? moves[0]!;
      probe = await this.playMove(probe, best);
    }
  }
}

/** İki oyuncuyu linkle aynı masada buluşturup ilk elin başlamasını bekler. */
export async function seatTwo(
  browser: Browser,
  {
    target,
    setup,
    first,
    second,
  }: {
    target?: string;
    setup?: (dialog: Locator) => Promise<void>;
    first?: Options;
    second?: Options;
  } = {},
): Promise<{ a: Player; b: Player; link: string }> {
  const [a, b] = await Promise.all([
    Player.open(browser, 'Kerem', first),
    Player.open(browser, 'Zeynep', second),
  ]);
  await a.enterLobby();
  const link = await a.createRoom(target, setup);
  await b.joinByLink(link);
  await Promise.all([a, b].map((p) => p.until((now) => now.phase === 'roll' || now.phase === 'move')));
  return { a, b, link };
}

/** İki oyuncu, `stop` diyene kadar sırayla oynar. */
export async function playUntil(
  players: [Player, Player],
  stop: (probe: Probe) => boolean,
  rules?: RoomRules,
): Promise<Probe> {
  for (;;) {
    const probe = await players[0].until(
      (now) => stop(now) || (!now.rolling && (now.phase === 'roll' || now.phase === 'move')),
    );
    if (stop(probe)) return probe;
    const player = players[probe.turn];
    await player.until((now) => now.turnNo >= probe.turnNo && now.no === probe.no && !now.rolling);
    await player.playTurn(probe.turn, rules);
  }
}
