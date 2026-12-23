import { Box2, MathUtils, type PerspectiveCamera, Vector2, Vector3 } from 'three';
import { FRAME_TOP, type Layout } from './layout';
import type { BoardConfig } from './renderer';

/** Tahtanın masaya oturduğu yükseklik. */
export const BASE_Y = -0.42;

/** Kamerayı, tahta boşluklar arasında kalan alana tam sığacak şekilde ayarlar. */
export function frameCamera(
  camera: PerspectiveCamera,
  layout: Layout,
  size: { width: number; height: number },
  insets: BoardConfig['insets'],
): void {
  const tilt = MathUtils.degToRad(layout.compact ? 7 : 17);
  const direction = new Vector3(0, Math.cos(tilt), Math.sin(tilt));
  const W = layout.width / 2;
  const H = layout.height / 2;
  const corners = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((z) => [BASE_Y, FRAME_TOP].map((y) => new Vector3(x * W, y, z * H))),
  );
  const free = {
    width: Math.max(40, size.width - insets.left - insets.right),
    height: Math.max(40, size.height - insets.top - insets.bottom),
  };
  camera.fov = layout.compact ? 18 : 22;
  camera.aspect = size.width / size.height;
  const measure = (distance: number) => {
    camera.position.copy(direction).multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const box = new Box2();
    for (const corner of corners) {
      const p = corner.clone().project(camera);
      box.expandByPoint(new Vector2(p.x, p.y));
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
}
