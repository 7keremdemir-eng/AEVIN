import { Color, type Quaternion, Vector3 } from 'three';
import { OFF } from '../../shared/engine';
import { AXES, BoardCore, CUBE_SIZE, FACE_VALUES } from './core';
import { paintEmblem } from './emblems';
import { CHECKER, diceField, pointX, toBottom } from './layout';
import { pipLayout } from './pips';
import type { Anchors, BoardConfig, BoardEvents } from './renderer';

/** Açarken ışığın rengine, koyultarak gölgeye gider. */
const shade = (hex: string, amount: number, light = '#ffdcb4'): string => {
  const c = new Color(hex);
  return `#${(amount > 0 ? c.lerp(new Color(light), amount) : c.multiplyScalar(1 + amount)).getHexString()}`;
};

/** Tepsiden uzak alandaki haneler: 7–18. */
const toFarField = (q: number): boolean => q >= 7 && q <= 18;

/**
 * Sade 2B görünüm: WebGL olmayan ya da pili kıymetli cihazlar için. Aynı
 * çekirdeği kullandığından hamle, zar ve sürükleme davranışı 3B ile birebirdir.
 */
export class FlatBoard extends BoardCore {
  readonly kind = '2d' as const;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly backdrop = document.createElement('canvas');
  private ratio = 1;
  private scale = 1;
  private origin = { x: 0, y: 0 };

  constructor(host: HTMLElement, config: BoardConfig, events: BoardEvents) {
    super(host, config, events);
    this.g = this.canvas.getContext('2d')!;
    this.canvas.className = 'board-canvas';
    host.append(this.canvas);
    this.listen(this.canvas);
    this.resize();
  }

  protected build(): void {}
  protected hintsChanged(): void {}

  protected fit(): Anchors {
    const { size, layout, config } = this;
    const { insets } = config;
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    for (const canvas of [this.canvas, this.backdrop]) {
      canvas.width = Math.round(size.width * this.ratio);
      canvas.height = Math.round(size.height * this.ratio);
    }
    this.canvas.style.width = `${size.width}px`;
    this.canvas.style.height = `${size.height}px`;
    const width = Math.max(40, size.width - insets.left - insets.right);
    const height = Math.max(40, size.height - insets.top - insets.bottom);
    this.scale = Math.min(width / layout.width, height / layout.height);
    this.origin = { x: insets.left + width / 2, y: insets.top + height / 2 };
    this.drawBackdrop();
    const at = (x: number, z: number) => ({
      x: this.origin.x + x * this.scale,
      y: this.origin.y + z * this.scale,
    });
    const a = at(-layout.width / 2, -layout.height / 2);
    const b = at(layout.width / 2, layout.height / 2);
    return {
      dice: { 0: at(layout.fieldX[diceField(config, 0)], 0), 1: at(layout.fieldX[diceField(config, 1)], 0) },
      bar: at(layout.barX, 0),
      board: { left: a.x, top: a.y, right: b.x, bottom: b.y },
      unit: this.scale,
    };
  }

  protected pick(clientX: number, clientY: number): { x: number; z: number } {
    const box = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - box.left - this.origin.x) / this.scale,
      z: (clientY - box.top - this.origin.y) / this.scale,
    };
  }

  /** Ampulün sarısı siyahı kahveye, laciverti griye çevirir; takım renkleri beyaz ışık alır. */
  private get light(): string | undefined {
    return this.theme.team ? '#ffffff' : undefined;
  }

  private enter(g: CanvasRenderingContext2D): void {
    const k = this.ratio * this.scale;
    g.setTransform(k, 0, 0, k, this.origin.x * this.ratio, this.origin.y * this.ratio);
  }

  private drawBackdrop(): void {
    const { layout, theme } = this;
    const { flat } = theme;
    const { light } = this;
    const g = this.backdrop.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const { width, height } = this.backdrop;
    const table = g.createRadialGradient(
      width / 2,
      height / 2,
      0,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.7,
    );
    table.addColorStop(0, shade(theme.table, -0.25));
    table.addColorStop(1, shade(theme.table, -0.8));
    g.fillStyle = table;
    g.fillRect(0, 0, width, height);
    this.enter(g);

    const W = layout.width;
    const H = layout.height;
    const half = layout.half;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.55)';
    g.shadowBlur = this.scale * this.ratio * 0.7;
    g.shadowOffsetY = this.scale * this.ratio * 0.25;
    const wood = g.createLinearGradient(-W / 2, -H / 2, W / 2, H / 2);
    wood.addColorStop(0, shade(flat.frame, 0.16, light));
    wood.addColorStop(1, shade(flat.frame, -0.3));
    g.fillStyle = wood;
    g.beginPath();
    g.roundRect(-W / 2, -H / 2, W, H, 0.22);
    g.fill();
    g.restore();
    if (!layout.compact) {
      g.strokeStyle = flat.line;
      g.globalAlpha = 0.7;
      g.lineWidth = 0.05;
      const inset = layout.frame / 2;
      g.strokeRect(-W / 2 + inset, -H / 2 + inset, W - inset * 2, H - inset * 2);
      g.globalAlpha = 1;
    }

    const well = (x: number, width: number, color: string) => {
      g.fillStyle = color;
      g.fillRect(x - width / 2, -half, width, half * 2);
      const shadow = g.createLinearGradient(0, -half, 0, -half + 0.7);
      shadow.addColorStop(0, 'rgba(0,0,0,.45)');
      shadow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = shadow;
      g.fillRect(x - width / 2, -half, width, 0.7);
    };
    for (const x of layout.fieldX) well(x, layout.fieldWidth, flat.field);
    well(layout.trayX, layout.tray, flat.tray ?? shade(flat.field, -0.62));
    g.fillStyle = shade(flat.frame, 0.05, light);
    g.fillRect(layout.trayX - layout.tray / 2, -0.15, layout.tray, 0.3);
    flat.bar?.forEach((color, i) => {
      g.fillStyle = color;
      g.fillRect(layout.barX - (i === 0 ? layout.bar / 2 : 0), -half, layout.bar / 2, half * 2);
    });
    g.fillStyle = 'rgba(0,0,0,.4)';
    g.fillRect(layout.barX - 0.02, -half, 0.04, half * 2);

    for (let q = 1; q <= 24; q++) {
      const x = pointX(layout, q);
      const away = q <= 12 ? 1 : -1;
      const w = layout.point * 0.43;
      g.beginPath();
      g.moveTo(x - w, away * (half - 0.08));
      g.lineTo(x + w, away * (half - 0.08));
      g.lineTo(x, away * (half - 4.95));
      g.closePath();
      const field = layout.fieldX[toFarField(q) ? 0 : 1];
      const column = Math.floor((x - field + layout.fieldWidth / 2) / layout.point);
      g.fillStyle = (column % 2 === 0) === q > 12 ? flat.a : flat.b;
      g.fill();
      g.strokeStyle = flat.line;
      g.lineWidth = 0.04;
      g.stroke();
    }
    g.strokeStyle = flat.line;
    for (const x of layout.fieldX) {
      g.save();
      g.translate(x, 0);
      if (theme.emblem) {
        const { a, b, line: inlay, field } = flat;
        paintEmblem(g, theme.emblem, layout.compact, { a, b, inlay, field });
      } else {
        g.globalAlpha = 0.6;
        g.strokeRect(-0.5, -0.5, 1, 1);
        g.rotate(Math.PI / 4);
        g.strokeRect(-0.5, -0.5, 1, 1);
      }
      g.restore();
    }
  }

  protected paint(): void {
    const { g, layout, config, light } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.backdrop, 0, 0);
    this.enter(g);

    const targets = this.markedTargets();
    g.fillStyle = 'rgba(47,196,173,.42)';
    for (const { point } of targets) {
      const away = this.hintSide === config.bottom ? 1 : -1;
      if (point === OFF) {
        g.fillRect(
          layout.trayX - layout.tray / 2,
          away > 0 ? 0.2 : -layout.half,
          layout.tray,
          layout.half - 0.2,
        );
        continue;
      }
      const q = toBottom(config, this.hintSide, point);
      const x = pointX(layout, q);
      const s = q <= 12 ? 1 : -1;
      g.beginPath();
      g.moveTo(x - layout.point * 0.45, s * layout.half);
      g.lineTo(x + layout.point * 0.45, s * layout.half);
      g.lineTo(x, s * (layout.half - 5));
      g.fill();
    }

    const order = [...this.pieces].sort((a, b) => a.position.y - b.position.y);
    for (const piece of order) {
      const look = this.theme.checkers[piece.side];
      const { x, y, z } = piece.position;
      const lift = Math.max(0, y - piece.ground);
      if (piece.standing) {
        g.fillStyle = look.color;
        g.beginPath();
        g.roundRect(x - CHECKER.radius, z, CHECKER.radius * 2, CHECKER.height, 0.05);
        g.fill();
        g.strokeStyle = shade(look.color, look.color < '#8' ? 0.25 : -0.35, light);
        g.lineWidth = 0.025;
        g.stroke();
        continue;
      }
      const r = CHECKER.radius * (1 + lift * 0.09);
      g.fillStyle = `rgba(0,0,0,${0.38 / (1 + lift)})`;
      g.beginPath();
      g.arc(x + 0.05 + lift * 0.2, z + 0.08 + lift * 0.3, r, 0, Math.PI * 2);
      g.fill();
      const body = g.createRadialGradient(x - r * 0.35, z - r * 0.45, r * 0.1, x, z, r);
      body.addColorStop(0, shade(look.color, 0.22, light));
      body.addColorStop(0.75, look.color);
      body.addColorStop(1, shade(look.color, -0.3));
      g.fillStyle = body;
      g.beginPath();
      g.arc(x, z, r, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 0.03;
      for (const [k, tone] of [
        [0.72, -0.28],
        [0.45, -0.2],
      ] as const) {
        g.strokeStyle = shade(look.color, look.color < '#8' ? -tone * 0.8 : tone, light);
        g.beginPath();
        g.arc(x, z, r * k, 0, Math.PI * 2);
        g.stroke();
      }
      if (look.ring) {
        g.strokeStyle = look.ring;
        g.lineWidth = 0.055;
        g.beginPath();
        g.arc(x, z, r * 0.685, 0, Math.PI * 2);
        g.stroke();
      }
    }

    g.lineWidth = 0.08;
    g.strokeStyle = '#ffd98a';
    for (const { x, z } of this.markedSources()) {
      g.beginPath();
      g.arc(x, z, CHECKER.radius + 0.01, 0, Math.PI * 2);
      g.stroke();
    }
    g.lineWidth = 0.05;
    g.strokeStyle = '#8ff5e2';
    for (const { point, position } of targets) {
      if (point === OFF) continue;
      g.beginPath();
      g.arc(position.x, position.z, CHECKER.radius * 0.9, 0, Math.PI * 2);
      g.stroke();
    }

    for (const die of this.dice)
      if (die.visible) this.drawBox(die.position, die.rotation, layout.die, 1 - 0.55 * die.used);
    if (this.cube.visible) this.drawCube();
  }

  /** Dönen küpü gerçek yönelimiyle, tepeden izdüşümle çizer. */
  private drawBox(center: Vector3, rotation: Quaternion, size: number, light: number): void {
    const { g } = this;
    const h = size / 2;
    const lift = center.y - h;
    g.fillStyle = `rgba(0,0,0,${0.4 / (1 + lift)})`;
    g.beginPath();
    g.arc(center.x + 0.08 + lift * 0.2, center.z + 0.12 + lift * 0.3, h * 1.1, 0, Math.PI * 2);
    g.fill();
    const grow = 1 + lift * 0.06;
    AXES.map((axis, face) => ({ face, normal: axis.clone().applyQuaternion(rotation) }))
      .filter(({ normal }) => normal.y > 0.02)
      .sort((a, b) => a.normal.y - b.normal.y)
      .forEach(({ face, normal }) => {
        const u = AXES[(face + 2) % 6]!.clone()
          .applyQuaternion(rotation)
          .multiplyScalar(h * grow);
        const v = AXES[(face + 4) % 6]!.clone()
          .applyQuaternion(rotation)
          .multiplyScalar(h * grow);
        const c = new Vector3(center.x, 0, center.z).addScaledVector(normal, h * grow);
        g.save();
        g.transform(u.x, u.z, v.x, v.z, c.x, c.z);
        const tone = Math.round((178 + 70 * normal.y) * light);
        g.fillStyle = `rgb(${tone},${tone - 7},${tone - 24})`;
        g.beginPath();
        g.roundRect(-1, -1, 2, 2, 0.24);
        g.fill();
        g.fillStyle = '#1c1715';
        const value = FACE_VALUES[face]!;
        for (const [px, py] of pipLayout(value)) {
          g.beginPath();
          g.arc(px * 0.52, py * 0.52, value === 1 ? 0.25 : 0.19, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      });
  }

  private drawCube(): void {
    const { g } = this;
    const { x, z } = this.cube.position;
    const h = CUBE_SIZE / 2;
    const value = this.cubeState?.value ?? 1;
    g.save();
    g.translate(x, z);
    g.fillStyle = 'rgba(0,0,0,.4)';
    g.beginPath();
    g.roundRect(-h + 0.06, -h + 0.1, h * 2, h * 2, 0.14);
    g.fill();
    g.fillStyle = '#efe4cd';
    g.beginPath();
    g.roundRect(-h, -h, h * 2, h * 2, 0.14);
    g.fill();
    g.fillStyle = '#7d1f16';
    g.font = `700 0.5px 'Archivo Variable', sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(value === 1 ? 64 : value), 0, 0.03);
    g.restore();
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.canvas.remove();
  }
}
