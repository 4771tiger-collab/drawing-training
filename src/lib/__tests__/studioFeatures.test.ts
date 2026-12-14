import { describe, expect, it } from 'vitest';
import { buildBlockMannequinScene } from '../blockMannequin';
import { PRESET_POSES } from '../../data/presetPoses';
import { BONE_LIST } from '../poseMath';
import { parseImportedPosesJson } from '../storage';
import { projectPoseSkeleton } from '../../components/PoseMiniPreview';

describe('Block mannequin, preset poses, and preview projection', () => {
  it('builds a ~1.72m block mannequin with all core bones and facial guides', () => {
    const group = buildBlockMannequinScene();
    const names = new Set<string>();
    group.traverse((obj) => {
      if (obj.name) names.add(obj.name);
    });

    for (const required of [
      'pelvis',
      'spine_01',
      'spine_02',
      'spine_03',
      'neck_01',
      'head',
      'clavicle_l',
      'upperarm_l',
      'lowerarm_l',
      'hand_l',
      'clavicle_r',
      'upperarm_r',
      'lowerarm_r',
      'hand_r',
      'thigh_l',
      'calf_l',
      'foot_l',
      'ball_l',
      'thigh_r',
      'calf_r',
      'foot_r',
      'ball_r',
      'block_guide_face_vertical',
      'block_guide_face_brow',
      'block_guide_sternum',
    ]) {
      expect(names.has(required)).toBe(true);
    }
  });

  it('provides 56 valid preset poses including reclining poses with finite joint angles', () => {
    expect(PRESET_POSES.length).toBeGreaterThanOrEqual(56);
    const reclining = PRESET_POSES.filter((p) => p.category === 'reclining');
    expect(reclining.length).toBeGreaterThanOrEqual(8);

    for (const pose of PRESET_POSES) {
      expect(pose.handPose).toBeDefined();
      for (const bone of BONE_LIST) {
        const vec = pose.rotations[bone];
        expect(vec).toHaveLength(3);
        for (const v of vec) {
          expect(Number.isFinite(v)).toBe(true);
        }
      }
      const proj = projectPoseSkeleton(pose.rotations, pose.category);
      expect(Number.isFinite(proj.head[0])).toBe(true);
      expect(Number.isFinite(proj.head[1])).toBe(true);
      expect(proj.segments.length).toBe(10);
    }
  });

  it('preserves reclining category during JSON pose import', () => {
    const json = JSON.stringify({
      poses: [
        {
          name: 'テスト寝姿',
          category: 'reclining',
          tags: ['寝姿'],
          rotations: PRESET_POSES[0].rotations,
        },
      ],
    });
    const imported = parseImportedPosesJson(json);
    expect(imported).toHaveLength(1);
    expect(imported[0].category).toBe('reclining');
  });
});
