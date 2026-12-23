/**
 * Zar fiziği: iki küp için küçük bir katı cisim çözücüsü.
 *
 * Atış ekranda oynatılmadan önce baştan sona hesaplanır. Zarların değeri
 * sunucudan geldiği için simülasyon sonucu değiştirmez: hangi yüz üste gelirse
 * gelsin, küpün yüzleri istenen sayı üste denk gelecek şekilde etiketlenir.
 */
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x y z w

export interface ThrowSetup {
  /** Zar kenarı. */
  size: number;
  /** Zarların durabileceği dikdörtgen (yatay düzlem). */
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** +1: soldan sağa, -1: sağdan sola atılır. */
  direction: 1 | -1;
  count: 1 | 2;
  /** Duvarların (çerçeve, bar) yüksekliği. */
  wall: number;
}

export interface ThrowFrame {
  position: Vec3;
  rotation: Quat;
}

export interface Throw {
  /** frames[zar][adım] */
  frames: ThrowFrame[][];
  /** Saniye cinsinden süre ve kare hızı. */
  duration: number;
  rate: number;
  impacts: { at: number; strength: number }[];
  /** Duruşta yukarı bakan yerel eksen: 0:+x 1:-x 2:+y 3:-y 4:+z 5:-z */
  up: number[];
}

interface Body {
  p: Vec3;
  v: Vec3;
  q: Quat;
  w: Vec3;
}

const G = 62;
const DT = 1 / 240;
const RECORD_EVERY = 2;
const MAX_TIME = 2.1;

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function rotate([x, y, z, w]: Quat, v: Vec3): Vec3 {
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}

function spin(q: Quat, w: Vec3, dt: number): Quat {
  const [x, y, z, s] = q;
  const h = dt / 2;
  const n: Quat = [
    x + h * (w[0] * s + w[1] * z - w[2] * y),
    y + h * (w[1] * s + w[2] * x - w[0] * z),
    z + h * (w[2] * s + w[0] * y - w[1] * x),
    s + h * (-w[0] * x - w[1] * y - w[2] * z),
  ];
  const l = Math.hypot(...n);
  return [n[0] / l, n[1] / l, n[2] / l, n[3] / l];
}

const CORNERS: Vec3[] = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z] as Vec3)));

const AXES: Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function simulate(setup: ThrowSetup, random: () => number): Throw | null {
  const { size, bounds, direction, count, wall } = setup;
  const h = size / 2;
  // Köşeler hafif yuvarlak: temas noktaları biraz içeride.
  const reach = h * 0.94;
  const lift = h - reach;
  const invInertia = 6 / (size * size);
  const around = (a: number, b: number) => a + random() * (b - a);
  const entry = direction > 0 ? bounds.x0 : bounds.x1;
  const midZ = (bounds.z0 + bounds.z1) / 2;

  const bodies: Body[] = Array.from({ length: count }, (_, i) => {
    const axis: Vec3 = [around(-1, 1), around(-1, 1), around(-1, 1)];
    const l = Math.hypot(...axis) || 1;
    const angle = around(0, Math.PI);
    const s = Math.sin(angle / 2) / l;
    const lane = count === 1 ? around(-0.2, 0.2) : (i === 0 ? -1 : 1) * around(0.55, 0.75) * size;
    return {
      p: [entry - direction * around(0.6, 1.4), wall + around(1.6, 2.3), midZ + lane],
      v: [direction * around(9, 12.5), around(-4, 1), around(-1.4, 1.4)],
      q: [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)],
      w: [around(-9, 9), around(-6, 6), -direction * around(8, 22)],
    };
  });

  const frames: ThrowFrame[][] = bodies.map(() => []);
  const impacts: Throw['impacts'] = [];
  let lastImpact = -1;
  const thud = (t: number, strength: number) => {
    if (strength < 1.1) return;
    if (t - lastImpact < 0.022) {
      const last = impacts[impacts.length - 1];
      if (last && strength > last.strength) last.strength = strength;
      return;
    }
    impacts.push({ at: t, strength });
    lastImpact = t;
  };

  const contact = (b: Body, r: Vec3, n: Vec3, depth: number, bounce: number, grip: number, t: number) => {
    const vr = cross(b.w, r);
    const v: Vec3 = [b.v[0] + vr[0], b.v[1] + vr[1], b.v[2] + vr[2]];
    const vn = dot(v, n);
    if (vn < 0) {
      const rn = cross(r, n);
      const e = vn < -1.4 ? bounce : 0;
      const jn = (-(1 + e) * vn) / (1 + invInertia * dot(rn, rn));
      const vt: Vec3 = [v[0] - vn * n[0], v[1] - vn * n[1], v[2] - vn * n[2]];
      const speed = Math.hypot(...vt);
      const impulse: Vec3 = [jn * n[0], jn * n[1], jn * n[2]];
      if (speed > 1e-5) {
        const dir: Vec3 = [vt[0] / speed, vt[1] / speed, vt[2] / speed];
        const rt = cross(r, dir);
        const jt = Math.min(grip * jn, speed / (1 + invInertia * dot(rt, rt)));
        for (let k = 0; k < 3; k++) impulse[k]! -= jt * dir[k]!;
      }
      const torque = cross(r, impulse);
      for (let k = 0; k < 3; k++) {
        b.v[k]! += impulse[k]!;
        b.w[k]! += invInertia * torque[k]!;
      }
      thud(t, -vn);
    }
    const push = Math.max(0, depth - 0.002) * 0.12;
    for (let k = 0; k < 3; k++) b.p[k]! += push * n[k]!;
  };

  let calm = 0;
  let steps = 0;
  const maxSteps = MAX_TIME / DT;
  for (; steps < maxSteps && calm < 14; steps++) {
    const t = steps * DT;
    if (steps % RECORD_EVERY === 0)
      bodies.forEach((b, i) => {
        frames[i]!.push({ position: [...b.p], rotation: [...b.q] });
      });
    let energy = 0;
    for (const b of bodies) {
      b.v[1] -= G * DT;
      for (let pass = 0; pass < 3; pass++) {
        for (const c of CORNERS) {
          const r = rotate(b.q, [c[0] * reach, c[1] * reach, c[2] * reach]);
          const x = b.p[0] + r[0];
          const y = b.p[1] + r[1] - lift;
          if (y < 0) contact(b, r, [0, 1, 0], -y, 0.34, 0.42, t);
          if (y < wall) {
            // Zar içeri girdikten sonra çerçeve ve bar gerçek birer duvardır.
            const inside = direction > 0 ? b.p[0] > bounds.x0 + h : b.p[0] < bounds.x1 - h;
            if (x < bounds.x0 && (direction < 0 || inside))
              contact(b, r, [1, 0, 0], bounds.x0 - x, 0.4, 0.3, t);
            if (x > bounds.x1 && (direction > 0 || inside))
              contact(b, r, [-1, 0, 0], x - bounds.x1, 0.4, 0.3, t);
          }
        }
      }
      for (let k = 0; k < 3; k++) {
        b.p[k]! += b.v[k]! * DT;
        b.v[k]! *= 0.9988;
        b.w[k]! *= 0.9965;
      }
      b.q = spin(b.q, b.w, DT);
      energy += dot(b.v, b.v) + dot(b.w, b.w) * 0.1;
    }
    const [a, b] = bodies as [Body, Body | undefined];
    if (b) {
      // Zar–zar çarpışması: küre yaklaşımı bu ölçekte ayırt edilmez.
      const d: Vec3 = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]];
      const distance = Math.hypot(...d);
      const minimum = size * 1.16;
      if (distance < minimum && distance > 1e-4) {
        const n: Vec3 = [d[0] / distance, d[1] / distance, d[2] / distance];
        const rel = dot([b.v[0] - a.v[0], b.v[1] - a.v[1], b.v[2] - a.v[2]], n);
        if (rel < 0) {
          const j = -0.72 * rel;
          for (let k = 0; k < 3; k++) {
            a.v[k]! -= j * n[k]!;
            b.v[k]! += j * n[k]!;
          }
          thud(t, -rel);
        }
        const gap = (minimum - distance) * 0.08;
        for (let k = 0; k < 3; k++) {
          a.p[k]! -= gap * n[k]!;
          b.p[k]! += gap * n[k]!;
        }
      }
    }
    calm = energy < 0.09 ? calm + 1 : 0;
  }
  if (calm < 14) return null;

  const up: number[] = [];
  for (const [i, b] of bodies.entries()) {
    const ups = AXES.map((axis) => rotate(b.q, axis)[1]);
    const best = ups.indexOf(Math.max(...ups));
    if (ups[best]! < 0.999) return null; // yan yatmış zar: "kırık zar" sayılır, yeniden dene
    const margin = h * 1.05;
    const inBounds =
      b.p[0] > bounds.x0 + margin &&
      b.p[0] < bounds.x1 - margin &&
      b.p[2] > bounds.z0 + margin &&
      b.p[2] < bounds.z1 - margin;
    if (!inBounds) return null;
    up.push(best);
    frames[i]!.push({ position: [b.p[0], h, b.p[2]], rotation: b.q });
  }
  if (count === 2) {
    const [a, b] = bodies as [Body, Body];
    if (Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]) < size * 1.35) return null;
  }
  const rate = 1 / (DT * RECORD_EVERY);
  return { frames, rate, duration: (frames[0]!.length - 1) / rate, impacts, up };
}

/** Kabul edilebilir (düz duran, bölgeden taşmayan) ilk atışı bulur. */
export function rollDice(setup: ThrowSetup, random: () => number = Math.random): Throw {
  for (let attempt = 0; attempt < 400; attempt++) {
    const result = simulate(setup, random);
    if (result) return result;
  }
  return placeDice(setup);
}

/** Animasyonsuz yerleşim (yeniden bağlanınca, sekme arka plandayken). */
export function placeDice({ bounds, size, count }: ThrowSetup): Throw {
  const x = (bounds.x0 + bounds.x1) / 2;
  const z = (bounds.z0 + bounds.z1) / 2;
  const spread = count === 1 ? [0] : [-0.95 * size, 0.95 * size];
  const yaw = [0.35, -0.22];
  const frames = spread.map((dx, i): ThrowFrame[] => [
    {
      position: [x + dx, size / 2, z + (i === 0 ? 0.08 : -0.1)],
      rotation: [0, Math.sin(yaw[i]! / 2), 0, Math.cos(yaw[i]! / 2)],
    },
  ]);
  return { frames, rate: 60, duration: 0, impacts: [], up: spread.map(() => 2) };
}
