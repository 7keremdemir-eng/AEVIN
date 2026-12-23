import * as THREE from 'three';
import { OFF, type Side } from '../../shared/engine';
import { type Baked, Baker } from './bake';
import { BoardCore, CUBE_SIZE, UP } from './core';
import { BAR_TOP, CHECKER, diceField, FRAME_TOP, pointX, toBottom } from './layout';
import {
  beamGeometry,
  checkerGeometry,
  cubeTexture,
  dieGeometry,
  dieTextures,
  pointHighlight,
  rect,
  teaGlass,
} from './models';
import type { Anchors, BoardConfig, BoardEvents } from './renderer';

const BASE_Y = -0.42;
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const ONE = new THREE.Vector3(1, 1, 1);

/** Gerçekçi 3B masa. */
export class BoardScene extends BoardCore {
  readonly kind = '3d' as const;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 5, 90);
  private readonly lamp = new THREE.SpotLight('#ffe3bd', 3.7);
  private readonly raycaster = new THREE.Raycaster();
  private readonly environment: THREE.WebGLRenderTarget;

  /** Temaya ve ölçüye bağlı, değişince yeniden kurulan parçalar. */
  private readonly set = new THREE.Group();
  private baked: Baked[] = [];
  private disposables: { dispose(): void }[] = [];

  private readonly checkers: [THREE.InstancedMesh, THREE.InstancedMesh];
  private readonly contact = new ContactShadows(34);
  private readonly rings = glow(30, ringTexture(), '#ffd98a', THREE.AdditiveBlending);
  private readonly beacons = glow(8, beaconTexture(), '#8ff5e2', THREE.NormalBlending);
  private readonly dieMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>[];
  private readonly cubeMesh: THREE.Mesh;
  private readonly points = new Map<number, THREE.Mesh>();
  private tea: THREE.Object3D | null = null;
  private trays: [THREE.Mesh, THREE.Mesh] | null = null;

  constructor(host: HTMLElement, config: BoardConfig, events: BoardEvents) {
    super(host, config, events);
    const high = config.quality === 'high';
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer = renderer;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    this.environment = lounge(renderer);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.7;

    // Masanın üstünde asılı lamba: tek gölge kaynağı, kenarlara doğru söner.
    const { lamp } = this;
    lamp.position.set(-13, 27, -15);
    lamp.target.position.set(1.6, 0, 1);
    lamp.angle = 0.48;
    lamp.penumbra = 1;
    lamp.decay = 0;
    lamp.castShadow = true;
    lamp.shadow.mapSize.setScalar(high ? 2048 : 1024);
    lamp.shadow.camera.near = 16;
    lamp.shadow.camera.far = 50;
    lamp.shadow.radius = 3.2;
    lamp.shadow.bias = -0.0004;
    lamp.shadow.normalBias = 0.02;

    const shape = checkerGeometry(high ? 72 : 40);
    const checkers = () => {
      const material = new THREE.MeshPhysicalMaterial({
        specularIntensity: 0.8,
        clearcoat: 0.3,
        clearcoatRoughness: 0.14,
      });
      const mesh = new THREE.InstancedMesh(shape, material, 15);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    };
    this.checkers = [checkers(), checkers()];

    const face = dieTextures('#f5eddb', '#1b1614');
    const cube = dieGeometry(1);
    this.dieMeshes = this.dice.map(() => {
      const mesh = new THREE.Mesh(
        cube,
        new THREE.MeshPhysicalMaterial({
          map: face.map,
          bumpMap: face.bump,
          bumpScale: 2.2,
          roughness: 0.42,
          specularIntensity: 0.6,
          clearcoat: 0.18,
          clearcoatRoughness: 0.12,
        }),
      );
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
    this.cubeMesh = new THREE.Mesh(
      dieGeometry(CUBE_SIZE),
      new THREE.MeshStandardMaterial({ map: cubeTexture('Archivo Variable, sans-serif'), roughness: 0.6 }),
    );
    this.cubeMesh.castShadow = this.cubeMesh.receiveShadow = true;

    this.scene.add(lamp, lamp.target, this.set, ...this.checkers, ...this.dieMeshes, this.cubeMesh);
    this.scene.add(this.contact.mesh, this.rings, this.beacons);

    const canvas = renderer.domElement;
    canvas.className = 'board-canvas';
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      if (!this.disposed) this.events.onLost();
    });
    host.append(canvas);
    this.build();
    this.listen(canvas);
    this.resize();
  }

  /** Tahtayı seçili tema ve ölçüyle (yeniden) kurar. */
  protected build(): void {
    const { theme, layout, renderer, set } = this;
    for (const item of [...this.baked, ...this.disposables]) item.dispose();
    this.baked = [];
    this.disposables = [];
    set.clear();
    this.points.clear();

    const high = this.config.quality === 'high';
    const baker = new Baker(renderer, high ? 150 : 96);
    const keep = <T extends { dispose(): void }>(item: T): T => {
      this.disposables.push(item);
      return item;
    };
    const skin = (baked: Baked, extra: THREE.MeshPhysicalMaterialParameters = {}) => {
      this.baked.push(baked);
      return keep(
        new THREE.MeshPhysicalMaterial({
          map: baked.map,
          roughnessMap: baked.orm,
          metalnessMap: baked.orm,
          bumpMap: baked.orm,
          roughness: 1,
          metalness: 1,
          bumpScale: 1.2,
          ...extra,
        }),
      );
    };
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, cast = true) => {
      const mesh = new THREE.Mesh(keep(geometry), material);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      set.add(mesh);
      return mesh;
    };

    const W = layout.width / 2;
    const H = layout.height / 2;
    const f = layout.frame;
    const varnish = { clearcoat: high ? 0.5 : 0.3, clearcoatRoughness: 0.28 };

    // Masa örtüsü
    const cloth = baker.plain({ kind: 'felt', color: theme.table }, [16, 16], 5, 0.36);
    for (const t of [cloth.map, cloth.orm]) {
      t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
      t.repeat.set(9, 9);
    }
    const table = add(new THREE.PlaneGeometry(144, 144), skin(cloth, { bumpScale: 1 }), false);
    table.rotation.x = -Math.PI / 2;
    table.position.y = BASE_Y;

    // Çerçeve: köşeleri gönyeli dört kiriş
    const frameWood = skin(baker.plain(theme.frame, [6, 14], 1), varnish);
    const uv = 14;
    const beams: [[number, number][], 'x' | 'z', number][] = [
      [
        [
          [-W, -H],
          [W, -H],
          [W - f, -H + f],
          [-W + f, -H + f],
        ],
        'x',
        0.1,
      ],
      [
        [
          [-W + f, H - f],
          [W - f, H - f],
          [W, H],
          [-W, H],
        ],
        'x',
        0.45,
      ],
      [
        [
          [-W, -H],
          [-W + f, -H + f],
          [-W + f, H - f],
          [-W, H],
        ],
        'z',
        0.7,
      ],
      [
        [
          [W - f, -H + f],
          [W, -H],
          [W, H],
          [W - f, H - f],
        ],
        'z',
        0.25,
      ],
    ];
    const bevel = layout.compact ? 0.05 : 0.075;
    for (const [outline, along, offset] of beams) {
      const geometry = beamGeometry(outline, BASE_Y, FRAME_TOP, bevel, along, 1, [offset * 6, offset * 9]);
      scaleUv(geometry, 1 / 6, 1 / uv);
      add(geometry, frameWood);
    }

    // Kutunun ortadaki iki duvarı (bar) ve tepsi bölmesi
    const inner = layout.half;
    const plank = (x0: number, x1: number, top: number, offset: number) => {
      const geometry = beamGeometry(rect(x0, -inner, x1, inner), BASE_Y, top, bevel * 0.8, 'z', 1, [
        offset * 6,
        offset * 7,
      ]);
      scaleUv(geometry, 1 / 6, 1 / uv);
      return add(geometry, frameWood);
    };
    const barHalf = layout.bar / 2;
    plank(layout.barX - barHalf, layout.barX, BAR_TOP, 0.35);
    plank(layout.barX, layout.barX + barHalf, BAR_TOP, 0.62);
    const inward = layout.flipped ? 1 : -1;
    const wallX = layout.trayX + inward * (layout.tray / 2);
    plank(
      Math.min(wallX, wallX + inward * layout.divider),
      Math.max(wallX, wallX + inward * layout.divider),
      BAR_TOP,
      0.82,
    );

    // Pirinç menteşeler
    const brass = keep(new THREE.MeshStandardMaterial({ color: '#c9973f', metalness: 1, roughness: 0.32 }));
    if (!layout.compact)
      for (const z of [-1, 1]) {
        const plate = add(new THREE.BoxGeometry(0.7, 0.03, 0.62), brass);
        plate.position.set(layout.barX, BAR_TOP + 0.012, z * (inner - 1.62));
        const pin = add(new THREE.CylinderGeometry(0.055, 0.055, 0.64, 16), brass);
        pin.rotation.x = Math.PI / 2;
        pin.position.set(layout.barX, BAR_TOP + 0.035, z * (inner - 1.62));
        for (const [dx, dz] of [
          [-0.24, -0.2],
          [-0.24, 0.2],
          [0.24, -0.2],
          [0.24, 0.2],
        ] as const) {
          const screw = add(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), brass, false);
          screw.position.set(layout.barX + dx, BAR_TOP + 0.03, z * (inner - 1.62) + dz);
        }
      }

    // Oyun yüzeyi
    const fields = high && !layout.compact ? 2 : 1;
    const surfaces = Array.from({ length: fields }, () => skin(baker.field(layout, theme)));
    for (const field of [0, 1] as const) {
      const geometry = new THREE.PlaneGeometry(layout.fieldWidth, inner * 2);
      const mesh = add(geometry, surfaces[field % fields]!, false);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.x = layout.fieldX[field]!;
    }

    // Toplama tepsisi
    const tray = add(
      new THREE.PlaneGeometry(layout.tray, inner * 2),
      skin(baker.plain(theme.tray, [layout.tray, inner * 2], 2, 0.7)),
      false,
    );
    tray.rotation.x = -Math.PI / 2;
    tray.position.set(layout.trayX, 0, 0);
    const stop = beamGeometry(
      rect(layout.trayX - layout.tray / 2, -0.17, layout.trayX + layout.tray / 2, 0.17),
      0,
      BAR_TOP * 0.8,
      0.05,
      'x',
      1,
      [2, 3],
    );
    scaleUv(stop, 1 / 6, 1 / uv);
    add(stop, frameWood);

    // Çerçevedeki sedef kakma şeridi
    if (!layout.compact) {
      const strip = skin(baker.strip(theme.frame, theme.inlay), { bumpScale: 0.6, ...varnish });
      const band = 0.3;
      const inset = (f - band) / 2;
      const y = FRAME_TOP + 0.004;
      const sides: [[number, number][], 'x' | 'z', number][] = [
        [ring(W - inset, H - inset, band, 'top'), 'x', -H + inset],
        [ring(W - inset, H - inset, band, 'bottom'), 'x', H - inset - band],
        [ring(W - inset, H - inset, band, 'left'), 'z', -W + inset],
        [ring(W - inset, H - inset, band, 'right'), 'z', W - inset - band],
      ];
      for (const [outline, along, start] of sides) {
        const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
        const geometry = new THREE.ShapeGeometry(shape);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(0, y, 0);
        const p = geometry.attributes.position as THREE.BufferAttribute;
        const t = geometry.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const across = (along === 'x' ? p.getZ(i) : p.getX(i)) - start;
          const run = along === 'x' ? p.getX(i) : p.getZ(i);
          t.setXY(i, run / band / 2 / 8 + 0.5, across / band);
        }
        const mesh = add(geometry, strip, false);
        mesh.receiveShadow = true;
      }
    }
    baker.dispose();

    // Pullar
    for (const side of [0, 1] as const) {
      const look = theme.checkers[side];
      const lab = new Baker(renderer, 1);
      const baked = lab.checker(look.color, look.vein, side * 7 + 2);
      lab.dispose();
      this.baked.push(baked);
      const material = this.checkers[side].material as THREE.MeshPhysicalMaterial;
      material.map = baked.map;
      material.roughness = look.roughness;
      material.needsUpdate = true;
    }

    // İşaretler
    const pointShape = keep(pointHighlight(layout));
    const pointGlow = keep(
      new THREE.MeshBasicMaterial({
        color: '#2fc4ad',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    for (let q = 1; q <= 24; q++) {
      const mesh = new THREE.Mesh(pointShape, pointGlow);
      const bottom = q <= 12;
      mesh.position.set(pointX(layout, q), 0.006, (bottom ? 1 : -1) * (inner - 0.1));
      if (!bottom) mesh.rotation.y = Math.PI;
      mesh.visible = false;
      this.points.set(q, mesh);
      set.add(mesh);
    }
    const trayShape = keep(new THREE.PlaneGeometry(layout.tray - 0.1, inner - 0.35));
    const trayGlow = (away: 1 | -1): THREE.Mesh => {
      const mesh = new THREE.Mesh(trayShape, pointGlow);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(layout.trayX, 0.006, (away * inner) / 2 + away * 0.08);
      mesh.visible = false;
      set.add(mesh);
      return mesh;
    };
    this.trays = [trayGlow(1), trayGlow(-1)];

    // Masanın demirbaşı
    this.tea = null;
    if (!layout.compact) {
      this.tea = teaGlass();
      this.tea.position.set((layout.flipped ? -1 : 1) * (W + 2.1), BASE_Y, -H + 2.4);
      this.tea.scale.setScalar(1.12);
      set.add(this.tea);
    }
    for (const mesh of this.dieMeshes) mesh.scale.setScalar(layout.die);
  }

  /** Kamerayı, tahta boşluklar arasında kalan alana tam sığacak şekilde ayarlar. */
  protected fit(): Anchors {
    const { camera, layout, size } = this;
    const { insets, compact } = this.config;
    const tilt = THREE.MathUtils.degToRad(compact ? 7 : 17);
    camera.fov = compact ? 18 : 22;
    camera.aspect = size.width / size.height;
    const direction = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
    const W = layout.width / 2;
    const H = layout.height / 2;
    const corners = [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((z) => [BASE_Y, FRAME_TOP].map((y) => new THREE.Vector3(x * W, y, z * H))),
    );
    const free = {
      width: Math.max(40, size.width - insets.left - insets.right),
      height: Math.max(40, size.height - insets.top - insets.bottom),
    };
    const measure = (distance: number) => {
      camera.position.copy(direction).multiplyScalar(distance);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      const box = new THREE.Box2();
      for (const corner of corners) {
        const p = corner.clone().project(camera);
        box.expandByPoint(new THREE.Vector2(p.x, p.y));
      }
      return box;
    };
    let near = 12;
    let far = 400;
    camera.near = 1;
    camera.far = 1000;
    for (let i = 0; i < 26; i++) {
      const middle = (near + far) / 2;
      const box = measure(middle);
      const fits =
        ((box.max.x - box.min.x) / 2) * size.width <= free.width &&
        ((box.max.y - box.min.y) / 2) * size.height <= free.height;
      if (fits) far = middle;
      else near = middle;
    }
    camera.near = Math.max(1, far - 30);
    camera.far = far + 90;
    const box = measure(far);
    // İzdüşümü kaydırarak tahtayı boş alanın ortasına getir.
    const centerX = ((insets.left + free.width / 2) / size.width) * 2 - 1;
    const centerY = 1 - ((insets.top + free.height / 2) / size.height) * 2;
    const m = camera.projectionMatrix.elements;
    m[8]! -= centerX - (box.min.x + box.max.x) / 2;
    m[9]! -= centerY - (box.min.y + box.max.y) / 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.placeTea();
    return this.anchors();
  }

  /** Bardak yarım kesilecekse hiç konmaz. */
  private placeTea(): void {
    if (!this.tea) return;
    const { x, y, z } = this.tea.position;
    const edge = (side: number) => new THREE.Vector3(x + side * 1.7, y, z).project(this.camera).x;
    const visible = edge(-1) > -1 && edge(1) < 1;
    if (visible === this.tea.visible) return;
    this.tea.visible = visible;
    this.renderer.shadowMap.needsUpdate = true;
  }

  private screen(x: number, y: number, z: number): { x: number; y: number } {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.size.width, y: ((1 - p.y) / 2) * this.size.height };
  }

  private anchors(): Anchors {
    const { layout, config } = this;
    const W = layout.width / 2;
    const H = layout.height / 2;
    const place = (side: Side) => this.screen(layout.fieldX[diceField(config, side)], 0.2, 0);
    const a = this.screen(-W, 0, H);
    const b = this.screen(W, 0, H);
    const c = this.screen(0, FRAME_TOP, -H);
    const center = this.screen(0, 0, 0);
    const right = this.screen(1, 0, 0);
    return {
      dice: { 0: place(0), 1: place(1) },
      bar: this.screen(layout.barX, BAR_TOP, 0),
      board: { left: a.x, top: c.y, right: b.x, bottom: a.y },
      unit: right.x - center.x,
    };
  }

  protected override resized(): void {
    const limit = this.config.quality === 'high' ? 2 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, limit));
    this.renderer.setSize(this.size.width, this.size.height);
  }

  protected pick(clientX: number, clientY: number, height: number): THREE.Vector3 | null {
    const box = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    return this.raycaster.ray.intersectPlane(new THREE.Plane(UP, -height), new THREE.Vector3());
  }

  protected hintsChanged(): void {
    const matrix = new THREE.Matrix4();
    const place = (mesh: THREE.InstancedMesh, spots: THREE.Vector3[], lift: number) => {
      mesh.count = Math.min(spots.length, mesh.instanceMatrix.count);
      mesh.visible = mesh.count > 0;
      for (let i = 0; i < mesh.count; i++) {
        spots[i]!.y += lift;
        mesh.setMatrixAt(i, matrix.compose(spots[i]!, FLAT, ONE));
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    place(this.rings, this.markedSources(), CHECKER.height + 0.012);

    const targets = this.markedTargets();
    const side = this.hintSide;
    for (const mesh of this.points.values()) mesh.visible = false;
    for (const mesh of this.trays ?? []) mesh.visible = false;
    for (const { point } of targets) {
      const mesh =
        point === OFF
          ? this.trays?.[side === this.config.bottom ? 0 : 1]
          : this.points.get(toBottom(this.config, side, point));
      if (mesh) mesh.visible = true;
    }
    place(
      this.beacons,
      targets.filter((t) => t.point !== OFF).map((t) => t.position),
      0.014,
    );
  }

  protected paint(moved: boolean): void {
    const { contact, cube, layout } = this;
    const matrix = new THREE.Matrix4();
    const index: [number, number] = [0, 0];
    contact.begin();
    for (const { side, position, rotation, ground, standing } of this.pieces) {
      this.checkers[side].setMatrixAt(index[side]++, matrix.compose(position, rotation, ONE));
      const gap = position.y - ground;
      if (standing) contact.add(position.x, 0.01, position.z + 0.12, 0.62, 0.3, 0.5);
      else if (gap < 1.4) {
        const r = 0.66 + gap * 0.3;
        contact.add(position.x, ground + 0.008, position.z, r, r, 0.62 * Math.max(0, 1 - gap / 1.4) ** 1.5);
      }
    }
    this.dieMeshes.forEach((mesh, i) => {
      const die = this.dice[i as 0 | 1];
      mesh.visible = die.visible;
      if (!die.visible) return;
      mesh.position.copy(die.position);
      mesh.quaternion.copy(die.rotation);
      mesh.material.color.setScalar(1 - 0.62 * die.used);
      const lift = die.position.y - layout.die / 2;
      const r = layout.die * (0.72 + lift * 0.3);
      if (lift < 1) contact.add(die.position.x, 0.009, die.position.z, r, r, 0.6 * (1 - lift) ** 2);
    });
    this.cubeMesh.visible = cube.visible;
    if (cube.visible) {
      this.cubeMesh.position.copy(cube.position);
      this.cubeMesh.quaternion.copy(cube.rotation);
      const base = Math.abs(cube.position.x - layout.barX) < 0.8 ? BAR_TOP : 0;
      contact.add(cube.position.x, base + 0.009, cube.position.z, 0.68, 0.68, 0.55);
    }
    contact.end();
    for (const mesh of this.checkers) mesh.instanceMatrix.needsUpdate = true;
    if (moved) this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }

  /** O anki kareyi resim olarak verir (tanıtım görselleri için). */
  snapshot(type = 'image/png', quality?: number): string {
    this.paint(true);
    return this.renderer.domElement.toDataURL(type, quality);
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    for (const item of [...this.baked, ...this.disposables]) item.dispose();
    this.environment.dispose();
    this.contact.dispose();
    for (const mesh of [...this.checkers, ...this.dieMeshes, this.cubeMesh, this.rings, this.beacons]) {
      mesh.geometry.dispose();
      const { map, bumpMap } = mesh.material as THREE.MeshStandardMaterial;
      map?.dispose();
      bumpMap?.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.lamp.shadow.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

// ------------------------------------------------------------------ yardımcılar

function scaleUv(geometry: THREE.BufferGeometry, u: number, v: number): void {
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, fold(uv.getX(i) * u), fold(uv.getY(i) * v));
}

/** Doku sınırını aşan koordinatı aynalayarak içeri katlar (ek yeri görünmez). */
function fold(x: number): number {
  const m = ((x % 2) + 2) % 2;
  return m > 1 ? 2 - m : m;
}

/** Dikdörtgen halkanın bir kenarı (gönyeli). */
function ring(
  w: number,
  h: number,
  band: number,
  side: 'top' | 'bottom' | 'left' | 'right',
): [number, number][] {
  const iw = w - band;
  const ih = h - band;
  if (side === 'top')
    return [
      [-w, -h],
      [w, -h],
      [iw, -ih],
      [-iw, -ih],
    ];
  if (side === 'bottom')
    return [
      [-iw, ih],
      [iw, ih],
      [w, h],
      [-w, h],
    ];
  if (side === 'left')
    return [
      [-w, -h],
      [-iw, -ih],
      [-iw, ih],
      [-w, h],
    ];
  return [
    [iw, -ih],
    [w, -h],
    [w, h],
    [iw, ih],
  ];
}

/** Kıraathane ışığı: tepede sarı lambalar, yanda soğuk pencere. Yansımalar bundan gelir. */
function lounge(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const materials: THREE.Material[] = [];
  const panel = (
    color: string,
    power: number,
    position: [number, number, number],
    size: [number, number, number],
    side: THREE.Side = THREE.FrontSide,
  ) => {
    const material = new THREE.MeshBasicMaterial({ side });
    material.color.set(color).multiplyScalar(power);
    materials.push(material);
    const mesh = new THREE.Mesh(box, material);
    mesh.position.set(...position);
    mesh.scale.set(...size);
    scene.add(mesh);
  };
  panel('#6b5440', 0.55, [0, 4, 0], [30, 18, 30], THREE.BackSide);
  panel('#3a2a1e', 0.5, [0, -4.6, 0], [30, 0.2, 30]);
  panel('#ffd9a0', 7, [-9, 11.5, -10], [6, 0.2, 3]);
  panel('#ffcf90', 5, [10, 11.5, -8], [3, 0.2, 4]);
  panel('#cfe0ff', 4.5, [14, 5, -4], [0.2, 6, 9]);
  panel('#ffb978', 2, [-14, 4, 5], [0.2, 4, 10]);
  panel('#ffe6c4', 1.6, [0, 6, -14.5], [16, 3, 0.2]);
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.03);
  generator.dispose();
  box.dispose();
  for (const material of materials) material.dispose();
  return target;
}

function canvasTexture(
  size: number,
  paint: (g: CanvasRenderingContext2D, size: number) => void,
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function glow(
  count: number,
  map: THREE.Texture,
  color: string,
  blending: THREE.Blending,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1.5, 1.5),
    new THREE.MeshBasicMaterial({
      map,
      color,
      transparent: true,
      depthWrite: false,
      blending,
      toneMapped: false,
    }),
    count,
  );
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 3;
  return mesh;
}

const ringTexture = () =>
  canvasTexture(256, (g, s) => {
    const c = s / 2;
    const r = (CHECKER.radius / 1.5) * s;
    const gradient = g.createRadialGradient(c, c, r * 0.8, c, c, r * 1.4);
    gradient.addColorStop(0, 'rgba(255,255,255,0)');
    gradient.addColorStop(0.3, 'rgba(255,255,255,.95)');
    gradient.addColorStop(0.42, 'rgba(255,255,255,.4)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, s, s);
  });

const beaconTexture = () =>
  canvasTexture(256, (g, s) => {
    const c = s / 2;
    const r = (CHECKER.radius / 1.5) * s;
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.lineWidth = s * 0.018;
    g.beginPath();
    g.arc(c, c, r * 0.9, 0, Math.PI * 2);
    g.stroke();
    const gradient = g.createRadialGradient(c, c, 0, c, c, r * 0.9);
    gradient.addColorStop(0, 'rgba(255,255,255,.34)');
    gradient.addColorStop(1, 'rgba(255,255,255,.12)');
    g.fillStyle = gradient;
    g.fill();
  });

/** Nesnelerin dibindeki yumuşak temas gölgesi: gölge haritasının vermediği ortam kapanması. */
class ContactShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly strength: THREE.InstancedBufferAttribute;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private count = 0;

  constructor(private readonly capacity: number) {
    const geometry = new THREE.PlaneGeometry(2, 2);
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute('strength', this.strength);
    this.mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        vertexShader: /* glsl */ `
          attribute float strength;
          varying vec2 vAt;
          varying float vStrength;
          void main() {
            vAt = position.xy;
            vStrength = strength;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vAt;
          varying float vStrength;
          void main() {
            float d = length(vAt);
            float k = 1.0 - smoothstep(0.55, 1.0, d);
            gl_FragColor = vec4(0.03, 0.015, 0.008, k * vStrength);
          }
        `,
      }),
      capacity,
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  begin(): void {
    this.count = 0;
  }

  add(x: number, y: number, z: number, rx: number, rz: number, strength: number): void {
    if (this.count >= this.capacity || strength <= 0.01) return;
    this.strength.setX(this.count, strength);
    this.mesh.setMatrixAt(
      this.count++,
      this.matrix.compose(this.position.set(x, y, z), FLAT, this.scale.set(rx, rz, 1)),
    );
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.strength.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
