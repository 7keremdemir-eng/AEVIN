import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CUBE_FACES, FACE_VALUES } from './core';
import { CHECKER, type Layout } from './layout';
import { pipLayout } from './pips';

/** Tornadan çıkmış gibi pahlı, iç içe halkalı pul. */
export function checkerGeometry(segments: number): THREE.BufferGeometry {
  const { radius: R, height: H } = CHECKER;
  const profile: [number, number][] = [
    [0, 0],
    [R - 0.05, 0],
    [R - 0.018, 0.012],
    [R - 0.004, 0.035],
    [R, 0.065],
    [R, H - 0.065],
    [R - 0.004, H - 0.035],
    [R - 0.018, H - 0.012],
    [R - 0.05, H],
    [R - 0.115, H],
    [R - 0.13, H - 0.012],
    [R - 0.142, H - 0.03],
    [R - 0.16, H - 0.032],
    [R - 0.175, H - 0.018],
    [R - 0.19, H - 0.012],
    [R - 0.25, H - 0.012],
    [R - 0.262, H - 0.022],
    [R - 0.276, H - 0.024],
    [R - 0.29, H - 0.014],
    [0.09, H - 0.02],
    [0, H - 0.022],
  ];
  const geometry = new THREE.LatheGeometry(
    profile.map(([x, y]) => new THREE.Vector2(x, y)),
    segments,
  );
  // Doku üstten düz izdüşümle kaplanır; yan yüz de kenar rengini alır.
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++)
    uv.setXY(
      i,
      0.5 + position.getX(i) / (R * 2.1),
      0.5 + position.getZ(i) / (R * 2.1) + position.getY(i) * 0.2,
    );
  return geometry;
}

/** Yatay düzlemdeki çokgeni pahlı bir kirişe dönüştürür; damar `along` ekseninde uzanır. */
export function beamGeometry(
  outline: [number, number][],
  y0: number,
  y1: number,
  bevel: number,
  along: 'x' | 'z',
  uvSize: number,
  uvOffset: [number, number],
): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: y1 - y0 - bevel * 2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y0 + bevel, 0);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const side = Math.abs(normal.getY(i)) < 0.5;
    const grain = along === 'x' ? x : z;
    const across = (along === 'x' ? z : x) + (side ? y : 0);
    uv.setXY(i, across / uvSize + uvOffset[0], grain / uvSize + uvOffset[1]);
  }
  return geometry;
}

export const rect = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

/** Kutunun altı yüzünü 3×2'lik tek bir dokuya yerleştirir. */
function toAtlas(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const perFace = uv.count / 6;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / perFace);
    uv.setXY(i, ((face % 3) + uv.getX(i)) / 3, (1 - Math.floor(face / 3) + uv.getY(i)) / 2);
  }
  geometry.clearGroups();
  return geometry;
}

export const dieGeometry = (size: number): THREE.BufferGeometry =>
  toAtlas(new RoundedBoxGeometry(size, size, size, 5, size * 0.17));

const CELL = 192;

function atlas(
  paint: (g: CanvasRenderingContext2D, face: number) => void,
  background: string,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 3;
  canvas.height = CELL * 2;
  const g = canvas.getContext('2d')!;
  g.fillStyle = background;
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (let face = 0; face < 6; face++) {
    g.save();
    g.translate((face % 3) * CELL + CELL / 2, Math.floor(face / 3) * CELL + CELL / 2);
    paint(g, face);
    g.restore();
  }
  return canvas;
}

export function dieTextures(body: string, pip: string): { map: THREE.Texture; bump: THREE.Texture } {
  const spread = CELL * 0.25;
  const radius = CELL * 0.098;
  const draw =
    (color: (g: CanvasRenderingContext2D, x: number, y: number) => string | CanvasGradient) =>
    (g: CanvasRenderingContext2D, face: number) => {
      const value = FACE_VALUES[face]!;
      const r = value === 1 ? radius * 1.35 : radius;
      for (const [px, py] of pipLayout(value)) {
        g.beginPath();
        g.arc(px * spread, py * spread, r, 0, Math.PI * 2);
        g.fillStyle = color(g, px * spread, py * spread);
        g.fill();
      }
    };
  const map = new THREE.CanvasTexture(
    atlas(
      draw(() => pip),
      body,
    ),
  );
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(
    atlas(
      draw((g, x, y) => {
        const gradient = g.createRadialGradient(x, y, radius * 0.1, x, y, radius * 1.3);
        gradient.addColorStop(0, '#000');
        gradient.addColorStop(0.7, '#444');
        gradient.addColorStop(1, '#fff');
        return gradient;
      }),
      '#fff',
    ),
  );
  bump.anisotropy = 8;
  return { map, bump };
}

export function cubeTexture(font: string): THREE.Texture {
  const texture = new THREE.CanvasTexture(
    atlas((g, face) => {
      const value = CUBE_FACES[face]!;
      g.fillStyle = '#7d1f16';
      g.font = `700 ${CELL * (value > 9 ? 0.56 : 0.68)}px ${font}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      // Üst yüz (+y) dokusu oyuncuya doğru düz görünsün.
      g.fillText(String(value), 0, CELL * 0.04);
    }, '#efe4cd'),
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** İnce belli çay bardağı ve tabağı: masanın olmazsa olmazı. */
export function teaGlass(): THREE.Group {
  const group = new THREE.Group();
  const lathe = (points: [number, number][]) =>
    new THREE.LatheGeometry(
      points.map(([x, y]) => new THREE.Vector2(x, y)),
      40,
    );
  // İnce belli: geniş dip, dar bel, dışa açılan ağız.
  const outline: [number, number][] = [
    [0.3, 0.12],
    [0.47, 0.17],
    [0.58, 0.32],
    [0.61, 0.52],
    [0.56, 0.76],
    [0.47, 0.98],
    [0.42, 1.18],
    [0.43, 1.38],
    [0.49, 1.6],
    [0.58, 1.82],
    [0.67, 2.02],
  ];
  const saucer = new THREE.Mesh(
    lathe([
      [0, 0.05],
      [0.55, 0.05],
      [0.72, 0.1],
      [1.12, 0.24],
      [1.16, 0.25],
      [1.12, 0.2],
      [0.7, 0.03],
      [0, 0],
    ]),
    new THREE.MeshStandardMaterial({ color: '#f3ede4', roughness: 0.22, side: THREE.DoubleSide }),
  );
  const band = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.02, 48),
    new THREE.MeshStandardMaterial({ color: '#b3281e', roughness: 0.35 }),
  );
  band.rotation.x = -Math.PI / 2;
  band.position.y = 0.206;
  const tea = new THREE.Mesh(
    lathe([[0, 0.13], ...outline.slice(0, -1).map(([x, y]) => [x - 0.03, y] as [number, number])]),
    new THREE.MeshPhysicalMaterial({
      color: '#8f2f08',
      emissive: '#6b1d04',
      emissiveIntensity: 0.35,
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
    }),
  );
  // Çayın yüzü: ortası demli, bardağın kenarında ışık alan kehribar halka.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const shade = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  shade.addColorStop(0, '#6e1c05');
  shade.addColorStop(0.72, '#9a3208');
  shade.addColorStop(0.93, '#d9751f');
  shade.addColorStop(1, '#f0a548');
  g.fillStyle = shade;
  g.fillRect(0, 0, 128, 128);
  const surface = new THREE.CanvasTexture(canvas);
  surface.colorSpace = THREE.SRGBColorSpace;
  const top = new THREE.Mesh(
    new THREE.CircleGeometry(0.552, 48),
    new THREE.MeshPhysicalMaterial({ map: surface, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02 }),
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = 1.821;
  const glass = new THREE.Mesh(
    lathe(outline),
    new THREE.MeshPhysicalMaterial({
      color: '#fff6ea',
      transparent: true,
      opacity: 0.22,
      roughness: 0.03,
      clearcoat: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.67, 0.014, 8, 56),
    new THREE.MeshStandardMaterial({ color: '#f1d59a', metalness: 0.9, roughness: 0.22 }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 2.02;
  const sugar = new THREE.MeshStandardMaterial({ color: '#fbfaf6', roughness: 0.85 });
  for (const [x, z, turn] of [
    [0.84, 0.3, 0.4],
    [0.7, 0.62, 1.1],
  ] as const) {
    const cube = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.2, 0.24, 2, 0.03), sugar);
    cube.position.set(x, 0.26, z);
    cube.rotation.y = turn;
    group.add(cube);
  }
  group.add(saucer, band, tea, top, glass, rim);
  group.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = node !== glass;
      node.receiveShadow = node === saucer ? false : node !== glass;
    }
  });
  return group;
}

/** Üçgen hane biçiminde vurgulama yüzeyi (tabanı z=0'da, ucu -z yönünde). */
export function pointHighlight(layout: Layout): THREE.BufferGeometry {
  const half = layout.point * 0.45;
  const shape = new THREE.Shape([
    new THREE.Vector2(-half, 0),
    new THREE.Vector2(half, 0),
    new THREE.Vector2(0, 5.0),
  ]);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}
