import type { PoseItem } from '../types/pose';
import { MOTION_POSES } from './motionPoses';
import { STUDIO_POSES } from './studioPoses';

export const PRESET_POSES: PoseItem[] = [...STUDIO_POSES, ...MOTION_POSES].map((pose) => ({
  ...pose,
  handPose: 'relaxed',
  createdAt: 0,
  isPreset: true,
}));
