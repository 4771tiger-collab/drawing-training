import * as THREE from 'three';

/** Screen area covered by UI, in fractions of the viewport size. */
export interface ViewInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ViewFit {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

/** Unit vector from the subject towards the camera. 0/0 = straight from the front. */
export function viewDirection(azimuthDeg: number, elevationDeg: number): THREE.Vector3 {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
}

/**
 * Finds the closest camera position on the given viewing side from which every point is visible
 * inside the part of the screen that is not covered by UI.
 */
export function fitViewToPoints(
  points: THREE.Vector3[],
  toCamera: THREE.Vector3,
  fovDeg: number,
  aspect: number,
  insets: ViewInsets,
  minDistance = 1.2,
): ViewFit | null {
  if (points.length === 0) return null;
  const forward = toCamera.clone().normalize().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);

  const tanV = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const tanH = tanV * aspect;
  const x0 = (-1 + 2 * insets.left) * tanH;
  const x1 = (1 - 2 * insets.right) * tanH;
  const y0 = (-1 + 2 * insets.bottom) * tanV;
  const y1 = (1 - 2 * insets.top) * tanV;

  // With the camera at (cx, cy, cz) in this basis a point is visible when
  //   x0 * (z - cz) <= x - cx <= x1 * (z - cz)   (and likewise for y)
  let loX = -Infinity;
  let hiX = Infinity;
  let loY = -Infinity;
  let hiY = Infinity;
  let nearest = Infinity;
  let depth = 0;
  for (const p of points) {
    const x = p.dot(right);
    const y = p.dot(up);
    const z = p.dot(forward);
    loX = Math.max(loX, x - x1 * z);
    hiX = Math.min(hiX, x - x0 * z);
    loY = Math.max(loY, y - y1 * z);
    hiY = Math.min(hiY, y - y0 * z);
    nearest = Math.min(nearest, z);
    depth += z / points.length;
  }
  const cz = Math.min(
    (hiX - loX) / (x1 - x0),
    (hiY - loY) / (y1 - y0),
    nearest - 0.3,
    depth - minDistance,
  );
  const cx = (loX + x1 * cz + hiX + x0 * cz) / 2;
  const cy = (loY + y1 * cz + hiY + y0 * cz) / 2;

  const position = new THREE.Vector3()
    .addScaledVector(right, cx)
    .addScaledVector(up, cy)
    .addScaledVector(forward, cz);
  return { position, target: position.clone().addScaledVector(forward, depth - cz) };
}
