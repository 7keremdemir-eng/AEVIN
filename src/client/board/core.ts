import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { at, BAR, type Board, mirror, OFF, other, type Side } from '../../shared/engine';
import {
  BAR_TOP,
  CHECKER,
  checkerSlot,
  diceField,
  type Layout,
  makeLayout,
  type Spot,
  spotAt,
} from './layout';
import { placeDice, rollDice, type Throw, type ThrowSetup } from './physics';
import type {
  Anchors,
  BoardConfig,
  BoardEvents,
  BoardRenderer,
  CubeState,
  DiceThrow,
  Hints,
  Step,
} from './renderer';
import { NO_HINTS } from './renderer';
import { type BoardTheme, themeById } from './themes';

export const UP = new Vector3(0, 1, 0);
export const AXES = [
  new Vector3(1, 0, 0),
  new Vector3(-1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, -1, 0),
  new Vector3(0, 0, 1),
  new Vector3(0, 0, -1),
];
/** Zarın yüzleri: +x, -x, +y, -y, +z, -z. Karşılıklı yüzlerin toplamı 7'dir. */
export const FACE_VALUES = [3, 4, 1, 6, 2, 5] as const;
/** Katlama küpünün yüzleri (aynı sırayla). */
export const CUBE_FACES = [2, 4, 64, 8, 16, 32] as const;
export const CUBE_SIZE = 0.92;

const STANDING = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);

export interface Piece {
  side: Side;
  spin: number;
  position: Vector3;
  rotation: Quaternion;
  /** Altındaki yüzeyin yüksekliği: temas gölgesi buraya düşer. */
  ground: number;
  standing: boolean;
}

export interface Die {
  value: number;
  position: Vector3;
  rotation: Quaternion;
  /** İstenen yüzü üste getiren sabit dönüş. */
  turn: Quaternion;
  /** 0: kullanılmadı, 1: tamamı oynandı. */
  used: number;
  visible: boolean;
}

interface Tween {
  /** Hareket eden nesne: aynı nesneye yeni hareket gelirse eskisi bırakılır. */
  subject: object | null;
  time: number;
  duration: number;
  step(t: number): void;
  done(): void;
}

const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const outCubic = (t: number) => 1 - (1 - t) ** 3;
const settled = Promise.resolve();

/**
 * Tahta görünümünün çizimden bağımsız yarısı: pulların nerede durduğu,
 * animasyonlar, zar atışı ve dokunma/sürükleme. 3B sahne ile sade 2B görünüm
 * bundan türer ve yalnızca "nasıl çizilir" ile "ekrandaki nokta tahtanın
 * neresi" sorularını cevaplar.
 */
export abstract class BoardCore implements BoardRenderer {
  abstract readonly kind: '3d' | '2d';
  instant = false;
  speed = 1;

  protected theme: BoardTheme;
  protected layout: Layout;
  protected size = { width: 1, height: 1 };

  protected readonly pieces: Piece[];
  protected stacks: [Piece[][], Piece[][]] = [[], []];
  protected readonly dice: [Die, Die];
  protected readonly cube = { position: new Vector3(), rotation: new Quaternion(), visible: false };
  protected cubeState: CubeState | null = null;
  protected hintSide: Side = 0;
  protected hints: Hints = NO_HINTS;
  protected disposed = false;

  private tweens: Tween[] = [];
  private raf = 0;
  private last = 0;
  private drag: {
    pointer: number;
    from: Spot;
    piece: Piece | null;
    x: number;
    y: number;
    moved: boolean;
    allowed: boolean;
    home: Vector3;
  } | null = null;

  constructor(
    protected readonly host: HTMLElement,
    protected config: BoardConfig,
    protected readonly events: BoardEvents,
  ) {
    this.theme = themeById(config.theme);
    this.layout = makeLayout(config.compact, config.flipped);
    this.pieces = Array.from({ length: 30 }, (_, i) => ({
      side: i < 15 ? 0 : 1,
      spin: ((i * 2.399) % 1) * Math.PI * 2,
      position: new Vector3(),
      rotation: new Quaternion(),
      ground: 0,
      standing: false,
    }));
    const die = (): Die => ({
      value: 1,
      position: new Vector3(),
      rotation: new Quaternion(),
      turn: new Quaternion(),
      used: 0,
      visible: false,
    });
    this.dice = [die(), die()];
  }

  // ---------------------------------------------------- alt sınıfların görevleri

  /** O anki durumu ekrana çizer. `moved`: bir nesne yer değiştirdi. */
  protected abstract paint(moved: boolean): void;
  /** Tema ya da ölçü değişti: sabit parçaları yeniden kur. */
  protected abstract build(): void;
  /** Boyut ya da boşluklar değişti: tahtayı ekrana sığdır. */
  protected abstract fit(): Anchors;
  /** Ekrandaki noktanın `height` yüksekliğindeki tahta düzleminde karşılığı. */
  protected abstract pick(clientX: number, clientY: number, height: number): { x: number; z: number } | null;
  protected abstract hintsChanged(): void;
  abstract dispose(): void;

  // --------------------------------------------------------------- yerleşim

  configure(patch: Partial<BoardConfig>): void {
    const before = this.config;
    this.config = { ...before, ...patch };
    const changed = (key: keyof BoardConfig) => patch[key] !== undefined && patch[key] !== before[key];
    if (changed('theme') || changed('compact') || changed('flipped') || changed('quality')) {
      this.finish();
      this.theme = themeById(this.config.theme);
      this.layout = makeLayout(this.config.compact, this.config.flipped);
      this.build();
      this.reseat();
      this.placeCube(true);
      this.reseatDice();
      this.hintsChanged();
    } else if (changed('bottom')) {
      this.finish();
      this.reseat();
      this.placeCube(true);
      this.reseatDice();
      this.hintsChanged();
    }
    this.refit();
  }

  resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.size = { width, height };
    this.resized();
    this.refit();
  }

  protected resized(): void {}

  protected refit(): void {
    this.events.onLayout(this.fit());
    this.invalidate();
  }

  // ------------------------------------------------------------------- pullar

  protected slot(side: Side, point: number, index: number): { position: Vector3; standing: boolean } {
    const cube = this.cubeState !== null && this.cubeState.owner === null;
    const s = checkerSlot(this.layout, this.config, side, point, index, cube);
    // Dik duran pulun kalınlığı z boyunca uzanır; merkezini yarım boy kaydır.
    return {
      position: new Vector3(s.x, s.y, s.standing ? s.z - CHECKER.height / 2 : s.z),
      standing: s.standing,
    };
  }

  private upright(piece: Piece, standing: boolean): Quaternion {
    const spin = new Quaternion().setFromAxisAngle(UP, piece.spin);
    return standing ? STANDING.clone().multiply(spin) : spin;
  }

  /** Sürüklenip bırakılan pulu, hâlâ aynı hanedeyse tam yerine oturtur. */
  private settle(piece: Piece): void {
    if (!this.tweens.some((tween) => tween.subject === piece)) this.reseat();
  }

  protected reseat(): void {
    for (const side of [0, 1] as const)
      this.stacks[side].forEach((stack, point) => {
        stack.forEach((piece, index) => {
          const { position, standing } = this.slot(side, point, index);
          piece.position.copy(position);
          piece.rotation.copy(this.upright(piece, standing));
          piece.standing = standing;
          piece.ground = point === BAR ? BAR_TOP : 0;
        });
      });
    this.invalidate(true);
  }

  setPosition(board: Board): void {
    this.finish();
    for (const side of [0, 1] as const) {
      const current = this.stacks[side];
      const loose: Piece[] = current.length === 0 ? this.pieces.filter((p) => p.side === side) : [];
      const next = Array.from({ length: 26 }, (_, point) => {
        const stack = [...(current[point] ?? [])];
        while (stack.length > at(board, side, point)) loose.push(stack.pop()!);
        return stack;
      });
      next.forEach((stack, point) => {
        while (stack.length < at(board, side, point) && loose.length) stack.push(loose.pop()!);
      });
      this.stacks[side] = next;
    }
    this.reseat();
    this.hintsChanged();
  }

  private carry(piece: Piece, point: number, index: number, extraLift = 0): Promise<void> {
    const goal = this.slot(piece.side, point, index);
    const from = piece.position.clone();
    const start = piece.rotation.clone();
    const end = this.upright(piece, goal.standing);
    const dx = goal.position.x - from.x;
    const dz = goal.position.z - from.z;
    const distance = Math.hypot(dx, dz);
    const lift = extraLift + 0.5 + Math.min(1.1, distance * 0.11);
    const top = Math.max(from.y, goal.position.y);
    const ground = point === BAR ? BAR_TOP : 0;
    const lean = new Vector3(dz, 0, -dx).normalize();
    const tilt = new Quaternion();
    piece.standing = goal.standing;
    const travel = (t: number) => {
      if (t >= 1) {
        piece.position.copy(goal.position);
        piece.rotation.copy(end);
        piece.ground = ground;
        return;
      }
      const e = smooth(t);
      const arc = Math.sin(Math.PI * t) ** 0.8;
      piece.position.lerpVectors(from, goal.position, e);
      const line = MathUtils.lerp(from.y, goal.position.y, e);
      piece.position.y = line + (top - line) * Math.min(1, arc * 1.4) + lift * arc;
      piece.rotation.slerpQuaternions(start, end, e);
      // Elle taşınıyormuş gibi gidiş yönüne hafif yatar.
      if (!goal.standing && distance > 0.2)
        piece.rotation.premultiply(tilt.setFromAxisAngle(lean, 0.2 * Math.sin(2 * Math.PI * t)));
      if (t > 0.5) piece.ground = ground;
    };
    return this.animate(0.23 + Math.min(0.2, distance * 0.02), travel, piece);
  }

  async move(side: Side, from: number, steps: readonly Step[], direct = false): Promise<void> {
    const piece = this.stacks[side][from]?.pop();
    if (!piece) return;
    const rival = other(side);
    // Mantıksal durum hemen güncellenir; ekrandaki yolculuk arkadan gelir.
    const legs = steps.map((step, i) => {
      const stack = this.stacks[side][step.to]!;
      const struck = step.hit ? this.stacks[rival][mirror(step.to)]?.pop() : undefined;
      if (struck) this.stacks[rival][BAR]!.push(struck);
      if (i === steps.length - 1) stack.push(piece);
      return { ...step, struck, index: i === steps.length - 1 ? stack.length - 1 : stack.length };
    });
    for (const [i, { to, hit, struck, index }] of legs.entries()) {
      if (!direct || i === legs.length - 1) {
        await this.carry(piece, to, index, hit ? 0.35 : 0);
        this.events.onSound(to === OFF ? 'off' : hit ? 'hit' : 'checker', hit ? 1 : 0.7);
      }
      // Kırılan pul beklenmeden bara uçar: akış kesilmesin.
      if (struck)
        void this.carry(struck, BAR, this.stacks[rival][BAR]!.indexOf(struck), 0.9).then(() =>
          this.events.onSound('checker', 0.8),
        );
    }
  }

  async unmove(side: Side, from: number, to: number, hit: boolean): Promise<void> {
    const piece = this.stacks[side][to]?.pop();
    if (!piece) return;
    const source = this.stacks[side][from]!;
    source.push(piece);
    const jobs = [this.carry(piece, from, source.length - 1)];
    const struck = hit ? this.stacks[other(side)][BAR]?.pop() : undefined;
    if (struck) {
      const home = this.stacks[other(side)][mirror(to)]!;
      home.push(struck);
      jobs.push(this.carry(struck, mirror(to), home.length - 1, 0.3));
    }
    await Promise.all(jobs);
    this.events.onSound('checker', 0.45);
  }

  // ------------------------------------------------------------------- zarlar

  private throwSetup(side: Side, count: 1 | 2): ThrowSetup {
    const { layout, config } = this;
    const x = layout.fieldX[diceField(config, side)];
    const half = layout.fieldWidth / 2;
    return {
      size: layout.die,
      bounds: { x0: x - half, x1: x + half, z0: -1.25, z1: 1.25 },
      // Her oyuncu zarı kendi tarafının dış kenarından içeri doğru atar.
      direction: x > layout.barX ? -1 : 1,
      count,
      wall: BAR_TOP,
    };
  }

  private static pose(die: Die, thrown: Throw, index: number, frame: number): void {
    const frames = thrown.frames[index]!;
    const i = Math.min(frames.length - 1, Math.floor(frame));
    const a = frames[i]!;
    const b = frames[Math.min(frames.length - 1, i + 1)]!;
    const k = Math.min(1, frame - i);
    die.position.fromArray(a.position).lerp(new Vector3(...b.position), k);
    die.rotation
      .set(...a.rotation)
      .slerp(new Quaternion(...b.rotation), k)
      .multiply(die.turn);
  }

  /** Zarları verilen atışlara dağıtır ve ilk kareye yerleştirir. */
  private load(throws: DiceThrow[], used: number[], make: (setup: ThrowSetup) => Throw) {
    this.clearDice();
    let next = 0;
    return throws.map(({ side, values }) => {
      const thrown = make(this.throwSetup(side, values.length === 2 ? 2 : 1));
      const dice = values.map((value, i) => {
        const die = this.dice[next as 0 | 1];
        die.value = value;
        die.used = used[next] ?? 0;
        die.visible = true;
        die.turn.setFromUnitVectors(AXES[FACE_VALUES.indexOf(value as 1)]!, AXES[thrown.up[i]!]!);
        BoardCore.pose(die, thrown, i, 0);
        next++;
        return die;
      });
      return { thrown, dice };
    });
  }

  async roll(throws: DiceThrow[]): Promise<void> {
    this.thrown = throws;
    const jobs = this.load(throws, [], this.instant ? placeDice : rollDice).map(({ thrown, dice }) => {
      let heard = 0;
      return this.animate(thrown.duration, (t) => {
        dice.forEach((die, i) => {
          BoardCore.pose(die, thrown, i, t * (thrown.frames[i]!.length - 1));
        });
        for (; heard < thrown.impacts.length; heard++) {
          const { at: when, strength } = thrown.impacts[heard]!;
          if (when > t * thrown.duration) break;
          this.events.onSound('dice', strength);
        }
      });
    });
    await Promise.all(jobs);
  }

  private thrown: DiceThrow[] = [];

  showDice(throws: DiceThrow[], used: number[] = []): void {
    this.thrown = throws;
    this.load(throws, used, placeDice);
    this.invalidate(true);
  }

  /** Tahta döndü ya da ölçü değişti: aynı zarları yeni yerlerine koy. */
  private reseatDice(): void {
    this.showDice(
      this.thrown,
      this.dice.map((die) => die.used),
    );
  }

  markDice(used: number[]): void {
    this.dice.forEach((die, i) => {
      die.used = used[i] ?? 0;
    });
    this.invalidate();
  }

  clearDice(): void {
    for (const die of this.dice) die.visible = false;
    this.invalidate(true);
  }

  // -------------------------------------------------------------- katlama küpü

  setCube(cube: CubeState | null): void {
    const before = this.cubeState;
    if (
      before?.value === cube?.value &&
      before?.owner === cube?.owner &&
      before?.offeredBy === cube?.offeredBy
    )
      return;
    this.cubeState = cube;
    // Küp ortadayken bardaki pullar ona yer açar.
    if ((before?.owner === null) !== (cube?.owner === null)) this.reseat();
    this.placeCube(before === null);
  }

  private placeCube(now: boolean): void {
    const { cubeState: state, layout, config, cube } = this;
    cube.visible = state !== null;
    this.invalidate(true);
    if (!state) return;
    const goal = new Vector3(layout.barX, BAR_TOP + CUBE_SIZE / 2, 0);
    if (state.offeredBy !== null)
      goal.set(layout.fieldX[diceField(config, state.offeredBy)], CUBE_SIZE / 2, 0);
    else if (state.owner !== null) goal.z = (state.owner === config.bottom ? 1 : -1) * (layout.half - 0.62);
    const turn = cubeTurn(state.value);
    if (now) {
      cube.position.copy(goal);
      cube.rotation.copy(turn);
      return;
    }
    const from = cube.position.clone();
    const start = cube.rotation.clone();
    const travel = (t: number) => {
      const e = smooth(t);
      cube.position.lerpVectors(from, goal, e);
      cube.position.y += Math.sin(Math.PI * t) * 1.6;
      cube.rotation.slerpQuaternions(start, turn, e);
    };
    void this.animate(0.55, travel, cube).then(() => this.events.onSound('checker', 0.9));
  }

  // --------------------------------------------------------------- işaretler

  setHints(side: Side, hints: Hints): void {
    this.hintSide = side;
    this.hints = hints;
    this.hintsChanged();
    this.invalidate();
  }

  /** İşaretlenecek üst pulların yerleri: seçili pul varsa yalnızca o. */
  protected markedSources(): Vector3[] {
    const { hints, hintSide: side } = this;
    const points = hints.selected === null ? hints.sources : [hints.selected];
    return points
      .filter((point) => point !== OFF && this.stacks[side][point]?.length)
      .map((point) => this.slot(side, point, this.stacks[side][point]!.length - 1).position);
  }

  /** Seçili pulun konabileceği yerler. */
  protected markedTargets(): { point: number; position: Vector3 }[] {
    const { hints, hintSide: side } = this;
    return hints.targets.map((point) => {
      const { position } = this.slot(side, point, this.stacks[side][point]?.length ?? 0);
      // Tek duran rakip pulun üstüne konacaksa işaret pulun üstünde görünür.
      if (point !== OFF && this.stacks[other(side)][mirror(point)]?.length) position.y += CHECKER.height;
      return { point, position };
    });
  }

  // ------------------------------------------------------------------- dokunma

  private spot(event: PointerEvent): Spot {
    const p = this.pick(event.clientX, event.clientY, 0.15);
    return p && spotAt(this.layout, p.x, p.z);
  }

  private topPiece(spot: Spot): Piece | null {
    if (!spot) return null;
    const { config, hintSide: side } = this;
    const point =
      spot.kind === 'bar'
        ? BAR
        : spot.kind === 'off'
          ? OFF
          : side === config.bottom
            ? spot.q
            : mirror(spot.q);
    return this.stacks[side][point]?.at(-1) ?? null;
  }

  protected listen(surface: HTMLElement): void {
    surface.style.touchAction = 'none';
    surface.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.drag) return;
      const from = this.spot(event);
      const allowed = from !== null && this.events.canDrag(from);
      this.drag = {
        pointer: event.pointerId,
        from,
        piece: null,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        allowed,
        home: new Vector3(),
      };
      // Dışarıda bırakılsa da haberimiz olsun; yoksa sürükleme takılı kalırdı.
      surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', (event) => {
      const { drag } = this;
      if (!drag) {
        if (event.pointerType !== 'mouse') return;
        const spot = this.spot(event);
        surface.style.cursor = spot && this.events.canDrag(spot) ? 'grab' : '';
        return;
      }
      if (event.pointerId !== drag.pointer || !drag.allowed) return;
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
        drag.moved = true;
        drag.piece = this.topPiece(drag.from);
        if (drag.piece) drag.home.copy(drag.piece.position);
        surface.style.cursor = 'grabbing';
        this.events.onDragStart(drag.from);
      }
      const p = this.pick(event.clientX, event.clientY, 0.9);
      if (!p || !drag.piece) return;
      // Dokunmatikte pul parmağın altında kaybolmasın.
      drag.piece.position.set(p.x, 0.9, p.z - (event.pointerType === 'touch' ? 1.1 : 0.1));
      drag.piece.rotation.copy(this.upright(drag.piece, false));
      drag.piece.standing = false;
      this.invalidate(true);
    });
    const release = (event: PointerEvent, cancelled: boolean) => {
      const { drag } = this;
      if (!drag || event.pointerId !== drag.pointer) return;
      this.drag = null;
      surface.style.cursor = '';
      if (!drag.moved) {
        if (!cancelled) this.events.onTap(drag.from);
        return;
      }
      const { piece, home } = drag;
      if (!piece) return;
      const target = spotAt(this.layout, piece.position.x, piece.position.z);
      if (!cancelled && target && this.events.onDrop(drag.from, target)) return;
      const from = piece.position.clone();
      const back = (t: number) => {
        piece.position.lerpVectors(from, home, outCubic(t));
      };
      void this.animate(0.2, back, piece).then(() => this.settle(piece));
    };
    surface.addEventListener('pointerup', (event) => release(event, false));
    surface.addEventListener('pointercancel', (event) => release(event, true));
    surface.addEventListener('lostpointercapture', (event) => release(event, true));
  }

  // -------------------------------------------------------------- kare döngüsü

  protected animate(
    duration: number,
    step: (t: number) => void,
    subject: object | null = null,
  ): Promise<void> {
    if (subject)
      this.tweens = this.tweens.filter((tween) => {
        if (tween.subject !== subject) return true;
        tween.done();
        return false;
      });
    if (this.instant || this.disposed || duration <= 0) {
      step(1);
      this.invalidate(true);
      return settled;
    }
    return new Promise((done) => {
      this.tweens.push({ subject, time: 0, duration, step, done });
      this.invalidate(true);
    });
  }

  finish(): void {
    const { tweens } = this;
    this.tweens = [];
    for (const tween of tweens) {
      tween.step(1);
      tween.done();
    }
    if (tweens.length) this.invalidate(true);
  }

  private moved = true;

  /** Yalnızca bir şey değişince kare çizilir: boşta pil harcamaz. */
  protected invalidate(moved = false): void {
    if (moved) this.moved = true;
    if (this.raf || this.disposed) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    const dt = Math.max(0, (now - this.last) / 1000) * this.speed;
    this.last = now;
    if (this.tweens.length) {
      const running = this.tweens;
      this.tweens = [];
      const alive = running.filter((tween) => {
        tween.time += dt;
        tween.step(Math.min(1, tween.time / tween.duration));
        if (tween.time < tween.duration) return true;
        tween.done();
        return false;
      });
      this.tweens = [...alive, ...this.tweens];
      this.moved = true;
    }
    this.paint(this.moved);
    this.moved = false;
    if (this.tweens.length) this.raf ||= requestAnimationFrame(this.frame);
  };

  protected stop(): void {
    this.finish();
    this.disposed = true;
    cancelAnimationFrame(this.raf);
  }
}

/** Kutu yüzlerinde dokunun "yukarı" yönü: rakamlar oyuncuya düz dursun diye gerekir. */
const TEXT_UP = [2, 2, 5, 4, 2, 2] as const;

/** Katlama küpünün istenen yüzünü üste, yazısını alttaki oyuncuya düz çevirir. */
function cubeTurn(value: number): Quaternion {
  // Kullanılmamış küp geleneksel olarak 64 yüzüyle durur.
  const face = CUBE_FACES.indexOf((value === 1 ? 64 : value) as 2);
  const basis = (up: Vector3, normal: Vector3) =>
    new Matrix4().makeBasis(new Vector3().crossVectors(up, normal), up, normal);
  const from = basis(AXES[TEXT_UP[face]!]!, AXES[face]!);
  return new Quaternion().setFromRotationMatrix(basis(new Vector3(0, 0, -1), UP).multiply(from.transpose()));
}
