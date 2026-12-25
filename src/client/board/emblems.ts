/**
 * Takım tahtalarının ortasındaki kakmalar: kartal, aslan ve kanarya. Kulüp
 * armaları tescilli olduğundan kullanılmaz; desenler burada eğrilerle çizilir.
 * Ölçü tahta biriminin yüzde biridir, orta nokta (0,0), y aşağı doğru artar.
 */
export type EmblemId = 'kartal' | 'aslan' | 'kanarya';
/** Parçanın hangi malzemeden kesildiği: iki hane rengi, kakma ya da zeminin kendisi. */
export type Tone = 'a' | 'b' | 'inlay' | 'field';

type Point = readonly [x: number, y: number];
interface Part {
  tone: Tone;
  /** Uç uca eklenen kübik eğriler: başlangıç, sonra üçer nokta. */
  curve: readonly Point[];
  /** Aynadaki eşiyle birlikte çizilir. */
  pair?: boolean;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const TURN = Math.PI / 180;

/** `along` ileri, `across` yana: yerel eğriyi (x, y) noktasına `degrees` açısıyla taşır. */
const place = ([x, y]: Point, degrees: number, curve: readonly Point[]): Point[] => {
  const cos = Math.cos(degrees * TURN);
  const sin = Math.sin(degrees * TURN);
  return curve.map(([along, across]) => [x + along * cos - across * sin, y + along * sin + across * cos]);
};

const flip = (curve: readonly Point[]): Point[] => curve.map(([x, y]) => [-x, y]);

/** Tepeden dibe inen sağ yarıdan simetrik bir biçim. */
const symmetric = (half: readonly Point[]): Point[] => [...half, ...flip(half).reverse().slice(1)];

/** Dibi dar, ucu yuvarlak, bir yanı daha dolgun tüy. */
const feather = (at: Point, degrees: number, long: number, wide: number): Point[] =>
  place(at, degrees, [
    [0, -wide * 0.28],
    [long * 0.3, -wide * 0.62],
    [long * 0.8, -wide * 0.62],
    [long * 0.97, -wide * 0.12],
    [long * 1.03, wide * 0.1],
    [long * 0.92, wide * 0.42],
    [long * 0.8, wide * 0.46],
    [long * 0.5, wide * 0.52],
    [long * 0.2, wide * 0.4],
    [0, wide * 0.28],
  ]);

const leaf = (at: Point, degrees: number, long: number, wide: number): Point[] =>
  place(at, degrees, [
    [0, 0],
    [long * 0.25, -wide * 0.75],
    [long * 0.7, -wide * 0.6],
    [long, 0],
    [long * 0.7, wide * 0.6],
    [long * 0.25, wide * 0.75],
    [0, 0],
  ]);

const oval = (x: number, y: number, rx: number, ry: number): Point[] => {
  const k = 0.5523;
  return [
    [x, y - ry],
    [x + rx * k, y - ry],
    [x + rx, y - ry * k],
    [x + rx, y],
    [x + rx, y + ry * k],
    [x + rx * k, y + ry],
    [x, y + ry],
    [x - rx * k, y + ry],
    [x - rx, y + ry * k],
    [x - rx, y],
    [x - rx, y - ry * k],
    [x - rx * k, y - ry],
    [x, y - ry],
  ];
};

/** Kanatlarını açmış kartal. */
function eagle(): Part[] {
  const parts: Part[] = [];
  for (const k of [2, 1])
    parts.push({ tone: 'a', pair: true, curve: feather([k * 5, 36], 90 - k * 15, 60 - k * 5, 19) });
  parts.push({ tone: 'a', curve: feather([0, 36], 90, 60, 19) });
  // Telekler bilekten omuza doğru yelpaze gibi açılır.
  for (let k = 0; k < 10; k++) {
    const t = k / 9;
    const root: Point = [lerp(128, 26, t ** 0.9), lerp(-70, -22, t ** 1.25)];
    parts.push({
      tone: 'a',
      pair: true,
      curve: feather(root, lerp(8, 96, t ** 0.72), lerp(140, 62, t ** 0.8), lerp(17, 21, t)),
    });
  }
  for (let k = 0; k < 7; k++) {
    const t = k / 6;
    const root: Point = [lerp(122, 24, t), lerp(-74, -27, t ** 1.2)];
    parts.push({
      tone: 'b',
      pair: true,
      curve: feather(root, lerp(16, 92, t ** 0.8), lerp(58, 34, t), 19),
    });
  }
  // biome-ignore format: çizimin noktaları
  parts.push(
    // Kanadın ön kenarı
    { tone: 'a', pair: true, curve: [[14, -30], [40, -52], [72, -84], [112, -92], [130, -94], [146, -88], [150, -78], [140, -72], [126, -72], [112, -72], [80, -68], [48, -34], [18, -14]] },
    // Pençe
    { tone: 'b', pair: true, curve: [[8, 34], [16, 40], [22, 46], [26, 54], [32, 54], [38, 58], [40, 66], [35, 63], [32, 62], [30, 62], [31, 67], [30, 71], [27, 75], [25, 69], [23, 66], [21, 63], [18, 67], [15, 69], [11, 70], [13, 62], [14, 58], [13, 52], [10, 46], [6, 42], [4, 38]] },
    // Gövde
    { tone: 'a', curve: symmetric([[0, -52], [16, -50], [27, -34], [27, -12], [27, 12], [14, 34], [0, 50]]) },
  );
  for (const [x, y] of [
    [10, -20],
    [0, -4],
    [18, -4],
    [9, 12],
    [0, 27],
  ] as const) {
    // Göğüs tüyü
    const scale = symmetric([
      [0, -3],
      [3, -3],
      [3, -3],
      [6, -6],
      [4, 2],
      [2, 5],
      [0, 8],
    ]).map(([u, v]): Point => [x + u, y + v]);
    parts.push({ tone: 'b', pair: x > 0, curve: scale });
  }
  // biome-ignore format: çizimin noktaları
  parts.push(
    { tone: 'a', curve: [[-17, -50], [-22, -62], [-18, -84], [0, -90], [14, -94], [24, -86], [28, -78], [24, -70], [20, -64], [16, -58], [14, -54], [14, -50], [16, -44], [6, -40], [-10, -40], [-17, -50]] },
    // Gaga
    { tone: 'b', curve: [[24, -81], [34, -84], [46, -78], [47, -62], [42, -66], [36, -68], [29, -66], [25, -65], [21, -67], [20, -71], [21, -75], [22, -78], [24, -81]] },
    { tone: 'field', curve: oval(13, -76, 4, 3.2) },
  );
  return parts;
}

/** Yele tutamı: dibi geniş, ucu sivri ve `bend` kadar kıvrık. */
const lock = (degrees: number, from: number, to: number, wide: number, bend: number): Point[] => {
  const long = to - from;
  const root: Point = [Math.cos(degrees * TURN) * from, Math.sin(degrees * TURN) * from];
  return place(root, degrees, [
    [0, -wide * 0.5],
    [long * 0.3, -wide * 0.72],
    [long * 0.62, -wide * 0.5 + bend * 0.1],
    [long * 0.8, bend * 0.55],
    [long * 0.88, bend * 0.75],
    [long * 0.95, bend * 0.92],
    [long, bend],
    [long * 0.8, bend * 0.98 + wide * 0.12],
    [long * 0.45, wide * 0.62],
    [0, wide * 0.5],
  ]);
};

/** Tepeden çene altına inen bir sıra yele. */
const mane = (
  tone: Tone,
  count: number,
  phase: number,
  from: number,
  [top, side, bottom]: readonly [number, number, number],
  bend: number,
): Part[] =>
  Array.from({ length: count }, (_, k) => {
    const t = (k + phase) / count;
    const to = lerp(t < 0.5 ? top : bottom, side, Math.sin(t * Math.PI));
    const curl = bend * Math.sin(Math.min(1, t * 1.15) * Math.PI);
    return { tone, pair: true, curve: lock(t * 180 - 90, from, to, 25, curl) };
  });

/** İki yanında defne dalıyla aslan başı. */
function lion(): Part[] {
  const parts: Part[] = [
    // biome-ignore format: çizimin noktaları
    { tone: 'inlay', pair: true, curve: [[70, 74], [130, 84], [200, 62], [262, 10], [204, 68], [132, 92], [70, 80], [70, 78], [70, 76], [70, 74]] },
  ];
  for (const [x, y, degrees, long, wide] of [
    [112, 82, -62, 46, 22],
    [128, 84, 22, 46, 20],
    [148, 78, -72, 50, 23],
    [166, 76, 14, 46, 20],
    [184, 66, -82, 48, 22],
    [202, 58, 4, 44, 19],
    [217, 47, -92, 44, 20],
    [234, 34, -8, 34, 16],
  ] as const)
    parts.push({ tone: degrees < -20 ? 'inlay' : 'a', pair: true, curve: leaf([x, y], degrees, long, wide) });

  parts.push(
    ...mane('a', 9, 0.42, 48, [84, 102, 97], 17),
    { tone: 'a', curve: lock(-90, 48, 88, 22, 0) },
    ...mane('inlay', 8, 0.55, 40, [74, 88, 88], 16),
    ...mane('b', 7, 0.5, 32, [60, 70, 74], 13),
    { tone: 'b', curve: lock(90, 40, 80, 24, 0) },
  );
  // biome-ignore format: çizimin noktaları
  parts.push(
    // Kulak
    { tone: 'b', pair: true, curve: [[22, -38], [22, -52], [32, -62], [44, -57], [54, -50], [54, -38], [46, -28], [38, -26], [28, -30], [22, -38]] },
    { tone: 'a', pair: true, curve: [[30, -40], [30, -48], [35, -53], [41, -50], [47, -46], [47, -39], [42, -34], [38, -33], [33, -35], [30, -40]] },
    // Yüz: geniş alın, dar çene
    { tone: 'b', curve: symmetric([[0, -47], [14, -50], [30, -46], [38, -30], [44, -16], [43, 0], [35, 14], [33, 20], [32, 26], [30, 34], [24, 50], [12, 58], [0, 60]]) },
    // Göz
    { tone: 'a', pair: true, curve: [[7, -9], [12, -19], [24, -25], [36, -22], [31, -19], [25, -13], [17, -8], [14, -6], [10, -6], [7, -9]] },
    { tone: 'b', pair: true, curve: [[15, -13], [17, -17], [22, -19], [27, -19], [25, -15], [20, -12], [15, -13]] },
    // Burun kemeri, ağız, burun, çene
    { tone: 'a', pair: true, curve: [[9, -2], [11, 4], [13, 9], [15, 14], [13, 12], [10, 11], [8, 11], [8, 7], [8, 2], [9, -2]] },
    { tone: 'a', pair: true, curve: [[1.5, 28], [6, 35], [16, 35], [23, 25], [22, 37], [9, 42], [0, 34], [0, 31], [0.5, 29], [1.5, 28]] },
    { tone: 'a', curve: symmetric([[0, 9.5], [4, 9.5], [9, 10], [15, 13], [13, 20], [6, 24], [0, 28]]) },
    { tone: 'a', curve: symmetric([[0, 45], [4, 45], [6, 44.5], [8, 43], [7, 51], [3, 56], [0, 56]]) },
  );
  return parts;
}

/** Dalda duran kanarya. */
function canary(): Part[] {
  const parts: Part[] = [
    // biome-ignore format: çizimin noktaları
    { tone: 'inlay', curve: [[-262, 52], [-190, 70], [-120, 50], [-40, 60], [40, 70], [130, 44], [262, 62], [130, 54], [40, 80], [-40, 70], [-120, 60], [-190, 80], [-262, 52]] },
  ];
  for (const [x, y, degrees, long, wide, tone] of [
    [-92, 57, -128, 58, 26, 'inlay'],
    [-128, 60, 150, 62, 26, 'a'],
    [-160, 66, -138, 66, 28, 'inlay'],
    [-198, 68, 158, 52, 24, 'a'],
    [-208, 66, -146, 50, 22, 'inlay'],
    [98, 58, -52, 58, 26, 'inlay'],
    [128, 54, 30, 62, 26, 'a'],
    [162, 54, -42, 66, 28, 'inlay'],
    [198, 56, 26, 52, 24, 'a'],
    [210, 57, -34, 50, 22, 'inlay'],
  ] as const)
    parts.push({ tone, curve: leaf([x, y], degrees, long, wide) });
  for (const [degrees, long] of [
    [146, 92],
    [138, 98],
    [130, 92],
  ] as const)
    parts.push({ tone: 'b', curve: feather([-26, 26], degrees, long, 15) });
  // biome-ignore format: çizimin noktaları
  parts.push(
    { tone: 'b', curve: [[-34, 34], [-52, 4], [-34, -38], [-2, -54], [2, -78], [22, -94], [42, -90], [58, -87], [65, -74], [62, -61], [60, -50], [66, -34], [62, -10], [58, 22], [32, 52], [4, 54], [-14, 55], [-26, 48], [-34, 34]] },
    // Gaga
    { tone: 'inlay', curve: [[62, -78], [70, -79], [80, -74], [88, -67], [78, -66], [70, -64], [62, -62], [64, -67], [64, -73], [62, -78]] },
  );
  for (const [x, y, degrees, long] of [
    [0, -14, 142, 74],
    [4, -10, 134, 74],
    [9, -6, 126, 70],
    [14, -2, 117, 62],
  ] as const)
    parts.push({ tone: 'a', curve: feather([x, y], degrees, long, 17) });
  // biome-ignore format: çizimin noktaları
  parts.push(
    { tone: 'b', curve: [[24, -30], [38, -16], [36, 10], [18, 24], [6, 12], [-14, 4], [-30, 8], [-26, -14], [0, -36], [24, -30]] },
    { tone: 'field', curve: oval(45, -74, 5, 5) },
  );
  for (const x of [10, 26])
    parts.push({
      tone: 'inlay',
      // biome-ignore format: çizimin noktaları
      curve: [[x - 3, 50], [x - 2, 56], [x - 5, 62], [x - 8, 66], [x - 2, 68], [x + 4, 68], [x + 8, 66], [x + 5, 62], [x + 3, 56], [x + 3, 50]],
    });
  return parts;
}

const DRAWINGS: Record<EmblemId, () => Part[]> = { kartal: eagle, aslan: lion, kanarya: canary };

/** Deseni (0,0) çevresine, tahta biriminde çizer. Parçaların arasından ince bir zemin çizgisi görünür. */
export function paintEmblem(
  g: CanvasRenderingContext2D,
  id: EmblemId,
  compact: boolean,
  tones: Record<Tone, string>,
): void {
  // Telefonda hanelerin arası daha açıktır.
  const unit = compact ? 0.0108 : 0.01;
  g.save();
  g.scale(unit, unit);
  g.lineJoin = 'round';
  g.lineWidth = 3.4;
  g.strokeStyle = tones.field;
  for (const { tone, curve, pair } of DRAWINGS[id]())
    for (const points of pair ? [flip(curve), curve] : [curve]) {
      g.beginPath();
      g.moveTo(...points[0]!);
      for (let i = 1; i < points.length; i += 3)
        g.bezierCurveTo(...points[i]!, ...points[i + 1]!, ...points[i + 2]!);
      g.closePath();
      g.stroke();
      g.fillStyle = tones[tone];
      g.fill();
    }
  g.restore();
}
