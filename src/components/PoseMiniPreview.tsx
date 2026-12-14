import { useMemo } from 'react';
import * as THREE from 'three';
import type { BoneName, BoneRotations, PoseCategory } from '../types/pose';

export interface PoseProjection {
  head: [number, number];
  headRadius: number;
  torsoQuad: [number, number][];
  segments: Array<{ from: [number, number]; to: [number, number]; width: number; tint: string }>;
  joints: Array<[number, number]>;
}

const VIEW_YAW = THREE.MathUtils.degToRad(-24);
const VIEW_PITCH_STANDARD = THREE.MathUtils.degToRad(8);
const VIEW_PITCH_RECLINING = THREE.MathUtils.degToRad(36);

/**
 * Projects a 19-bone pose into a crisp 2D 100x100 SVG skeleton/silhouette preview
 * using lightweight forward kinematics.
 */
export function projectPoseSkeleton(
  rotations: BoneRotations,
  category?: PoseCategory,
): PoseProjection {
  const qOf = (b: BoneName) => {
    const r = rotations[b] ?? [0, 0, 0];
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ'));
  };

  const qHips = qOf('hips');
  const qSpine = qHips.clone().multiply(qOf('spine'));
  const qChest = qSpine.clone().multiply(qOf('chest'));
  const qNeck = qChest.clone().multiply(qOf('neck'));
  const qHead = qNeck.clone().multiply(qOf('head'));

  const qLSh = qChest.clone().multiply(qOf('leftShoulder'));
  const qLUA = qLSh.clone().multiply(qOf('leftUpperArm'));
  const qLLA = qLUA.clone().multiply(qOf('leftLowerArm'));

  const qRSh = qChest.clone().multiply(qOf('rightShoulder'));
  const qRUA = qRSh.clone().multiply(qOf('rightUpperArm'));
  const qRLA = qRUA.clone().multiply(qOf('rightLowerArm'));

  const qLUL = qHips.clone().multiply(qOf('leftUpperLeg'));
  const qLLL = qLUL.clone().multiply(qOf('leftLowerLeg'));

  const qRUL = qHips.clone().multiply(qOf('rightUpperLeg'));
  const qRLL = qRUL.clone().multiply(qOf('rightLowerLeg'));

  const step = (origin: THREE.Vector3, q: THREE.Quaternion, localVec: [number, number, number]) =>
    origin.clone().add(new THREE.Vector3(...localVec).applyQuaternion(q));

  const hips = new THREE.Vector3(0, 0.94, 0);
  const spineMid = step(hips, qSpine, [0, 0.19, 0]);
  const chest = step(spineMid, qChest, [0, 0.2, 0]);
  const neck = step(chest, qNeck, [0, 0.12, 0]);
  const head = step(neck, qHead, [0, 0.14, 0]);

  const lShoulder = step(chest, qChest, [0.17, 0.06, 0]);
  const lElbow = step(lShoulder, qLUA, [0, -0.28, 0]);
  const lWrist = step(lElbow, qLLA, [0, -0.26, 0]);

  const rShoulder = step(chest, qChest, [-0.17, 0.06, 0]);
  const rElbow = step(rShoulder, qRUA, [0, -0.28, 0]);
  const rWrist = step(rElbow, qRLA, [0, -0.26, 0]);

  const lHip = step(hips, qHips, [0.1, -0.04, 0]);
  const lKnee = step(lHip, qLUL, [0, -0.41, 0]);
  const lAnkle = step(lKnee, qLLL, [0, -0.41, 0]);

  const rHip = step(hips, qHips, [-0.1, -0.04, 0]);
  const rKnee = step(rHip, qRUL, [0, -0.41, 0]);
  const rAnkle = step(rKnee, qRLL, [0, -0.41, 0]);

  const allPts = [
    hips,
    chest,
    neck,
    head,
    lShoulder,
    lElbow,
    lWrist,
    rShoulder,
    rElbow,
    rWrist,
    lHip,
    lKnee,
    lAnkle,
    rHip,
    rKnee,
    rAnkle,
  ];

  const pitch = category === 'reclining' ? VIEW_PITCH_RECLINING : VIEW_PITCH_STANDARD;
  const camQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, VIEW_YAW, 0, 'YXZ'));
  const projected = allPts.map((pt) => {
    const v = pt.clone().applyQuaternion(camQ);
    return { x: v.x, y: -v.y };
  });

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of projected) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const span = Math.max(maxX - minX + 0.25, maxY - minY + 0.25, 0.8);
  const scale = 78 / span;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const mapPt = (idx: number): [number, number] => [
    Math.round((50 + (projected[idx].x - cx) * scale) * 10) / 10,
    Math.round((50 + (projected[idx].y - cy) * scale) * 10) / 10,
  ];

  // Indices:
  // 0 hips, 1 chest, 2 neck, 3 head
  // 4 lShoulder, 5 lElbow, 6 lWrist
  // 7 rShoulder, 8 rElbow, 9 rWrist
  // 10 lHip, 11 lKnee, 12 lAnkle
  // 13 rHip, 14 rKnee, 15 rAnkle
  const pHips = mapPt(0);
  const pChest = mapPt(1);
  const pNeck = mapPt(2);
  const pHead = mapPt(3);
  const pLSh = mapPt(4);
  const pLEl = mapPt(5);
  const pLWr = mapPt(6);
  const pRSh = mapPt(7);
  const pREl = mapPt(8);
  const pRWr = mapPt(9);
  const pLHip = mapPt(10);
  const pLKnee = mapPt(11);
  const pLAnk = mapPt(12);
  const pRHip = mapPt(13);
  const pRKnee = mapPt(14);
  const pRAnk = mapPt(15);

  const limbW = Math.max(2.6, Math.min(4.8, 0.082 * scale));
  const legW = limbW * 1.25;

  return {
    head: pHead,
    headRadius: Math.max(4.5, Math.min(8.5, 0.095 * scale)),
    torsoQuad: [pLSh, pRSh, pRHip, pLHip],
    segments: [
      { from: pChest, to: pNeck, width: limbW * 0.9, tint: '#6366f1' },
      { from: pHips, to: pChest, width: legW * 1.2, tint: '#4f46e5' },
      { from: pRSh, to: pREl, width: limbW, tint: '#475569' },
      { from: pREl, to: pRWr, width: limbW * 0.85, tint: '#64748b' },
      { from: pRHip, to: pRKnee, width: legW, tint: '#475569' },
      { from: pRKnee, to: pRAnk, width: legW * 0.84, tint: '#64748b' },
      { from: pLSh, to: pLEl, width: limbW, tint: '#334155' },
      { from: pLEl, to: pLWr, width: limbW * 0.85, tint: '#4f46e5' },
      { from: pLHip, to: pLKnee, width: legW, tint: '#334155' },
      { from: pLKnee, to: pLAnk, width: legW * 0.84, tint: '#4f46e5' },
    ],
    joints: [pLSh, pRSh, pLEl, pREl, pLKnee, pRKnee],
  };
}

interface PoseMiniPreviewProps {
  rotations: BoneRotations;
  category?: PoseCategory;
  className?: string;
}

export function PoseMiniPreview({ rotations, category, className = '' }: PoseMiniPreviewProps) {
  const proj = useMemo(() => projectPoseSkeleton(rotations, category), [rotations, category]);

  const quadPoints = proj.torsoQuad.map((p) => `${p[0]},${p[1]}`).join(' ');

  return (
    <svg
      viewBox="0 0 100 100"
      className={`h-full w-full select-none ${className}`}
      aria-hidden="true"
    >
      <ellipse cx="50" cy="91" rx="22" ry="3.5" fill="#cbd5e1" fillOpacity="0.45" />
      <polygon points={quadPoints} fill="#6366f1" fillOpacity="0.22" stroke="#6366f1" strokeWidth="1.5" strokeLinejoin="round" />
      {proj.segments.map((seg, i) => (
        <line
          key={i}
          x1={seg.from[0]}
          y1={seg.from[1]}
          x2={seg.to[0]}
          y2={seg.to[1]}
          stroke={seg.tint}
          strokeWidth={seg.width}
          strokeLinecap="round"
        />
      ))}
      <circle cx={proj.head[0]} cy={proj.head[1]} r={proj.headRadius} fill="#312e81" />
      {proj.joints.map((j, idx) => (
        <circle key={idx} cx={j[0]} cy={j[1]} r="1.8" fill="#ffffff" stroke="#475569" strokeWidth="0.9" />
      ))}
    </svg>
  );
}
