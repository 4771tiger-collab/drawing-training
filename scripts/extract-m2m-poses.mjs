import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const CACHE_DIR = path.resolve('.cache/m2m-anims');
const MANNEQUIN_PATH = path.resolve('public/models/mannequin-male.glb');
const OUTPUT_PATH = path.resolve('src/data/presetPoses.ts');
const BASE_URL = 'https://raw.githubusercontent.com/Mesh2Motion/mesh2motion-app/main/static/assets/human/animations';

const POSE_SPECS = [
  // 1. Standing (12)
  { id: 'preset-idle-a', file: 'idle-a.glb', name: '自然なコントラポスト立ち', category: 'standing', tags: ['立ち', '重心', '基本', 'コントラポスト'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-idle-listening', file: 'idle-listening.glb', name: '片足重心の傾聴立ち', category: 'standing', tags: ['立ち', 'リラックス', '自然'], handPose: 'grace', pick: 'mid' },
  { id: 'preset-arms-crossed', file: 'idle-foldarms.glb', name: '自然な腕組み立ち', category: 'standing', tags: ['立ち', '腕組み', '人物'], handPose: 'grip', pick: 'mid' },
  { id: 'preset-idle-rail', file: 'idle-rail.glb', name: '手すりにもたれる立ち姿', category: 'standing', tags: ['立ち', 'もたれる', 'リラックス'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-idle-phone', file: 'idle-talkingphone.glb', name: 'スマホ通話の立ち姿', category: 'standing', tags: ['立ち', '日常', 'スマホ'], handPose: 'grip', pick: 'mid' },
  { id: 'preset-idle-talking', file: 'idle-talking.glb', name: '会話ジェスチャー立ち', category: 'standing', tags: ['立ち', '会話', 'ジェスチャー'], handPose: 'grace', pick: 'mid' },
  { id: 'preset-walk-relaxed', file: 'walk-relaxed.glb', name: 'リラックスした歩き', category: 'standing', tags: ['歩き', '日常', '全身'], handPose: 'relaxed', pick: 'max-stride' },
  { id: 'preset-walk-model', file: 'walk-female.glb', name: 'モデル風ウォーキング', category: 'standing', tags: ['歩き', 'モデル', 'ファッション'], handPose: 'grace', pick: 'max-stride' },
  { id: 'preset-walk-carry', file: 'walk-carry.glb', name: '荷物を抱えて歩く', category: 'standing', tags: ['歩き', '日常', '重心'], handPose: 'grip', pick: 'max-stride' },
  { id: 'preset-walk-texting', file: 'texting-walk.glb', name: '歩きスマホ', category: 'standing', tags: ['歩き', '日常', 'スマホ'], handPose: 'grip', pick: 'max-stride' },
  { id: 'preset-tired-hunched', file: 'tired-hunched.glb', name: '疲れて肩を落とす立ち姿', category: 'standing', tags: ['立ち', '猫背', '感情'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-bow', file: 'bow.glb', name: '丁寧なお辞儀', category: 'standing', tags: ['立ち', '礼', '前屈'], handPose: 'relaxed', pick: { ratio: 0.45 } },

  // 2. Action (18)
  { id: 'preset-sprint', file: 'sprint.glb', name: '全力スプリント', category: 'action', tags: ['走る', 'アクション', '躍動感'], handPose: 'fist', pick: 'max-stride' },
  { id: 'preset-jog', file: 'jog.glb', name: '軽快なジョギング', category: 'action', tags: ['走る', 'スポーツ', '全身'], handPose: 'relaxed', pick: 'max-stride' },
  { id: 'preset-run-stealth', file: 'run-stealth.glb', name: '低い前傾ダッシュ', category: 'action', tags: ['走る', '前傾', '忍び'], handPose: 'open', pick: 'max-stride' },
  { id: 'preset-jump-air', file: 'jump-air.glb', name: 'ダイナミック空中ジャンプ', category: 'action', tags: ['ジャンプ', '空中', 'アクション'], handPose: 'open', pick: 'max-hands-high' },
  { id: 'preset-ninjajump', file: 'ninjajump-idle.glb', name: '空中滞空ポーズ', category: 'action', tags: ['ジャンプ', '空中', 'アクション'], handPose: 'grace', pick: 'mid' },
  { id: 'preset-hero-landing', file: 'land-three-point.glb', name: '3点ヒーロー着地', category: 'action', tags: ['しゃがみ', '着地', '構え'], handPose: 'fist', pick: 'min-hips' },
  { id: 'preset-archery', file: 'bow-release.glb', name: '弓を引き絞る', category: 'action', tags: ['弓', '構え', '肩'], handPose: 'grip', pick: { ratio: 0.08 } },
  { id: 'preset-overhand-throw', file: 'overhandthrow.glb', name: '全力オーバースロー投球', category: 'action', tags: ['スポーツ', '投げる', 'ひねり'], handPose: 'grip', pick: { ratio: 0.42 } },
  { id: 'preset-spear-throw', file: 'spear-throw.glb', name: '槍投げフォーム', category: 'action', tags: ['スポーツ', '投げる', 'アクション'], handPose: 'grip', pick: { ratio: 0.38 } },
  { id: 'preset-golf-drive', file: 'golf-drive.glb', name: 'フルスイング回旋', category: 'action', tags: ['スポーツ', 'ひねり', 'スイング'], handPose: 'grip', pick: { ratio: 0.55 } },
  { id: 'preset-fighting-idle', file: 'fighting-idle.glb', name: 'ボクシング・格闘構え', category: 'action', tags: ['格闘', '構え', 'アクション'], handPose: 'fist', pick: 'mid' },
  { id: 'preset-punch-cross', file: 'punch-cross.glb', name: '右クロスパンチ', category: 'action', tags: ['格闘', 'パンチ', 'パース'], handPose: 'fist', pick: 'max-reach' },
  { id: 'preset-melee-hook', file: 'melee-hook.glb', name: '大振りフックパンチ', category: 'action', tags: ['格闘', 'パンチ', 'ひねり'], handPose: 'fist', pick: { ratio: 0.45 } },
  { id: 'preset-kick-roundhouse', file: 'kick-roundhouse.glb', name: '回し蹴り・ハイキック', category: 'action', tags: ['蹴り', '格闘', 'バランス'], handPose: 'fist', pick: 'max-kick' },
  { id: 'preset-kick-side', file: 'kick-side.glb', name: 'サイドキック・横蹴り', category: 'action', tags: ['蹴り', '格闘', '横向き'], handPose: 'fist', pick: 'max-kick' },
  { id: 'preset-overhead-slam', file: 'two-handed-overhead-slam.glb', name: '両手剣の振りかぶり', category: 'action', tags: ['剣', '武器', '構え'], handPose: 'grip', pick: 'max-hands-high' },
  { id: 'preset-horizontal-swing', file: 'two-handed-horizontal-swing.glb', name: '水平薙ぎ払い', category: 'action', tags: ['剣', '武器', 'ひねり'], handPose: 'grip', pick: { ratio: 0.45 } },
  { id: 'preset-dual-slash', file: 'dual-wield-cross-slash.glb', name: '二刀流クロス斬り', category: 'action', tags: ['剣', 'アクション', '交差'], handPose: 'grip', pick: { ratio: 0.42 } },

  // 3. Sitting & Kneeling (10)
  { id: 'preset-sitting-idle', file: 'sitting-idle.glb', name: '椅子に自然体で座る', category: 'sitting', tags: ['座り', '日常', 'リラックス'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-sitting-talking', file: 'sitting-talking.glb', name: '座って会話する', category: 'sitting', tags: ['座り', '会話', '日常'], handPose: 'grace', pick: 'mid' },
  { id: 'preset-sitting-writing', file: 'sitting-writing.glb', name: '机に向かって書く・作業', category: 'sitting', tags: ['座り', 'デスク', '作業'], handPose: 'grip', pick: 'mid' },
  { id: 'preset-guitar-playing', file: 'guitar-playing.glb', name: 'ギター演奏の座り姿', category: 'sitting', tags: ['座り', '楽器', '趣味'], handPose: 'grip', pick: 'mid' },
  { id: 'preset-sit-ground', file: 'sit-ground-idle.glb', name: '床にリラックスして座る', category: 'sitting', tags: ['座り', '床', 'リラックス'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-sit-crying', file: 'sit-ground-crying.glb', name: '膝を抱えて座る', category: 'sitting', tags: ['座り', '体育座り', '感情'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-meditate', file: 'meditate.glb', name: 'あぐら・瞑想座り', category: 'sitting', tags: ['座り', 'あぐら', '床'], handPose: 'grace', pick: 'mid' },
  { id: 'preset-kneel', file: 'kneel.glb', name: '片膝立ち（英雄ポーズ）', category: 'sitting', tags: ['膝立ち', '構え', '人物'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-tired-kneeling', file: 'tired-kneeling.glb', name: '膝をついて息をつく', category: 'sitting', tags: ['膝立ち', '疲労', '前傾'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-crouch-idle', file: 'crouch-idle.glb', name: '低いしゃがみ待機', category: 'sitting', tags: ['しゃがみ', '構え', '重心'], handPose: 'relaxed', pick: 'mid' },

  // 4. Gesture / Expression (8)
  { id: 'preset-pick-up', file: 'pick-up.glb', name: '床の物を拾い上げる', category: 'gesture', tags: ['前屈', '日常', '重心'], handPose: 'open', pick: 'min-hips' },
  { id: 'preset-push', file: 'push.glb', name: '重い物を全身で押す', category: 'gesture', tags: ['押す', '重心', '力'], handPose: 'open', pick: 'mid' },
  { id: 'preset-rope-pull', file: 'rope-pull.glb', name: 'ロープを後ろへ引っ張る', category: 'gesture', tags: ['引く', '重心', '力'], handPose: 'grip', pick: 'mid' },
  { id: 'preset-victory-fist', file: 'victory-fist-pump.glb', name: '勝利のガッツポーズ', category: 'gesture', tags: ['喜び', 'ガッツポーズ', '感情'], handPose: 'fist', pick: 'max-hands-high' },
  { id: 'preset-cheer-arms', file: 'cheer-two-arms.glb', name: '両手を挙げて歓喜', category: 'gesture', tags: ['喜び', '伸び', 'シルエット'], handPose: 'open', pick: 'max-hands-high' },
  { id: 'preset-confused', file: 'confused.glb', name: '首をかしげて考え込む', category: 'gesture', tags: ['考える', 'ジェスチャー', '表現'], handPose: 'grace', pick: 'mid' },
  { id: 'preset-two-hand-blast', file: 'two-hand-blast.glb', name: '両手を前に突き出す強パース', category: 'gesture', tags: ['パース', '突き出す', 'アクション'], handPose: 'open', pick: 'max-reach' },
  { id: 'preset-hit-knockback', file: 'hit-knockback.glb', name: '衝撃でのけぞる', category: 'gesture', tags: ['のけぞり', '反り', '表現'], handPose: 'open', pick: { ratio: 0.35 } },

  // 5. Reclining / Floor / Hang (8)
  { id: 'preset-sleeping', file: 'sleeping.glb', name: '仰向けに眠る（リラックス）', category: 'reclining', tags: ['寝姿', '仰向け', '床'], handPose: 'relaxed', pick: 'mid' },
  { id: 'preset-lay-to-idle', file: 'laytoidle.glb', name: '床から片手で起き上がる', category: 'reclining', tags: ['寝姿', '起き上がり', '床'], handPose: 'open', pick: { ratio: 0.32 } },
  { id: 'preset-pistol-prone', file: 'pistol-prone.glb', name: 'うつ伏せ構え', category: 'reclining', tags: ['寝姿', 'うつ伏せ', '床'], handPose: 'grip', pick: 'mid' },
  { id: 'preset-pushup', file: 'pushup.glb', name: '腕立て・プランク支持', category: 'reclining', tags: ['床', '腕立て', '全身'], handPose: 'open', pick: 'min-hips' },
  { id: 'preset-crawl', file: 'crawl.glb', name: '四つん這い', category: 'reclining', tags: ['床', '四つん這い', '俯瞰'], handPose: 'open', pick: 'max-stride' },
  { id: 'preset-death-prone', file: 'death-a.glb', name: '床にうつ伏せに倒れる', category: 'reclining', tags: ['寝姿', '俯瞰', '床'], handPose: 'relaxed', pick: 'end' },
  { id: 'preset-death-supine', file: 'death-b.glb', name: '仰向けに倒れる', category: 'reclining', tags: ['寝姿', '仰向け', '俯瞰'], handPose: 'relaxed', pick: 'end' },
  { id: 'preset-ledge-hang', file: 'ledge-hang.glb', name: '崖・バーにぶら下がる', category: 'reclining', tags: ['ぶら下がり', '伸展', '背中'], handPose: 'grip', pick: 'mid' },
];

function loadNodesOnly(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const nodes = (gltf.nodes || []).map((n, i) => {
    const o = new THREE.Object3D();
    o.name = n.name || `node_${i}`;
    if (n.matrix) {
      o.matrix.fromArray(n.matrix);
      o.matrix.decompose(o.position, o.quaternion, o.scale);
    } else {
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation);
      if (n.scale) o.scale.fromArray(n.scale);
    }
    return o;
  });
  (gltf.nodes || []).forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const root = new THREE.Group();
  (gltf.scenes?.[0]?.nodes || [0]).forEach((i) => root.add(nodes[i]));
  return root;
}

function quatFromYAndXHint(yHint, xHint) {
  const y = yHint.clone().normalize();
  let z = new THREE.Vector3().crossVectors(xHint, y);
  if (z.lengthSq() < 1e-6) {
    const alt = Math.abs(y.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    z = new THREE.Vector3().crossVectors(alt, y);
  }
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

function computeBindSpaces(root) {
  root.updateMatrixWorld(true);
  const map = new Map();
  root.traverse((o) => {
    if (o.name) map.set(o.name, o);
  });
  const slots = {
    hips: 'pelvis',
    spine01: 'spine_01',
    spine02: 'spine_02',
    spine03: 'spine_03',
    neck: 'neck_01',
    head: 'head',
    leftShoulder: 'clavicle_l',
    leftUpperArm: 'upperarm_l',
    leftLowerArm: 'lowerarm_l',
    leftHand: 'hand_l',
    rightShoulder: 'clavicle_r',
    rightUpperArm: 'upperarm_r',
    rightLowerArm: 'lowerarm_r',
    rightHand: 'hand_r',
    leftUpperLeg: 'thigh_l',
    leftLowerLeg: 'calf_l',
    leftFoot: 'foot_l',
    leftToe: 'ball_l',
    rightUpperLeg: 'thigh_r',
    rightLowerLeg: 'calf_r',
    rightFoot: 'foot_r',
    rightToe: 'ball_r',
  };

  const bPos = {};
  const bQuat = {};
  const sp = {};
  for (const [k, name] of Object.entries(slots)) {
    const o = map.get(name);
    if (!o) continue;
    bPos[k] = o.getWorldPosition(new THREE.Vector3());
    bQuat[k] = o.getWorldQuaternion(new THREE.Quaternion());
    sp[k] = new THREE.Quaternion();
  }

  const dir = (a, b) => bPos[b].clone().sub(bPos[a]).normalize();

  for (const [sh, ua, s] of [
    ['leftShoulder', 'leftUpperArm', 1],
    ['rightShoulder', 'rightUpperArm', -1],
  ]) {
    const cDir = dir(sh, ua);
    const cDirXY = new THREE.Vector3(cDir.x, cDir.y, 0).normalize();
    const neutralXY = new THREE.Vector3(s * 0.996, -0.085, 0).normalize();
    sp[sh] = new THREE.Quaternion().setFromUnitVectors(neutralXY, cDirXY);
  }

  for (const [ua, la, ha, sfx, s] of [
    ['leftUpperArm', 'leftLowerArm', 'leftHand', '_l', 1],
    ['rightUpperArm', 'rightLowerArm', 'rightHand', '_r', -1],
  ]) {
    const uDir = dir(ua, la);
    const lDir = dir(la, ha);
    const idx = map.get('index_01' + sfx)?.getWorldPosition(new THREE.Vector3());
    const mid = map.get('middle_01' + sfx)?.getWorldPosition(new THREE.Vector3());
    const pnk = map.get('pinky_01' + sfx)?.getWorldPosition(new THREE.Vector3());
    let handX = null;
    let handDir = lDir;
    if (idx && mid && pnk) {
      handDir = mid.clone().sub(bPos[ha]).normalize();
      const idxToPnk = pnk.clone().sub(idx).normalize();
      const palmIn =
        s === 1
          ? new THREE.Vector3().crossVectors(idxToPnk, handDir).normalize()
          : new THREE.Vector3().crossVectors(handDir, idxToPnk).normalize();
      handX = palmIn.clone().multiplyScalar(-s);
    }
    const cross = new THREE.Vector3().crossVectors(uDir, lDir);
    let hingeX;
    if (cross.length() > 0.12) hingeX = cross.normalize().negate();
    else if (handX) hingeX = handX.clone();
    else {
      const qSw = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
      hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(qSw);
    }
    sp[ua] = quatFromYAndXHint(uDir.clone().negate(), hingeX);
    sp[la] = quatFromYAndXHint(lDir.clone().negate(), handX || hingeX);
    sp[ha] = quatFromYAndXHint(handDir.clone().negate(), handX || hingeX);
  }

  for (const [ul, ll, ft] of [
    ['leftUpperLeg', 'leftLowerLeg', 'leftFoot'],
    ['rightUpperLeg', 'rightLowerLeg', 'rightFoot'],
  ]) {
    sp[ul] = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir(ul, ll));
    sp[ll] = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir(ll, ft));
  }
  return { map, slots, bPos, bQuat, sp };
}

async function fetchAnimBuffer(file) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const localPath = path.join(CACHE_DIR, file);
  if (fs.existsSync(localPath)) {
    return fs.readFileSync(localPath);
  }
  const url = `${BASE_URL}/${file}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  fs.writeFileSync(localPath, buf);
  return buf;
}

function chooseBestTime(clip, m2mRoot, map, pick) {
  const dur = clip.duration;
  if (typeof pick === 'object' && pick !== null && 'ratio' in pick) {
    return dur * pick.ratio;
  }
  if (pick === 'mid') return dur * 0.5;
  if (pick === 'end') return dur * 0.96;

  const mixer = new THREE.AnimationMixer(m2mRoot);
  const action = mixer.clipAction(clip);
  action.play();

  const SAMPLES = 30;
  let bestTime = dur * 0.5;
  let bestScore = -Infinity;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const vD = new THREE.Vector3();

  for (let i = 0; i <= SAMPLES; i++) {
    const t = (i / SAMPLES) * dur * 0.96;
    mixer.setTime(t);
    m2mRoot.updateMatrixWorld(true);

    map.get('foot_l').getWorldPosition(vA);
    map.get('foot_r').getWorldPosition(vB);
    map.get('hand_l').getWorldPosition(vC);
    map.get('hand_r').getWorldPosition(vD);
    const pel = map.get('pelvis').getWorldPosition(new THREE.Vector3());

    let score = 0;
    if (pick === 'max-stride') {
      score = Math.abs(vA.z - vB.z) + 0.35 * Math.abs(vC.z - vD.z);
    } else if (pick === 'max-kick') {
      score = Math.max(vA.y, vB.y);
    } else if (pick === 'max-reach') {
      score = Math.max(vC.z, vD.z);
    } else if (pick === 'min-hips') {
      score = -pel.y;
    } else if (pick === 'max-hands-high') {
      score = (vC.y + vD.y) * 0.5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestTime = t;
    }
  }
  return bestTime;
}

function toLocalEulerArr(parentWorldQ, targetWorldQ) {
  const localQ = parentWorldQ.clone().invert().multiply(targetWorldQ).normalize();
  const e = new THREE.Euler().setFromQuaternion(localQ, 'XYZ');
  return [
    Math.round(e.x * 10000) / 10000,
    Math.round(e.y * 10000) / 10000,
    Math.round(e.z * 10000) / 10000,
  ];
}

function advanceQuat(parentWorldQ, eulerArr) {
  return parentWorldQ
    .clone()
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...eulerArr, 'XYZ')));
}

async function main() {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const m2mBuf = fs.readFileSync(MANNEQUIN_PATH);
  const extracted = [];

  for (const spec of POSE_SPECS) {
    const animBuf = await fetchAnimBuffer(spec.file);
    const animGltf = await loader.parseAsync(
      animBuf.buffer.slice(animBuf.byteOffset, animBuf.byteOffset + animBuf.byteLength),
      '',
    );
    const clip = animGltf.animations[0];
    if (!clip) throw new Error(`No animation clip in ${spec.file}`);

    const m2mRoot = loadNodesOnly(m2mBuf);
    const srcBind = computeBindSpaces(m2mRoot);

    const sampleTime = chooseBestTime(clip, m2mRoot, srcBind.map, spec.pick);
    const mixer = new THREE.AnimationMixer(m2mRoot);
    mixer.clipAction(clip).play();
    mixer.setTime(sampleTime);
    m2mRoot.updateMatrixWorld(true);

    const targetWorldQ = {};
    for (const [k, name] of Object.entries(srcBind.slots)) {
      const o = srcBind.map.get(name);
      if (!o) continue;
      const actualQ = o.getWorldQuaternion(new THREE.Quaternion());
      targetWorldQ[k] = actualQ
        .clone()
        .multiply(srcBind.bQuat[k].clone().invert())
        .multiply(srcBind.sp[k])
        .normalize();
    }

    const r = {};
    const idQ = new THREE.Quaternion();
    r.hips = toLocalEulerArr(idQ, targetWorldQ.hips);
    const qHips = advanceQuat(idQ, r.hips);

    r.spine = toLocalEulerArr(qHips, targetWorldQ.spine01);
    const qSpine = advanceQuat(qHips, r.spine);

    r.chest = toLocalEulerArr(qSpine, targetWorldQ.spine03);
    const qChest = advanceQuat(qSpine, r.chest);

    r.neck = toLocalEulerArr(qChest, targetWorldQ.neck);
    const qNeck = advanceQuat(qChest, r.neck);

    r.head = toLocalEulerArr(qNeck, targetWorldQ.head);

    r.leftShoulder = toLocalEulerArr(qChest, targetWorldQ.leftShoulder);
    const qLSh = advanceQuat(qChest, r.leftShoulder);
    r.leftUpperArm = toLocalEulerArr(qLSh, targetWorldQ.leftUpperArm);
    const qLUA = advanceQuat(qLSh, r.leftUpperArm);
    r.leftLowerArm = toLocalEulerArr(qLUA, targetWorldQ.leftLowerArm);
    const qLLA = advanceQuat(qLUA, r.leftLowerArm);
    r.leftHand = toLocalEulerArr(qLLA, targetWorldQ.leftHand);

    r.rightShoulder = toLocalEulerArr(qChest, targetWorldQ.rightShoulder);
    const qRSh = advanceQuat(qChest, r.rightShoulder);
    r.rightUpperArm = toLocalEulerArr(qRSh, targetWorldQ.rightUpperArm);
    const qRUA = advanceQuat(qRSh, r.rightUpperArm);
    r.rightLowerArm = toLocalEulerArr(qRUA, targetWorldQ.rightLowerArm);
    const qRLA = advanceQuat(qRUA, r.rightLowerArm);
    r.rightHand = toLocalEulerArr(qRLA, targetWorldQ.rightHand);

    r.leftUpperLeg = toLocalEulerArr(qHips, targetWorldQ.leftUpperLeg);
    const qLUL = advanceQuat(qHips, r.leftUpperLeg);
    r.leftLowerLeg = toLocalEulerArr(qLUL, targetWorldQ.leftLowerLeg);
    const qLLL = advanceQuat(qLUL, r.leftLowerLeg);
    r.leftFoot = toLocalEulerArr(qLLL, targetWorldQ.leftFoot);

    r.rightUpperLeg = toLocalEulerArr(qHips, targetWorldQ.rightUpperLeg);
    const qRUL = advanceQuat(qHips, r.rightUpperLeg);
    r.rightLowerLeg = toLocalEulerArr(qRUL, targetWorldQ.rightLowerLeg);
    const qRLL = advanceQuat(qRUL, r.rightLowerLeg);
    r.rightFoot = toLocalEulerArr(qRLL, targetWorldQ.rightFoot);

    extracted.push({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      tags: spec.tags,
      handPose: spec.handPose,
      rotations: r,
    });
    console.log(`Extracted [${extracted.length}/${POSE_SPECS.length}] ${spec.id} (${spec.file} @ ${sampleTime.toFixed(2)}s)`);
  }

  const lines = [
    `import type { BoneRotations, HandPosePreset, PoseItem } from '../types/pose';`,
    ``,
    `// Auto-extracted from Mesh2Motion (CC0 1.0) human animations via scripts/extract-m2m-poses.mjs`,
    `function makeMotionPose(`,
    `  id: string,`,
    `  name: string,`,
    `  category: PoseItem['category'],`,
    `  tags: string[],`,
    `  handPose: HandPosePreset,`,
    `  rotations: BoneRotations,`,
    `): PoseItem {`,
    `  return {`,
    `    id,`,
    `    name,`,
    `    category,`,
    `    tags,`,
    `    handPose,`,
    `    rotations,`,
    `    createdAt: 0,`,
    `    isPreset: true,`,
    `  };`,
    `}`,
    ``,
    `export const PRESET_POSES: PoseItem[] = [`,
  ];

  for (const item of extracted) {
    lines.push(
      `  makeMotionPose(${JSON.stringify(item.id)}, ${JSON.stringify(item.name)}, ${JSON.stringify(item.category)}, ${JSON.stringify(item.tags)}, ${JSON.stringify(item.handPose)}, ${JSON.stringify(item.rotations)}),`,
    );
  }
  lines.push(`];`, ``);

  fs.writeFileSync(OUTPUT_PATH, lines.join('\n'), 'utf8');
  console.log(`Wrote ${extracted.length} natural poses to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
