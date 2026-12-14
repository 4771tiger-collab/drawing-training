import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { solveArmIK, solveChestDragIK, solveHeadLookIK, solveHipsDragIK, solveLegIK } from '../ikSolver';
import { radToDeg } from '../poseMath';

describe('Analytical 2-bone IK solver', () => {
  it('reaches a forward-raised hand target with anatomical elbow flexion (negative X)', () => {
    const shoulderPos = new THREE.Vector3(0.18, 1.4, 0);
    const elbowPos = new THREE.Vector3(0.18, 1.12, 0.02);
    const wristPos = new THREE.Vector3(0.18, 0.86, 0.04);
    const targetPos = new THREE.Vector3(0.18, 1.38, 0.34);

    const res = solveArmIK({
      shoulderPos,
      elbowPos,
      wristPos,
      targetPos,
      parentWorldQ: new THREE.Quaternion(),
      chestForwardWorld: new THREE.Vector3(0, 0, 1),
      chestUpWorld: new THREE.Vector3(0, 1, 0),
      side: 1,
    });

    // Forward kinematics check
    const qUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(...res.upperArm, 'XYZ'));
    const qLower = qUpper
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...res.lowerArm, 'XYZ')));

    const solvedElbow = shoulderPos
      .clone()
      .add(new THREE.Vector3(0, -0.28, 0).applyQuaternion(qUpper));
    const solvedWrist = solvedElbow
      .clone()
      .add(new THREE.Vector3(0, -0.26, 0).applyQuaternion(qLower));

    expect(solvedWrist.distanceTo(targetPos)).toBeLessThan(0.06);
    expect(radToDeg(res.lowerArm[0])).toBeLessThanOrEqual(10);
    expect(radToDeg(res.lowerArm[0])).toBeLessThan(-35);
  });

  it('bends the knee anatomically forward (positive lowerLeg X) when lifting the foot', () => {
    const hipPos = new THREE.Vector3(0.1, 0.9, 0);
    const kneePos = new THREE.Vector3(0.1, 0.49, 0.02);
    const anklePos = new THREE.Vector3(0.1, 0.09, 0.0);
    const targetPos = new THREE.Vector3(0.1, 0.45, 0.35);

    const res = solveLegIK({
      hipPos,
      kneePos,
      anklePos,
      targetPos,
      parentWorldQ: new THREE.Quaternion(),
      hipsForwardWorld: new THREE.Vector3(0, 0, 1),
    });

    const qUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(...res.upperLeg, 'XYZ'));
    const qLower = qUpper
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...res.lowerLeg, 'XYZ')));

    const solvedKnee = hipPos
      .clone()
      .add(new THREE.Vector3(0, -0.41, 0).applyQuaternion(qUpper));
    const solvedAnkle = solvedKnee
      .clone()
      .add(new THREE.Vector3(0, -0.4, 0).applyQuaternion(qLower));

    expect(solvedAnkle.distanceTo(targetPos)).toBeLessThan(0.06);
    expect(radToDeg(res.lowerLeg[0])).toBeGreaterThan(35); // knee bends backward anatomically
    expect(solvedKnee.z).toBeGreaterThan(hipPos.z); // kneecap moves forward
  });

  it('tilts neck and head toward look target and shifts hips smoothly', () => {
    const headRes = solveHeadLookIK({
      neckPos: new THREE.Vector3(0, 1.44, 0),
      targetPos: new THREE.Vector3(0.12, 1.65, 0.14),
      chestWorldQ: new THREE.Quaternion(),
    });
    expect(radToDeg(headRes.head[0])).toBeGreaterThan(5); // nods forward
    expect(radToDeg(headRes.head[2])).toBeLessThan(-5); // tilts left (+X)

    const hipsRot = solveHipsDragIK(
      new THREE.Vector3(0, 0.9, 0),
      new THREE.Vector3(0.1, 0.9, 0.12),
      [0, 0, 0],
    );
    expect(radToDeg(hipsRot[0])).toBeGreaterThan(10); // leans forward
    expect(radToDeg(hipsRot[2])).toBeLessThan(-10); // tilts left

    const chestRes = solveChestDragIK(
      new THREE.Vector3(0, 1.32, 0),
      new THREE.Vector3(0.08, 1.32, 0.14),
      [0, 0, 0],
      [0, 0, 0],
    );
    expect(radToDeg(chestRes.spine[0])).toBeGreaterThan(5);
    expect(radToDeg(chestRes.chest[0])).toBeGreaterThan(5);
    expect(radToDeg(chestRes.chest[2])).toBeLessThan(-4);
  });
});
