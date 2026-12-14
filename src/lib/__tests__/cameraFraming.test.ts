import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fitViewToPoints, viewDirection } from '../cameraFraming';

function project(points: THREE.Vector3[], aspect: number, az: number, el: number, insets = { top: 0.1, bottom: 0.2, left: 0.05, right: 0.05 }) {
  const fit = fitViewToPoints(points, viewDirection(az, el), 27, aspect, insets)!;
  const camera = new THREE.PerspectiveCamera(27, aspect, 0.05, 100);
  camera.position.copy(fit.position);
  camera.lookAt(fit.target);
  camera.updateMatrixWorld(true);
  const ndc = new THREE.Box3().setFromPoints(points.map((p) => p.clone().project(camera)));
  return { fit, ndc, insets };
}

describe('fitViewToPoints', () => {
  const standing = [
    new THREE.Vector3(-0.3, 0, 0.1),
    new THREE.Vector3(0.3, 0, -0.1),
    new THREE.Vector3(0.1, 1.7, 0),
    new THREE.Vector3(-0.5, 1.1, 0.3),
  ];
  const lying = [
    new THREE.Vector3(0, 0, 0.9),
    new THREE.Vector3(0.2, 0.25, -0.9),
    new THREE.Vector3(-0.3, 0.1, 0),
  ];

  it.each([
    ['standing, landscape', standing, 1.8, 20, 10],
    ['standing, phone', standing, 0.5, -140, -20],
    ['lying, landscape', lying, 1.8, 90, 12],
    ['lying, phone', lying, 0.5, 70, 45],
  ] as const)('keeps every point inside the free area: %s', (_label, points, aspect, az, el) => {
    const { ndc, insets } = project([...points], aspect, az, el);
    expect(ndc.min.x).toBeGreaterThanOrEqual(-1 + 2 * insets.left - 1e-6);
    expect(ndc.max.x).toBeLessThanOrEqual(1 - 2 * insets.right + 1e-6);
    expect(ndc.min.y).toBeGreaterThanOrEqual(-1 + 2 * insets.bottom - 1e-6);
    expect(ndc.max.y).toBeLessThanOrEqual(1 - 2 * insets.top + 1e-6);
  });

  it('uses the available height instead of leaving the figure small', () => {
    const { ndc, insets } = project(standing, 1.8, 0, 0);
    const free = 2 - 2 * insets.top - 2 * insets.bottom;
    expect(ndc.max.y - ndc.min.y).toBeGreaterThan(free * 0.97);
  });
});
