import type { BoneName, BoneRotations, PoseDetail, Vec3 } from '../types/pose';

export const BONE_LIST: BoneName[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
];

export type BoneGroup = 'torso' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export interface BoneAxisMeta {
  label: string;
  min: number; // degrees
  max: number; // degrees
}

export interface BoneMeta {
  label: string;
  group: BoneGroup;
  axes: [BoneAxisMeta, BoneAxisMeta, BoneAxisMeta];
}

export const BONE_GROUP_LABELS: Record<BoneGroup, string> = {
  torso: '体幹・頭',
  leftArm: '左腕',
  rightArm: '右腕',
  leftLeg: '左脚',
  rightLeg: '右脚',
};

export const BONE_META: Record<BoneName, BoneMeta> = {
  hips: {
    label: '骨盤（ルート）',
    group: 'torso',
    axes: [
      { label: '前後傾', min: -90, max: 90 },
      { label: '左右向き', min: -180, max: 180 },
      { label: '左右傾き', min: -60, max: 60 },
    ],
  },
  spine: {
    label: '腰・腹部',
    group: 'torso',
    axes: [
      { label: '前屈 / 後屈', min: -45, max: 70 },
      { label: 'ひねり', min: -45, max: 45 },
      { label: '側屈', min: -40, max: 40 },
    ],
  },
  chest: {
    label: '胸郭',
    group: 'torso',
    axes: [
      { label: '前屈 / 反り', min: -40, max: 60 },
      { label: 'ひねり', min: -50, max: 50 },
      { label: '側屈', min: -40, max: 40 },
    ],
  },
  neck: {
    label: '首',
    group: 'torso',
    axes: [
      { label: 'うなずき / 反り', min: -45, max: 45 },
      { label: '回旋', min: -50, max: 50 },
      { label: '傾け', min: -35, max: 35 },
    ],
  },
  head: {
    label: '頭',
    group: 'torso',
    axes: [
      { label: '上下', min: -55, max: 55 },
      { label: '左右向き', min: -75, max: 75 },
      { label: '傾げ', min: -40, max: 40 },
    ],
  },
  leftShoulder: {
    label: '左鎖骨・肩',
    group: 'leftArm',
    axes: [
      { label: '捻り', min: -30, max: 30 },
      { label: '前後出し', min: -35, max: 35 },
      { label: 'すくめ / 下げ', min: -20, max: 35 },
    ],
  },
  leftUpperArm: {
    label: '左上腕',
    group: 'leftArm',
    axes: [
      { label: '前後振り', min: -170, max: 90 },
      { label: '内外旋', min: -100, max: 100 },
      { label: '横上げ / 閉じ', min: -50, max: 170 },
    ],
  },
  leftLowerArm: {
    label: '左前腕（肘）',
    group: 'leftArm',
    axes: [
      { label: '肘曲げ', min: -155, max: 10 },
      { label: '回内 / 回外', min: -95, max: 95 },
      { label: '微調整', min: -25, max: 25 },
    ],
  },
  leftHand: {
    label: '左手首',
    group: 'leftArm',
    axes: [
      { label: '掌屈 / 背屈', min: -85, max: 85 },
      { label: 'ひねり', min: -60, max: 60 },
      { label: '橈屈 / 尺屈', min: -45, max: 45 },
    ],
  },
  rightShoulder: {
    label: '右鎖骨・肩',
    group: 'rightArm',
    axes: [
      { label: '捻り', min: -30, max: 30 },
      { label: '前後出し', min: -35, max: 35 },
      { label: 'すくめ / 下げ', min: -35, max: 20 },
    ],
  },
  rightUpperArm: {
    label: '右上腕',
    group: 'rightArm',
    axes: [
      { label: '前後振り', min: -170, max: 90 },
      { label: '内外旋', min: -100, max: 100 },
      { label: '横上げ / 閉じ', min: -170, max: 50 },
    ],
  },
  rightLowerArm: {
    label: '右前腕（肘）',
    group: 'rightArm',
    axes: [
      { label: '肘曲げ', min: -155, max: 10 },
      { label: '回内 / 回外', min: -95, max: 95 },
      { label: '微調整', min: -25, max: 25 },
    ],
  },
  rightHand: {
    label: '右手首',
    group: 'rightArm',
    axes: [
      { label: '掌屈 / 背屈', min: -85, max: 85 },
      { label: 'ひねり', min: -60, max: 60 },
      { label: '橈屈 / 尺屈', min: -45, max: 45 },
    ],
  },
  leftUpperLeg: {
    label: '左太もも',
    group: 'leftLeg',
    axes: [
      { label: '前後振り', min: -135, max: 65 },
      { label: '内外旋', min: -65, max: 65 },
      { label: '外開き / 内閉じ', min: -45, max: 95 },
    ],
  },
  leftLowerLeg: {
    label: '左すね（膝）',
    group: 'leftLeg',
    axes: [
      { label: '膝曲げ', min: -5, max: 155 },
      { label: '捻り', min: -30, max: 30 },
      { label: '微調整', min: -15, max: 15 },
    ],
  },
  leftFoot: {
    label: '左足首',
    group: 'leftLeg',
    axes: [
      { label: 'つま先上下', min: -55, max: 70 },
      { label: 'つま先向き', min: -45, max: 45 },
      { label: '足首傾け', min: -40, max: 40 },
    ],
  },
  rightUpperLeg: {
    label: '右太もも',
    group: 'rightLeg',
    axes: [
      { label: '前後振り', min: -135, max: 65 },
      { label: '内外旋', min: -65, max: 65 },
      { label: '外開き / 内閉じ', min: -95, max: 45 },
    ],
  },
  rightLowerLeg: {
    label: '右すね（膝）',
    group: 'rightLeg',
    axes: [
      { label: '膝曲げ', min: -5, max: 155 },
      { label: '捻り', min: -30, max: 30 },
      { label: '微調整', min: -15, max: 15 },
    ],
  },
  rightFoot: {
    label: '右足首',
    group: 'rightLeg',
    axes: [
      { label: 'つま先上下', min: -55, max: 70 },
      { label: 'つま先向き', min: -45, max: 45 },
      { label: '足首傾け', min: -40, max: 40 },
    ],
  },
};

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function createNeutralRotations(): BoneRotations {
  return {
    hips: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    leftShoulder: [0, 0, 0],
    leftUpperArm: [0, 0, 0],
    leftLowerArm: [0, 0, 0],
    leftHand: [0, 0, 0],
    rightShoulder: [0, 0, 0],
    rightUpperArm: [0, 0, 0],
    rightLowerArm: [0, 0, 0],
    rightHand: [0, 0, 0],
    leftUpperLeg: [0, 0, 0],
    leftLowerLeg: [0, 0, 0],
    leftFoot: [0, 0, 0],
    rightUpperLeg: [0, 0, 0],
    rightLowerLeg: [0, 0, 0],
    rightFoot: [0, 0, 0],
  };
}

export function cloneRotations(rotations: BoneRotations): BoneRotations {
  const out = createNeutralRotations();
  for (const bone of BONE_LIST) {
    const v = rotations[bone];
    out[bone] = v ? [v[0], v[1], v[2]] : [0, 0, 0];
  }
  return out;
}

const MIRROR_SWAP_PAIRS: Array<[BoneName, BoneName]> = [
  ['leftShoulder', 'rightShoulder'],
  ['leftUpperArm', 'rightUpperArm'],
  ['leftLowerArm', 'rightLowerArm'],
  ['leftHand', 'rightHand'],
  ['leftUpperLeg', 'rightUpperLeg'],
  ['leftLowerLeg', 'rightLowerLeg'],
  ['leftFoot', 'rightFoot'],
];

const CENTER_BONES: BoneName[] = ['hips', 'spine', 'chest', 'neck', 'head'];

function mirrorVec3(v: Vec3): Vec3 {
  return [v[0], -v[1], -v[2]];
}

/**
 * Mirrors all bone rotations across the sagittal (YZ) plane.
 * Under XYZ Euler order, reflecting X -> -X preserves X rotation and negates Y, Z.
 */
export function mirrorRotations(rotations: BoneRotations): BoneRotations {
  const out = createNeutralRotations();
  for (const bone of CENTER_BONES) {
    out[bone] = mirrorVec3(rotations[bone]);
  }
  for (const [left, right] of MIRROR_SWAP_PAIRS) {
    out[left] = mirrorVec3(rotations[right]);
    out[right] = mirrorVec3(rotations[left]);
  }
  return out;
}

/**
 * Copies limb rotations from one side to the opposite side (mirrored).
 */
export function copySideRotations(
  rotations: BoneRotations,
  from: 'left' | 'right',
): BoneRotations {
  const out = cloneRotations(rotations);
  for (const [left, right] of MIRROR_SWAP_PAIRS) {
    if (from === 'left') {
      out[right] = mirrorVec3(out[left]);
    } else {
      out[left] = mirrorVec3(out[right]);
    }
  }
  return out;
}

export function degVec(x: number, y: number, z: number): Vec3 {
  return [degToRad(x), degToRad(y), degToRad(z)];
}

/** Mirrors hand shapes along with the pose; lift and prop are symmetric. */
export function mirrorDetail(detail: PoseDetail | undefined): PoseDetail | undefined {
  if (!detail?.fingers) return detail;
  return { ...detail, fingers: { left: detail.fingers.right, right: detail.fingers.left } };
}

export function copySideDetail(
  detail: PoseDetail | undefined,
  from: 'left' | 'right',
): PoseDetail | undefined {
  if (!detail?.fingers) return detail;
  const curls = detail.fingers[from];
  return { ...detail, fingers: { left: curls, right: curls } };
}

/** Removes the per-hand finger shapes so that the global hand preset applies again. */
export function withoutFingers(detail: PoseDetail | undefined): PoseDetail | undefined {
  if (!detail?.fingers) return detail;
  const { fingers: _fingers, ...rest } = detail;
  return Object.keys(rest).length > 0 ? rest : undefined;
}
