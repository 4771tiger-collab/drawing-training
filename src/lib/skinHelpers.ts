import * as THREE from 'three';
import type { InternalSlot } from './rigCalibration';

/**
 * Helper joints that repair linear-blend-skinning artefacts of plain 53-bone game rigs.
 *
 * - "half" joints sit on a joint and rotate half-way between parent and child. Blend weights that
 *   used to mix parent and child directly (which pinches shoulders, elbows, hips and knees) are routed
 *   through them, so every blend spans at most half of the joint angle.
 * - "twist" joints follow a limb segment without its roll / with half of its roll. Weights are spread
 *   along the segment so that forearm pronation and upper-arm roll build up gradually, like skin does,
 *   instead of wringing the elbow or the deltoid.
 */

type Slots = Partial<Record<InternalSlot, THREE.Object3D>>;

interface JointSpec {
  child: InternalSlot;
  /** Bone that marks the far end of the segment; enables twist distribution along it. */
  end?: InternalSlot;
  /** Bones whose weight is blended against the child around the joint. */
  parents: InternalSlot[];
  /** Narrows the blend zone underneath the joint, so a raised arm leaves an armpit instead of a web. */
  tightBelow?: boolean;
}

// Distal joints come first: an elbow must see the full upper-arm weight before that weight is spread
// along the upper arm by its own entry.
const JOINTS: JointSpec[] = [
  { child: 'leftHand', parents: ['leftLowerArm'] },
  { child: 'leftLowerArm', end: 'leftHand', parents: ['leftUpperArm'] },
  {
    child: 'leftUpperArm',
    end: 'leftLowerArm',
    parents: ['leftShoulder', 'spine03', 'spine02', 'neck'],
    tightBelow: true,
  },
  { child: 'rightHand', parents: ['rightLowerArm'] },
  { child: 'rightLowerArm', end: 'rightHand', parents: ['rightUpperArm'] },
  {
    child: 'rightUpperArm',
    end: 'rightLowerArm',
    parents: ['rightShoulder', 'spine03', 'spine02', 'neck'],
    tightBelow: true,
  },
  { child: 'leftFoot', parents: ['leftLowerLeg'] },
  { child: 'leftLowerLeg', end: 'leftFoot', parents: ['leftUpperLeg'] },
  { child: 'leftUpperLeg', end: 'leftLowerLeg', parents: ['hips', 'spine01'] },
  { child: 'rightFoot', parents: ['rightLowerLeg'] },
  { child: 'rightLowerLeg', end: 'rightFoot', parents: ['rightUpperLeg'] },
  { child: 'rightUpperLeg', end: 'rightLowerLeg', parents: ['hips', 'spine01'] },
  { child: 'head', parents: ['neck'] },
  { child: 'neck', parents: ['spine03'] },
];

interface HelperJoint {
  source: THREE.Object3D;
  sourceBindQ: THREE.Quaternion;
  /** Long axis of the segment in the source bone's own frame. */
  axis: THREE.Vector3 | null;
  half: THREE.Bone;
  twist0: THREE.Bone | null;
  twistHalf: THREE.Bone | null;
}

export interface SkinHelpers {
  /** Re-poses the helper joints. Call after the real bones got their local rotations. */
  update: () => void;
  /** Copies inverse bind matrices from the source bones. Call after morphs moved the skeleton. */
  syncInverses: () => void;
}

const tmpDelta = new THREE.Quaternion();
const tmpTwist = new THREE.Quaternion();
const tmpSwing = new THREE.Quaternion();
const identityQ = new THREE.Quaternion();

/** Splits q into swing * twist, where twist rotates around `axis` (unit, local space). */
export function decomposeSwingTwist(
  q: THREE.Quaternion,
  axis: THREE.Vector3,
  swing: THREE.Quaternion,
  twist: THREE.Quaternion,
): void {
  const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  twist.set(axis.x * d, axis.y * d, axis.z * d, q.w);
  if (twist.lengthSq() < 1e-8) {
    twist.identity();
  } else {
    twist.normalize();
    if (twist.w < 0) twist.set(-twist.x, -twist.y, -twist.z, -twist.w);
  }
  swing.copy(q).multiply(tmpDelta.copy(twist).invert());
}

/**
 * Moves the overlap of parent and child weights onto the half joint. With m = 2 * min(parent, child)
 * one of the two always drops to zero, so the number of influences per vertex does not grow.
 */
export function splitJointWeights(
  parentSum: number,
  child: number,
): { parentScale: number; child: number; half: number } {
  const overlap = Math.min(parentSum, child);
  if (overlap <= 0) return { parentScale: 1, child, half: 0 };
  return {
    parentScale: (parentSum - overlap) / parentSum,
    child: child - overlap,
    half: overlap * 2,
  };
}

export function installSkinHelpers(meshes: THREE.SkinnedMesh[], slots: Slots): SkinHelpers {
  const joints = new Map<InternalSlot, HelperJoint>();

  const makeHelper = (source: THREE.Object3D, suffix: string): THREE.Bone => {
    const bone = new THREE.Bone();
    bone.name = `helper_${source.name}_${suffix}`;
    bone.position.copy(source.position);
    bone.quaternion.copy(source.quaternion);
    bone.scale.copy(source.scale);
    source.parent?.add(bone);
    return bone;
  };

  for (const spec of JOINTS) {
    const source = slots[spec.child];
    if (!source?.parent) continue;
    const end = spec.end ? slots[spec.end] : undefined;
    const axis = end
      ? source.worldToLocal(end.getWorldPosition(new THREE.Vector3())).normalize()
      : null;
    joints.set(spec.child, {
      source,
      sourceBindQ: source.quaternion.clone(),
      axis,
      half: makeHelper(source, 'half'),
      twist0: axis ? makeHelper(source, 'twist0') : null,
      twistHalf: axis ? makeHelper(source, 'twist50') : null,
    });
  }

  const inverseLinks: Array<{ skeleton: THREE.Skeleton; from: number; to: number }> = [];

  for (const mesh of meshes) {
    const old = mesh.skeleton;
    const indexOf = new Map<THREE.Object3D, number>();
    old.bones.forEach((b, i) => indexOf.set(b, i));

    const bones = [...old.bones];
    const inverses = old.boneInverses.map((m) => m.clone());
    const pending: Array<{ from: number; to: number }> = [];
    const addHelper = (helper: THREE.Bone, sourceIdx: number): number => {
      const to = bones.length;
      bones.push(helper);
      inverses.push(old.boneInverses[sourceIdx].clone());
      pending.push({ from: sourceIdx, to });
      return to;
    };

    interface MeshJoint {
      child: number;
      parents: number[];
      tightBelow: boolean;
      half: number;
      twist: { zero: number; half: number; origin: THREE.Vector3; dir: THREE.Vector3; lenSq: number } | null;
    }
    const meshJoints: MeshJoint[] = [];
    for (const spec of JOINTS) {
      const joint = joints.get(spec.child);
      if (!joint) continue;
      const child = indexOf.get(joint.source);
      if (child === undefined) continue;
      const parents = spec.parents
        .map((slot) => slots[slot])
        .map((bone) => (bone ? indexOf.get(bone) : undefined))
        .filter((i): i is number => i !== undefined);

      let twist: MeshJoint['twist'] = null;
      const endIdx = spec.end && slots[spec.end] ? indexOf.get(slots[spec.end]!) : undefined;
      if (joint.twist0 && joint.twistHalf && endIdx !== undefined) {
        // Joint positions in the mesh's bind space, i.e. the space of the raw vertex positions
        const bindInv = new THREE.Matrix4().copy(mesh.bindMatrix).invert();
        const jointPos = (idx: number) =>
          new THREE.Vector3()
            .setFromMatrixPosition(old.boneInverses[idx].clone().invert())
            .applyMatrix4(bindInv);
        const origin = jointPos(child);
        const dir = jointPos(endIdx).sub(origin);
        twist = {
          zero: addHelper(joint.twist0, child),
          half: addHelper(joint.twistHalf, child),
          origin,
          dir,
          lenSq: Math.max(dir.lengthSq(), 1e-8),
        };
      }
      meshJoints.push({ child, parents, tightBelow: spec.tightBelow === true, half: addHelper(joint.half, child), twist });
    }

    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const skinIndex = geometry.getAttribute('skinIndex');
    const skinWeight = geometry.getAttribute('skinWeight');
    const count = position.count;
    const outIndex = new Uint16Array(count * 4);
    const outWeight = new Float32Array(count * 4);
    const w = new Float32Array(bones.length);
    const touched: number[] = [];
    const p = new THREE.Vector3();

    const add = (idx: number, value: number) => {
      if (w[idx] === 0 && value !== 0) touched.push(idx);
      w[idx] += value;
    };

    for (let v = 0; v < count; v++) {
      touched.length = 0;
      for (let k = 0; k < 4; k++) {
        const value = skinWeight.getComponent(v, k);
        if (value > 0) add(skinIndex.getComponent(v, k), value);
      }
      if (touched.length > 0) p.fromBufferAttribute(position, v);

      for (const mj of meshJoints) {
        let total = w[mj.child];
        if (total <= 0) continue;

        // 1. Blend against the parent around the joint, through the untwisted part of the segment
        let parentSum = 0;
        for (const pi of mj.parents) parentSum += w[pi];
        if (mj.tightBelow && mj.twist && parentSum > 0) {
          const below = THREE.MathUtils.smoothstep(mj.twist.origin.y - p.y, 0.02, 0.09);
          const sum = parentSum + total;
          const ratio = total / sum;
          const tight = THREE.MathUtils.lerp(ratio, THREE.MathUtils.smoothstep(ratio, 0.3, 0.9), below);
          const scale = (sum * (1 - tight)) / parentSum;
          for (const pi of mj.parents) w[pi] *= scale;
          parentSum *= scale;
          total = sum * tight;
          w[mj.child] = total;
        }
        const split = splitJointWeights(parentSum, total);
        if (split.half > 0) {
          for (const pi of mj.parents) w[pi] *= split.parentScale;
          add(mj.half, split.half);
        }

        // 2. Spread what is left along the segment: no roll at the root, full roll at the far end
        if (mj.twist && split.child > 0) {
          const t = THREE.MathUtils.clamp(
            p.clone().sub(mj.twist.origin).dot(mj.twist.dir) / mj.twist.lenSq,
            0,
            1,
          );
          const full = Math.max(0, t * 2 - 1);
          const zero = Math.max(0, 1 - t * 2);
          w[mj.child] = split.child * full;
          add(mj.twist.zero, split.child * zero);
          add(mj.twist.half, split.child * (1 - full - zero));
        } else {
          w[mj.child] = split.child;
        }
      }

      const unique = [...new Set(touched)].filter((i) => w[i] > 1e-5).sort((a, b) => w[b] - w[a]);
      const top = unique.slice(0, 4);
      const sum = top.reduce((acc, i) => acc + w[i], 0) || 1;
      top.forEach((boneIdx, k) => {
        outIndex[v * 4 + k] = boneIdx;
        outWeight[v * 4 + k] = w[boneIdx] / sum;
      });
      for (const i of touched) w[i] = 0;
    }

    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(outIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(outWeight, 4));

    const skeleton = new THREE.Skeleton(bones as THREE.Bone[], inverses);
    mesh.bind(skeleton, mesh.bindMatrix.clone());
    for (const link of pending) inverseLinks.push({ skeleton, ...link });
  }

  const update = () => {
    for (const joint of joints.values()) {
      const { source, sourceBindQ, axis, half, twist0, twistHalf } = joint;
      const local = new THREE.Quaternion().copy(sourceBindQ).invert().multiply(source.quaternion);
      if (local.w < 0) local.set(-local.x, -local.y, -local.z, -local.w);

      if (axis && twist0 && twistHalf) {
        decomposeSwingTwist(local, axis, tmpSwing, tmpTwist);
        twist0.quaternion.copy(sourceBindQ).multiply(tmpSwing);
        twistHalf.quaternion
          .copy(twist0.quaternion)
          .multiply(tmpDelta.copy(identityQ).slerp(tmpTwist, 0.5));
        half.quaternion.copy(sourceBindQ).multiply(tmpDelta.copy(identityQ).slerp(tmpSwing, 0.5));
        twist0.position.copy(source.position);
        twistHalf.position.copy(source.position);
      } else {
        half.quaternion.copy(sourceBindQ).multiply(tmpDelta.copy(identityQ).slerp(local, 0.5));
      }
      half.position.copy(source.position);
    }
  };

  const syncInverses = () => {
    for (const { skeleton, from, to } of inverseLinks) {
      skeleton.boneInverses[to].copy(skeleton.boneInverses[from]);
    }
  };

  update();
  return { update, syncInverses };
}
