/**
 * Подрежда PerspectiveCamera така, че цялата сцена (дадени ъглови точки) да се събере в кадъра
 * при зададения аспект: търси най-близкото разстояние по посока `dir` и центрира проекцията.
 * Чисто смятане върху камерата — `board/projection.ts` остава агностичен към вида ѝ.
 */
import { type PerspectiveCamera, Vector3 } from "three";

/**
 * @param dir посока от целта към камерата (нормализира се)
 * @param margin дял от NDC (0..1), който се оставя празен от всеки ръб
 */
export function fitCamera(
  cam: PerspectiveCamera,
  target: Vector3,
  dir: Vector3,
  pts: Vector3[],
  margin: number,
): void {
  const d = dir.clone().normalize();
  const tgt = target.clone();
  const limit = 1 - margin;
  const v = new Vector3();

  const place = (dist: number) => {
    cam.position.copy(tgt).addScaledVector(d, dist);
    cam.lookAt(tgt);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  };
  const bounds = () => {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of pts) {
      v.copy(p).project(cam);
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
    }
    return { minX, maxX, minY, maxY };
  };

  let dist = 30;
  for (let iter = 0; iter < 5; iter++) {
    // най-малкото разстояние, при което всичко е в рамките на ±limit
    let lo = 3;
    let hi = 400;
    for (let k = 0; k < 26; k++) {
      const mid = (lo + hi) / 2;
      place(mid);
      const b = bounds();
      const half = Math.max(b.maxX - b.minX, (b.maxY - b.minY) / 1) / 2;
      const fits = (b.maxX - b.minX) / 2 <= limit && (b.maxY - b.minY) / 2 <= limit && half > 0;
      if (fits) hi = mid;
      else lo = mid;
    }
    dist = hi;
    place(dist);
    // центрирай: премести целта по надясно/нагоре на камерата
    const b = bounds();
    const cx = (b.maxX + b.minX) / 2;
    const cy = (b.maxY + b.minY) / 2;
    const halfH = Math.tan((cam.fov * Math.PI) / 360) * dist;
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    tgt.addScaledVector(right, cx * halfH * cam.aspect).addScaledVector(up, cy * halfH);
  }
  place(dist);
}
