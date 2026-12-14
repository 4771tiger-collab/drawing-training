import * as THREE from 'three';
import { loadHumanoidRig } from '../src/lib/humanoidRig';
import { createNeutralRotations } from '../src/lib/poseMath';
import { PRESET_POSES } from '../src/data/presetPoses';
import type { ModelPreset, MorphSettings, PoseItem, RenderStyle } from '../src/types/pose';

const BASE_MORPHS: MorphSettings = {
  gender: 0,
  muscle: 0.2,
  weight: 0,
  height: 0,
  age: 0,
  idealProportions: 0.35,
};

interface SheetOptions {
  preset?: ModelPreset;
  style?: RenderStyle;
  morphs?: Partial<MorphSettings>;
  /** Pose ids without the `preset-` prefix; `neutral` is the zero pose. Empty = all presets. */
  poses?: string[];
  /** [azimuth, elevation] pairs in degrees */
  views?: Array<[number, number]>;
  cols?: number;
  cell?: number;
}

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;

function resolvePoses(ids: string[] | undefined): PoseItem[] {
  if (!ids || ids.length === 0) return PRESET_POSES;
  return ids.map((id) => {
    if (id === 'neutral') {
      return {
        id,
        name: id,
        category: 'standing',
        tags: [],
        rotations: createNeutralRotations(),
        createdAt: 0,
      } satisfies PoseItem;
    }
    const pose = PRESET_POSES.find((p) => p.id === `preset-${id}` || p.id === id);
    if (!pose) throw new Error(`Unknown pose: ${id}`);
    return pose;
  });
}

export async function renderSheet(opts: SheetOptions = {}): Promise<HTMLCanvasElement> {
  const { preset = 'realistic', style = 'clay', views = [[25, 8]], cols = 6, cell = 300 } = opts;
  const rig = await loadHumanoidRig(preset, undefined, {
    renderStyle: style,
    studioBackground: 'white',
    silhouette: false,
    grayscale: false,
    femaleWeight: Math.max(0, -(opts.morphs?.gender ?? 0)),
  });
  rig.applyMorphs({ ...BASE_MORPHS, ...opts.morphs });

  renderer.setSize(cell, cell);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf0f1f4);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(3, 4, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xdfe3ea }),
  );
  floor.receiveShadow = true;
  scene.add(floor, new THREE.GridHelper(4, 16, 0xb4bac8, 0xc9cfdb), rig.root, rig.propGroup);

  const poses = resolvePoses(opts.poses);
  const items = poses.flatMap((p) => views.map((v) => ({ pose: p, view: v })));
  const sheet = document.createElement('canvas');
  sheet.width = cols * cell;
  sheet.height = Math.ceil(items.length / cols) * cell;
  const ctx = sheet.getContext('2d')!;
  const camera = new THREE.PerspectiveCamera(27, 1, 0.05, 50);

  items.forEach(({ pose, view: [azDeg, elDeg] }, i) => {
    rig.applyPose(pose.rotations, pose.handPose ?? 'relaxed', pose.detail);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const bone of Object.keys(pose.rotations) as Array<keyof typeof pose.rotations>) {
      box.expandByPoint(rig.getBoneWorldPosition(bone, v));
    }
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(0.7, box.getSize(v).length() / 2 + 0.2);
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(13.5));
    const az = THREE.MathUtils.degToRad(azDeg);
    const el = THREE.MathUtils.degToRad(elDeg);
    camera.position
      .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
      .multiplyScalar(dist)
      .add(center);
    camera.lookAt(center);
    renderer.render(scene, camera);
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    ctx.drawImage(renderer.domElement, x, y);
    ctx.fillStyle = '#c00';
    ctx.font = '12px sans-serif';
    ctx.fillText(pose.id.replace('preset-', ''), x + 5, y + 14);
  });

  rig.dispose();
  return sheet;
}

const out = document.getElementById('out')!;
const show = (canvas: HTMLCanvasElement) => out.replaceChildren(canvas);
/** Saves a canvas through a local receiver, so that large sheets can be opened as files. */
const send = async (canvas: HTMLCanvasElement, name: string) => {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
  return (await fetch(`http://127.0.0.1:5999/${name}`, { method: 'POST', body: blob })).status;
};
const M = { gender: 1, muscle: 0.6, idealProportions: 0.5 };
const F = { gender: -1, muscle: 0.1, idealProportions: 0.5 };
Object.assign(window, { renderSheet, show, send, M, F, THREE, loadHumanoidRig, PRESET_POSES });

renderSheet().then(show, (err: unknown) => {
  out.textContent = String(err);
});
