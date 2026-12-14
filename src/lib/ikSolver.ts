import * as THREE from 'three';
import type { Vec3 } from '../types/pose';
import { clamp, degToRad } from './poseMath';
import {
  clampVec3,
  solveArmWorldQuats,
  solveLegWorldQuats,
  swingRotationFromBase,
  toLocalEuler,
} from './poseRetargeter';

export type IKHandleId = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot' | 'head' | 'chest' | 'hips';

function projectPerp(vec: THREE.Vector3, axisUnit: THREE.Vector3): THREE.Vector3 {
  return vec.clone().addScaledVector(axisUnit, -vec.dot(axisUnit));
}

function solveTwoBoneElbowPos(
  rootPos: THREE.Vector3,
  midPos: THREE.Vector3,
  endPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  preferredPoleDir: THREE.Vector3,
  preferCurrentWeight: number,
  requireSameForwardSign = false,
): { newMidPos: THREE.Vector3; newEndPos: THREE.Vector3 } {
  const L1 = Math.max(rootPos.distanceTo(midPos), 0.14);
  const L2 = Math.max(midPos.distanceTo(endPos), 0.14);

  const toTarget = targetPos.clone().sub(rootPos);
  const rawDist = toTarget.length();
  const minDist = Math.abs(L1 - L2) + 0.035;
  const maxDist = (L1 + L2) * 0.992;
  const d = clamp(rawDist, minDist, maxDist);
  const targetDir = rawDist > 1e-5 ? toTarget.divideScalar(rawDist) : new THREE.Vector3(0, -1, 0);

  const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Combine current bend plane with anatomical pole preference
  const curChain = endPos.clone().sub(rootPos);
  const curChainLen = curChain.length();
  let curBend = new THREE.Vector3();
  if (curChainLen > 1e-4) {
    const curDir = curChain.divideScalar(curChainLen);
    curBend = projectPerp(midPos.clone().sub(rootPos), curDir);
  }

  let poleProj = projectPerp(preferredPoleDir, targetDir);
  if (poleProj.lengthSq() < 1e-4) {
    const fallback = Math.abs(targetDir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    poleProj = projectPerp(fallback, targetDir);
  }
  poleProj.normalize();

  const curBendProj = projectPerp(curBend, targetDir);
  let bendNormal = poleProj.clone();
  if (curBendProj.lengthSq() > 1e-4) {
    curBendProj.normalize();
    if (!requireSameForwardSign || curBendProj.dot(poleProj) > 0.15) {
      bendNormal = curBendProj
        .multiplyScalar(preferCurrentWeight)
        .addScaledVector(poleProj, 1 - preferCurrentWeight);
      if (bendNormal.lengthSq() < 1e-4) bendNormal = poleProj.clone();
      else bendNormal.normalize();
    }
  }

  const newMidPos = rootPos
    .clone()
    .addScaledVector(targetDir, L1 * cosAlpha)
    .addScaledVector(bendNormal, L1 * sinAlpha);
  const newEndPos = rootPos.clone().addScaledVector(targetDir, d);

  return { newMidPos, newEndPos };
}

export interface ArmIKInput {
  shoulderPos: THREE.Vector3;
  elbowPos: THREE.Vector3;
  wristPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  parentWorldQ: THREE.Quaternion;
  chestForwardWorld: THREE.Vector3;
  chestUpWorld: THREE.Vector3;
  side: 1 | -1; // +1 left (+X), -1 right (-X)
}

export function solveArmIK(input: ArmIKInput): { upperArm: Vec3; lowerArm: Vec3 } {
  const chestLeftWorld = new THREE.Vector3().crossVectors(input.chestUpWorld, input.chestForwardWorld).normalize();
  // Anatomical elbow pole points backward (-chestForward), slightly outward and down
  const anatElbowPole = input.chestForwardWorld
    .clone()
    .negate()
    .addScaledVector(chestLeftWorld, input.side * 0.48)
    .addScaledVector(input.chestUpWorld, -0.25)
    .normalize();

  const { newMidPos, newEndPos } = solveTwoBoneElbowPos(
    input.shoulderPos,
    input.elbowPos,
    input.wristPos,
    input.targetPos,
    anatElbowPole,
    0.72,
    false,
  );

  const upperDir = newMidPos.clone().sub(input.shoulderPos).normalize();
  const lowerDir = newEndPos.clone().sub(newMidPos).normalize();

  const { upperWorldQ, lowerWorldQ } = solveArmWorldQuats(
    input.parentWorldQ,
    upperDir,
    lowerDir,
    null,
  );

  const upperArm = toLocalEuler(input.parentWorldQ, upperWorldQ);
  const actualUpperWorldQ = input.parentWorldQ
    .clone()
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...upperArm, 'XYZ')));

  const lowerArm = clampVec3(
    toLocalEuler(actualUpperWorldQ, lowerWorldQ),
    [-155, -95, -25],
    [10, 95, 25],
  );

  return { upperArm, lowerArm };
}

export interface LegIKInput {
  hipPos: THREE.Vector3;
  kneePos: THREE.Vector3;
  anklePos: THREE.Vector3;
  targetPos: THREE.Vector3;
  parentWorldQ: THREE.Quaternion;
  hipsForwardWorld: THREE.Vector3;
}

export function solveLegIK(input: LegIKInput): { upperLeg: Vec3; lowerLeg: Vec3 } {
  const { newMidPos, newEndPos } = solveTwoBoneElbowPos(
    input.hipPos,
    input.kneePos,
    input.anklePos,
    input.targetPos,
    input.hipsForwardWorld,
    0.65,
    true, // keep knee strictly bending anatomically forward
  );

  const upperDir = newMidPos.clone().sub(input.hipPos).normalize();
  const lowerDir = newEndPos.clone().sub(newMidPos).normalize();

  const { upperWorldQ, lowerWorldQ } = solveLegWorldQuats(
    input.parentWorldQ,
    upperDir,
    lowerDir,
    null,
  );

  const upperLeg = toLocalEuler(input.parentWorldQ, upperWorldQ);
  const actualUpperWorldQ = input.parentWorldQ
    .clone()
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...upperLeg, 'XYZ')));

  const lowerLeg = clampVec3(
    toLocalEuler(actualUpperWorldQ, lowerWorldQ),
    [0, -30, -15],
    [155, 30, 15],
  );

  return { upperLeg, lowerLeg };
}

export interface HeadIKInput {
  neckPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  chestWorldQ: THREE.Quaternion;
}

export function solveHeadLookIK(input: HeadIKInput): { neck: Vec3; head: Vec3 } {
  const rawDir = input.targetPos.clone().sub(input.neckPos);
  const upDir = rawDir.lengthSq() > 1e-4 ? rawDir.normalize() : new THREE.Vector3(0, 1, 0);
  const targetHeadWorldQ = swingRotationFromBase(
    input.chestWorldQ,
    new THREE.Vector3(0, 1, 0),
    upDir,
  );

  const neckTargetQ = input.chestWorldQ.clone().slerp(targetHeadWorldQ, 0.35);
  const neck = clampVec3(
    toLocalEuler(input.chestWorldQ, neckTargetQ),
    [-45, -50, -35],
    [45, 50, 35],
  );
  const actualNeckWorldQ = input.chestWorldQ
    .clone()
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...neck, 'XYZ')));

  const head = clampVec3(
    toLocalEuler(actualNeckWorldQ, targetHeadWorldQ),
    [-55, -75, -40],
    [55, 75, 40],
  );

  return { neck, head };
}

export function solveHipsDragIK(
  startHipsPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  startHipsRot: Vec3,
): Vec3 {
  const dx = targetPos.x - startHipsPos.x;
  const dz = targetPos.z - startHipsPos.z;
  // Dragging forward (+Z) leans pelvis forward (+X rotation); dragging left (+X) tilts pelvis left (-Z)
  const nextX = clamp(startHipsRot[0] + dz * 2.4, degToRad(-75), degToRad(75));
  const nextZ = clamp(startHipsRot[2] - dx * 2.4, degToRad(-55), degToRad(55));
  return [nextX, startHipsRot[1], nextZ];
}

export function solveChestDragIK(
  startChestPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  startSpineRot: Vec3,
  startChestRot: Vec3,
  hipsWorldQ?: THREE.Quaternion,
): { spine: Vec3; chest: Vec3 } {
  const delta = targetPos.clone().sub(startChestPos);
  if (hipsWorldQ) {
    delta.applyQuaternion(hipsWorldQ.clone().invert());
  }
  const spine: Vec3 = [
    clamp(startSpineRot[0] + delta.z * 1.15, degToRad(-45), degToRad(70)),
    startSpineRot[1],
    clamp(startSpineRot[2] - delta.x * 1.15, degToRad(-40), degToRad(40)),
  ];
  const chest: Vec3 = [
    clamp(startChestRot[0] + delta.z * 1.35, degToRad(-40), degToRad(60)),
    startChestRot[1],
    clamp(startChestRot[2] - delta.x * 1.35, degToRad(-40), degToRad(40)),
  ];
  return { spine, chest };
}
