import * as THREE from 'three';
import type { PropKind } from '../types/pose';

export interface GripInfo {
  /** Centre of the closed palm */
  center: THREE.Vector3;
  /** Across the palm, pointing out of the thumb side of the fist */
  thumbSide: THREE.Vector3;
}

export interface PropFitInput {
  /** World-space skin points by body region */
  pelvisPoints: THREE.Vector3[];
  forearmPoints: THREE.Vector3[];
  /** Horizontal facing direction of the pelvis */
  forward: THREE.Vector3;
  grips: { left: GripInfo | null; right: GripInfo | null };
}

const UP = new THREE.Vector3(0, 1, 0);

/** Boxes and rods that give a pose something to sit on, lean on or hold. */
export class PropRig {
  readonly group = new THREE.Group();
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly rod = new THREE.CylinderGeometry(1, 1, 1, 14);
  private readonly blade = new THREE.CylinderGeometry(0.35, 1, 1, 4);
  private readonly material = new THREE.MeshStandardMaterial({
    color: 0xa9adb6,
    roughness: 0.86,
    metalness: 0,
  });
  private readonly extraGeometries: THREE.BufferGeometry[] = [];

  constructor() {
    this.group.name = 'pose-props';
  }

  setDark(dark: boolean): void {
    this.material.color.setHex(dark ? 0x565c69 : 0xa9adb6);
  }

  private add(geometry: THREE.BufferGeometry): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private addRod(from: THREE.Vector3, to: THREE.Vector3, radius: number, geometry = this.rod): THREE.Mesh {
    const mesh = this.add(geometry);
    const dir = to.clone().sub(from);
    const length = dir.length();
    mesh.position.copy(from).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
    mesh.scale.set(radius, length, radius);
    return mesh;
  }

  private clear(): void {
    this.group.clear();
    for (const g of this.extraGeometries) g.dispose();
    this.extraGeometries.length = 0;
  }

  fit(kind: PropKind | undefined, input: PropFitInput): void {
    this.clear();
    if (!kind) return;
    const { forward, grips } = input;
    const side = new THREE.Vector3().crossVectors(UP, forward).normalize();
    const yaw = Math.atan2(forward.x, forward.z);

    switch (kind) {
      case 'seat': {
        if (input.pelvisPoints.length === 0) return;
        const lowest = Math.min(...input.pelvisPoints.map((p) => p.y));
        const center = new THREE.Vector3();
        let n = 0;
        for (const p of input.pelvisPoints) {
          if (p.y < lowest + 0.06) {
            center.add(p);
            n++;
          }
        }
        center.divideScalar(n || 1);
        const height = Math.max(0.05, lowest + 0.004);
        const seat = this.add(this.box);
        seat.scale.set(0.46, height, 0.42);
        seat.rotation.y = yaw;
        seat.position.set(center.x, height / 2, center.z).addScaledVector(forward, -0.02);
        return;
      }
      case 'rail': {
        if (input.forearmPoints.length === 0) return;
        const lowest = Math.min(...input.forearmPoints.map((p) => p.y));
        const center = new THREE.Vector3();
        for (const p of input.forearmPoints) center.add(p);
        center.divideScalar(input.forearmPoints.length);
        const height = Math.max(0.2, lowest);
        const rail = this.add(this.box);
        rail.scale.set(1.3, 0.05, 0.09);
        rail.rotation.y = yaw;
        rail.position.set(center.x, height - 0.025, center.z);
        for (const s of [-1, 1]) {
          const foot = new THREE.Vector3(center.x, 0, center.z).addScaledVector(side, s * 0.58);
          this.addRod(foot, foot.clone().setY(height - 0.05), 0.022);
        }
        return;
      }
      case 'bar': {
        if (!grips.left || !grips.right) return;
        const a = grips.left.center;
        const b = grips.right.center;
        const dir = a.clone().sub(b);
        dir.y = 0;
        dir.normalize();
        const mid = a.clone().add(b).multiplyScalar(0.5);
        this.addRod(
          mid.clone().addScaledVector(dir, -0.7),
          mid.clone().addScaledVector(dir, 0.7),
          0.018,
        );
        return;
      }
      case 'sword':
        this.addSword(grips.right);
        return;
      case 'swords':
        this.addSword(grips.right);
        this.addSword(grips.left);
        return;
      case 'spear': {
        const grip = grips.right;
        if (!grip) return;
        this.addRod(
          grip.center.clone().addScaledVector(grip.thumbSide, -0.95),
          grip.center.clone().addScaledVector(grip.thumbSide, 0.95),
          0.012,
        );
        return;
      }
      case 'club': {
        const grip = grips.right ?? grips.left;
        if (!grip) return;
        const end = grip.center.clone().addScaledVector(grip.thumbSide, 0.88);
        this.addRod(grip.center.clone().addScaledVector(grip.thumbSide, -0.14), end, 0.009);
        const head = this.add(this.box);
        head.scale.set(0.05, 0.05, 0.1);
        head.position.copy(end);
        return;
      }
      case 'bow': {
        const grip = grips.left;
        if (!grip) return;
        const toHand = grips.right
          ? grips.right.center.clone().sub(grip.center)
          : forward.clone().negate();
        const up = grip.thumbSide.clone();
        toHand.addScaledVector(up, -toHand.dot(up)).normalize();
        const half = 0.62;
        const points: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i++) {
          const t = (i / 24) * 2 - 1;
          points.push(
            grip.center
              .clone()
              .addScaledVector(up, t * half)
              .addScaledVector(toHand, t * t * 0.24),
          );
        }
        const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, 0.011, 8);
        this.extraGeometries.push(geometry);
        this.add(geometry);
        if (grips.right) {
          this.addRod(points[0], grips.right.center, 0.0025);
          this.addRod(points[points.length - 1], grips.right.center, 0.0025);
          this.addRod(grips.right.center, grip.center.clone().addScaledVector(toHand, -0.06), 0.005);
        }
        return;
      }
    }
  }

  private addSword(grip: GripInfo | null): void {
    if (!grip) return;
    const at = (d: number) => grip.center.clone().addScaledVector(grip.thumbSide, d);
    this.addRod(at(-0.11), at(0.07), 0.014);
    this.addRod(at(0.07), at(0.085), 0.045);
    this.addRod(at(0.085), at(0.85), 0.017, this.blade);
  }

  /** Corner points of everything shown, for camera framing. */
  getPoints(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const child of this.group.children) {
      const mesh = child as THREE.Mesh;
      mesh.updateMatrixWorld(true);
      const position = mesh.geometry.getAttribute('position');
      const step = Math.max(1, Math.floor(position.count / 40));
      for (let i = 0; i < position.count; i += step) {
        out.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
      }
    }
    return out;
  }

  dispose(): void {
    this.clear();
    this.box.dispose();
    this.rod.dispose();
    this.blade.dispose();
    this.material.dispose();
  }
}
