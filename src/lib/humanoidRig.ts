import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  BoneName,
  BoneRotations,
  HandPosePreset,
  ModelPreset,
  MorphSettings,
  RenderStyle,
  StudioBackground,
} from '../types/pose';
import { BONE_LIST, clamp } from './poseMath';
import { quatFromYAndXHint } from './poseRetargeter';
import { assetUrl } from './assetUrl';
import { buildBlockMannequinScene } from './blockMannequin';

export interface HumanoidVisualOptions {
  renderStyle: RenderStyle;
  studioBackground: StudioBackground;
  silhouette: boolean;
  grayscale: boolean;
  femaleWeight?: number;
}

export interface HumanoidRigInstance {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  interactiveMeshes: THREE.Mesh[];
  guideGroup: THREE.Group;
  hasMorphs: boolean;
  setSelectedBone: (bone: BoneName | null) => void;
  setGuideVisible: (visible: boolean) => void;
  applyPose: (rotations: BoneRotations, handPose: HandPosePreset) => void;
  applyMorphs: (morphs: MorphSettings) => void;
  updateVisuals: (options: HumanoidVisualOptions) => void;
  getBoneWorldPosition: (bone: BoneName, target?: THREE.Vector3) => THREE.Vector3;
  getBoneWorldQuaternion: (bone: BoneName, target?: THREE.Quaternion) => THREE.Quaternion;
  getBoneParentWorldQuaternion: (bone: BoneName, target?: THREE.Quaternion) => THREE.Quaternion;
  updateGroundAndPlumb: () => void;
  dispose: () => void;
}

type InternalSlot =
  | 'hips'
  | 'spine01'
  | 'spine02'
  | 'spine03'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'leftHand'
  | 'rightShoulder'
  | 'rightUpperArm'
  | 'rightLowerArm'
  | 'rightHand'
  | 'leftUpperLeg'
  | 'leftLowerLeg'
  | 'leftFoot'
  | 'leftToe'
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot'
  | 'rightToe';

interface FingerJointRig {
  bone: THREE.Object3D;
  finger: 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
  segment: 0 | 1 | 2;
  bindLocalQ: THREE.Quaternion;
  curlLocalAxis: THREE.Vector3;
}

const BONE_NAME_ALIASES: Record<InternalSlot, string[]> = {
  hips: ['pelvis', 'hips', 'mixamorighips', 'hip', 'root_pelvis'],
  spine01: ['spine_01', 'spine01', 'spine', 'mixamorigspine', 'spine1'],
  spine02: ['spine_02', 'spine02', 'spine1', 'mixamorigspine1'],
  spine03: ['spine_03', 'spine03', 'chest', 'upperchest', 'spine2', 'mixamorigspine2'],
  neck: ['neck_01', 'neck', 'neck1', 'mixamorigneck'],
  head: ['head', 'mixamorighead'],
  leftShoulder: ['clavicle_l', 'leftshoulder', 'shoulder_l', 'mixamorigleftshoulder'],
  leftUpperArm: ['upperarm_l', 'leftupperarm', 'leftarm', 'mixamorigleftarm'],
  leftLowerArm: ['lowerarm_l', 'leftlowerarm', 'leftforearm', 'mixamorigleftforearm'],
  leftHand: ['hand_l', 'lefthand', 'mixamoriglefthand'],
  rightShoulder: ['clavicle_r', 'rightshoulder', 'shoulder_r', 'mixamorigrightshoulder'],
  rightUpperArm: ['upperarm_r', 'rightupperarm', 'rightarm', 'mixamorigrightarm'],
  rightLowerArm: ['lowerarm_r', 'rightlowerarm', 'rightforearm', 'mixamorigrightforearm'],
  rightHand: ['hand_r', 'righthand', 'mixamorigrighthand'],
  leftUpperLeg: ['thigh_l', 'leftupperleg', 'leftupleg', 'mixamorigleftupleg'],
  leftLowerLeg: ['calf_l', 'leftlowerleg', 'leftleg', 'mixamorigleftleg'],
  leftFoot: ['foot_l', 'leftfoot', 'mixamorigleftfoot'],
  leftToe: ['ball_l', 'lefttoebase', 'toe_l', 'lefttoes', 'mixamoriglefttoebase'],
  rightUpperLeg: ['thigh_r', 'rightupperleg', 'rightupleg', 'mixamorigrightupleg'],
  rightLowerLeg: ['calf_r', 'rightlowerleg', 'rightleg', 'mixamorigrightleg'],
  rightFoot: ['foot_r', 'rightfoot', 'mixamorigrightfoot'],
  rightToe: ['ball_r', 'righttoebase', 'toe_r', 'righttoes', 'mixamorigrighttoebase'],
};

const PUBLIC_TO_INTERNAL_SLOT: Record<BoneName, InternalSlot> = {
  hips: 'hips',
  spine: 'spine01',
  chest: 'spine03',
  neck: 'neck',
  head: 'head',
  leftShoulder: 'leftShoulder',
  leftUpperArm: 'leftUpperArm',
  leftLowerArm: 'leftLowerArm',
  leftHand: 'leftHand',
  rightShoulder: 'rightShoulder',
  rightUpperArm: 'rightUpperArm',
  rightLowerArm: 'rightLowerArm',
  rightHand: 'rightHand',
  leftUpperLeg: 'leftUpperLeg',
  leftLowerLeg: 'leftLowerLeg',
  leftFoot: 'leftFoot',
  rightUpperLeg: 'rightUpperLeg',
  rightLowerLeg: 'rightLowerLeg',
  rightFoot: 'rightFoot',
};

const MODEL_URLS: Record<Exclude<ModelPreset, 'custom' | 'blocks'>, string> = {
  realistic: assetUrl('models/human-realistic.glb'),
  ecorche: assetUrl('models/ecorche-rigged.glb'),
  'mannequin-male': assetUrl('models/mannequin-male.glb'),
  'mannequin-female': assetUrl('models/mannequin-female.glb'),
};

interface JointsSidecar {
  morphs?: Record<string, Record<string, [number, number, number]>>;
}

interface AnatomyTextureSet {
  colorMap: THREE.Texture;
  redMap: THREE.Texture;
  normalMap: THREE.Texture;
}

interface MannequinVertexAnatomy {
  colorAttr: THREE.BufferAttribute;
  redAttr: THREE.BufferAttribute;
}

const glbBufferCache = new Map<string, ArrayBuffer>();
const jointsCache = new Map<string, JointsSidecar | null>();
let anatomyTexturesPromise: Promise<AnatomyTextureSet> | null = null;
const mannequinVertexCache = new Map<string, Promise<MannequinVertexAnatomy | null>>();
const loader = new GLTFLoader();

async function fetchGlbBuffer(
  url: string,
  onProgress?: (pct: number | null) => void,
): Promise<ArrayBuffer> {
  const cached = glbBufferCache.get(url);
  if (cached) {
    onProgress?.(100);
    return cached;
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`3Dモデルの読み込みに失敗しました (${res.status})`);
  }

  const totalHeader = res.headers.get('content-length');
  const total = totalHeader ? Number(totalHeader) : 0;

  let buf: ArrayBuffer;
  if (res.body && total > 0) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onProgress?.(Math.min(99, Math.round((received / total) * 100)));
      }
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    buf = merged.buffer;
  } else {
    buf = await res.arrayBuffer();
  }

  onProgress?.(100);
  if (!url.startsWith('blob:')) {
    glbBufferCache.set(url, buf);
  }
  return buf;
}

async function fetchJointsSidecar(preset: ModelPreset): Promise<JointsSidecar | null> {
  if (preset !== 'realistic') return null;
  const url = assetUrl('models/human-realistic.joints.json');
  if (jointsCache.has(url)) return jointsCache.get(url) ?? null;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      jointsCache.set(url, null);
      return null;
    }
    const data = (await res.json()) as JointsSidecar;
    jointsCache.set(url, data);
    return data;
  } catch {
    jointsCache.set(url, null);
    return null;
  }
}

function loadTextureAsync(url: string, isColor: boolean): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    const tl = new THREE.TextureLoader();
    tl.load(
      url,
      (tex) => {
        tex.flipY = false;
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err),
    );
  });
}

function getAnatomyTextures(): Promise<AnatomyTextureSet> {
  if (!anatomyTexturesPromise) {
    anatomyTexturesPromise = Promise.all([
      loadTextureAsync(assetUrl('textures/anatomy-color.png'), true),
      loadTextureAsync(assetUrl('textures/anatomy-red.png'), true),
      loadTextureAsync(assetUrl('textures/anatomy-normal.png'), false),
    ]).then(([colorMap, redMap, normalMap]) => ({ colorMap, redMap, normalMap }));
  }
  return anatomyTexturesPromise;
}

function getMannequinVertexAnatomy(preset: ModelPreset): Promise<MannequinVertexAnatomy | null> {
  if (preset !== 'mannequin-male' && preset !== 'mannequin-female') {
    return Promise.resolve(null);
  }
  const url =
    preset === 'mannequin-male'
      ? assetUrl('textures/mannequin-male-anatomy.bin')
      : assetUrl('textures/mannequin-female-anatomy.bin');

  const cached = mannequinVertexCache.get(url);
  if (cached) return cached;

  const promise = fetch(url)
    .then(async (res) => {
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const dv = new DataView(buf);
      const nVerts = dv.getUint32(0, true);
      const bytes = new Uint8Array(buf, 4);
      const cTmp = new THREE.Color();

      const colorFloats = new Float32Array(nVerts * 3);
      const redFloats = new Float32Array(nVerts * 3);
      for (let i = 0; i < nVerts; i++) {
        cTmp.setRGB(bytes[i * 3] / 255, bytes[i * 3 + 1] / 255, bytes[i * 3 + 2] / 255, THREE.SRGBColorSpace);
        colorFloats[i * 3] = cTmp.r;
        colorFloats[i * 3 + 1] = cTmp.g;
        colorFloats[i * 3 + 2] = cTmp.b;

        const rOff = nVerts * 3 + i * 3;
        cTmp.setRGB(bytes[rOff] / 255, bytes[rOff + 1] / 255, bytes[rOff + 2] / 255, THREE.SRGBColorSpace);
        redFloats[i * 3] = cTmp.r;
        redFloats[i * 3 + 1] = cTmp.g;
        redFloats[i * 3 + 2] = cTmp.b;
      }

      return {
        colorAttr: new THREE.BufferAttribute(colorFloats, 3),
        redAttr: new THREE.BufferAttribute(redFloats, 3),
      };
    })
    .catch(() => null);

  mannequinVertexCache.set(url, promise);
  return promise;
}

/**
 * Computes MakeHuman/MPFB2 morph target weights including `corr_<A>__<B>` corrective shapes
 * and positive height scale (0.45 cap prevents extreme skeletal distortion).
 */
export function computeMorphInfluences(
  morphs: MorphSettings,
  dictionary: Record<string, number>,
): Record<string, number> {
  const base: Record<string, number> = {
    gender_female: clamp(-morphs.gender, 0, 1),
    gender_male: clamp(morphs.gender, 0, 1),
    muscle_min: clamp(-morphs.muscle, 0, 1),
    muscle_max: clamp(morphs.muscle, 0, 1),
    weight_min: clamp(-morphs.weight, 0, 1),
    weight_max: clamp(morphs.weight, 0, 1),
    height_short: clamp(-morphs.height, 0, 1),
    height_tall: clamp(morphs.height, 0, 1) * 0.45,
    age_child: clamp(-morphs.age, 0, 1),
    age_old: clamp(morphs.age, 0, 1),
    proportions_ideal: clamp(morphs.idealProportions, 0, 1),
  };

  const out: Record<string, number> = {};
  for (const name of Object.keys(dictionary)) {
    if (name in base) {
      out[name] = base[name];
    } else if (name.startsWith('corr_')) {
      const parts = name.slice(5).split('__');
      if (parts.length === 2) {
        const va = base[parts[0]] ?? 0;
        const vb = base[parts[1]] ?? 0;
        out[name] = va * vb;
      }
    }
  }
  return out;
}

function createPlaneAnalysisMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vPoseWorldNormal;`,
      )
      .replace(
        '#include <skinnormal_vertex>',
        `#include <skinnormal_vertex>
         vPoseWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vPoseWorldNormal;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 wn = normalize(vPoseWorldNormal);
         vec3 topCol = pow(vec3(0.98, 0.96, 0.90), vec3(2.2));
         vec3 bottomCol = pow(vec3(0.34, 0.25, 0.28), vec3(2.2));
         vec3 frontCol = pow(vec3(0.90, 0.69, 0.55), vec3(2.2));
         vec3 backCol = pow(vec3(0.46, 0.50, 0.64), vec3(2.2));
         vec3 sideCol = pow(vec3(0.33, 0.53, 0.78), vec3(2.2));
         float upW = pow(max(0.0, wn.y), 3.2);
         float downW = pow(max(0.0, -wn.y), 3.2);
         float sideW = pow(abs(wn.x), 3.2);
         float frontW = pow(max(0.0, wn.z), 3.2);
         float backW = pow(max(0.0, -wn.z), 3.2);
         float sumW = upW + downW + sideW + frontW + backW + 0.0001;
         vec3 planeTint = (topCol * upW + bottomCol * downW + sideCol * sideW + frontCol * frontW + backCol * backW) / sumW;
         diffuseColor.rgb = planeTint;`,
      );
  };
  mat.customProgramCacheKey = () => 'pose-studio-plane-analysis-v3';
  return mat;
}

/**
 * Creates a textured anatomical muscle material with optional female breast tissue overlay
 * controlled via `uFemaleWeight` (0..1) on the MakeHuman UV layout.
 */
function createRealisticAnatomyMaterial(
  femaleUniform: { value: number },
  roughness: number,
  cacheKey: string,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness,
    metalness: 0.02,
    normalScale: new THREE.Vector2(1.15, 1.15),
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFemaleWeight = femaleUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uFemaleWeight;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         #ifdef USE_MAP
         if (uFemaleWeight > 0.01) {
           vec2 dL = (vMapUv - vec2(0.441, 0.305)) / vec2(0.056, 0.062);
           vec2 dR = (vMapUv - vec2(0.320, 0.305)) / vec2(0.056, 0.062);
           float mL = 1.0 - smoothstep(0.55, 1.05, dot(dL, dL));
           float mR = 1.0 - smoothstep(0.55, 1.05, dot(dR, dR));
           float breastMask = max(mL, mR) * clamp(uFemaleWeight, 0.0, 1.0);
           vec3 glandTint = pow(vec3(0.92, 0.85, 0.71), vec3(2.2));
           // Preserve subtle striated shading from map while shifting hue to cream adipose/gland tissue
           float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           vec3 blendedGland = glandTint * (0.82 + 0.32 * lum);
           diffuseColor.rgb = mix(diffuseColor.rgb, blendedGland, breastMask * 0.88);
         }
         #endif`,
      );
  };
  mat.customProgramCacheKey = () => cacheKey;
  return mat;
}

function normalizeBoneKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]/g, '');
}

function findBoneForSlot(
  nodeMap: Map<string, THREE.Object3D>,
  slot: InternalSlot,
): THREE.Object3D | null {
  const aliases = BONE_NAME_ALIASES[slot];
  for (const alias of aliases) {
    const found = nodeMap.get(normalizeBoneKey(alias));
    if (found) return found;
  }
  for (const [key, obj] of nodeMap.entries()) {
    for (const alias of aliases) {
      if (key.endsWith(normalizeBoneKey(alias))) {
        return obj;
      }
    }
  }
  return null;
}

function resolveFingerJoints(
  handBone: THREE.Object3D | null,
  sideSuffix: '_l' | '_r',
  sideSign: 1 | -1,
): FingerJointRig[] {
  if (!handBone) return [];

  const allDescendants = new Map<string, THREE.Object3D>();
  handBone.traverse((obj) => {
    if (obj !== handBone) {
      allDescendants.set(normalizeBoneKey(obj.name), obj);
    }
  });

  const findChildBone = (patterns: string[]): THREE.Object3D | null => {
    for (const pat of patterns) {
      const exact = allDescendants.get(normalizeBoneKey(pat));
      if (exact) return exact;
    }
    for (const [key, obj] of allDescendants.entries()) {
      if (patterns.some((p) => key.includes(normalizeBoneKey(p)))) return obj;
    }
    return null;
  };

  const middle01 = findChildBone([`middle_01${sideSuffix}`, 'middle1']);
  const index01 = findChildBone([`index_01${sideSuffix}`, 'index1']);
  const pinky01 = findChildBone([`pinky_01${sideSuffix}`, 'pinky1']);

  const handPos = new THREE.Vector3();
  handBone.getWorldPosition(handPos);

  let palmInward = new THREE.Vector3(-sideSign, 0, 0);
  if (middle01 && index01 && pinky01) {
    const midPos = new THREE.Vector3();
    const idxPos = new THREE.Vector3();
    const pnkPos = new THREE.Vector3();
    middle01.getWorldPosition(midPos);
    index01.getWorldPosition(idxPos);
    pinky01.getWorldPosition(pnkPos);

    const handDir = midPos.clone().sub(handPos).normalize();
    const indexToPinky = pnkPos.clone().sub(idxPos).normalize();
    const rawNormal =
      sideSign === 1
        ? new THREE.Vector3().crossVectors(indexToPinky, handDir)
        : new THREE.Vector3().crossVectors(handDir, indexToPinky);
    if (rawNormal.lengthSq() > 0.05) {
      palmInward = rawNormal.normalize();
    }
  }

  const fingers: Array<FingerJointRig['finger']> = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  const joints: FingerJointRig[] = [];

  for (const finger of fingers) {
    for (const seg of [0, 1, 2] as const) {
      const segNum = `0${seg + 1}`;
      const altNum = `${seg + 1}`;
      const bone = findChildBone([
        `${finger}_${segNum}${sideSuffix}`,
        `${finger}${altNum}${sideSuffix}`,
        `${finger}${altNum}`,
      ]);
      if (!bone) continue;

      const boneWorldPos = new THREE.Vector3();
      const boneWorldQ = new THREE.Quaternion();
      bone.getWorldPosition(boneWorldPos);
      bone.getWorldQuaternion(boneWorldQ);

      let fingerDir: THREE.Vector3 | null = null;
      const firstChildBone = bone.children.find((c) => c.type === 'Bone' || c.children.length >= 0);
      if (firstChildBone) {
        const childPos = new THREE.Vector3();
        firstChildBone.getWorldPosition(childPos);
        const diff = childPos.sub(boneWorldPos);
        if (diff.lengthSq() > 1e-5) {
          fingerDir = diff.normalize();
        }
      }
      if (!fingerDir && bone.parent) {
        const parentPos = new THREE.Vector3();
        bone.parent.getWorldPosition(parentPos);
        const diff = boneWorldPos.clone().sub(parentPos);
        if (diff.lengthSq() > 1e-5) fingerDir = diff.normalize();
      }
      if (!fingerDir) {
        fingerDir = new THREE.Vector3(0, -1, 0);
      }

      const targetInward =
        finger === 'thumb' && index01
          ? palmInward
              .clone()
              .multiplyScalar(0.75)
              .addScaledVector(
                new THREE.Vector3()
                  .copy(index01.getWorldPosition(new THREE.Vector3()))
                  .sub(boneWorldPos)
                  .normalize(),
                0.45,
              )
              .normalize()
          : palmInward;

      let curlWorldAxis = new THREE.Vector3().crossVectors(fingerDir, targetInward);
      if (curlWorldAxis.lengthSq() < 1e-4) {
        curlWorldAxis = new THREE.Vector3(0, 0, 1);
      } else {
        curlWorldAxis.normalize();
      }

      const curlLocalAxis = curlWorldAxis
        .clone()
        .applyQuaternion(boneWorldQ.clone().invert())
        .normalize();

      joints.push({
        bone,
        finger,
        segment: seg,
        bindLocalQ: bone.quaternion.clone(),
        curlLocalAxis,
      });
    }
  }

  return joints;
}

const HAND_CURL_ANGLES: Record<
  HandPosePreset,
  Record<FingerJointRig['finger'], [number, number, number]>
> = {
  relaxed: {
    thumb: [0.18, 0.22, 0.14],
    index: [0.22, 0.34, 0.2],
    middle: [0.28, 0.42, 0.26],
    ring: [0.34, 0.48, 0.3],
    pinky: [0.4, 0.52, 0.34],
  },
  grace: {
    thumb: [0.12, 0.16, 0.1],
    index: [0.12, 0.18, 0.12],
    middle: [0.26, 0.38, 0.24],
    ring: [0.44, 0.58, 0.36],
    pinky: [0.56, 0.68, 0.42],
  },
  open: {
    thumb: [-0.08, -0.05, 0],
    index: [-0.06, -0.04, 0],
    middle: [-0.06, -0.04, 0],
    ring: [-0.06, -0.04, 0],
    pinky: [-0.06, -0.04, 0],
  },
  grip: {
    thumb: [0.38, 0.5, 0.35],
    index: [0.78, 0.92, 0.65],
    middle: [0.85, 0.98, 0.72],
    ring: [0.9, 1.02, 0.75],
    pinky: [0.88, 0.98, 0.72],
  },
  fist: {
    thumb: [0.55, 0.72, 0.5],
    index: [1.25, 1.48, 1.05],
    middle: [1.3, 1.52, 1.1],
    ring: [1.3, 1.52, 1.1],
    pinky: [1.25, 1.48, 1.05],
  },
  point: {
    thumb: [0.5, 0.65, 0.4],
    index: [-0.05, 0.04, 0.02],
    middle: [1.3, 1.5, 1.05],
    ring: [1.32, 1.5, 1.05],
    pinky: [1.28, 1.45, 1.0],
  },
};

export async function loadHumanoidRig(
  preset: ModelPreset,
  customUrl: string | undefined,
  initialVisuals: HumanoidVisualOptions,
  options?: {
    onProgress?: (pct: number | null) => void;
    onAsyncTextureReady?: () => void;
  },
): Promise<HumanoidRigInstance> {
  let modelRoot: THREE.Object3D;
  let jointsSidecar: JointsSidecar | null = null;
  let mannequinVerts: MannequinVertexAnatomy | null = null;
  let anatomyTexSet: AnatomyTextureSet | null = null;

  const needsAnatomyTexNow =
    preset === 'realistic' &&
    (initialVisuals.renderStyle === 'muscle-color' || initialVisuals.renderStyle === 'muscle-red');

  if (preset === 'blocks') {
    options?.onProgress?.(100);
    modelRoot = buildBlockMannequinScene();
  } else {
    const url =
      preset === 'custom' && customUrl
        ? customUrl
        : MODEL_URLS[preset === 'custom' ? 'realistic' : preset];

    const [buffer, sidecar, mVerts, aTex] = await Promise.all([
      fetchGlbBuffer(url, options?.onProgress),
      fetchJointsSidecar(preset),
      getMannequinVertexAnatomy(preset),
      needsAnatomyTexNow ? getAnatomyTextures().catch(() => null) : Promise.resolve(null),
    ]);
    jointsSidecar = sidecar;
    mannequinVerts = mVerts;
    anatomyTexSet = aTex;
    const gltf = await loader.parseAsync(buffer.slice(0), '');
    modelRoot = gltf.scene;
  }

  const root = new THREE.Group();
  root.name = 'humanoid-rig-root';
  root.add(modelRoot);

  // Normalize scale so figure stands ~1.72m tall
  modelRoot.updateMatrixWorld(true);
  const initBox = new THREE.Box3().setFromObject(modelRoot);
  const initHeight = initBox.max.y - initBox.min.y;
  if (initHeight > 0.2 && (initHeight < 1.35 || initHeight > 2.15)) {
    const scaleFactor = 1.72 / initHeight;
    modelRoot.scale.multiplyScalar(scaleFactor);
    modelRoot.updateMatrixWorld(true);
  }

  // Collect bone / node lookup map
  const nodeMap = new Map<string, THREE.Object3D>();
  modelRoot.traverse((obj) => {
    if (obj.name) {
      const k = normalizeBoneKey(obj.name);
      if (!nodeMap.has(k)) nodeMap.set(k, obj);
    }
  });

  const slotBones: Partial<Record<InternalSlot, THREE.Object3D>> = {};
  (Object.keys(BONE_NAME_ALIASES) as InternalSlot[]).forEach((slot) => {
    const found = findBoneForSlot(nodeMap, slot);
    if (found) slotBones[slot] = found;
  });

  // Measure bind-pose world transforms and compute universal calibration offsets O(b)
  modelRoot.updateMatrixWorld(true);
  const bindWorldPos = new Map<InternalSlot, THREE.Vector3>();
  const bindWorldQuat = new Map<InternalSlot, THREE.Quaternion>();

  for (const [slot, bone] of Object.entries(slotBones) as Array<[InternalSlot, THREE.Object3D]>) {
    bindWorldPos.set(slot, bone.getWorldPosition(new THREE.Vector3()));
    bindWorldQuat.set(slot, bone.getWorldQuaternion(new THREE.Quaternion()));
  }

  const getBindDir = (from: InternalSlot, to: InternalSlot): THREE.Vector3 | null => {
    const a = bindWorldPos.get(from);
    const b = bindWorldPos.get(to);
    if (!a || !b) return null;
    const diff = b.clone().sub(a);
    return diff.lengthSq() > 1e-5 ? diff.normalize() : null;
  };

  const bindPoseSpaceWorldQ = new Map<InternalSlot, THREE.Quaternion>();
  for (const s of [
    'hips',
    'spine01',
    'spine02',
    'spine03',
    'neck',
    'head',
    'leftShoulder',
    'rightShoulder',
    'leftFoot',
    'leftToe',
    'rightFoot',
    'rightToe',
  ] as InternalSlot[]) {
    bindPoseSpaceWorldQ.set(s, new THREE.Quaternion());
  }

  // Calibrate XY elevation of clavicles (A-pose vs T-pose) while preserving bind Z protraction
  for (const [shSlot, uaSlot, sideSign] of [
    ['leftShoulder', 'leftUpperArm', 1],
    ['rightShoulder', 'rightUpperArm', -1],
  ] as const) {
    const cDir = getBindDir(shSlot, uaSlot);
    if (cDir) {
      const cDirXY = new THREE.Vector3(cDir.x, cDir.y, 0);
      if (cDirXY.lengthSq() > 1e-4) {
        cDirXY.normalize();
        const neutralXY = new THREE.Vector3(sideSign * 0.996, -0.085, 0).normalize();
        bindPoseSpaceWorldQ.set(shSlot, new THREE.Quaternion().setFromUnitVectors(neutralXY, cDirXY));
      }
    }
  }

  const findHandChild = (handBone: THREE.Object3D | undefined, suffix: '_l' | '_r', key: string) => {
    if (!handBone) return undefined;
    let found: THREE.Object3D | undefined;
    const targetA = normalizeBoneKey(`${key}_01${suffix}`);
    const targetB = normalizeBoneKey(`${key}1${suffix}`);
    handBone.traverse((obj) => {
      if (found || obj === handBone) return;
      const k = normalizeBoneKey(obj.name);
      if (k === targetA || k === targetB || k.includes(targetA)) {
        found = obj;
      }
    });
    return found;
  };

  const calibrateArmSide = (
    upperSlot: 'leftUpperArm' | 'rightUpperArm',
    lowerSlot: 'leftLowerArm' | 'rightLowerArm',
    handSlot: 'leftHand' | 'rightHand',
    sideSign: 1 | -1,
  ) => {
    const uDir = getBindDir(upperSlot, lowerSlot) ?? new THREE.Vector3(sideSign, -0.5, 0).normalize();
    const lDir = getBindDir(lowerSlot, handSlot);
    const sfx: '_l' | '_r' = sideSign === 1 ? '_l' : '_r';
    const handObj = slotBones[handSlot];
    const handPos = bindWorldPos.get(handSlot);
    const idxPos = findHandChild(handObj, sfx, 'index')?.getWorldPosition(new THREE.Vector3());
    const midPos = findHandChild(handObj, sfx, 'middle')?.getWorldPosition(new THREE.Vector3());
    const pnkPos = findHandChild(handObj, sfx, 'pinky')?.getWorldPosition(new THREE.Vector3());

    let handX: THREE.Vector3 | null = null;
    let handDir = lDir ?? uDir;
    if (handPos && idxPos && midPos && pnkPos) {
      const hDiff = midPos.clone().sub(handPos);
      const wDiff = pnkPos.clone().sub(idxPos);
      if (hDiff.lengthSq() > 1e-5 && wDiff.lengthSq() > 1e-5) {
        handDir = hDiff.normalize();
        const idxToPnk = wDiff.normalize();
        const palmIn =
          sideSign === 1
            ? new THREE.Vector3().crossVectors(idxToPnk, handDir)
            : new THREE.Vector3().crossVectors(handDir, idxToPnk);
        if (palmIn.lengthSq() > 0.05) {
          handX = palmIn.normalize().multiplyScalar(-sideSign);
        }
      }
    }

    let hingeX: THREE.Vector3;
    if (lDir) {
      const cross = new THREE.Vector3().crossVectors(uDir, lDir);
      if (cross.length() > 0.12) {
        hingeX = cross.normalize().negate();
      } else if (handX) {
        hingeX = handX.clone();
      } else {
        const qSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
        hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(qSwing);
      }
    } else if (handX) {
      hingeX = handX.clone();
    } else {
      const qSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
      hingeX = new THREE.Vector3(1, 0, 0).applyQuaternion(qSwing);
    }

    const uSpaceQ = quatFromYAndXHint(uDir.clone().negate(), hingeX);
    const lowerHint = handX ?? hingeX;
    const lSpaceQ = lDir ? quatFromYAndXHint(lDir.clone().negate(), lowerHint) : uSpaceQ.clone();
    const hSpaceQ = quatFromYAndXHint(handDir.clone().negate(), lowerHint);

    bindPoseSpaceWorldQ.set(upperSlot, uSpaceQ);
    bindPoseSpaceWorldQ.set(lowerSlot, lSpaceQ);
    bindPoseSpaceWorldQ.set(handSlot, hSpaceQ);
  };

  calibrateArmSide('leftUpperArm', 'leftLowerArm', 'leftHand', 1);
  calibrateArmSide('rightUpperArm', 'rightLowerArm', 'rightHand', -1);

  const calibrateLegSide = (
    upperSlot: 'leftUpperLeg' | 'rightUpperLeg',
    lowerSlot: 'leftLowerLeg' | 'rightLowerLeg',
    footSlot: 'leftFoot' | 'rightFoot',
  ) => {
    const uDir = getBindDir(upperSlot, lowerSlot) ?? new THREE.Vector3(0, -1, 0);
    const lDir = getBindDir(lowerSlot, footSlot) ?? uDir;
    const uSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
    const lSwing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), lDir);
    bindPoseSpaceWorldQ.set(upperSlot, uSwing);
    bindPoseSpaceWorldQ.set(lowerSlot, lSwing);
  };

  calibrateLegSide('leftUpperLeg', 'leftLowerLeg', 'leftFoot');
  calibrateLegSide('rightUpperLeg', 'rightLowerLeg', 'rightFoot');

  const boneOffset = new Map<InternalSlot, THREE.Quaternion>();
  for (const slot of Object.keys(slotBones) as InternalSlot[]) {
    const bq = bindWorldQuat.get(slot);
    const sp = bindPoseSpaceWorldQ.get(slot);
    if (bq && sp) {
      boneOffset.set(slot, sp.clone().invert().multiply(bq));
    }
  }

  const fingerJoints: FingerJointRig[] = [
    ...resolveFingerJoints(slotBones.leftHand ?? null, '_l', 1),
    ...resolveFingerJoints(slotBones.rightHand ?? null, '_r', -1),
  ];

  // Track meshes, original materials (apply MakeHuman glTF tint extras), morphs & rest skeleton
  const meshInfos: Array<{
    mesh: THREE.Mesh;
    nameLower: string;
    originalMaterials: THREE.Material | THREE.Material[];
    origColorAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null;
  }> = [];
  let hasMorphs = false;
  let isEcorche = preset === 'ecorche';

  const applyTintExtras = (mat: THREE.Material) => {
    const std = mat as THREE.MeshStandardMaterial;
    const tint = mat.userData?.tint as { default?: string; gain?: number } | undefined;
    if (std.color && tint?.default) {
      std.color.set(tint.default);
      if (typeof tint.gain === 'number' && tint.gain > 0) {
        std.color.multiplyScalar(tint.gain);
      }
      std.needsUpdate = true;
    }
  };

  interface SkinnedRestData {
    mesh: THREE.SkinnedMesh;
    restPos: THREE.Vector3[];
    restWorld: THREE.Matrix4[];
    restWorldInv: THREE.Matrix4[];
    origInv: THREE.Matrix4[];
    toParent: THREE.Matrix4[];
    byName: Map<string, number>;
  }
  const skinnedRestList: SkinnedRestData[] = [];

  modelRoot.updateMatrixWorld(true);
  const modelRootInv = new THREE.Matrix4().copy(modelRoot.matrixWorld).invert();

  modelRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const nameLower = (mesh.name || '').toLowerCase();
      if (nameLower.includes('ecorche_muscles')) {
        isEcorche = true;
        // Convert stored sRGB vertex colors to linear working space so vertexColors PBR renders accurately
        const colAttr = mesh.geometry.getAttribute('color');
        if (colAttr) {
          const c = new THREE.Color();
          for (let i = 0; i < colAttr.count; i++) {
            c.fromBufferAttribute(colAttr, i).convertSRGBToLinear();
            colAttr.setXYZ(i, c.r, c.g, c.b);
          }
          colAttr.needsUpdate = true;
        }
      }

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach(applyTintExtras);

      if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        hasMorphs = true;
      }

      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = mesh as THREE.SkinnedMesh;
        const sk = sm.skeleton;
        if (sk && sk.bones.length > 0) {
          const byName = new Map<string, number>();
          sk.bones.forEach((b, i) => {
            byName.set(b.name, i);
            byName.set(normalizeBoneKey(b.name), i);
          });
          const restWorld = sk.bones.map((b) =>
            new THREE.Matrix4().multiplyMatrices(modelRootInv, b.matrixWorld),
          );
          skinnedRestList.push({
            mesh: sm,
            restPos: sk.bones.map((b) => b.position.clone()),
            restWorld,
            restWorldInv: restWorld.map((m) => m.clone().invert()),
            origInv: sk.boneInverses.map((m) => m.clone()),
            toParent: sk.bones.map((b) => {
              if (!b.parent) return new THREE.Matrix4();
              const rel = new THREE.Matrix4().multiplyMatrices(modelRootInv, b.parent.matrixWorld);
              rel.setPosition(0, 0, 0);
              return rel.invert();
            }),
            byName,
          });
        }
      }

      meshInfos.push({
        mesh,
        nameLower,
        originalMaterials: mesh.material,
        origColorAttr: mesh.geometry.getAttribute('color') ?? null,
      });
    }
  });

  // Invisible lightweight hit-proxy capsules for reliable tap/click bone selection
  const interactiveMeshes: THREE.Mesh[] = [];
  const hitGeoPool: THREE.BufferGeometry[] = [];
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const attachHitProxy = (
    bone: THREE.Object3D | undefined,
    boneName: BoneName,
    radius: number,
    length: number,
    offset: [number, number, number] = [0, 0, 0],
    childTarget?: THREE.Object3D,
  ) => {
    if (!bone) return;
    const geo = new THREE.CapsuleGeometry(radius, Math.max(0.04, length), 4, 8);
    hitGeoPool.push(geo);
    const proxy = new THREE.Mesh(geo, hitMat);
    proxy.userData.boneName = boneName;
    proxy.castShadow = false;
    proxy.receiveShadow = false;

    if (childTarget) {
      const a = bone.getWorldPosition(new THREE.Vector3());
      const b = childTarget.getWorldPosition(new THREE.Vector3());
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const dir = b.clone().sub(a);
      const len = dir.length();
      if (len > 0.04) {
        const localMid = bone.worldToLocal(mid.clone());
        proxy.position.copy(localMid);
        const worldQ = bone.getWorldQuaternion(new THREE.Quaternion());
        const targetQ = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          dir.normalize(),
        );
        proxy.quaternion.copy(worldQ.invert().multiply(targetQ));
      } else {
        proxy.position.set(...offset);
      }
    } else {
      proxy.position.set(...offset);
    }

    bone.add(proxy);
    interactiveMeshes.push(proxy);
  };

  attachHitProxy(slotBones.hips, 'hips', 0.15, 0.14, [0, 0, 0]);
  attachHitProxy(slotBones.spine01, 'spine', 0.13, 0.14, [0, 0.05, 0], slotBones.spine03);
  attachHitProxy(slotBones.spine03, 'chest', 0.16, 0.2, [0, 0.12, 0], slotBones.neck);
  attachHitProxy(slotBones.neck, 'neck', 0.07, 0.08, [0, 0.04, 0], slotBones.head);
  attachHitProxy(slotBones.head, 'head', 0.11, 0.14, [0, 0.1, 0.02]);
  attachHitProxy(slotBones.leftShoulder, 'leftShoulder', 0.06, 0.1, [0, 0, 0], slotBones.leftUpperArm);
  attachHitProxy(slotBones.leftUpperArm, 'leftUpperArm', 0.065, 0.24, [0, -0.12, 0], slotBones.leftLowerArm);
  attachHitProxy(slotBones.leftLowerArm, 'leftLowerArm', 0.055, 0.22, [0, -0.11, 0], slotBones.leftHand);
  attachHitProxy(slotBones.leftHand, 'leftHand', 0.055, 0.12, [0, 0, 0]);
  attachHitProxy(slotBones.rightShoulder, 'rightShoulder', 0.06, 0.1, [0, 0, 0], slotBones.rightUpperArm);
  attachHitProxy(slotBones.rightUpperArm, 'rightUpperArm', 0.065, 0.24, [0, -0.12, 0], slotBones.rightLowerArm);
  attachHitProxy(slotBones.rightLowerArm, 'rightLowerArm', 0.055, 0.22, [0, -0.11, 0], slotBones.rightHand);
  attachHitProxy(slotBones.rightHand, 'rightHand', 0.055, 0.12, [0, 0, 0]);
  attachHitProxy(slotBones.leftUpperLeg, 'leftUpperLeg', 0.095, 0.34, [0, -0.18, 0], slotBones.leftLowerLeg);
  attachHitProxy(slotBones.leftLowerLeg, 'leftLowerLeg', 0.075, 0.34, [0, -0.18, 0], slotBones.leftFoot);
  attachHitProxy(slotBones.leftFoot, 'leftFoot', 0.065, 0.14, [0, -0.02, 0.05], slotBones.leftToe);
  attachHitProxy(slotBones.rightUpperLeg, 'rightUpperLeg', 0.095, 0.34, [0, -0.18, 0], slotBones.rightLowerLeg);
  attachHitProxy(slotBones.rightLowerLeg, 'rightLowerLeg', 0.075, 0.34, [0, -0.18, 0], slotBones.rightFoot);
  attachHitProxy(slotBones.rightFoot, 'rightFoot', 0.065, 0.14, [0, -0.02, 0.05], slotBones.rightToe);

  // Sculpting & Anatomical Drawing Materials
  const clayMat = new THREE.MeshStandardMaterial({
    color: 0xe2dcd2,
    roughness: 0.78,
    metalness: 0.03,
  });
  const anatomyMat = new THREE.MeshStandardMaterial({
    color: 0xb96e5f,
    roughness: 0.7,
    metalness: 0.04,
  });
  const boneWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xede8de,
    roughness: 0.72,
    metalness: 0.02,
  });
  const vertexColorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.02,
  });
  const planeMat = createPlaneAnalysisMaterial();
  const grayscaleMat = new THREE.MeshStandardMaterial({
    color: 0xc5c9d0,
    roughness: 0.76,
    metalness: 0.03,
  });
  const silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const xrayMuscleMat = new THREE.MeshStandardMaterial({
    color: 0xc27062,
    roughness: 0.65,
    metalness: 0.02,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const blockGuideMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.85,
    metalness: 0.05,
  });

  const femaleUniform = { value: initialVisuals.femaleWeight ?? 0 };
  const realisticColorAnatomyMat = createRealisticAnatomyMaterial(
    femaleUniform,
    0.72,
    'pose-studio-muscle-color-v1',
  );
  const realisticRedAnatomyMat = createRealisticAnatomyMaterial(
    femaleUniform,
    0.68,
    'pose-studio-muscle-red-v1',
  );
  let anatomyTexturesBound = false;
  let anatomyLoadingStarted = false;

  const bindAnatomyTextures = (texSet: AnatomyTextureSet) => {
    if (disposed || anatomyTexturesBound) return;
    anatomyTexturesBound = true;
    realisticColorAnatomyMat.map = texSet.colorMap;
    realisticColorAnatomyMat.normalMap = texSet.normalMap;
    realisticColorAnatomyMat.needsUpdate = true;

    realisticRedAnatomyMat.map = texSet.redMap;
    realisticRedAnatomyMat.normalMap = texSet.normalMap;
    realisticRedAnatomyMat.needsUpdate = true;
  };

  if (anatomyTexSet) {
    bindAnatomyTextures(anatomyTexSet);
  }

  const ensureAnatomyTextures = () => {
    if (preset !== 'realistic' || anatomyTexturesBound || anatomyLoadingStarted) return;
    anatomyLoadingStarted = true;
    getAnatomyTextures()
      .then((texSet) => {
        bindAnatomyTextures(texSet);
        if (!disposed) options?.onAsyncTextureReady?.();
      })
      .catch(() => {
        anatomyLoadingStarted = false;
      });
  };

  // 3D Anatomical Guides
  const guideGroup = new THREE.Group();
  guideGroup.name = 'anatomical-guides';

  const plumbMat = new THREE.LineDashedMaterial({
    color: 0xe11d48,
    dashSize: 0.04,
    gapSize: 0.03,
    transparent: true,
    opacity: 0.88,
  });
  const barMat = new THREE.LineBasicMaterial({
    color: 0x0284c7,
    transparent: true,
    opacity: 0.9,
  });
  const shoulderBarMat = new THREE.LineBasicMaterial({
    color: 0xd97706,
    transparent: true,
    opacity: 0.9,
  });
  const markerMat = new THREE.MeshBasicMaterial({
    color: 0xe11d48,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  const selectRingMat = new THREE.MeshBasicMaterial({
    color: 0x4f46e5,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthTest: false,
  });

  const plumbGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.9, 0),
    new THREE.Vector3(0, 0.002, 0),
  ]);
  const plumbLine = new THREE.Line(plumbGeo, plumbMat);
  plumbLine.computeLineDistances();
  guideGroup.add(plumbLine);

  const markerGeo = new THREE.RingGeometry(0.035, 0.055, 24);
  markerGeo.rotateX(-Math.PI / 2);
  const plumbMarker = new THREE.Mesh(markerGeo, markerMat);
  guideGroup.add(plumbMarker);

  const pelvisBarGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(),
  ]);
  const pelvisBar = new THREE.Line(pelvisBarGeo, barMat);
  guideGroup.add(pelvisBar);

  const shoulderBarGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(),
  ]);
  const shoulderBar = new THREE.Line(shoulderBarGeo, shoulderBarMat);
  guideGroup.add(shoulderBar);

  const spineGuideGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ]);
  const spineGuide = new THREE.Line(spineGuideGeo, barMat);
  guideGroup.add(spineGuide);

  const selectRingGeo = new THREE.SphereGeometry(0.032, 16, 12);
  const selectRing = new THREE.Mesh(selectRingGeo, selectRingMat);
  selectRing.renderOrder = 998;
  selectRing.visible = false;
  root.add(selectRing);

  let selectedBone: BoneName | null = null;
  let guidesVisible = false;
  let currentVisuals: HumanoidVisualOptions = { ...initialVisuals };
  let disposed = false;

  const applyVisualMaterials = () => {
    if (disposed) return;
    const { renderStyle, studioBackground, silhouette, grayscale, femaleWeight } = currentVisuals;
    if (femaleWeight !== undefined) {
      femaleUniform.value = clamp(femaleWeight, 0, 1);
    }

    silhouetteMat.color.setHex(studioBackground === 'dark' ? 0x04060a : 0x111827);

    const isAnatomyTex = renderStyle === 'muscle-color' || renderStyle === 'muscle-red';
    if (isAnatomyTex && preset === 'realistic') {
      ensureAnatomyTextures();
    }
    const hideFacialExtras =
      silhouette ||
      grayscale ||
      isAnatomyTex ||
      renderStyle === 'clay' ||
      renderStyle === 'planes' ||
      renderStyle === 'anatomy';

    for (const info of meshInfos) {
      // Ecorche 3D layered visibility
      if (isEcorche) {
        if (info.nameLower.includes('ecorche_muscles')) {
          info.mesh.visible = renderStyle !== 'skeleton';
          if (!info.mesh.visible) continue;
          const isXray = renderStyle === 'xray' && !silhouette && !grayscale;
          info.mesh.renderOrder = isXray ? 2 : 0;
          info.mesh.castShadow = !isXray;
          if (silhouette) info.mesh.material = silhouetteMat;
          else if (grayscale) info.mesh.material = grayscaleMat;
          else if (renderStyle === 'xray') info.mesh.material = xrayMuscleMat;
          else if (renderStyle === 'planes') info.mesh.material = planeMat;
          else if (renderStyle === 'clay') info.mesh.material = clayMat;
          else if (renderStyle === 'anatomy' || renderStyle === 'muscle-red') info.mesh.material = anatomyMat;
          else info.mesh.material = vertexColorMat; // muscle-color or realistic
          continue;
        }
        if (info.nameLower.includes('ecorche_skeleton')) {
          info.mesh.visible = true;
          if (silhouette) info.mesh.material = silhouetteMat;
          else if (grayscale) info.mesh.material = grayscaleMat;
          else if (renderStyle === 'planes') info.mesh.material = planeMat;
          else if (renderStyle === 'clay' || renderStyle === 'skeleton') info.mesh.material = clayMat;
          else if (renderStyle === 'anatomy') info.mesh.material = anatomyMat;
          else info.mesh.material = boneWhiteMat; // xray, muscle-color, realistic
          continue;
        }
      }

      // Block mannequin guides & colored planar blocks
      if (preset === 'blocks') {
        info.mesh.visible = true;
        if (info.nameLower.includes('block_guide_')) {
          info.mesh.material = silhouette ? silhouetteMat : blockGuideMat;
          continue;
        }
        if (silhouette) info.mesh.material = silhouetteMat;
        else if (grayscale) info.mesh.material = grayscaleMat;
        else if (renderStyle === 'planes') info.mesh.material = planeMat;
        else if (renderStyle === 'anatomy') info.mesh.material = anatomyMat;
        else if (renderStyle === 'muscle-color' || renderStyle === 'realistic') {
          info.mesh.material = vertexColorMat;
        } else {
          info.mesh.material = clayMat;
        }
        continue;
      }

      // Realistic / Mannequin / Custom
      const isEyeHair =
        info.nameLower.includes('eyebrow') ||
        info.nameLower.includes('eyelash') ||
        info.nameLower.includes('teeth') ||
        info.nameLower.includes('tongue');

      if (isEyeHair && hideFacialExtras) {
        info.mesh.visible = false;
        continue;
      }
      info.mesh.visible = true;

      if (silhouette) {
        info.mesh.material = silhouetteMat;
      } else if (grayscale) {
        info.mesh.material = grayscaleMat;
      } else if (isAnatomyTex) {
        if (mannequinVerts) {
          info.mesh.geometry.setAttribute(
            'color',
            renderStyle === 'muscle-color' ? mannequinVerts.colorAttr : mannequinVerts.redAttr,
          );
          info.mesh.material = vertexColorMat;
        } else if (
          preset === 'realistic' &&
          !info.nameLower.includes('eye') &&
          !info.nameLower.includes('teeth') &&
          !info.nameLower.includes('tongue') &&
          (info.nameLower.includes('body') ||
            info.nameLower.includes('base') ||
            Boolean(info.mesh.morphTargetDictionary))
        ) {
          info.mesh.material =
            renderStyle === 'muscle-color' ? realisticColorAnatomyMat : realisticRedAnatomyMat;
        } else if (info.nameLower.includes('eye')) {
          // Keep eyeballs realistic inside muscle face just like Posemaniacs!
          info.mesh.material = info.originalMaterials;
        } else {
          info.mesh.material = boneWhiteMat;
        }
      } else if (renderStyle === 'realistic') {
        info.mesh.material = info.originalMaterials;
      } else if (renderStyle === 'planes') {
        info.mesh.material = planeMat;
      } else if (renderStyle === 'anatomy') {
        info.mesh.material = anatomyMat;
      } else {
        info.mesh.material = clayMat;
      }
    }
  };

  // Unified target world quaternions for external queries (IK / Gizmo)
  const unifiedWorldQuats: Record<BoneName, THREE.Quaternion> = {} as Record<
    BoneName,
    THREE.Quaternion
  >;
  for (const b of BONE_LIST) {
    unifiedWorldQuats[b] = new THREE.Quaternion();
  }

  const updateUnifiedWorldQuats = (rotations: BoneRotations) => {
    const e = new THREE.Euler();
    const q = (b: BoneName) => {
      e.set(rotations[b][0], rotations[b][1], rotations[b][2], 'XYZ');
      return new THREE.Quaternion().setFromEuler(e);
    };

    unifiedWorldQuats.hips.copy(q('hips'));
    unifiedWorldQuats.spine.copy(unifiedWorldQuats.hips).multiply(q('spine'));
    unifiedWorldQuats.chest.copy(unifiedWorldQuats.spine).multiply(q('chest'));
    unifiedWorldQuats.neck.copy(unifiedWorldQuats.chest).multiply(q('neck'));
    unifiedWorldQuats.head.copy(unifiedWorldQuats.neck).multiply(q('head'));

    unifiedWorldQuats.leftShoulder.copy(unifiedWorldQuats.chest).multiply(q('leftShoulder'));
    unifiedWorldQuats.leftUpperArm.copy(unifiedWorldQuats.leftShoulder).multiply(q('leftUpperArm'));
    unifiedWorldQuats.leftLowerArm.copy(unifiedWorldQuats.leftUpperArm).multiply(q('leftLowerArm'));
    unifiedWorldQuats.leftHand.copy(unifiedWorldQuats.leftLowerArm).multiply(q('leftHand'));

    unifiedWorldQuats.rightShoulder.copy(unifiedWorldQuats.chest).multiply(q('rightShoulder'));
    unifiedWorldQuats.rightUpperArm.copy(unifiedWorldQuats.rightShoulder).multiply(q('rightUpperArm'));
    unifiedWorldQuats.rightLowerArm.copy(unifiedWorldQuats.rightUpperArm).multiply(q('rightLowerArm'));
    unifiedWorldQuats.rightHand.copy(unifiedWorldQuats.rightLowerArm).multiply(q('rightHand'));

    unifiedWorldQuats.leftUpperLeg.copy(unifiedWorldQuats.hips).multiply(q('leftUpperLeg'));
    unifiedWorldQuats.leftLowerLeg.copy(unifiedWorldQuats.leftUpperLeg).multiply(q('leftLowerLeg'));
    unifiedWorldQuats.leftFoot.copy(unifiedWorldQuats.leftLowerLeg).multiply(q('leftFoot'));

    unifiedWorldQuats.rightUpperLeg.copy(unifiedWorldQuats.hips).multiply(q('rightUpperLeg'));
    unifiedWorldQuats.rightLowerLeg.copy(unifiedWorldQuats.rightUpperLeg).multiply(q('rightLowerLeg'));
    unifiedWorldQuats.rightFoot.copy(unifiedWorldQuats.rightLowerLeg).multiply(q('rightFoot'));
  };

  const setSlotWorldQuat = (
    slot: InternalSlot,
    targetWorldQ: THREE.Quaternion,
    actualWorldMap: Map<InternalSlot, THREE.Quaternion>,
    fallbackParentWorldQ: THREE.Quaternion,
  ) => {
    const bone = slotBones[slot];
    const offset = boneOffset.get(slot);
    if (!bone || !offset) return;

    const desiredActualWorldQ = targetWorldQ.clone().multiply(offset).normalize();
    let parentActualWorldQ = fallbackParentWorldQ;
    if (bone.parent) {
      let foundParentSlot: THREE.Quaternion | undefined;
      for (const [s, bObj] of Object.entries(slotBones) as Array<[InternalSlot, THREE.Object3D]>) {
        if (bObj === bone.parent) {
          foundParentSlot = actualWorldMap.get(s);
          break;
        }
      }
      if (foundParentSlot) {
        parentActualWorldQ = foundParentSlot;
      } else {
        parentActualWorldQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      }
    }

    bone.quaternion.copy(parentActualWorldQ.clone().invert().multiply(desiredActualWorldQ).normalize());
    actualWorldMap.set(slot, desiredActualWorldQ);
  };

  const applyPose = (rotations: BoneRotations, handPose: HandPosePreset) => {
    updateUnifiedWorldQuats(rotations);
    root.updateMatrixWorld(true);

    const actualWorld = new Map<InternalSlot, THREE.Quaternion>();
    const rootWorldQ = root.getWorldQuaternion(new THREE.Quaternion());

    const qHips = unifiedWorldQuats.hips;
    const qSpine = unifiedWorldQuats.spine;
    const qChest = unifiedWorldQuats.chest;

    const qSpine01 = qSpine;
    const qSpine02 = qSpine.clone().slerp(qChest, 0.5);
    const qSpine03 = qChest;

    setSlotWorldQuat('hips', qHips, actualWorld, rootWorldQ);
    setSlotWorldQuat('spine01', qSpine01, actualWorld, actualWorld.get('hips') ?? rootWorldQ);
    setSlotWorldQuat('spine02', qSpine02, actualWorld, actualWorld.get('spine01') ?? qSpine01);
    setSlotWorldQuat('spine03', qSpine03, actualWorld, actualWorld.get('spine02') ?? qSpine02);
    setSlotWorldQuat('neck', unifiedWorldQuats.neck, actualWorld, actualWorld.get('spine03') ?? rootWorldQ);
    setSlotWorldQuat('head', unifiedWorldQuats.head, actualWorld, actualWorld.get('neck') ?? rootWorldQ);

    setSlotWorldQuat('leftShoulder', unifiedWorldQuats.leftShoulder, actualWorld, actualWorld.get('spine03') ?? rootWorldQ);
    setSlotWorldQuat('leftUpperArm', unifiedWorldQuats.leftUpperArm, actualWorld, actualWorld.get('leftShoulder') ?? rootWorldQ);
    setSlotWorldQuat('leftLowerArm', unifiedWorldQuats.leftLowerArm, actualWorld, actualWorld.get('leftUpperArm') ?? rootWorldQ);
    setSlotWorldQuat('leftHand', unifiedWorldQuats.leftHand, actualWorld, actualWorld.get('leftLowerArm') ?? rootWorldQ);

    setSlotWorldQuat('rightShoulder', unifiedWorldQuats.rightShoulder, actualWorld, actualWorld.get('spine03') ?? rootWorldQ);
    setSlotWorldQuat('rightUpperArm', unifiedWorldQuats.rightUpperArm, actualWorld, actualWorld.get('rightShoulder') ?? rootWorldQ);
    setSlotWorldQuat('rightLowerArm', unifiedWorldQuats.rightLowerArm, actualWorld, actualWorld.get('rightUpperArm') ?? rootWorldQ);
    setSlotWorldQuat('rightHand', unifiedWorldQuats.rightHand, actualWorld, actualWorld.get('rightLowerArm') ?? rootWorldQ);

    setSlotWorldQuat('leftUpperLeg', unifiedWorldQuats.leftUpperLeg, actualWorld, actualWorld.get('hips') ?? rootWorldQ);
    setSlotWorldQuat('leftLowerLeg', unifiedWorldQuats.leftLowerLeg, actualWorld, actualWorld.get('leftUpperLeg') ?? rootWorldQ);
    setSlotWorldQuat('leftFoot', unifiedWorldQuats.leftFoot, actualWorld, actualWorld.get('leftLowerLeg') ?? rootWorldQ);

    setSlotWorldQuat('rightUpperLeg', unifiedWorldQuats.rightUpperLeg, actualWorld, actualWorld.get('hips') ?? rootWorldQ);
    setSlotWorldQuat('rightLowerLeg', unifiedWorldQuats.rightLowerLeg, actualWorld, actualWorld.get('rightUpperLeg') ?? rootWorldQ);
    setSlotWorldQuat('rightFoot', unifiedWorldQuats.rightFoot, actualWorld, actualWorld.get('rightLowerLeg') ?? rootWorldQ);

    const curlTable = HAND_CURL_ANGLES[handPose];
    const tmpQ = new THREE.Quaternion();
    for (const fj of fingerJoints) {
      const angle = curlTable[fj.finger][fj.segment] ?? 0;
      tmpQ.setFromAxisAngle(fj.curlLocalAxis, angle);
      fj.bone.quaternion.copy(fj.bindLocalQ).multiply(tmpQ);
    }

    updateGroundAndPlumb();
  };

  const applyMorphs = (morphs: MorphSettings) => {
    femaleUniform.value = clamp(-morphs.gender, 0, 1);

    let primaryDict: Record<string, number> | undefined;
    for (const info of meshInfos) {
      const dict = info.mesh.morphTargetDictionary;
      const infl = info.mesh.morphTargetInfluences;
      if (!dict || !infl) continue;
      if (!primaryDict) primaryDict = dict;
      const values = computeMorphInfluences(morphs, dict);
      for (const [name, idx] of Object.entries(dict)) {
        infl[idx] = values[name] ?? 0;
      }
    }

    if (jointsSidecar?.morphs && primaryDict && skinnedRestList.length > 0) {
      const morphWeights = computeMorphInfluences(morphs, primaryDict);
      const movedBones = new Set<THREE.Bone>();
      const tmpDelta = new THREE.Vector3();
      const trMat = new THREE.Matrix4();
      const tmpMat = new THREE.Matrix4();

      for (const st of skinnedRestList) {
        const bones = st.mesh.skeleton.bones;
        const deltas = bones.map(() => new THREE.Vector3());

        for (const [morphName, w] of Object.entries(morphWeights)) {
          if (!w) continue;
          const offsets = jointsSidecar.morphs[morphName];
          if (!offsets) continue;
          for (const [bName, d] of Object.entries(offsets)) {
            const idx = st.byName.get(bName) ?? st.byName.get(normalizeBoneKey(bName));
            if (idx === undefined) continue;
            deltas[idx].x += w * d[0];
            deltas[idx].y += w * d[1];
            deltas[idx].z += w * d[2];
          }
        }

        const boneIdxMap = new Map<THREE.Object3D, number>();
        bones.forEach((b, i) => boneIdxMap.set(b, i));

        bones.forEach((b, i) => {
          if (!movedBones.has(b)) {
            movedBones.add(b);
            const pi = b.parent ? boneIdxMap.get(b.parent) : undefined;
            tmpDelta.copy(deltas[i]);
            if (pi !== undefined) tmpDelta.sub(deltas[pi]);
            tmpDelta.applyMatrix4(st.toParent[i]);
            b.position.copy(st.restPos[i]).add(tmpDelta);
          }
          const d = deltas[i];
          trMat.makeTranslation(-d.x, -d.y, -d.z);
          tmpMat
            .copy(st.restWorldInv[i])
            .multiply(trMat)
            .multiply(st.restWorld[i])
            .multiply(st.origInv[i]);
          st.mesh.skeleton.boneInverses[i].copy(tmpMat);
        });
      }
      updateGroundAndPlumb();
    }
  };

  const groundSamples: Array<{ slot: InternalSlot; margin: number }> = [
    { slot: 'leftToe', margin: 0.018 },
    { slot: 'rightToe', margin: 0.018 },
    { slot: 'leftFoot', margin: 0.062 },
    { slot: 'rightFoot', margin: 0.062 },
    { slot: 'leftLowerLeg', margin: 0.045 },
    { slot: 'rightLowerLeg', margin: 0.045 },
    { slot: 'hips', margin: 0.09 },
    { slot: 'spine01', margin: 0.095 },
    { slot: 'spine03', margin: 0.11 },
    { slot: 'leftUpperArm', margin: 0.05 },
    { slot: 'rightUpperArm', margin: 0.05 },
    { slot: 'leftLowerArm', margin: 0.04 },
    { slot: 'rightLowerArm', margin: 0.04 },
    { slot: 'leftHand', margin: 0.035 },
    { slot: 'rightHand', margin: 0.035 },
    { slot: 'head', margin: 0.11 },
  ];

  const tmpVecA = new THREE.Vector3();
  const tmpVecB = new THREE.Vector3();
  const tmpVecC = new THREE.Vector3();

  const updateGroundAndPlumb = () => {
    root.position.y = 0;
    root.updateMatrixWorld(true);

    let minY = Infinity;
    for (const sample of groundSamples) {
      const bone = slotBones[sample.slot];
      if (!bone) continue;
      bone.getWorldPosition(tmpVecA);
      minY = Math.min(minY, tmpVecA.y - sample.margin);
    }
    if (Number.isFinite(minY)) {
      root.position.y = -minY;
      root.updateMatrixWorld(true);
    }

    const hipsPos = slotBones.hips
      ? slotBones.hips.getWorldPosition(tmpVecA)
      : tmpVecA.set(0, 0.9, 0);

    const pAttr = plumbLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    pAttr.setXYZ(0, hipsPos.x, hipsPos.y, hipsPos.z);
    pAttr.setXYZ(1, hipsPos.x, 0.002, hipsPos.z);
    pAttr.needsUpdate = true;
    plumbLine.computeLineDistances();
    plumbMarker.position.set(hipsPos.x, 0.003, hipsPos.z);

    if (slotBones.leftUpperLeg && slotBones.rightUpperLeg) {
      slotBones.leftUpperLeg.getWorldPosition(tmpVecB);
      slotBones.rightUpperLeg.getWorldPosition(tmpVecC);
      const attr = pelvisBar.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.setXYZ(0, tmpVecB.x, tmpVecB.y, tmpVecB.z);
      attr.setXYZ(1, tmpVecC.x, tmpVecC.y, tmpVecC.z);
      attr.needsUpdate = true;
      pelvisBar.visible = guidesVisible;
    } else {
      pelvisBar.visible = false;
    }

    if (slotBones.leftUpperArm && slotBones.rightUpperArm) {
      slotBones.leftUpperArm.getWorldPosition(tmpVecB);
      slotBones.rightUpperArm.getWorldPosition(tmpVecC);
      const attr = shoulderBar.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.setXYZ(0, tmpVecB.x, tmpVecB.y, tmpVecB.z);
      attr.setXYZ(1, tmpVecC.x, tmpVecC.y, tmpVecC.z);
      attr.needsUpdate = true;
      shoulderBar.visible = guidesVisible;
    } else {
      shoulderBar.visible = false;
    }

    if (slotBones.hips && slotBones.spine03 && slotBones.head) {
      slotBones.hips.getWorldPosition(tmpVecA);
      slotBones.spine03.getWorldPosition(tmpVecB);
      slotBones.head.getWorldPosition(tmpVecC);
      const attr = spineGuide.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.setXYZ(0, tmpVecA.x, tmpVecA.y, tmpVecA.z);
      attr.setXYZ(1, tmpVecB.x, tmpVecB.y, tmpVecB.z);
      attr.setXYZ(2, tmpVecC.x, tmpVecC.y, tmpVecC.z);
      attr.needsUpdate = true;
      spineGuide.visible = guidesVisible;
    } else {
      spineGuide.visible = false;
    }

    if (selectedBone) {
      const selSlot = PUBLIC_TO_INTERNAL_SLOT[selectedBone];
      const selObj = slotBones[selSlot];
      if (selObj) {
        selObj.getWorldPosition(tmpVecA);
        root.worldToLocal(tmpVecA);
        selectRing.position.copy(tmpVecA);
        selectRing.visible = true;
      } else {
        selectRing.visible = false;
      }
    } else {
      selectRing.visible = false;
    }
  };

  const setSelectedBone = (bone: BoneName | null) => {
    selectedBone = bone;
    updateGroundAndPlumb();
  };

  const setGuideVisible = (visible: boolean) => {
    guidesVisible = visible;
    guideGroup.visible = visible;
    updateGroundAndPlumb();
  };

  const updateVisuals = (options: HumanoidVisualOptions) => {
    currentVisuals = { ...options };
    applyVisualMaterials();
  };

  const getBoneWorldPosition = (bone: BoneName, target = new THREE.Vector3()): THREE.Vector3 => {
    const slot = PUBLIC_TO_INTERNAL_SLOT[bone];
    const obj = slotBones[slot];
    if (obj) return obj.getWorldPosition(target);
    return target.set(0, 0.9, 0);
  };

  const getBoneWorldQuaternion = (
    bone: BoneName,
    target = new THREE.Quaternion(),
  ): THREE.Quaternion => {
    return target.copy(unifiedWorldQuats[bone]);
  };

  const getBoneParentWorldQuaternion = (
    bone: BoneName,
    target = new THREE.Quaternion(),
  ): THREE.Quaternion => {
    const parentMap: Record<BoneName, BoneName | null> = {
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
    const p = parentMap[bone];
    return p ? target.copy(unifiedWorldQuats[p]) : target.identity();
  };

  applyVisualMaterials();
  setGuideVisible(false);

  const dispose = () => {
    disposed = true;
    for (const g of hitGeoPool) g.dispose();
    hitMat.dispose();
    clayMat.dispose();
    anatomyMat.dispose();
    boneWhiteMat.dispose();
    vertexColorMat.dispose();
    planeMat.dispose();
    grayscaleMat.dispose();
    silhouetteMat.dispose();
    xrayMuscleMat.dispose();
    blockGuideMat.dispose();
    realisticColorAnatomyMat.dispose();
    realisticRedAnatomyMat.dispose();
    plumbMat.dispose();
    barMat.dispose();
    shoulderBarMat.dispose();
    markerMat.dispose();
    selectRingMat.dispose();
    plumbGeo.dispose();
    markerGeo.dispose();
    pelvisBarGeo.dispose();
    shoulderBarGeo.dispose();
    spineGuideGeo.dispose();
    selectRingGeo.dispose();

    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    modelRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (m.geometry && !disposedGeos.has(m.geometry)) {
          m.geometry.dispose();
          disposedGeos.add(m.geometry);
        }
        const orig = meshInfos.find((i) => i.mesh === m)?.originalMaterials;
        const list = Array.isArray(orig) ? orig : orig ? [orig] : [];
        for (const mat of list) {
          if (!disposedMats.has(mat)) {
            mat.dispose();
            disposedMats.add(mat);
          }
        }
      }
    });
  };

  return {
    root,
    modelRoot,
    interactiveMeshes,
    guideGroup,
    hasMorphs,
    setSelectedBone,
    setGuideVisible,
    applyPose,
    applyMorphs,
    updateVisuals,
    getBoneWorldPosition,
    getBoneWorldQuaternion,
    getBoneParentWorldQuaternion,
    updateGroundAndPlumb,
    dispose,
  };
}
