import * as THREE from 'three';
import { quatFromYAndXHint } from './poseRetargeter';

export type InternalSlot =
  | 'hips'
  | 'spine01'
  | 'spine02'
  | 'spine03'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'leftHand'
  | 'rightShoulder'
  | 'rightUpperArm'
  | 'rightLowerArm'
  | 'rightHand'
  | 'leftUpperLeg'
  | 'leftLowerLeg'
  | 'leftFoot'
  | 'leftToe'
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot'
  | 'rightToe';

export interface FingerJointRig {
  bone: THREE.Object3D;
  side: 'left' | 'right';
  finger: 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
  segment: 0 | 1 | 2;
  bindLocalQ: THREE.Quaternion;
  curlLocalAxis: THREE.Vector3;
}

export const BONE_NAME_ALIASES: Record<InternalSlot, string[]> = {
  hips: ['pelvis', 'hips', 'mixamorighips', 'hip', 'root_pelvis'],
  spine01: ['spine_01', 'spine01', 'spine', 'mixamorigspine', 'spine1'],
  spine02: ['spine_02', 'spine02', 'spine1', 'mixamorigspine1'],
  spine03: ['spine_03', 'spine03', 'chest', 'upperchest', 'spine2', 'mixamorigspine2'],
  neck: ['neck_01', 'neck', 'neck1', 'mixamorigneck'],
  head: ['head', 'mixamorighead'],
  leftShoulder: ['clavicle_l', 'leftshoulder', 'shoulder_l', 'mixamorigleftshoulder'],
  leftUpperArm: ['upperarm_l', 'leftupperarm', 'leftarm', 'mixamorigleftarm'],
  leftLowerArm: ['lowerarm_l', 'leftlowerarm', 'leftforearm', 'mixamorigleftforearm'],
  leftHand: ['hand_l', 'lefthand', 'mixamoriglefthand'],
  rightShoulder: ['clavicle_r', 'rightshoulder', 'shoulder_r', 'mixamorigrightshoulder'],
  rightUpperArm: ['upperarm_r', 'rightupperarm', 'rightarm', 'mixamorigrightarm'],
  rightLowerArm: ['lowerarm_r', 'rightlowerarm', 'rightforearm', 'mixamorigrightforearm'],
  rightHand: ['hand_r', 'righthand', 'mixamorigrighthand'],
  leftUpperLeg: ['thigh_l', 'leftupperleg', 'leftupleg', 'mixamorigleftupleg'],
  leftLowerLeg: ['calf_l', 'leftlowerleg', 'leftleg', 'mixamorigleftleg'],
  leftFoot: ['foot_l', 'leftfoot', 'mixamorigleftfoot'],
  leftToe: ['ball_l', 'lefttoebase', 'toe_l', 'lefttoes', 'mixamoriglefttoebase'],
  rightUpperLeg: ['thigh_r', 'rightupperleg', 'rightupleg', 'mixamorigrightupleg'],
  rightLowerLeg: ['calf_r', 'rightlowerleg', 'rightleg', 'mixamorigrightleg'],
  rightFoot: ['foot_r', 'rightfoot', 'mixamorigrightfoot'],
  rightToe: ['ball_r', 'righttoebase', 'toe_r', 'righttoes', 'mixamorigrighttoebase'],
};

export function normalizeBoneKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]/g, '');
}

function findBoneForSlot(
  nodeMap: Map<string, THREE.Object3D>,
  slot: InternalSlot,
): THREE.Object3D | null {
  const aliases = BONE_NAME_ALIASES[slot];
  for (const alias of aliases) {
    const found = nodeMap.get(normalizeBoneKey(alias));
    if (found) return found;
  }
  for (const [key, obj] of nodeMap.entries()) {
    for (const alias of aliases) {
      if (key.endsWith(normalizeBoneKey(alias))) {
        return obj;
      }
    }
  }
  return null;
}

export function resolveFingerJoints(
  handBone: THREE.Object3D | null,
  sideSuffix: '_l' | '_r',
  sideSign: 1 | -1,
): FingerJointRig[] {
  if (!handBone) return [];

  const allDescendants = new Map<string, THREE.Object3D>();
  handBone.traverse((obj) => {
    if (obj !== handBone) {
      allDescendants.set(normalizeBoneKey(obj.name), obj);
    }
  });

  const findChildBone = (patterns: string[]): THREE.Object3D | null => {
    for (const pat of patterns) {
      const exact = allDescendants.get(normalizeBoneKey(pat));
      if (exact) return exact;
    }
    for (const [key, obj] of allDescendants.entries()) {
      if (patterns.some((p) => key.includes(normalizeBoneKey(p)))) return obj;
    }
    return null;
  };

  const middle01 = findChildBone([`middle_01${sideSuffix}`, 'middle1']);
  const index01 = findChildBone([`index_01${sideSuffix}`, 'index1']);
  const pinky01 = findChildBone([`pinky_01${sideSuffix}`, 'pinky1']);

  const handPos = new THREE.Vector3();
  handBone.getWorldPosition(handPos);

  let palmInward = new THREE.Vector3(-sideSign, 0, 0);
  if (middle01 && index01 && pinky01) {
    const midPos = new THREE.Vector3();
    const idxPos = new THREE.Vector3();
    const pnkPos = new THREE.Vector3();
    middle01.getWorldPosition(midPos);
    index01.getWorldPosition(idxPos);
    pinky01.getWorldPosition(pnkPos);

    const handDir = midPos.clone().sub(handPos).normalize();
    const indexToPinky = pnkPos.clone().sub(idxPos).normalize();
    const rawNormal =
      sideSign === 1
        ? new THREE.Vector3().crossVectors(indexToPinky, handDir)
        : new THREE.Vector3().crossVectors(handDir, indexToPinky);
    if (rawNormal.lengthSq() > 0.05) {
      palmInward = rawNormal.normalize();
    }
  }

  const fingers: Array<FingerJointRig['finger']> = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  const joints: FingerJointRig[] = [];

  for (const finger of fingers) {
    for (const seg of [0, 1, 2] as const) {
      const segNum = `0${seg + 1}`;
      const altNum = `${seg + 1}`;
      const bone = findChildBone([
        `${finger}_${segNum}${sideSuffix}`,
        `${finger}${altNum}${sideSuffix}`,
        `${finger}${altNum}`,
      ]);
      if (!bone) continue;

      const boneWorldPos = new THREE.Vector3();
      const boneWorldQ = new THREE.Quaternion();
      bone.getWorldPosition(boneWorldPos);
      bone.getWorldQuaternion(boneWorldQ);

      let fingerDir: THREE.Vector3 | null = null;
      const firstChildBone = bone.children.find((c) => c.type === 'Bone' || c.children.length >= 0);
      if (firstChildBone) {
        const childPos = new THREE.Vector3();
        firstChildBone.getWorldPosition(childPos);
        const diff = childPos.sub(boneWorldPos);
        if (diff.lengthSq() > 1e-5) {
          fingerDir = diff.normalize();
        }
      }
      if (!fingerDir && bone.parent) {
        const parentPos = new THREE.Vector3();
        bone.parent.getWorldPosition(parentPos);
        const diff = boneWorldPos.clone().sub(parentPos);
        if (diff.lengthSq() > 1e-5) fingerDir = diff.normalize();
      }
      if (!fingerDir) {
        fingerDir = new THREE.Vector3(0, -1, 0);
      }

      const targetInward =
        finger === 'thumb' && index01
          ? palmInward
              .clone()
              .multiplyScalar(0.75)
              .addScaledVector(
                new THREE.Vector3()
                  .copy(index01.getWorldPosition(new THREE.Vector3()))
                  .sub(boneWorldPos)
                  .normalize(),
                0.45,
              )
              .normalize()
          : palmInward;

      let curlWorldAxis = new THREE.Vector3().crossVectors(fingerDir, targetInward);
      if (curlWorldAxis.lengthSq() < 1e-4) {
        curlWorldAxis = new THREE.Vector3(0, 0, 1);
      } else {
        curlWorldAxis.normalize();
      }

      const curlLocalAxis = curlWorldAxis
        .clone()
        .applyQuaternion(boneWorldQ.clone().invert())
        .normalize();

      joints.push({
        bone,
        side: sideSign === 1 ? 'left' : 'right',
        finger,
        segment: seg,
        bindLocalQ: bone.quaternion.clone(),
        curlLocalAxis,
      });
    }
  }

  return joints;
}

export interface RigCalibration {
  slotBones: Partial<Record<InternalSlot, THREE.Object3D>>;
  bindWorldQuat: Map<InternalSlot, THREE.Quaternion>;
  /** Orientation of each bone's bind pose expressed in the app's shared pose space. */
  bindPoseSpaceWorldQ: Map<InternalSlot, THREE.Quaternion>;
  /** poseSpaceWorld * boneOffset = actual bone world orientation */
  boneOffset: Map<InternalSlot, THREE.Quaternion>;
}

/**
 * Finds the body bones of a rig that is in its bind pose and measures the offsets between the
 * rig's own bone axes and the app's pose space (arms hanging down, legs straight, identity = neutral).
 *
 * Torso, clavicles and feet keep their bind orientation as neutral. In particular the clavicles must
 * not be re-aimed at a common slope: a T-pose rig such as Mesh2Motion places the shoulder joint
 * slightly above the clavicle root, and treating that as "shrugged" raised the shoulders of every
 * retargeted pose by about 16 degrees.
 */
export function calibrateRig(modelRoot: THREE.Object3D): RigCalibration {
  const nodeMap = new Map<string, THREE.Object3D>();
  modelRoot.traverse((obj) => {
    if (obj.name) {
      const k = normalizeBoneKey(obj.name);
      if (!nodeMap.has(k)) nodeMap.set(k, obj);
    }
  });

  const slotBones: Partial<Record<InternalSlot, THREE.Object3D>> = {};
  (Object.keys(BONE_NAME_ALIASES) as InternalSlot[]).forEach((slot) => {
    const found = findBoneForSlot(nodeMap, slot);
    if (found) slotBones[slot] = found;
  });

  modelRoot.updateMatrixWorld(true);
  const bindWorldPos = new Map<InternalSlot, THREE.Vector3>();
  const bindWorldQuat = new Map<InternalSlot, THREE.Quaternion>();

  for (const [slot, bone] of Object.entries(slotBones) as Array<[InternalSlot, THREE.Object3D]>) {
    bindWorldPos.set(slot, bone.getWorldPosition(new THREE.Vector3()));
    bindWorldQuat.set(slot, bone.getWorldQuaternion(new THREE.Quaternion()));
  }

  const getBindDir = (from: InternalSlot, to: InternalSlot): THREE.Vector3 | null => {
    const a = bindWorldPos.get(from);
    const b = bindWorldPos.get(to);
    if (!a || !b) return null;
    const diff = b.clone().sub(a);
    return diff.lengthSq() > 1e-5 ? diff.normalize() : null;
  };

  const bindPoseSpaceWorldQ = new Map<InternalSlot, THREE.Quaternion>();
  for (const s of [
    'hips',
    'spine01',
    'spine02',
    'spine03',
    'neck',
    'head',
    'leftShoulder',
    'rightShoulder',
    'leftFoot',
    'leftToe',
    'rightFoot',
    'rightToe',
  ] as InternalSlot[]) {
    bindPoseSpaceWorldQ.set(s, new THREE.Quaternion());
  }

  const findHandChild = (handBone: THREE.Object3D | undefined, suffix: '_l' | '_r', key: string) => {
    if (!handBone) return undefined;
    let found: THREE.Object3D | undefined;
    const targetA = normalizeBoneKey(`${key}_01${suffix}`);
    const targetB = normalizeBoneKey(`${key}1${suffix}`);
    handBone.traverse((obj) => {
      if (found || obj === handBone) return;
      const k = normalizeBoneKey(obj.name);
      if (k === targetA || k === targetB || k.includes(targetA)) {
        found = obj;
      }
    });
    return found;
  };

  const calibrateArmSide = (
    upperSlot: 'leftUpperArm' | 'rightUpperArm',
    lowerSlot: 'leftLowerArm' | 'rightLowerArm',
    handSlot: 'leftHand' | 'rightHand',
    sideSign: 1 | -1,
  ) => {
    const uDir = getBindDir(upperSlot, lowerSlot) ?? new THREE.Vector3(sideSign, -0.5, 0).normalize();
    const lDir = getBindDir(lowerSlot, handSlot);
    const sfx: '_l' | '_r' = sideSign === 1 ? '_l' : '_r';
    const handObj = slotBones[handSlot];
    const handPos = bindWorldPos.get(handSlot);
    const idxPos = findHandChild(handObj, sfx, 'index')?.getWorldPosition(new THREE.Vector3());
    const midPos = findHandChild(handObj, sfx, 'middle')?.getWorldPosition(new THREE.Vector3());
    const pnkPos = findHandChild(handObj, sfx, 'pinky')?.getWorldPosition(new THREE.Vector3());

    let handX: THREE.Vector3 | null = null;
    let handDir = lDir ?? uDir;
    if (handPos && idxPos && midPos && pnkPos) {
      const hDiff = midPos.clone().sub(handPos);
      const wDiff = pnkPos.clone().sub(idxPos);
      if (hDiff.lengthSq() > 1e-5 && wDiff.lengthSq() > 1e-5) {
        handDir = hDiff.normalize();
        const idxToPnk = wDiff.normalize();
        const palmIn =
          sideSign === 1
            ? new THREE.Vector3().crossVectors(idxToPnk, handDir)
            : new THREE.Vector3().crossVectors(handDir, idxToPnk);
        if (palmIn.lengthSq() > 0.05) {
          handX = palmIn.normalize().multiplyScalar(-sideSign);
        }
      }
    }

    let hingeX: THREE.Vector3;
    if (lDir) {
      const cross = new THREE.Vector3().crossVectors(uDir, lDir);
      if (cross.length() > 0.12) {
        hingeX = cross.normalize().negate();
      } else if (handX) {
        hingeX = handX.clone();
      } else {
        const qSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
        hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(qSwing);
      }
    } else if (handX) {
      hingeX = handX.clone();
    } else {
      const qSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
      hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(qSwing);
    }

    const uSpaceQ = quatFromYAndXHint(uDir.clone().negate(), hingeX);
    const lowerHint = handX ?? hingeX;
    const lSpaceQ = lDir ? quatFromYAndXHint(lDir.clone().negate(), lowerHint) : uSpaceQ.clone();
    const hSpaceQ = quatFromYAndXHint(handDir.clone().negate(), lowerHint);

    bindPoseSpaceWorldQ.set(upperSlot, uSpaceQ);
    bindPoseSpaceWorldQ.set(lowerSlot, lSpaceQ);
    bindPoseSpaceWorldQ.set(handSlot, hSpaceQ);
  };

  calibrateArmSide('leftUpperArm', 'leftLowerArm', 'leftHand', 1);
  calibrateArmSide('rightUpperArm', 'rightLowerArm', 'rightHand', -1);

  const calibrateLegSide = (
    upperSlot: 'leftUpperLeg' | 'rightUpperLeg',
    lowerSlot: 'leftLowerLeg' | 'rightLowerLeg',
    footSlot: 'leftFoot' | 'rightFoot',
  ) => {
    const uDir = getBindDir(upperSlot, lowerSlot) ?? new THREE.Vector3(0, -1, 0);
    const lDir = getBindDir(lowerSlot, footSlot) ?? uDir;
    const uSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
    const lSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), lDir);
    bindPoseSpaceWorldQ.set(upperSlot, uSwing);
    bindPoseSpaceWorldQ.set(lowerSlot, lSwing);
  };

  calibrateLegSide('leftUpperLeg', 'leftLowerLeg', 'leftFoot');
  calibrateLegSide('rightUpperLeg', 'rightLowerLeg', 'rightFoot');

  const boneOffset = new Map<InternalSlot, THREE.Quaternion>();
  for (const slot of Object.keys(slotBones) as InternalSlot[]) {
    const bq = bindWorldQuat.get(slot);
    const sp = bindPoseSpaceWorldQ.get(slot);
    if (bq && sp) {
      boneOffset.set(slot, sp.clone().invert().multiply(bq));
    }
  }

  return { slotBones, bindWorldQuat, bindPoseSpaceWorldQ, boneOffset };
}
