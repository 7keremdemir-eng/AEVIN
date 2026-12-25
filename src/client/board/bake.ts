import * as THREE from 'three';
import { type EmblemId, paintEmblem } from './emblems';
import type { Layout } from './layout';
import type { BoardTheme, CheckerLook, Surface } from './themes';

/**
 * Doku fırını: ahşap damarı, sedef, çuha ve deri birer GLSL fonksiyonudur;
 * ekran kartında bir kez hesaplanıp dokuya yazılır. Dosya indirilmez, her
 * çözünürlükte keskindir ve her tahta temasında yalnızca renkler değişir.
 */
export interface Baked {
  map: THREE.Texture;
  /** r: yükseklik, g: pürüzlülük, b: metallik */
  orm: THREE.Texture;
  dispose(): void;
}

const VERTEX = /* glsl */ `
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const LIBRARY = /* glsl */ `
  precision highp float;
  in vec2 vUv;
  out vec4 outColor;
  uniform int uPass;
  uniform vec2 uSize;
  uniform float uSeed;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; }
    return v;
  }
  float streaks(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * vec2(2.1, 1.35) + 3.7; a *= 0.5; }
    return v;
  }
  vec3 cells(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float d1 = 9.0, d2 = 9.0, id = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y);
      vec2 o = vec2(hash(i + g), hash(i + g + 41.7));
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; id = hash(i + g + 9.1); } else if (d < d2) d2 = d;
    }
    return vec3(d1, d2 - d1, id);
  }

  struct Mat { vec3 color; float rough; float metal; float height; };
  struct Spec { int kind; vec3 a; vec3 b; vec3 c; float gloss; };

  // Lifler y ekseni boyunca uzanır.
  Mat wood(vec2 p, Spec s, float seed) {
    p += vec2(seed * 13.7, seed * 5.3);
    float sway = fbm(p * vec2(0.42, 0.11)) * 2.2;
    float across = p.x + sway;
    float rings = fbm(vec2(across * 2.3, p.y * 0.06 + seed));
    float fine = fbm(vec2(across * 9.0, p.y * 0.22));
    float fiber = streaks(vec2(p.x * 38.0 + sway * 4.0, p.y * 0.9));
    // Gözenekler: lif boyunca uzanan ince, seyrek koyu çizgiler.
    float dash = noise(vec2(p.x * 58.0 + sway * 6.0, p.y * 3.4)) * 0.6 + noise(vec2(p.x * 91.0, p.y * 5.1 + 3.0)) * 0.4;
    float pore = smoothstep(0.66, 0.92, dash) * smoothstep(0.3, 0.7, noise(vec2(across * 5.0, p.y * 0.35)));
    float tone = smoothstep(0.28, 0.72, rings * 0.72 + fine * 0.38);
    vec3 col = mix(s.a, s.b, tone);
    col = mix(col, s.c, smoothstep(0.42, 0.78, fine) * 0.55);
    col *= 0.9 + 0.2 * fiber;
    col *= 1.0 - 0.3 * pore;
    col *= 0.9 + 0.2 * fbm(p * vec2(0.35, 0.12) + 11.0);
    float rough = mix(0.5, 0.36, s.gloss) + 0.06 * fiber + 0.08 * pore;
    return Mat(col, rough, 0.0, 0.5 + 0.03 * (fiber - 0.5) - 0.06 * pore);
  }
  Mat felt(vec2 p, Spec s) {
    float n = noise(p * 62.0) * 0.5 + noise(p * vec2(131.0, 47.0)) * 0.3 + noise(p * vec2(39.0, 143.0)) * 0.3;
    float cloud = fbm(p * 0.8);
    return Mat(s.a * (0.72 + 0.34 * n + 0.2 * cloud), 0.96, 0.0, 0.35 + 0.3 * n);
  }
  Mat leather(vec2 p, Spec s) {
    vec3 c = cells(p * 11.0 + fbm(p * 3.0) * 0.8);
    float crease = smoothstep(0.0, 0.16, c.y);
    float cloud = fbm(p * 0.7 + 3.0);
    return Mat(s.a * (0.74 + 0.22 * crease + 0.24 * cloud), 0.62 - 0.14 * crease, 0.0, 0.3 + 0.35 * crease);
  }
  Mat pearl(vec2 p) {
    vec3 c = cells(p * vec2(3.2, 3.2));
    float n = fbm(p * 2.6 + c.z * 17.0);
    float sheet = noise(vec2(p.x * 3.0 + n * 6.0 + c.z * 9.0, p.y * 11.0));
    vec3 rainbow = 0.5 + 0.5 * cos(6.2831 * (vec3(0.02, 0.36, 0.68) + n * 1.9 + c.z * 0.8));
    vec3 col = mix(vec3(0.84, 0.81, 0.74), rainbow, 0.17) * (0.9 + 0.2 * sheet);
    col *= 0.94 + 0.06 * smoothstep(0.0, 0.05, c.y);
    return Mat(col, 0.24 + 0.1 * sheet, 0.0, 0.55);
  }
  Mat metal(vec2 p, Spec s) {
    float brushed = streaks(vec2(p.x * 5.0, p.y * 90.0));
    return Mat(s.a * (0.82 + 0.3 * brushed), 0.26 + 0.18 * brushed, 1.0, 0.62);
  }
  Mat surface(Spec s, vec2 p, float seed) {
    if (s.kind == 0) return wood(p, s, seed);
    if (s.kind == 1) return felt(p, s);
    if (s.kind == 2) return leather(p, s);
    if (s.kind == 3) return pearl(p);
    return metal(p, s);
  }
  Mat blend(Mat a, Mat b, float t) {
    return Mat(mix(a.color, b.color, t), mix(a.rough, b.rough, t), mix(a.metal, b.metal, t), mix(a.height, b.height, t));
  }
  void finish(Mat m) {
    outColor = uPass == 0 ? vec4(m.color, 1.0) : vec4(clamp(m.height, 0.0, 1.0), clamp(m.rough, 0.04, 1.0), m.metal, 1.0);
  }
`;

const FIELD = /* glsl */ `
  uniform Spec uField, uA, uB, uInlay;
  uniform sampler2D uMask;
  void main() {
    vec2 p = vUv * uSize;
    vec3 mask = texture(uMask, vUv).rgb;
    float column = floor(vUv.x * 6.0) + (vUv.y > 0.5 ? 7.0 : 0.0);
    Mat m = surface(uField, p, uSeed);
    // Her üçgen ayrı bir kaplamadan kesilmiş gibi kendi damarını taşır.
    m = blend(m, surface(uA, p + column * 3.1, uSeed + column), mask.r);
    m = blend(m, surface(uB, p + column * 5.7, uSeed + column + 20.0), mask.g);
    m = blend(m, surface(uInlay, p, uSeed), mask.b);
    // Parçaların birleştiği ince derz: hafif koyu ve çukur.
    vec2 t = 1.4 / vec2(textureSize(uMask, 0));
    vec3 dx = texture(uMask, vUv + vec2(t.x, 0)).rgb - texture(uMask, vUv - vec2(t.x, 0)).rgb;
    vec3 dy = texture(uMask, vUv + vec2(0, t.y)).rgb - texture(uMask, vUv - vec2(0, t.y)).rgb;
    float seam = clamp(length(dx) + length(dy), 0.0, 1.0);
    m.color *= 1.0 - 0.3 * seam;
    m.height -= 0.1 * seam;
    // Çerçeve dibinde biriken gölge.
    vec2 edge = min(vUv, 1.0 - vUv) * uSize;
    m.color *= 0.66 + 0.34 * smoothstep(0.0, 0.5, min(edge.x, edge.y));
    finish(m);
  }
`;

const PLAIN = /* glsl */ `
  uniform Spec uField;
  void main() { finish(surface(uField, vUv * uSize, uSeed)); }
`;

const STRIP = /* glsl */ `
  uniform Spec uField, uInlay;
  float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return max(d.x, d.y); }
  void main() {
    // Yatay tekrar eden kakma şeridi: baklava + noktalar, iki yanda ince tel.
    vec2 p = vec2(fract(vUv.x * uSize.x) - 0.5, (vUv.y - 0.5));
    float aa = 0.012;
    float diamond = abs(p.x) * 0.95 + abs(p.y) * 1.35 - 0.36;
    float hollow = abs(p.x) * 0.95 + abs(p.y) * 1.35 - 0.17;
    vec2 q = vec2(abs(p.x) - 0.5, abs(p.y) - 0.0);
    float dot_ = length(q * vec2(1.0, 1.0)) - 0.085;
    float wires = min(abs(abs(p.y) - 0.42) - 0.028, 9.0);
    float d = min(max(diamond, -hollow), min(dot_, wires));
    d = min(d, abs(p.x) * 0.95 + abs(p.y) * 1.35 - 0.09);
    float k = 1.0 - smoothstep(-aa, aa, d);
    Mat base = surface(uField, vUv * uSize * vec2(1.0, 0.3), uSeed);
    base.color *= 0.42;
    Mat m = blend(base, surface(uInlay, vUv * uSize * vec2(1.7, 1.7), uSeed + floor(vUv.x * uSize.x)), k);
    m.color *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.03, abs(d)));
    finish(m);
  }
`;

const CHECKER = /* glsl */ `
  uniform vec3 uColor, uVein, uRing;
  uniform float uRinged;
  void main() {
    vec2 p = vUv * uSize;
    float n = fbm(p * 1.6 + uSeed);
    float marble = smoothstep(0.42, 0.62, fbm(p * vec2(2.4, 1.1) + n * 3.4 + uSeed));
    float speck = noise(p * 42.0);
    vec3 c = mix(uColor, uVein, marble * 0.5) * (0.94 + 0.1 * speck);
    // Üst yüzün ortası dokuda (0.5, 0.55)'e düşer (bkz. checkerGeometry); halka dış oluğa oturur.
    float r = length((vUv - vec2(0.5, 0.55)) * 2.1);
    c = mix(c, uRing, uRinged * smoothstep(0.615, 0.635, r) * (1.0 - smoothstep(0.735, 0.755, r)));
    finish(Mat(c, 0.4 + 0.12 * marble, 0.0, 0.5));
  }
`;

const KINDS = { wood: 0, felt: 1, leather: 2, pearl: 3, metal: 4 } as const;
const linear = (hex: string) => {
  const c = new THREE.Color(hex);
  return new THREE.Vector3(c.r, c.g, c.b);
};

function spec(surface: Surface) {
  const black = new THREE.Vector3();
  if (surface.kind === 'wood')
    return {
      kind: KINDS.wood,
      a: linear(surface.dark),
      b: linear(surface.mid),
      c: linear(surface.light),
      gloss: surface.gloss ?? 0.45,
    };
  const color = 'color' in surface ? linear(surface.color) : black;
  return { kind: KINDS[surface.kind], a: color, b: black, c: black, gloss: 0 };
}

export class Baker {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2));

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    /** Birim başına doku pikseli. */
    readonly density: number,
  ) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private bake(
    fragment: string,
    pixels: [number, number],
    size: [number, number],
    uniforms: Record<string, unknown>,
    repeat = false,
  ): Baked {
    const { renderer } = this;
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX,
      fragmentShader: LIBRARY + fragment,
      uniforms: {
        uPass: { value: 0 },
        uSize: { value: new THREE.Vector2(...size) },
        uSeed: { value: 0 },
        ...Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, { value }])),
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad.material = material;
    const limit = Math.min(4096, renderer.capabilities.maxTextureSize);
    const [w, h] = pixels.map((n) => Math.min(limit, Math.max(4, Math.round(n)))) as [number, number];
    const previous = renderer.getRenderTarget();
    const targets = [0, 1].map((pass) => {
      const target = new THREE.WebGLRenderTarget(w, h, {
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
        // sRGB hedefe doğrusal değer yazılır; dönüşümü ekran kartı yapar.
        colorSpace: pass === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace,
        wrapS: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping,
        wrapT: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping,
      });
      material.uniforms.uPass!.value = pass;
      renderer.setRenderTarget(target);
      renderer.render(this.scene, this.camera);
      return target;
    }) as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
    renderer.setRenderTarget(previous);
    material.dispose();
    return {
      map: targets[0].texture,
      orm: targets[1].texture,
      dispose: () => {
        for (const t of targets) t.dispose();
      },
    };
  }

  field(layout: Layout, theme: BoardTheme): Baked {
    const size: [number, number] = [layout.fieldWidth, layout.half * 2];
    const mask = new THREE.CanvasTexture(drawFieldMask(layout, this.density, theme.emblem));
    mask.colorSpace = THREE.NoColorSpace;
    mask.generateMipmaps = false;
    mask.minFilter = THREE.LinearFilter;
    const baked = this.bake(FIELD, [size[0] * this.density, size[1] * this.density], size, {
      uField: spec(theme.field),
      uA: spec(theme.pointA),
      uB: spec(theme.pointB),
      uInlay: spec(theme.inlay),
      uMask: mask,
    });
    mask.dispose();
    return baked;
  }

  plain(surface: Surface, size: [number, number], seed = 0, scale = 1): Baked {
    const density = this.density * scale;
    return this.bake(PLAIN, [size[0] * density, size[1] * density], size, {
      uField: spec(surface),
      uSeed: seed,
    });
  }

  strip(base: Surface, inlay: Surface): Baked {
    return this.bake(STRIP, [1024, 128], [8, 1], { uField: spec(base), uInlay: spec(inlay), uSeed: 3 }, true);
  }

  checker({ color, vein, ring }: CheckerLook, seed: number): Baked {
    return this.bake(CHECKER, [256, 256], [1, 1], {
      uColor: linear(color),
      uVein: linear(vein),
      uRing: linear(ring ?? color),
      uRinged: ring ? 1 : 0,
      uSeed: seed,
    });
  }

  dispose(): void {
    this.quad.geometry.dispose();
  }
}

/** Haneler ve kakmalar. Kırmızı: A üçgenleri, yeşil: B üçgenleri, mavi: kakma. */
function drawFieldMask(layout: Layout, density: number, emblem?: EmblemId): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const scale = Math.min(density, 4096 / (layout.half * 2));
  const W = layout.fieldWidth;
  const H = layout.half * 2;
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  g.lineJoin = 'miter';
  g.miterLimit = 20;
  const thin = layout.compact ? 0.055 : 0.045;
  const tip = 4.95;

  for (const top of [true, false]) {
    for (let i = 0; i < 6; i++) {
      const x = (i + 0.5) * layout.point;
      const half = layout.point * 0.43;
      const edge = top ? 0.1 : H - 0.1;
      const peak = top ? tip : H - tip;
      const dir = top ? 1 : -1;
      const triangle = (inset: number) => {
        g.beginPath();
        g.moveTo(x - half + inset, edge + dir * inset * 0.5);
        g.lineTo(x + half - inset, edge + dir * inset * 0.5);
        g.lineTo(x, peak - dir * inset * 9);
        g.closePath();
      };
      triangle(0);
      g.fillStyle = '#00f';
      g.fill();
      triangle(thin);
      g.fillStyle = (i % 2 === 0) === top ? '#f00' : '#0f0';
      g.fill();
      // Üçgenin ucundaki küçük baklava
      const gem = layout.compact ? 0.11 : 0.1;
      const cy = peak + dir * (gem + 0.05);
      g.beginPath();
      g.moveTo(x, cy - gem * 1.35);
      g.lineTo(x + gem, cy);
      g.lineTo(x, cy + gem * 1.35);
      g.lineTo(x - gem, cy);
      g.closePath();
      g.fillStyle = '#00f';
      g.fill();
    }
  }

  g.save();
  g.translate(W / 2, H / 2);
  if (emblem) {
    paintEmblem(g, emblem, layout.compact, { a: '#f00', b: '#0f0', inlay: '#00f', field: '#000' });
    g.restore();
    return canvas;
  }
  // Orta madalyon: Selçuklu yıldızı
  const star = (r: number, points: number, inner: number, turn = 0) => {
    g.beginPath();
    for (let k = 0; k < points * 2; k++) {
      const a = turn + (k * Math.PI) / points;
      const radius = k % 2 === 0 ? r : r * inner;
      g.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    }
    g.closePath();
  };
  const R = layout.compact ? 0.86 : 0.76;
  const paint = (color: string) => {
    g.fillStyle = color;
    g.fill();
  };
  star(R, 8, 0.765);
  paint('#00f');
  star(R - 0.07, 8, 0.765);
  paint('#f00');
  star(R * 0.74, 8, 0.6, Math.PI / 8);
  paint('#0f0');
  star(R * 0.52, 8, 0.52);
  paint('#00f');
  star(R * 0.27, 8, 0.7, Math.PI / 8);
  paint('#f00');
  for (const side of [-1, 1]) {
    // Madalyonun iki yanına uzanan ince dal
    g.beginPath();
    g.moveTo(side * (R + 0.1), 0);
    g.lineTo(side * (R + 0.28), -0.1);
    g.lineTo(side * (W / 2 - 0.42), 0);
    g.lineTo(side * (R + 0.28), 0.1);
    g.closePath();
    paint('#00f');
  }
  g.restore();
  return canvas;
}
