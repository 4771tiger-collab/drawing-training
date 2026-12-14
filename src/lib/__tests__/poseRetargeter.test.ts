import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { retargetPoseFromWorldLandmarks, type WorldLandmarkPoint } from '../poseRetargeter';
import { computeMorphInfluences } from '../humanoidRig';
import {
  BONE_LIST,
  copySideRotations,
  createNeutralRotations,
  degVec,
  mirrorRotations,
  radToDeg,
} from '../poseMath';

function mpPoint(x: number, yUp: number, zForward: number, visibility = 1): WorldLandmarkPoint {
  // Convert Three.js coordinates (+x left, +y up, +z forward) back to MediaPipe worldLandmarks
  return { x, y: -yUp, z: -zForward, visibility };
}

function makeStandingLandmarks(): WorldLandmarkPoint[] {
  const pts: WorldLandmarkPoint[] = Array.from({ length: 33 }, () => mpPoint(0, 1, 0, 0.99));

  // Head
  pts[0] = mpPoint(0, 1.62, 0.12); // nose
  pts[7] = mpPoint(0.08, 1.64, 0); // left ear
  pts[8] = mpPoint(-0.08, 1.64, 0); // right ear

  // Shoulders
  pts[11] = mpPoint(0.18, 1.4, 0); // left shoulder
  pts[12] = mpPoint(-0.18, 1.4, 0); // right shoulder

  // Arms straight down
  pts[13] = mpPoint(0.18, 1.12, 0); // left elbow
  pts[14] = mpPoint(-0.18, 1.12, 0); // right elbow
  pts[15] = mpPoint(0.18, 0.86, 0); // left wrist
  pts[16] = mpPoint(-0.18, 0.86, 0); // right wrist
  pts[17] = mpPoint(0.18, 0.78, -0.02); // left pinky
  pts[18] = mpPoint(-0.18, 0.78, -0.02); // right pinky
  pts[19] = mpPoint(0.18, 0.78, 0.03); // left index
  pts[20] = mpPoint(-0.18, 0.78, 0.03); // right index

  // Hips & Legs
  pts[23] = mpPoint(0.1, 0.9, 0); // left hip
  pts[24] = mpPoint(-0.1, 0.9, 0); // right hip
  pts[25] = mpPoint(0.1, 0.48, 0); // left knee
  pts[26] = mpPoint(-0.1, 0.48, 0); // right knee
  pts[27] = mpPoint(0.1, 0.08, 0); // left ankle
  pts[28] = mpPoint(-0.1, 0.08, 0); // right ankle
  pts[29] = mpPoint(0.1, 0.02, -0.03); // left heel
  pts[30] = mpPoint(-0.1, 0.02, -0.03); // right heel
  pts[31] = mpPoint(0.1, 0.02, 0.16); // left toe
  pts[32] = mpPoint(-0.1, 0.02, 0.16); // right toe

  return pts;
}

describe('retargetPoseFromWorldLandmarks', () => {
  it('maps a neutral standing pose to near-zero rotations with no warnings', () => {
    const lms = makeStandingLandmarks();
    const { rotations, warnings } = retargetPoseFromWorldLandmarks(lms);

    expect(warnings).toHaveLength(0);
    for (const bone of BONE_LIST) {
      for (const rad of rotations[bone]) {
        expect(Number.isFinite(rad)).toBe(true);
        expect(Math.abs(radToDeg(rad))).toBeLessThan(20);
      }
    }
  });

  it('abducts both arms cleanly in a T-pose without twisting or inverting', () => {
    const lms = makeStandingLandmarks();
    lms[13] = mpPoint(0.46, 1.4, 0);
    lms[15] = mpPoint(0.72, 1.4, 0);
    lms[17] = mpPoint(0.8, 1.4, -0.02);
    lms[19] = mpPoint(0.8, 1.4, 0.03);

    lms[14] = mpPoint(-0.46, 1.4, 0);
    lms[16] = mpPoint(-0.72, 1.4, 0);
    lms[18] = mpPoint(-0.8, 1.4, -0.02);
    lms[20] = mpPoint(-0.8, 1.4, 0.03);

    const { rotations } = retargetPoseFromWorldLandmarks(lms);
    expect(radToDeg(rotations.leftUpperArm[2])).toBeGreaterThan(70);
    expect(radToDeg(rotations.rightUpperArm[2])).toBeLessThan(-70);
  });

  it('bends elbows anatomically forward (negative X) rather than hyperextending', () => {
    const lms = makeStandingLandmarks();
    lms[13] = mpPoint(0.18, 1.12, 0);
    lms[15] = mpPoint(0.18, 1.12, 0.26);
    lms[17] = mpPoint(0.18, 1.1, 0.34);
    lms[19] = mpPoint(0.18, 1.15, 0.34);

    lms[14] = mpPoint(-0.18, 1.12, 0);
    lms[16] = mpPoint(-0.18, 1.12, 0.26);
    lms[18] = mpPoint(-0.18, 1.1, 0.34);
    lms[20] = mpPoint(-0.18, 1.15, 0.34);

    const { rotations } = retargetPoseFromWorldLandmarks(lms);
    expect(radToDeg(rotations.leftLowerArm[0])).toBeLessThan(-75);
    expect(radToDeg(rotations.rightLowerArm[0])).toBeLessThan(-75);
  });

  it('bends thighs forward (negative X) and knees backward (positive X) in a squat', () => {
    const lms = makeStandingLandmarks();
    // Hips lowered, knees forward, ankles down under knees
    lms[23] = mpPoint(0.1, 0.6, 0);
    lms[24] = mpPoint(-0.1, 0.6, 0);
    lms[25] = mpPoint(0.1, 0.6, 0.4);
    lms[26] = mpPoint(-0.1, 0.6, 0.4);
    lms[27] = mpPoint(0.1, 0.2, 0.4);
    lms[28] = mpPoint(-0.1, 0.2, 0.4);
    lms[29] = mpPoint(0.1, 0.14, 0.37);
    lms[30] = mpPoint(-0.1, 0.14, 0.37);
    lms[31] = mpPoint(0.1, 0.14, 0.56);
    lms[32] = mpPoint(-0.1, 0.14, 0.56);

    const { rotations } = retargetPoseFromWorldLandmarks(lms);
    expect(radToDeg(rotations.leftUpperLeg[0])).toBeLessThan(-65);
    expect(radToDeg(rotations.rightUpperLeg[0])).toBeLessThan(-65);
    expect(radToDeg(rotations.leftLowerLeg[0])).toBeGreaterThan(65);
    expect(radToDeg(rotations.rightLowerLeg[0])).toBeGreaterThan(65);
  });

  it('orients hips ~180 degrees when the subject faces away from the camera', () => {
    const lms = makeStandingLandmarks().map((pt) => ({
      ...pt,
      x: -pt.x,
      z: -pt.z,
    }));
    const { rotations } = retargetPoseFromWorldLandmarks(lms);
    const euler = new THREE.Euler(...rotations.hips, 'XYZ');
    const forward = new THREE.Vector3(0, 0, 1).applyEuler(euler);
    const up = new THREE.Vector3(0, 1, 0).applyEuler(euler);
    expect(forward.z).toBeLessThan(-0.95);
    expect(up.y).toBeGreaterThan(0.95);
  });

  it('gracefully falls back with a warning when lower body is cropped out', () => {
    const lms = makeStandingLandmarks();
    for (let i = 25; i <= 32; i++) {
      lms[i].visibility = 0.05;
    }

    const { rotations, warnings } = retargetPoseFromWorldLandmarks(lms);
    expect(warnings.length).toBeGreaterThan(0);
    expect(Math.abs(radToDeg(rotations.leftLowerLeg[0]))).toBeLessThan(1);
    expect(Math.abs(radToDeg(rotations.rightLowerLeg[0]))).toBeLessThan(1);
  });
});

describe('poseMath symmetry helpers', () => {
  it('mirrorRotations swaps left/right limbs and is its own inverse', () => {
    const pose = createNeutralRotations();
    pose.hips = degVec(10, 25, -12);
    pose.leftUpperArm = degVec(-45, 20, 35);
    pose.leftLowerArm = degVec(-90, 15, 0);
    pose.rightUpperLeg = degVec(-30, -10, -15);

    const mirrored = mirrorRotations(pose);
    expect(radToDeg(mirrored.hips[0])).toBeCloseTo(10, 4);
    expect(radToDeg(mirrored.hips[1])).toBeCloseTo(-25, 4);
    expect(radToDeg(mirrored.hips[2])).toBeCloseTo(12, 4);
    expect(radToDeg(mirrored.rightUpperArm[0])).toBeCloseTo(-45, 4);
    expect(radToDeg(mirrored.rightUpperArm[1])).toBeCloseTo(-20, 4);
    expect(radToDeg(mirrored.rightUpperArm[2])).toBeCloseTo(-35, 4);
    expect(radToDeg(mirrored.leftUpperLeg[2])).toBeCloseTo(15, 4);

    const roundTrip = mirrorRotations(mirrored);
    for (const bone of BONE_LIST) {
      expect(roundTrip[bone][0]).toBeCloseTo(pose[bone][0], 5);
      expect(roundTrip[bone][1]).toBeCloseTo(pose[bone][1], 5);
      expect(roundTrip[bone][2]).toBeCloseTo(pose[bone][2], 5);
    }
  });

  it('copySideRotations mirrors left arm/leg onto right side', () => {
    const pose = createNeutralRotations();
    pose.leftUpperArm = degVec(-60, 10, 40);
    pose.leftLowerArm = degVec(-80, 0, 0);

    const symmetric = copySideRotations(pose, 'left');
    expect(radToDeg(symmetric.rightUpperArm[0])).toBeCloseTo(-60, 4);
    expect(radToDeg(symmetric.rightUpperArm[1])).toBeCloseTo(-10, 4);
    expect(radToDeg(symmetric.rightUpperArm[2])).toBeCloseTo(-40, 4);
    expect(radToDeg(symmetric.rightLowerArm[0])).toBeCloseTo(-80, 4);
  });
});

describe('2D-3D hybrid refinement & morph weights', () => {
  it('refines limb silhouette angles when accurate 2D landmarks are provided alongside noisy 3D worldLandmarks', () => {
    const lms = makeStandingLandmarks();
    // 3D worldLandmarks say left arm is angled down-left at ~30 deg abduction
    lms[13] = mpPoint(0.32, 1.15, 0.02);
    lms[15] = mpPoint(0.45, 0.92, 0.02);

    const without2D = retargetPoseFromWorldLandmarks(lms);

    // Accurate 2D image landmarks show arm raised much higher (~80 deg horizontal)
    const lms2D = lms.map((p) => ({
      x: 0.5 + p.x * 0.4,
      y: 0.9 - (-p.y) * 0.45,
      visibility: 0.99,
    }));
    lms2D[11] = { x: 0.57, y: 0.27, visibility: 0.99 };
    lms2D[13] = { x: 0.72, y: 0.29, visibility: 0.99 };
    lms2D[15] = { x: 0.86, y: 0.31, visibility: 0.99 };

    const with2D = retargetPoseFromWorldLandmarks(lms, {
      landmarks2D: lms2D,
      imageAspect: 1,
    });

    expect(radToDeg(with2D.rotations.leftUpperArm[2])).toBeGreaterThan(
      radToDeg(without2D.rotations.leftUpperArm[2]) + 10,
    );
  });

  it('computes MakeHuman base and corrective corr_<A>__<B> morph target weights accurately', () => {
    const dict = {
      gender_female: 0,
      gender_male: 1,
      muscle_min: 2,
      muscle_max: 3,
      weight_min: 4,
      weight_max: 5,
      proportions_ideal: 6,
      corr_gender_female__muscle_max: 7,
      corr_weight_min__muscle_max: 8,
      corr_gender_male__muscle_max: 9,
    };

    const infl = computeMorphInfluences(
      {
        gender: -0.9,
        muscle: 0.8,
        weight: -0.5,
        height: 0,
        age: 0,
        idealProportions: 0.4,
      },
      dict,
    );

    expect(infl.gender_female).toBeCloseTo(0.9, 5);
    expect(infl.gender_male).toBeCloseTo(0, 5);
    expect(infl.muscle_max).toBeCloseTo(0.8, 5);
    expect(infl.weight_min).toBeCloseTo(0.5, 5);
    expect(infl.proportions_ideal).toBeCloseTo(0.4, 5);
    expect(infl.corr_gender_female__muscle_max).toBeCloseTo(0.72, 5);
    expect(infl.corr_weight_min__muscle_max).toBeCloseTo(0.4, 5);
    expect(infl.corr_gender_male__muscle_max).toBeCloseTo(0, 5);
  });
});
