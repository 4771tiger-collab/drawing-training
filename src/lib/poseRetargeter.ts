import * as THREE from 'three';
import type { BoneRotations, Landmark2D, Vec3 } from '../types/pose';
import { clamp, createNeutralRotations, degToRad } from './poseMath';

export interface WorldLandmarkPoint {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface RetargetOptions {
  landmarks2D?: Landmark2D[];
  imageAspect?: number;
}

export interface RetargetResult {
  rotations: BoneRotations;
  warnings: string[];
}

const VIS_THRESHOLD = 0.35;

function toVec(lm: WorldLandmarkPoint): THREE.Vector3 {
  // MediaPipe worldLandmarks: +x image-right (person's left when facing camera), +y down, +z away.
  // Three.js scene: +x person's left, +y up, +z toward camera (person's forward).
  return new THREE.Vector3(lm.x, -lm.y, -lm.z);
}

function vis(lm: { visibility?: number } | undefined): number {
  if (!lm) return 0;
  return lm.visibility ?? 1;
}

function isVisible(lms: WorldLandmarkPoint[], indices: number[], threshold = VIS_THRESHOLD): boolean {
  return indices.every((idx) => vis(lms[idx]) >= threshold);
}

function safeNormalize(v: THREE.Vector3, fallback: THREE.Vector3): THREE.Vector3 {
  const lenSq = v.lengthSq();
  if (lenSq < 1e-8) return fallback.clone();
  return v.clone().divideScalar(Math.sqrt(lenSq));
}

/**
 * Refines a 3D unit direction vector using high-precision 2D image landmarks
 * when the bone is not strongly foreshortened along the camera Z axis.
 */
export function refineBoneDirWith2D(
  dir3D: THREE.Vector3,
  idxA: number,
  idxB: number,
  landmarks2D?: Landmark2D[],
  imageAspect = 1,
): THREE.Vector3 {
  if (!landmarks2D || landmarks2D.length <= Math.max(idxA, idxB)) {
    return dir3D;
  }
  const a2 = landmarks2D[idxA];
  const b2 = landmarks2D[idxB];
  if (!a2 || !b2 || vis(a2) < 0.45 || vis(b2) < 0.45) {
    return dir3D;
  }

  const xyLen = Math.hypot(dir3D.x, dir3D.y);
  if (xyLen < 0.28 || Math.abs(dir3D.z) > 0.82) {
    return dir3D;
  }

  const dx = (b2.x - a2.x) * imageAspect;
  const dy = -(b2.y - a2.y); // image Y is down; Three.js Y is up
  const len2 = Math.hypot(dx, dy);
  if (len2 < 0.015) {
    return dir3D;
  }

  const dir2 = new THREE.Vector2(dx / len2, dy / len2);
  const proj3 = new THREE.Vector2(dir3D.x / xyLen, dir3D.y / xyLen);
  if (dir2.dot(proj3) < 0.35) {
    return dir3D;
  }

  const smooth = clamp((xyLen - 0.28) / 0.28, 0, 1);
  const blend = 0.58 * smooth;
  const blendedXY = proj3.lerp(dir2, blend).normalize().multiplyScalar(xyLen);
  return new THREE.Vector3(blendedXY.x, blendedXY.y, dir3D.z).normalize();
}

export function quatFromXAndYHint(xHint: THREE.Vector3, yHint: THREE.Vector3): THREE.Quaternion {
  const x = safeNormalize(xHint, new THREE.Vector3(1, 0, 0));
  let z = new THREE.Vector3().crossVectors(x, yHint);
  if (z.lengthSq() < 1e-6) {
    const alt = Math.abs(x.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    z = new THREE.Vector3().crossVectors(x, alt);
  }
  z.normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export function quatFromYAndXHint(yHint: THREE.Vector3, xHint: THREE.Vector3): THREE.Quaternion {
  const y = safeNormalize(yHint, new THREE.Vector3(0, 1, 0));
  let z = new THREE.Vector3().crossVectors(xHint, y);
  if (z.lengthSq() < 1e-6) {
    const alt = Math.abs(y.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    z = new THREE.Vector3().crossVectors(alt, y);
  }
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export function quatFromZAndYHint(zHint: THREE.Vector3, yHint: THREE.Vector3): THREE.Quaternion {
  const z = safeNormalize(zHint, new THREE.Vector3(0, 0, 1));
  let x = new THREE.Vector3().crossVectors(yHint, z);
  if (x.lengthSq() < 1e-6) {
    const alt = Math.abs(z.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    x = new THREE.Vector3().crossVectors(alt, z);
  }
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export function swingRotationFromBase(
  baseQuat: THREE.Quaternion,
  fromLocalDir: THREE.Vector3,
  toWorldDir: THREE.Vector3,
): THREE.Quaternion {
  const fromWorld = fromLocalDir.clone().applyQuaternion(baseQuat).normalize();
  const toWorld = toWorldDir.clone().normalize();
  const dot = clamp(fromWorld.dot(toWorld), -1, 1);

  const swing = new THREE.Quaternion();
  if (dot < -0.999) {
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(baseQuat).normalize();
    swing.setFromAxisAngle(axis, Math.PI);
  } else {
    swing.setFromUnitVectors(fromWorld, toWorld);
  }
  return swing.multiply(baseQuat);
}

export function toLocalEuler(parentWorldQ: THREE.Quaternion, targetWorldQ: THREE.Quaternion): Vec3 {
  const localQ = parentWorldQ.clone().invert().multiply(targetWorldQ).normalize();
  const e = new THREE.Euler().setFromQuaternion(localQ, 'XYZ');
  return [e.x, e.y, e.z];
}

export function clampVec3(v: Vec3, minDeg: Vec3, maxDeg: Vec3): Vec3 {
  return [
    clamp(v[0], degToRad(minDeg[0]), degToRad(maxDeg[0])),
    clamp(v[1], degToRad(minDeg[1]), degToRad(maxDeg[1])),
    clamp(v[2], degToRad(minDeg[2]), degToRad(maxDeg[2])),
  ];
}

export interface LimbSolveResult {
  upperWorldQ: THREE.Quaternion;
  lowerWorldQ: THREE.Quaternion;
}

export function solveArmWorldQuats(
  chestWorldQ: THREE.Quaternion,
  upperDir: THREE.Vector3,
  lowerDir: THREE.Vector3 | null,
  handAxisHint: THREE.Vector3 | null,
): LimbSolveResult {
  const downLocal = new THREE.Vector3(0, -1, 0);
  const swingUpperQ = swingRotationFromBase(chestWorldQ, downLocal, upperDir);

  if (!lowerDir) {
    return { upperWorldQ: swingUpperQ, lowerWorldQ: swingUpperQ.clone() };
  }

  // Elbows bend forward (+Z local), so -cross(upper, lower) = +X hinge
  const crossVec = new THREE.Vector3().crossVectors(upperDir, lowerDir);
  const bendSin = crossVec.length();

  let upperWorldQ = swingUpperQ.clone();
  let hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(swingUpperQ);

  if (bendSin > 0.06) {
    const poleX = crossVec.clone().divideScalar(bendSin).negate();
    const poleUpperQ = quatFromYAndXHint(upperDir.clone().negate(), poleX);
    const blend = clamp((bendSin - 0.06) / 0.2, 0, 1);
    upperWorldQ = swingUpperQ.clone().slerp(poleUpperQ, blend);
    hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(upperWorldQ);
  }

  let lowerWorldQ = quatFromYAndXHint(lowerDir.clone().negate(), hingeX);

  if (handAxisHint) {
    const handRollQ = quatFromYAndXHint(lowerDir.clone().negate(), handAxisHint);
    const dot = new THREE.Vector3(1, 0, 0)
      .applyQuaternion(lowerWorldQ)
      .dot(new THREE.Vector3(1, 0, 0).applyQuaternion(handRollQ));
    if (dot > 0.1) {
      lowerWorldQ = lowerWorldQ.slerp(handRollQ, 0.45);
    }
  }

  return { upperWorldQ, lowerWorldQ };
}

export function solveLegWorldQuats(
  hipsWorldQ: THREE.Quaternion,
  upperDir: THREE.Vector3,
  lowerDir: THREE.Vector3 | null,
  footForwardHint: THREE.Vector3 | null,
): LimbSolveResult {
  const downLocal = new THREE.Vector3(0, -1, 0);
  const swingUpperQ = swingRotationFromBase(hipsWorldQ, downLocal, upperDir);

  if (!lowerDir) {
    return { upperWorldQ: swingUpperQ, lowerWorldQ: swingUpperQ.clone() };
  }

  // Knees bend backward (-Z local), so +cross(upper, lower) = +X hinge
  const crossVec = new THREE.Vector3().crossVectors(upperDir, lowerDir);
  const bendSin = crossVec.length();

  let upperWorldQ = swingUpperQ.clone();
  if (bendSin > 0.06) {
    const poleX = crossVec.clone().divideScalar(bendSin);
    const poleUpperQ = quatFromYAndXHint(upperDir.clone().negate(), poleX);
    const blend = clamp((bendSin - 0.06) / 0.18, 0, 1);
    upperWorldQ = swingUpperQ.clone().slerp(poleUpperQ, blend);
  } else if (footForwardHint) {
    const lowerUp = lowerDir.clone().negate();
    const xFromFoot = new THREE.Vector3().crossVectors(lowerUp, footForwardHint);
    if (xFromFoot.lengthSq() > 0.05) {
      xFromFoot.normalize();
      const swingX = new THREE.Vector3(1, 0, 0).applyQuaternion(swingUpperQ);
      if (xFromFoot.dot(swingX) > 0.25) {
        const footLegQ = quatFromYAndXHint(upperDir.clone().negate(), xFromFoot);
        upperWorldQ = swingUpperQ.clone().slerp(footLegQ, 0.55);
      }
    }
  }

  const hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(upperWorldQ);
  const lowerWorldQ = quatFromYAndXHint(lowerDir.clone().negate(), hingeX);

  return { upperWorldQ, lowerWorldQ };
}

/**
 * Converts MediaPipe Pose 33 `worldLandmarks` (plus optional 2D image landmarks)
 * into 19-bone XYZ Euler rotations.
 */
export function retargetPoseFromWorldLandmarks(
  landmarks: WorldLandmarkPoint[],
  options?: RetargetOptions,
): RetargetResult {
  const rotations = createNeutralRotations();
  const warnings: string[] = [];

  if (!landmarks || landmarks.length < 33) {
    warnings.push('ランドマークが不足しているため標準ポーズを表示しています。');
    return { rotations, warnings };
  }

  const p = landmarks.map(toVec);
  const lms2D = options?.landmarks2D;
  const aspect = options?.imageAspect ?? 1;

  const hasShoulders = isVisible(landmarks, [11, 12], 0.3);
  const hasHips = isVisible(landmarks, [23, 24], 0.25);

  if (!hasShoulders) {
    warnings.push('上半身のランドマークが不鮮明です。体全体が明るく写る写真で再試行してください。');
  }

  // 1. Torso & Hips (independent pelvis tilt + natural spine curve)
  const leftShoulder = p[11];
  const rightShoulder = p[12];
  const leftHip = p[23];
  const rightHip = p[24];

  const shoulderCenter = leftShoulder.clone().add(rightShoulder).multiplyScalar(0.5);
  const hipCenter = leftHip.clone().add(rightHip).multiplyScalar(0.5);
  let torsoUp = safeNormalize(shoulderCenter.clone().sub(hipCenter), new THREE.Vector3(0, 1, 0));

  if (lms2D && lms2D.length >= 25 && vis(lms2D[11]) >= 0.4 && vis(lms2D[12]) >= 0.4 && vis(lms2D[23]) >= 0.4 && vis(lms2D[24]) >= 0.4) {
    const shMid2 = {
      x: (lms2D[11].x + lms2D[12].x) * 0.5,
      y: (lms2D[11].y + lms2D[12].y) * 0.5,
      visibility: 1,
    };
    const hipMid2 = {
      x: (lms2D[23].x + lms2D[24].x) * 0.5,
      y: (lms2D[23].y + lms2D[24].y) * 0.5,
      visibility: 1,
    };
    const fakeLms = [hipMid2, shMid2];
    torsoUp = refineBoneDirWith2D(torsoUp, 0, 1, fakeLms, aspect);
  }

  const shoulderLeftVec = refineBoneDirWith2D(
    safeNormalize(leftShoulder.clone().sub(rightShoulder), new THREE.Vector3(1, 0, 0)),
    12,
    11,
    lms2D,
    aspect,
  );
  const hipLeftVec = hasHips
    ? refineBoneDirWith2D(
        safeNormalize(leftHip.clone().sub(rightHip), shoulderLeftVec),
        24,
        23,
        lms2D,
        aspect,
      )
    : shoulderLeftVec.clone();

  // Distribute forward/backward lean between pelvis (~52%) and spine+chest (~48%)
  const pelvisUpHint = new THREE.Vector3(0, 1, 0).lerp(torsoUp, 0.55).normalize();
  const hipsWorldQ = quatFromXAndYHint(hipLeftVec, pelvisUpHint);
  const chestTargetWorldQ = quatFromXAndYHint(shoulderLeftVec, torsoUp);

  const hipsEuler = new THREE.Euler().setFromQuaternion(hipsWorldQ, 'XYZ');
  rotations.hips = [hipsEuler.x, hipsEuler.y, hipsEuler.z];

  const spineWorldQ = hipsWorldQ.clone().slerp(chestTargetWorldQ, 0.42);
  const chestWorldQ = chestTargetWorldQ.clone();

  rotations.spine = clampVec3(
    toLocalEuler(hipsWorldQ, spineWorldQ),
    [-45, -45, -40],
    [70, 45, 40],
  );
  const actualSpineWorldQ = hipsWorldQ
    .clone()
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.spine, 'XYZ')));

  rotations.chest = clampVec3(
    toLocalEuler(actualSpineWorldQ, chestWorldQ),
    [-40, -50, -40],
    [60, 50, 40],
  );
  const actualChestWorldQ = actualSpineWorldQ
    .clone()
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.chest, 'XYZ')));

  // 2. Neck & Head
  if (isVisible(landmarks, [0, 7, 8], 0.35)) {
    const nose = p[0];
    const leftEar = p[7];
    const rightEar = p[8];
    const earMid = leftEar.clone().add(rightEar).multiplyScalar(0.5);
    const headForward = safeNormalize(nose.clone().sub(earMid), new THREE.Vector3(0, 0, 1));
    const earLeft = safeNormalize(leftEar.clone().sub(rightEar), shoulderLeftVec);
    const headUp = safeNormalize(new THREE.Vector3().crossVectors(headForward, earLeft), torsoUp);
    const headTargetQ = quatFromZAndYHint(headForward, headUp);

    const neckTargetQ = actualChestWorldQ.clone().slerp(headTargetQ, 0.35);
    rotations.neck = clampVec3(
      toLocalEuler(actualChestWorldQ, neckTargetQ),
      [-45, -50, -35],
      [45, 50, 35],
    );
    const actualNeckWorldQ = actualChestWorldQ
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.neck, 'XYZ')));

    rotations.head = clampVec3(
      toLocalEuler(actualNeckWorldQ, headTargetQ),
      [-55, -75, -40],
      [55, 75, 40],
    );
  }

  const chestUpAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(actualChestWorldQ).normalize();

  // 3. Left Arm (11 -> 13 -> 15)
  if (isVisible(landmarks, [11, 13])) {
    const upperDir = refineBoneDirWith2D(
      safeNormalize(p[13].clone().sub(p[11]), new THREE.Vector3(0, -1, 0)),
      11,
      13,
      lms2D,
      aspect,
    );
    const clavElev = clamp(upperDir.dot(chestUpAxis), 0, 1) * degToRad(18);
    rotations.leftShoulder = [0, 0, clavElev];
    const leftShWorldQ = actualChestWorldQ
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.leftShoulder, 'XYZ')));

    const hasLowerArm = isVisible(landmarks, [15]);
    const lowerDir = hasLowerArm
      ? refineBoneDirWith2D(
          safeNormalize(p[15].clone().sub(p[13]), upperDir),
          13,
          15,
          lms2D,
          aspect,
        )
      : null;

    let handAxisHint: THREE.Vector3 | null = null;
    if (hasLowerArm && isVisible(landmarks, [17, 19], 0.45)) {
      const palmWidthVec = p[19].clone().sub(p[17]);
      if (palmWidthVec.lengthSq() > 0.001 && lowerDir) {
        const palmOut = new THREE.Vector3().crossVectors(palmWidthVec.normalize(), lowerDir);
        if (palmOut.lengthSq() > 0.05) {
          handAxisHint = palmOut.normalize();
        }
      }
    }

    const { upperWorldQ, lowerWorldQ } = solveArmWorldQuats(
      leftShWorldQ,
      upperDir,
      lowerDir,
      handAxisHint,
    );
    rotations.leftUpperArm = toLocalEuler(leftShWorldQ, upperWorldQ);
    const actualUpperWorldQ = leftShWorldQ
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.leftUpperArm, 'XYZ')));

    if (lowerDir) {
      rotations.leftLowerArm = clampVec3(
        toLocalEuler(actualUpperWorldQ, lowerWorldQ),
        [-155, -95, -25],
        [10, 95, 25],
      );
      const actualLowerWorldQ = actualUpperWorldQ
        .clone()
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.leftLowerArm, 'XYZ')));

      if (isVisible(landmarks, [17, 19], 0.5)) {
        const fingerMid = p[17].clone().add(p[19]).multiplyScalar(0.5);
        const handVec = fingerMid.sub(p[15]);
        if (handVec.length() > 0.03) {
          const handDir = handVec.normalize();
          const handWorldQ = swingRotationFromBase(actualLowerWorldQ, new THREE.Vector3(0, -1, 0), handDir);
          rotations.leftHand = clampVec3(
            toLocalEuler(actualLowerWorldQ, handWorldQ),
            [-75, -45, -40],
            [75, 45, 40],
          );
        }
      }
    }
  } else {
    warnings.push('左腕が一部見切れているため自然な位置に補完しました。');
  }

  // 4. Right Arm (12 -> 14 -> 16)
  if (isVisible(landmarks, [12, 14])) {
    const upperDir = refineBoneDirWith2D(
      safeNormalize(p[14].clone().sub(p[12]), new THREE.Vector3(0, -1, 0)),
      12,
      14,
      lms2D,
      aspect,
    );
    const clavElev = clamp(upperDir.dot(chestUpAxis), 0, 1) * degToRad(18);
    rotations.rightShoulder = [0, 0, -clavElev];
    const rightShWorldQ = actualChestWorldQ
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.rightShoulder, 'XYZ')));

    const hasLowerArm = isVisible(landmarks, [16]);
    const lowerDir = hasLowerArm
      ? refineBoneDirWith2D(
          safeNormalize(p[16].clone().sub(p[14]), upperDir),
          14,
          16,
          lms2D,
          aspect,
        )
      : null;

    let handAxisHint: THREE.Vector3 | null = null;
    if (hasLowerArm && isVisible(landmarks, [18, 20], 0.45)) {
      const palmWidthVec = p[20].clone().sub(p[18]);
      if (palmWidthVec.lengthSq() > 0.001 && lowerDir) {
        const palmOut = new THREE.Vector3().crossVectors(palmWidthVec.normalize(), lowerDir);
        if (palmOut.lengthSq() > 0.05) {
          handAxisHint = palmOut.normalize();
        }
      }
    }

    const { upperWorldQ, lowerWorldQ } = solveArmWorldQuats(
      rightShWorldQ,
      upperDir,
      lowerDir,
      handAxisHint,
    );
    rotations.rightUpperArm = toLocalEuler(rightShWorldQ, upperWorldQ);
    const actualUpperWorldQ = rightShWorldQ
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.rightUpperArm, 'XYZ')));

    if (lowerDir) {
      rotations.rightLowerArm = clampVec3(
        toLocalEuler(actualUpperWorldQ, lowerWorldQ),
        [-155, -95, -25],
        [10, 95, 25],
      );
      const actualLowerWorldQ = actualUpperWorldQ
        .clone()
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations.rightLowerArm, 'XYZ')));

      if (isVisible(landmarks, [18, 20], 0.5)) {
        const fingerMid = p[18].clone().add(p[20]).multiplyScalar(0.5);
        const handVec = fingerMid.sub(p[16]);
        if (handVec.length() > 0.03) {
          const handDir = handVec.normalize();
          const handWorldQ = swingRotationFromBase(actualLowerWorldQ, new THREE.Vector3(0, -1, 0), handDir);
          rotations.rightHand = clampVec3(
            toLocalEuler(actualLowerWorldQ, handWorldQ),
            [-75, -45, -40],
            [75, 45, 40],
          );
        }
      }
    }
  } else {
    warnings.push('右腕が一部見切れているため自然な位置に補完しました。');
  }

  // 5. Legs (23 -> 25 -> 27 -> 29/31 and 24 -> 26 -> 28 -> 30/32)
  let lowerBodyMissing = false;

  const solveSideLeg = (
    hipIdx: number,
    kneeIdx: number,
    ankleIdx: number,
    heelIdx: number,
    toeIdx: number,
    upperBone: 'leftUpperLeg' | 'rightUpperLeg',
    lowerBone: 'leftLowerLeg' | 'rightLowerLeg',
    footBone: 'leftFoot' | 'rightFoot',
  ) => {
    if (!hasHips || !isVisible(landmarks, [hipIdx, kneeIdx])) {
      lowerBodyMissing = true;
      const standQ = swingRotationFromBase(
        new THREE.Quaternion(),
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(0, -1, 0),
      );
      const localEuler = toLocalEuler(hipsWorldQ, standQ);
      rotations[upperBone] = [localEuler[0] * 0.4, 0, localEuler[2] * 0.7];
      return;
    }

    const upperDir = refineBoneDirWith2D(
      safeNormalize(p[kneeIdx].clone().sub(p[hipIdx]), new THREE.Vector3(0, -1, 0)),
      hipIdx,
      kneeIdx,
      lms2D,
      aspect,
    );
    const hasLowerLeg = isVisible(landmarks, [ankleIdx]);
    const lowerDir = hasLowerLeg
      ? refineBoneDirWith2D(
          safeNormalize(p[ankleIdx].clone().sub(p[kneeIdx]), upperDir),
          kneeIdx,
          ankleIdx,
          lms2D,
          aspect,
        )
      : null;

    let footForwardHint: THREE.Vector3 | null = null;
    if (hasLowerLeg && isVisible(landmarks, [heelIdx, toeIdx], 0.4)) {
      const fVec = p[toeIdx].clone().sub(p[heelIdx]);
      if (fVec.lengthSq() > 0.002) {
        footForwardHint = fVec.normalize();
      }
    }

    const { upperWorldQ, lowerWorldQ } = solveLegWorldQuats(
      hipsWorldQ,
      upperDir,
      lowerDir,
      footForwardHint,
    );

    rotations[upperBone] = toLocalEuler(hipsWorldQ, upperWorldQ);
    const actualUpperWorldQ = hipsWorldQ
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations[upperBone], 'XYZ')));

    if (lowerDir) {
      rotations[lowerBone] = clampVec3(
        toLocalEuler(actualUpperWorldQ, lowerWorldQ),
        [-5, -30, -15],
        [155, 30, 15],
      );
      const actualLowerWorldQ = actualUpperWorldQ
        .clone()
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations[lowerBone], 'XYZ')));

      if (footForwardHint) {
        const legX = new THREE.Vector3(1, 0, 0).applyQuaternion(actualLowerWorldQ);
        const footWorldQ = quatFromZAndYHint(footForwardHint, lowerDir.clone().negate());
        const footX = new THREE.Vector3(1, 0, 0).applyQuaternion(footWorldQ);
        if (footX.dot(legX) > 0.2) {
          rotations[footBone] = clampVec3(
            toLocalEuler(actualLowerWorldQ, footWorldQ),
            [-45, -35, -30],
            [60, 35, 30],
          );
        }
      }
    } else {
      lowerBodyMissing = true;
    }
  };

  solveSideLeg(23, 25, 27, 29, 31, 'leftUpperLeg', 'leftLowerLeg', 'leftFoot');
  solveSideLeg(24, 26, 28, 30, 32, 'rightUpperLeg', 'rightLowerLeg', 'rightFoot');

  if (lowerBodyMissing) {
    warnings.push('下半身が写真に写っていない箇所は立ち姿で補完しました。');
  }

  return { rotations, warnings };
}
