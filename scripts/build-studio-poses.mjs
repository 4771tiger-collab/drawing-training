/**
 * Builds the classic figure-drawing poses that no motion clip provides into src/data/studioPoses.ts.
 *
 *   node scripts/build-studio-poses.mjs
 *
 * Every pose is described the way one would direct a model: where the pelvis is and how it tilts, where
 * feet and hands are planted, and which way knees and elbows point. Two-bone IK turns that into the
 * 19 joint rotations of the app. Metres and degrees; the model faces +Z and its left side is +X.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const OUTPUT_PATH = path.resolve('src/data/studioPoses.ts');
const DEG = Math.PI / 180;

// Joint layout of the realistic body in its neutral pose
const BODY = {
  spine: [0, 0.078, -0.038],
  chest: [0, 0.136, 0.017],
  neck: [0, 0.319, 0.014],
  clavicle: [0.023, 0.247, 0.031],
  upperArm: [0.154, -0.022, -0.003],
  armLengths: [0.241, 0.24],
  hip: [0.101, -0.009, -0.007],
  legLengths: [0.393, 0.417],
  ankleHeight: 0.067,
  ball: [0.006, -0.059, 0.116],
};
// Same rule as CLAVICLE_RHYTHM in src/lib/humanoidRig.ts
const CLAVICLE = [[-Math.PI / 2, -0.17], [-0.84, -0.06], [0, 0.14], [Math.PI / 2, 0.52]];

const CURLS = {
  relaxed: [0.15, 0.2, 0.2, 0.25, 0.3, 0.2, 0.3, 0.35, 0.25, 0.35, 0.4, 0.3, 0.4, 0.45, 0.3],
  soft: [0.1, 0.1, 0.1, 0.05, 0.15, 0.1, 0.2, 0.25, 0.15, 0.25, 0.3, 0.2, 0.15, 0.2, 0.1],
  flat: [0, 0.05, 0, 0, 0.02, 0, 0, 0.02, 0, 0, 0.02, 0, 0, 0.02, 0],
  fist: [0.45, 0.6, 0.6, 1.4, 1.5, 1.1, 1.45, 1.55, 1.1, 1.45, 1.55, 1.1, 1.4, 1.5, 1.1],
  clasp: [0.3, 0.3, 0.2, 0.75, 0.6, 0.3, 0.8, 0.65, 0.3, 0.8, 0.65, 0.3, 0.75, 0.6, 0.3],
};

const V = (a) => new THREE.Vector3(...a);
const quat = ([x, y, z]) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, 'XYZ'));
/** Turn (yaw), then tilt forward (pitch), then lean sideways (roll) */
const heading = ([pitch, yaw, roll]) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * DEG, yaw * DEG, roll * DEG, 'YXZ'));
const perp = (v, axis) => v.clone().addScaledVector(axis, -v.dot(axis));

/** Orientation whose -Y points along `down` and whose +Z leans towards `front`. */
function frame(down, front) {
  const y = down.clone().normalize().negate();
  let z = perp(front, y);
  if (z.lengthSq() < 1e-6) z = perp(new THREE.Vector3(0, 0.01, 1), y);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

function twoBone(root, target, [a, b], pole) {
  const to = target.clone().sub(root);
  const d = THREE.MathUtils.clamp(to.length(), Math.abs(a - b) + 0.02, (a + b) * 0.9995);
  const dir = to.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const side = perp(pole, dir).normalize();
  const mid = root
    .clone()
    .addScaledVector(dir, along)
    .addScaledVector(side, Math.sqrt(Math.max(0, a * a - along * along)));
  return { mid, end: root.clone().addScaledVector(dir, d) };
}

function clavicleLift(elevation) {
  for (let i = 1; i < CLAVICLE.length; i++) {
    const [x1, y1] = CLAVICLE[i];
    if (elevation <= x1 || i === CLAVICLE.length - 1) {
      const [x0, y0] = CLAVICLE[i - 1];
      return y0 + (y1 - y0) * THREE.MathUtils.clamp((elevation - x0) / (x1 - x0), 0, 1);
    }
  }
  return 0;
}

function solve(spec) {
  const world = {};
  const at = {};
  const hipsPos = V(spec.hips.at);
  world.hips = heading(spec.hips.rot ?? [0, 0, 0]);
  at.spine = hipsPos.clone().add(V(BODY.spine).applyQuaternion(world.hips));
  world.spine = world.hips.clone().multiply(quat(spec.spine ?? [0, 0, 0]));
  at.chest = at.spine.clone().add(V(BODY.chest).applyQuaternion(world.spine));
  world.chest = world.spine.clone().multiply(quat(spec.chest ?? [0, 0, 0]));
  at.neck = at.chest.clone().add(V(BODY.neck).applyQuaternion(world.chest));
  world.neck = world.chest.clone().multiply(quat(spec.neck ?? [0, 0, 0]));
  world.head = world.neck.clone().multiply(quat(spec.head ?? [0, 0, 0]));

  const arm = (side, s, a) => {
    const name = (part) => `${side}${part}`;
    const clav = at.chest.clone().add(V([s * BODY.clavicle[0], BODY.clavicle[1], BODY.clavicle[2]]).applyQuaternion(world.chest));
    world[name('Shoulder')] = world.chest.clone().multiply(quat(a.shrug ?? [0, 0, 0]));
    const local = a.space === 'chest';
    const place = (v) => (local ? V(v).applyQuaternion(world.chest) : V(v));
    let lift = 0;
    let root;
    let sol;
    for (let i = 0; i < 8; i++) {
      const offset = V([s * BODY.upperArm[0], BODY.upperArm[1], BODY.upperArm[2]])
        .applyAxisAngle(new THREE.Vector3(0, 0, 1), s * lift)
        .applyQuaternion(world[name('Shoulder')]);
      root = clav.clone().add(offset);
      const target = local ? root.clone().add(place(a.hand)) : V(a.hand);
      sol = twoBone(root, target, BODY.armLengths, place(a.elbow));
      const dir = sol.mid.clone().sub(root).normalize().applyQuaternion(world.chest.clone().invert());
      lift = clavicleLift(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)));
    }
    const upper = sol.mid.clone().sub(root).normalize();
    const lower = sol.end.clone().sub(sol.mid).normalize();
    // The forearm folds away from the elbow's pole direction
    const fold = perp(lower, upper).lengthSq() > 1e-4 ? perp(lower, upper) : place(a.elbow).negate();
    world[name('UpperArm')] = frame(upper, fold);
    const bend = upper.angleTo(lower);
    let fore = world[name('UpperArm')]
      .clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -bend));
    let hand;
    if (a.palm) {
      const fingers = a.fingers ? place(a.fingers).normalize() : lower;
      const x = perp(place(a.palm), fingers).normalize().multiplyScalar(-s);
      const y = fingers.clone().negate();
      const z = new THREE.Vector3().crossVectors(x, y);
      hand = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      const rel = fore.clone().invert().multiply(hand);
      if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
      const roll = THREE.MathUtils.clamp(2 * Math.atan2(rel.y, rel.w), -1.6, 1.6);
      fore = fore.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll));
    } else {
      fore = fore.multiply(quat([0, a.roll ?? 0, 0]));
      hand = fore.clone().multiply(quat(a.wrist ?? [0, 0, 0]));
    }
    world[name('LowerArm')] = fore;
    world[name('Hand')] = hand;
    at[name('Shoulder')] = root;
    at[name('Elbow')] = sol.mid;
    at[name('Wrist')] = sol.end;
  };
  arm('left', 1, spec.L.arm);
  arm('right', -1, spec.R.arm);

  const leg = (side, s, l) => {
    const name = (part) => `${side}${part}`;
    const root = hipsPos.clone().add(V([s * BODY.hip[0], BODY.hip[1], BODY.hip[2]]).applyQuaternion(world.hips));
    const footQ = l.foot ? heading(l.foot) : null;
    let ankle;
    if (l.ball) {
      ankle = V([l.ball[0], 0.008, l.ball[1]]).sub(V([s * BODY.ball[0], BODY.ball[1], BODY.ball[2]]).applyQuaternion(footQ));
    } else {
      ankle = V(l.ankle);
    }
    const sol = twoBone(root, ankle, BODY.legLengths, V(l.knee));
    const upper = sol.mid.clone().sub(root).normalize();
    const lower = sol.end.clone().sub(sol.mid).normalize();
    const front = perp(lower, upper).lengthSq() > 1e-4 ? perp(lower, upper).negate() : V(l.knee);
    world[name('UpperLeg')] = frame(upper, front);
    world[name('LowerLeg')] = world[name('UpperLeg')]
      .clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), upper.angleTo(lower)));
    world[name('Foot')] = footQ ?? world[name('LowerLeg')].clone().multiply(quat([l.point ?? 20, 0, 0]));
    at[name('Hip')] = root;
    at[name('Knee')] = sol.mid;
    at[name('Ankle')] = sol.end;
    const gap = ankle.distanceTo(sol.end);
    if (gap > 0.02) console.warn(`  ${spec.id}: ${side} foot is ${(gap * 100).toFixed(0)} cm out of reach`);
  };
  leg('left', 1, spec.L.leg);
  leg('right', -1, spec.R.leg);

  const parent = {
    spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
    leftShoulder: 'chest', leftUpperArm: 'leftShoulder', leftLowerArm: 'leftUpperArm', leftHand: 'leftLowerArm',
    rightShoulder: 'chest', rightUpperArm: 'rightShoulder', rightLowerArm: 'rightUpperArm', rightHand: 'rightLowerArm',
    leftUpperLeg: 'hips', leftLowerLeg: 'leftUpperLeg', leftFoot: 'leftLowerLeg',
    rightUpperLeg: 'hips', rightLowerLeg: 'rightUpperLeg', rightFoot: 'rightLowerLeg',
  };
  const rotations = {};
  for (const bone of ['hips', ...Object.keys(parent)]) {
    const local = parent[bone] ? world[parent[bone]].clone().invert().multiply(world[bone]) : world[bone];
    const e = new THREE.Euler().setFromQuaternion(local.normalize(), 'XYZ');
    rotations[bone] = [e.x, e.y, e.z].map((v) => Number(v.toFixed(4)));
  }
  return { rotations, at };
}

const HANG = (s) => ({ space: 'chest', hand: [s * 0.06, -0.47, 0.04], elbow: [s * 0.3, 0, -1] });
const flat = (x, z, yaw = 0, knee) => ({ ball: [x, z], foot: [0, yaw, 0], knee: knee ?? [Math.sin(yaw * DEG), 0, Math.cos(yaw * DEG)] });

const { POSES } = await import('./studio-pose-specs.mjs');
const built = POSES({ HANG, flat }).map((spec) => {
  const { rotations, at } = solve(spec);
  if (process.argv.includes('--joints')) {
    console.log(spec.id, Object.entries(at).map(([k, v]) => `${k} ${v.toArray().map((n) => n.toFixed(2)).join(',')}`).join(' | '));
  }
  const curls = (key) => (Array.isArray(key) ? key : CURLS[key ?? 'relaxed']);
  const detail = { fingers: { left: curls(spec.L.arm.curl), right: curls(spec.R.arm.curl) } };
  if (spec.lift) detail.lift = spec.lift;
  if (spec.prop) detail.prop = spec.prop;
  return { id: `studio-${spec.id}`, name: spec.name, category: spec.category, tags: spec.tags, detail, rotations };
});

fs.writeFileSync(
  OUTPUT_PATH,
  [
    `import type { PoseItem } from '../types/pose';`,
    ``,
    `// Generated by scripts/build-studio-poses.mjs from scripts/studio-pose-specs.mjs.`,
    `// Do not edit by hand: change the specs and run the script again.`,
    `export const STUDIO_POSES: Array<Pick<PoseItem, 'id' | 'name' | 'category' | 'tags' | 'detail' | 'rotations'>> = [`,
    ...built.map((p) => `  ${JSON.stringify(p)},`),
    `];`,
    ``,
  ].join('\n'),
  'utf8',
);
console.log(`Wrote ${built.length} poses to ${path.relative('.', OUTPUT_PATH)}`);
