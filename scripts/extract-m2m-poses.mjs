/**
 * Extracts still poses from the CC0 Mesh2Motion human animations into src/data/motionPoses.ts.
 *
 *   node scripts/extract-m2m-poses.mjs
 *
 * `at` is the position inside the clip (0..1). Every frame was chosen by eye on a contact sheet
 * (dev/pose-sheet.html), because automatic picks such as "longest stride" land on in-between frames.
 * The rig calibration is the one the app itself uses (src/lib/rigCalibration.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createServer } from 'vite';

const CACHE_DIR = path.resolve('.cache/m2m-anims');
const MANNEQUIN_PATH = path.resolve('public/models/mannequin-male.glb');
const OUTPUT_PATH = path.resolve('src/data/motionPoses.ts');
const BASE_URL =
  'https://raw.githubusercontent.com/Mesh2Motion/mesh2motion-app/main/static/assets/human/animations';

// [id, clip, at, name, category, tags, extras]
const SPECS = [
  // Standing / walking
  ['idle-a', 'idle-a', 0.3, '足を開いて立つ', 'standing', ['立ち', '基本']],
  ['idle-listening', 'idle-listening', 0.5, '腰に手を当てて立つ', 'standing', ['立ち', '片足重心', 'コントラポスト']],
  ['arms-crossed', 'idle-foldarms', 0.5, '腕を組んで立つ', 'standing', ['立ち', '腕組み']],
  ['idle-rail', 'idle-rail', 0.5, '手すりにもたれる', 'standing', ['立ち', 'もたれる', '小道具'], { prop: 'rail' }],
  ['idle-phone', 'idle-talkingphone', 0.5, '電話をしながら立つ', 'standing', ['立ち', '日常']],
  ['idle-talking', 'idle-talking', 0.88, '身ぶりをまじえて話す', 'standing', ['立ち', '会話']],
  ['bow', 'bow', 0.44, '拳を合わせて一礼', 'standing', ['立ち', '礼', '前屈']],
  ['bow-salute', 'bow', 0, '拳を合わせて構える', 'standing', ['立ち', '礼', '武術']],
  ['guitar-playing', 'guitar-playing', 0.5, '立ってギターを弾く', 'standing', ['立ち', '楽器']],
  ['walk-relaxed', 'walk-relaxed', 0.55, 'ゆったり歩く', 'standing', ['歩き', '日常']],
  ['walk-passing', 'walk-relaxed', 0.11, '歩き（足が交差する瞬間）', 'standing', ['歩き', '日常']],
  ['walk-model', 'walk-female', 0.55, 'モデルのように歩く', 'standing', ['歩き', 'ファッション']],
  ['walk-carry', 'walk-carry', 0.55, '荷物を抱えて歩く', 'standing', ['歩き', '日常']],
  ['walk-texting', 'texting-walk', 0.66, 'スマホを見ながら歩く', 'standing', ['歩き', '日常']],

  // Action
  ['sprint', 'sprint', 0.44, '全力疾走', 'action', ['走る', 'スポーツ']],
  ['sprint-drive', 'sprint', 0.98, '全力疾走（踏み込み）', 'action', ['走る', 'スポーツ']],
  ['jog', 'jog', 0.33, 'ジョギング', 'action', ['走る', 'スポーツ']],
  ['jog-contact', 'jog', 0, 'ジョギング（着地）', 'action', ['走る', 'スポーツ']],
  ['run-stealth', 'run-stealth', 0.55, '身をかがめて走る', 'action', ['走る', '前傾']],
  ['jump-air', 'jump-air', 0.5, 'ジャンプ', 'action', ['ジャンプ', '空中'], { lift: 0.35 }],
  ['ninjajump', 'ninjajump-idle', 0.5, '体を丸めて宙を跳ぶ', 'action', ['ジャンプ', '空中'], { lift: 0.5 }],
  ['landing-fall', 'land-three-point', 0.15, '着地の直前', 'action', ['空中', '着地'], { lift: 0.2 }],
  ['landing-brace', 'land-three-point', 0.33, '着地して踏みこらえる', 'action', ['着地', 'しゃがみ']],
  ['hero-landing', 'land-three-point', 0.75, '三点着地', 'action', ['着地', 'しゃがみ']],
  ['archery', 'bow-pull-hold', 0.5, '弓を引きしぼる', 'action', ['弓', '武器', '小道具'], { prop: 'bow' }],
  ['throw-windup', 'overhandthrow', 0.22, '投球（振りかぶり）', 'action', ['投げる', 'スポーツ']],
  ['throw-release', 'overhandthrow', 0.28, '投球（リリース）', 'action', ['投げる', 'スポーツ', 'ひねり']],
  ['overhand-throw', 'overhandthrow', 0.44, '投球（振り切り）', 'action', ['投げる', 'スポーツ', 'ひねり']],
  ['throw-follow', 'overhandthrow', 0.77, '投球の後の低い構え', 'action', ['投げる', 'スポーツ']],
  ['spear-ready', 'spear-throw', 0.33, '槍を構える', 'action', ['投げる', '武器', '小道具'], { prop: 'spear' }],
  ['spear-throw', 'spear-throw', 0.5, '槍を投げる', 'action', ['投げる', '武器', 'ひねり']],
  ['golf-address', 'golf-drive', 0, 'ゴルフ（アドレス）', 'action', ['スポーツ', '小道具'], { prop: 'club' }],
  ['golf-top', 'golf-drive', 0.33, 'ゴルフ（トップ）', 'action', ['スポーツ', 'ひねり', '小道具'], { prop: 'club' }],
  ['golf-drive', 'golf-drive', 0.66, 'ゴルフ（振り抜き）', 'action', ['スポーツ', 'ひねり', '小道具'], { prop: 'club' }],
  ['fighting-idle', 'fighting-idle', 0.5, 'ファイティングポーズ', 'action', ['格闘', '構え']],
  ['punch-windup', 'punch-cross', 0.1, 'パンチの溜め', 'action', ['格闘', '構え']],
  ['punch-cross', 'punch-cross', 0.4, 'ストレートパンチ', 'action', ['格闘', 'パース']],
  ['hook-windup', 'melee-hook', 0.3, 'フックの溜め', 'action', ['格闘', 'ひねり']],
  ['melee-hook', 'melee-hook', 0.57, '低く踏み込んで打つ', 'action', ['格闘', 'ひねり']],
  ['kick-chamber', 'kick-roundhouse', 0.2, '回し蹴り（膝の引き上げ）', 'action', ['格闘', '蹴り', 'バランス']],
  ['kick-roundhouse', 'kick-roundhouse', 0.34, '回し蹴り', 'action', ['格闘', '蹴り', 'バランス']],
  ['kick-side-chamber', 'kick-side', 0.22, '横蹴り（溜め）', 'action', ['格闘', '蹴り', 'バランス']],
  ['kick-side', 'kick-side', 0.36, '横蹴り', 'action', ['格闘', '蹴り', 'バランス']],
  ['overhead-slam', 'two-handed-overhead-slam', 0.3, '両手剣を振りかぶる', 'action', ['剣', '武器', '小道具'], { prop: 'sword' }],
  ['overhead-hit', 'two-handed-overhead-slam', 0.5, '両手剣を振り下ろす', 'action', ['剣', '武器', '小道具'], { prop: 'sword' }],
  ['swing-ready', 'two-handed-horizontal-swing', 0.22, '両手剣を横に構える', 'action', ['剣', '武器', '小道具'], { prop: 'sword' }],
  ['horizontal-swing', 'two-handed-horizontal-swing', 0.5, '両手剣でなぎ払う', 'action', ['剣', '武器', 'ひねり', '小道具'], { prop: 'sword' }],
  ['dual-ready', 'dual-wield-cross-slash', 0.2, '二刀を構える', 'action', ['剣', '武器', '小道具'], { prop: 'swords' }],
  ['dual-slash', 'dual-wield-cross-slash', 0.45, '二刀で斬りつける', 'action', ['剣', '武器', '小道具'], { prop: 'swords' }],
  ['hit-recoil', 'hit-knockback', 0.11, '衝撃を受けて体が折れる', 'action', ['のけぞり', 'リアクション']],
  ['hit-knockback', 'hit-knockback', 0.2, '吹き飛ばされる', 'action', ['のけぞり', '空中', 'リアクション'], { lift: 0.3 }],
  ['stagger', 'death-b', 0.3, 'バランスを崩す', 'action', ['のけぞり', 'リアクション']],

  // Sitting / kneeling
  ['sitting-idle', 'sitting-idle', 0.5, '椅子に座る', 'sitting', ['椅子', '日常', '小道具'], { prop: 'seat' }],
  ['sitting-talking', 'sitting-talking', 0.5, '椅子に座って話す', 'sitting', ['椅子', '会話', '小道具'], { prop: 'seat' }],
  ['sitting-writing', 'sitting-writing', 0.5, '座って書きものをする', 'sitting', ['椅子', '作業', '小道具'], { prop: 'seat' }],
  ['sit-ground', 'sit-ground-idle', 0.5, '床に手をついて座る', 'sitting', ['床', 'リラックス']],
  ['sit-crying', 'sit-ground-crying', 0.5, '床に座って顔を伏せる', 'sitting', ['床', '感情']],
  ['meditate', 'meditate', 0.5, 'あぐらで瞑想する', 'sitting', ['床', 'あぐら']],
  ['kneel', 'kneel', 0.9, '片膝をつく', 'sitting', ['膝立ち']],
  ['tired-kneeling', 'tired-kneeling', 0.5, '膝をついて息をつく', 'sitting', ['膝立ち', '疲労', '前傾']],
  ['collapse', 'death-a', 0.58, '膝から崩れ落ちる', 'sitting', ['膝立ち', 'リアクション']],
  ['crouch-idle', 'crouch-idle', 0.5, '低くしゃがんで構える', 'sitting', ['しゃがみ', '構え']],
  ['pick-up', 'pick-up', 0.4, '床の物を拾う', 'sitting', ['しゃがみ', '日常']],

  // Gesture
  ['confused', 'confused', 0.44, '頭に手をやって困る', 'gesture', ['考える', '感情']],
  ['holding-load', 'pick-up', 0.88, '荷物を持ち上げる', 'gesture', ['持つ', '日常']],
  ['push', 'push', 0.66, '重い物を押す', 'gesture', ['押す', '力']],
  ['rope-pull', 'rope-pull', 0.1, 'ロープを引く', 'gesture', ['引く', '力']],
  ['rope-pull-back', 'rope-pull', 0.9, 'ロープを引き寄せる', 'gesture', ['引く', '力']],
  ['victory-fist', 'victory-fist-pump', 0.9, 'ガッツポーズ', 'gesture', ['喜び', '感情']],
  ['cheer-start', 'cheer-two-arms', 0, '両腕を広げて喜ぶ', 'gesture', ['喜び', '感情']],
  ['cheer-arms', 'cheer-two-arms', 0.55, '両手を挙げて喜ぶ', 'gesture', ['喜び', '感情', '伸び']],
  ['two-hand-blast', 'two-hand-blast', 0.5, '両手を前に突き出す', 'gesture', ['突き出す', 'パース']],

  // Reclining / floor
  ['sleeping', 'sleeping', 0.5, '床で眠る', 'reclining', ['寝姿', '床']],
  ['lying-open', 'death-b', 0.98, 'うつ伏せに倒れる', 'reclining', ['寝姿', 'うつ伏せ', '床']],
  ['lying-fallen', 'death-a', 0.98, '腕を脇につけて倒れ伏す', 'reclining', ['寝姿', 'うつ伏せ', '床']],
  ['lay-flat', 'laytoidle', 0, '床に横たわる', 'reclining', ['寝姿', '床']],
  ['lay-to-idle', 'laytoidle', 0.33, '床から身を起こす', 'reclining', ['床', '起き上がり']],
  ['lay-rising', 'laytoidle', 0.5, '床から立ち上がる', 'reclining', ['床', '起き上がり']],
  ['tired-hunched', 'tired-hunched', 0.5, '床に膝をついてうなだれる', 'reclining', ['床', '疲労', '感情']],
  ['pistol-prone', 'pistol-prone', 0.5, '伏せて構える', 'reclining', ['うつ伏せ', '床', '構え']],
  ['pushup', 'pushup', 0, '腕立て伏せ（上）', 'reclining', ['床', 'スポーツ']],
  ['pushup-low', 'pushup', 0.44, '腕立て伏せ（下）', 'reclining', ['床', 'スポーツ']],
  ['crawl', 'crawl', 0, '匍匐前進', 'reclining', ['床', 'うつ伏せ']],
  ['crawl-reach', 'crawl', 0.33, '匍匐前進（腕を伸ばす）', 'reclining', ['床', 'うつ伏せ']],
  ['ledge-hang', 'ledge-hang', 0.5, '棒にぶら下がる', 'reclining', ['ぶら下がり', '伸び', '小道具'], { prop: 'bar', lift: 0.25 }],
].map(([id, file, at, name, category, tags, extras = {}]) => ({
  id: `preset-${id}`,
  file: `${file}.glb`,
  at,
  name,
  category,
  tags,
  ...extras,
}));

// Parent of each public bone, and the calibrated rig slot that drives it
const PARENT = {
  hips: null,
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  leftShoulder: 'chest',
  leftUpperArm: 'leftShoulder',
  leftLowerArm: 'leftUpperArm',
  leftHand: 'leftLowerArm',
  rightShoulder: 'chest',
  rightUpperArm: 'rightShoulder',
  rightLowerArm: 'rightUpperArm',
  rightHand: 'rightLowerArm',
  leftUpperLeg: 'hips',
  leftLowerLeg: 'leftUpperLeg',
  leftFoot: 'leftLowerLeg',
  rightUpperLeg: 'hips',
  rightLowerLeg: 'rightUpperLeg',
  rightFoot: 'rightLowerLeg',
};
const SLOT_OF = { spine: 'spine01', chest: 'spine03' };
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];

const round = (v, digits) => Number(v.toFixed(digits));

async function readClipBuffer(file) {
  const cached = path.join(CACHE_DIR, file);
  if (fs.existsSync(cached)) return fs.readFileSync(cached);
  const res = await fetch(`${BASE_URL}/${file}`);
  if (!res.ok) throw new Error(`Download failed: ${file} (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cached, buf);
  return buf;
}

/** Drops meshes and images, which GLTFLoader cannot decode outside a browser. */
function nodesOnlyGlb(buf) {
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));
  for (const key of ['meshes', 'materials', 'textures', 'images', 'samplers', 'skins', 'animations']) {
    delete json[key];
  }
  delete json.extensionsRequired;
  delete json.extensionsUsed;
  for (const node of json.nodes) {
    delete node.mesh;
    delete node.skin;
  }
  return JSON.stringify({ asset: json.asset, scene: json.scene, scenes: json.scenes, nodes: json.nodes });
}

const toArrayBuffer = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

function extractRotations(calibration) {
  const { slotBones, boneOffset } = calibration;
  const world = {};
  const rotations = {};
  for (const [bone, parent] of Object.entries(PARENT)) {
    const slot = SLOT_OF[bone] ?? bone;
    const target = slotBones[slot]
      .getWorldQuaternion(new THREE.Quaternion())
      .multiply(boneOffset.get(slot).clone().invert())
      .normalize();
    const parentQ = parent ? world[parent] : new THREE.Quaternion();
    const euler = new THREE.Euler().setFromQuaternion(
      parentQ.clone().invert().multiply(target).normalize(),
      'XYZ',
    );
    rotations[bone] = [round(euler.x, 4), round(euler.y, 4), round(euler.z, 4)];
    world[bone] = parentQ
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations[bone], 'XYZ')));
  }
  return rotations;
}

/** Rotation of every finger joint around its curl axis, thumb to pinky, three joints each. */
function extractCurls(joints) {
  const curls = new Array(15).fill(0);
  for (const joint of joints) {
    const q = joint.bindLocalQ.clone().invert().multiply(joint.bone.quaternion);
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    const along = new THREE.Vector3(q.x, q.y, q.z).dot(joint.curlLocalAxis);
    const angle = THREE.MathUtils.clamp(2 * Math.atan2(along, q.w), -0.35, 1.75);
    curls[FINGERS.indexOf(joint.finger) * 3 + joint.segment] = round(angle, 2);
  }
  return curls;
}

async function main() {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { calibrateRig, resolveFingerJoints } = await vite.ssrLoadModule('/src/lib/rigCalibration.ts');
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const mannequinJson = nodesOnlyGlb(fs.readFileSync(MANNEQUIN_PATH));

    const poses = [];
    for (const spec of SPECS) {
      const clipGltf = await loader.parseAsync(toArrayBuffer(await readClipBuffer(spec.file)), '');
      const clip = clipGltf.animations[0];
      if (!clip) throw new Error(`No animation clip in ${spec.file}`);

      const root = (await loader.parseAsync(mannequinJson, '')).scene;
      const calibration = calibrateRig(root);
      const fingers = {
        left: resolveFingerJoints(calibration.slotBones.leftHand ?? null, '_l', 1),
        right: resolveFingerJoints(calibration.slotBones.rightHand ?? null, '_r', -1),
      };

      const mixer = new THREE.AnimationMixer(root);
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      mixer.setTime(spec.at * clip.duration * 0.999);
      root.updateMatrixWorld(true);

      const detail = {
        fingers: { left: extractCurls(fingers.left), right: extractCurls(fingers.right) },
      };
      if (spec.lift) detail.lift = spec.lift;
      if (spec.prop) detail.prop = spec.prop;
      poses.push({
        id: spec.id,
        name: spec.name,
        category: spec.category,
        tags: spec.tags,
        detail,
        rotations: extractRotations(calibration),
      });
    }

    const lines = [
      `import type { PoseItem } from '../types/pose';`,
      ``,
      `// Generated by scripts/extract-m2m-poses.mjs from the CC0 1.0 Mesh2Motion human animations.`,
      `// Do not edit by hand: change the frame list in the script and run it again.`,
      `export const MOTION_POSES: Array<Pick<PoseItem, 'id' | 'name' | 'category' | 'tags' | 'detail' | 'rotations'>> = [`,
      ...poses.map((p) => `  ${JSON.stringify(p)},`),
      `];`,
      ``,
    ];
    fs.writeFileSync(OUTPUT_PATH, lines.join('\n'), 'utf8');
    console.log(`Wrote ${poses.length} poses to ${path.relative('.', OUTPUT_PATH)}`);
  } finally {
    await vite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
