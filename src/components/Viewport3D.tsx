import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  BoneName,
  BoneRotations,
  CameraState,
  CanvasInteractionMode,
  DisplaySettings,
  EditToolMode,
  HandPosePreset,
  PhotoOverlayMode,
  PoseDetail,
  StudioBackground,
} from '../types/pose';
import { BONE_LIST, clamp, cloneRotations } from '../lib/poseMath';
import { fitViewToPoints, viewDirection, type ViewFit, type ViewInsets } from '../lib/cameraFraming';
import {
  loadHumanoidRig,
  type HumanoidRigInstance,
} from '../lib/humanoidRig';
import {
  solveArmIK,
  solveChestDragIK,
  solveHeadLookIK,
  solveHipsDragIK,
  solveLegIK,
  type IKHandleId,
} from '../lib/ikSolver';

export type CameraPreset =
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'threeQuarter'
  | 'high'
  | 'low'
  | 'reset';

/** A pose as the 3D view needs it. */
export interface PoseView {
  rotations: BoneRotations;
  handPose: HandPosePreset;
  detail?: PoseDetail;
}

/** Height in CSS pixels covered by toolbars at the top and bottom of the viewport. */
export interface ViewportUiInsets {
  top: number;
  bottom: number;
}

export interface Viewport3DHandle {
  captureThumbnail: () => string;
  exportReferencePng: () => string;
  setCameraPreset: (preset: CameraPreset) => void;
  /**
   * Pass the pose that is about to be shown: React applies it later, and framing the pose that is
   * still on screen would cut off the next one.
   */
  setRandomCamera: (elevationMode: 'level' | 'dynamic', pose?: PoseView) => void;
  /** Keeps the viewing direction and fits the whole pose into the free screen area. */
  framePose: (pose?: PoseView) => void;
  flipCameraMirror: () => void;
  getCameraState: () => CameraState;
  applyCameraState: (state: CameraState) => void;
  /** Re-frames the pose from the direction of a stored camera, so a different body still fits. */
  frameFromCamera: (state: CameraState, pose?: PoseView) => void;
}

interface Viewport3DProps {
  rotations: BoneRotations;
  detail?: PoseDetail;
  uiInsets: ViewportUiInsets;
  animatePoseTransition: boolean;
  display: DisplaySettings;
  selectedBone: BoneName | null;
  editToolMode: EditToolMode;
  interactionMode: CanvasInteractionMode;
  cameraLocked: boolean;
  showGizmos: boolean;
  photoOverlayMode: PhotoOverlayMode;
  photoPreviewUrl?: string;
  photoOpacity: number;
  onSelectBone: (bone: BoneName | null) => void;
  onIkPoseStart: () => void;
  onIkPoseChange: (nextRotations: BoneRotations) => void;
  onIkPoseCommit: () => void;
  onLightDrag?: (azimuthDeg: number, elevationDeg: number) => void;
  onModelStatusChange?: (info: {
    loading: boolean;
    error: string | null;
    hasMorphs: boolean;
  }) => void;
  onFocalLengthSync?: (focalLength: number) => void;
}

const DEFAULT_TARGET = new THREE.Vector3(0, 0.88, 0);

const BG_HEX: Record<StudioBackground, number> = {
  white: 0xf5f6f8,
  gray: 0xd4d7de,
  dark: 0x12151d,
};

const BG_CSS: Record<StudioBackground, string> = {
  white: '#f5f6f8',
  gray: '#d4d7de',
  dark: '#12151d',
};

function focalLengthToVerticalFov(focalLengthMm: number): number {
  return THREE.MathUtils.radToDeg(2 * Math.atan(12 / Math.max(focalLengthMm, 12)));
}

const CAMERA_PRESETS: Record<CameraPreset, [azimuthDeg: number, elevationDeg: number]> = {
  front: [0, 8],
  back: [180, 8],
  left: [90, 8],
  right: [-90, 8],
  threeQuarter: [30, 12],
  high: [28, 46],
  low: [-22, -20],
  reset: [20, 10],
};

interface IKPinObjects {
  group: THREE.Group;
  pins: Record<IKHandleId, { container: THREE.Group; hitMesh: THREE.Mesh; visualMesh: THREE.Mesh }>;
  hitMeshes: THREE.Mesh[];
}

function createIKPins(): IKPinObjects {
  const group = new THREE.Group();
  group.name = 'ik-handles';

  const specs: Array<{ id: IKHandleId; color: number; radius: number }> = [
    { id: 'leftHand', color: 0x4f46e5, radius: 0.027 },
    { id: 'rightHand', color: 0x4f46e5, radius: 0.027 },
    { id: 'leftFoot', color: 0x4f46e5, radius: 0.03 },
    { id: 'rightFoot', color: 0x4f46e5, radius: 0.03 },
    { id: 'head', color: 0x0284c7, radius: 0.028 },
    { id: 'chest', color: 0x059669, radius: 0.026 },
    { id: 'hips', color: 0xd97706, radius: 0.03 },
  ];

  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const pins = {} as IKPinObjects['pins'];
  const hitMeshes: THREE.Mesh[] = [];

  for (const spec of specs) {
    const container = new THREE.Group();
    const visualGeo = new THREE.SphereGeometry(spec.radius, 18, 14);
    const visualMat = new THREE.MeshBasicMaterial({
      color: spec.color,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
    });
    const visualMesh = new THREE.Mesh(visualGeo, visualMat);
    visualMesh.renderOrder = 1000;

    // Subtle white halo ring for crisp visibility on any background
    const ringGeo = new THREE.SphereGeometry(spec.radius * 1.38, 16, 12);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      depthTest: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.renderOrder = 999;

    // Generous touch hit-target sphere for mobile fingers
    const hitGeo = new THREE.SphereGeometry(0.11, 12, 10);
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.userData.ikHandleId = spec.id;

    container.add(ringMesh);
    container.add(visualMesh);
    container.add(hitMesh);
    group.add(container);

    pins[spec.id] = { container, hitMesh, visualMesh };
    hitMeshes.push(hitMesh);
  }

  return { group, pins, hitMeshes };
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    rotations,
    detail,
    uiInsets,
    animatePoseTransition,
    display,
    selectedBone,
    editToolMode,
    interactionMode,
    cameraLocked,
    showGizmos,
    photoOverlayMode,
    photoPreviewUrl,
    photoOpacity,
    onSelectBone,
    onIkPoseStart,
    onIkPoseChange,
    onIkPoseCommit,
    onLightDrag,
    onModelStatusChange,
    onFocalLengthSync,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [modelLoading, setModelLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState<number | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const sceneRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    transformControls: TransformControls;
    gizmoProxy: THREE.Object3D;
    ikPins: IKPinObjects;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    floorGrid: THREE.GridHelper;
    shadowFloor: THREE.Mesh;
    rig: HumanoidRigInstance | null;
    currentFocalLength: number;
    currentQuats: Record<BoneName, THREE.Quaternion>;
    startQuats: Record<BoneName, THREE.Quaternion>;
    targetQuats: Record<BoneName, THREE.Quaternion>;
    animating: boolean;
    animStartTime: number;
    currentLift: number;
    startLift: number;
    /** True while the camera is where framing put it, i.e. the user has not moved it since. */
    autoFramed: boolean;
    isDraggingGizmo: boolean;
    needsRender: boolean;
  } | null>(null);

  const displayRef = useRef(display);
  displayRef.current = display;
  const rotationsRef = useRef(rotations);
  rotationsRef.current = rotations;
  const detailRef = useRef(detail);
  detailRef.current = detail;
  const uiInsetsRef = useRef(uiInsets);
  uiInsetsRef.current = uiInsets;
  /** Framing requested before the model was loaded */
  const pendingFrameRef = useRef<{ dir: THREE.Vector3; pose?: PoseView } | null>({
    dir: viewDirection(...CAMERA_PRESETS.reset),
  });
  const selectedBoneRef = useRef(selectedBone);
  selectedBoneRef.current = selectedBone;
  const editToolModeRef = useRef(editToolMode);
  editToolModeRef.current = editToolMode;
  const interactionModeRef = useRef(interactionMode);
  interactionModeRef.current = interactionMode;
  const cameraLockedRef = useRef(cameraLocked);
  cameraLockedRef.current = cameraLocked;
  const showGizmosRef = useRef(showGizmos);
  showGizmosRef.current = showGizmos;
  const photoOverlayModeRef = useRef(photoOverlayMode);
  photoOverlayModeRef.current = photoOverlayMode;

  const callbacksRef = useRef({
    onSelectBone,
    onIkPoseStart,
    onIkPoseChange,
    onIkPoseCommit,
    onLightDrag,
    onModelStatusChange,
    onFocalLengthSync,
  });
  callbacksRef.current = {
    onSelectBone,
    onIkPoseStart,
    onIkPoseChange,
    onIkPoseCommit,
    onLightDrag,
    onModelStatusChange,
    onFocalLengthSync,
  };

  const syncIKPinPositions = (rig: HumanoidRigInstance | null, ikPins: IKPinObjects) => {
    if (!rig) return;
    rig.getBoneWorldPosition('leftHand', ikPins.pins.leftHand.container.position);
    rig.getBoneWorldPosition('rightHand', ikPins.pins.rightHand.container.position);
    rig.getBoneWorldPosition('leftFoot', ikPins.pins.leftFoot.container.position);
    rig.getBoneWorldPosition('rightFoot', ikPins.pins.rightFoot.container.position);
    rig.getBoneWorldPosition('head', ikPins.pins.head.container.position);
    ikPins.pins.head.container.position.y += 0.14;
    rig.getBoneWorldPosition('chest', ikPins.pins.chest.container.position);
    ikPins.pins.chest.container.position.y += 0.04;
    rig.getBoneWorldPosition('hips', ikPins.pins.hips.container.position);
  };

  const syncGizmoProxy = (
    rig: HumanoidRigInstance | null,
    transformControls: TransformControls,
    gizmoProxy: THREE.Object3D,
  ) => {
    const active =
      rig !== null &&
      !cameraLockedRef.current &&
      showGizmosRef.current &&
      editToolModeRef.current === 'rotate' &&
      selectedBoneRef.current !== null;

    if (!active || !selectedBoneRef.current) {
      transformControls.detach();
      return;
    }

    rig.getBoneWorldPosition(selectedBoneRef.current, gizmoProxy.position);
    rig.getBoneWorldQuaternion(selectedBoneRef.current, gizmoProxy.quaternion);
    if (transformControls.object !== gizmoProxy) {
      transformControls.attach(gizmoProxy);
    }
  };

  const measure = (rig: HumanoidRigInstance, pose?: PoseView): THREE.Vector3[] =>
    rig.measurePose(
      pose?.rotations ?? rotationsRef.current,
      pose?.handPose ?? displayRef.current.handPose,
      pose ? pose.detail : detailRef.current,
    );

  const placeCamera = (fit: ViewFit) => {
    const s = sceneRef.current;
    if (!s) return;
    s.camera.position.copy(fit.position);
    s.controls.target.copy(fit.target);
    // Flush leftover orbit damping, otherwise the camera drifts away from the fitted position
    s.controls.enableDamping = false;
    s.controls.update();
    s.controls.enableDamping = true;
    s.autoFramed = true;
    s.needsRender = true;
  };

  const frameView = (dir: THREE.Vector3, pose?: PoseView) => {
    const s = sceneRef.current;
    if (!s?.rig) {
      pendingFrameRef.current = { dir: dir.clone(), pose };
      return;
    }
    const height = Math.max(1, s.renderer.domElement.clientHeight);
    const px = uiInsetsRef.current;
    // On very short viewports the toolbars would leave no room at all
    const scale = Math.min(1, 0.42 / Math.max(0.01, (px.top + px.bottom) / height));
    const insets: ViewInsets = {
      top: (px.top * scale) / height + 0.02,
      bottom: (px.bottom * scale) / height + 0.02,
      left: 0.05,
      right: 0.05,
    };
    const fit = fitViewToPoints(measure(s.rig, pose), dir, s.camera.fov, s.camera.aspect, insets);
    if (fit) placeCamera(fit);
  };

  const currentViewDir = (): THREE.Vector3 => {
    const s = sceneRef.current;
    if (!s) return viewDirection(...CAMERA_PRESETS.reset);
    return s.camera.position.clone().sub(s.controls.target).normalize();
  };

  const captureCleanImage = (mode: 'square-thumb' | 'full-png'): string => {
    const s = sceneRef.current;
    if (!s || !s.rig) return '';
    const prevGrid = s.floorGrid.visible;
    const prevGuide = s.rig.guideGroup.visible;
    const prevIkVis = s.ikPins.group.visible;
    const prevGizmoObj = s.transformControls.object;
    const prevBg = s.scene.background;

    s.floorGrid.visible = false;
    s.rig.setGuideVisible(false);
    s.rig.setSelectedBone(null);
    s.ikPins.group.visible = false;
    s.transformControls.detach();
    s.scene.background = new THREE.Color(BG_HEX[displayRef.current.studioBackground]);
    let renderCamera = s.camera;
    if (mode === 'square-thumb') {
      const insets: ViewInsets = { top: 0.06, bottom: 0.06, left: 0.06, right: 0.06 };
      const fit = fitViewToPoints(measure(s.rig), currentViewDir(), s.camera.fov, 1, insets);
      if (fit) {
        // Rendered with a square projection into the full canvas and unstretched by drawImage below
        renderCamera = s.camera.clone();
        renderCamera.aspect = 1;
        renderCamera.position.copy(fit.position);
        renderCamera.lookAt(fit.target);
        renderCamera.updateProjectionMatrix();
        renderCamera.updateMatrixWorld(true);
      }
    }
    s.renderer.render(s.scene, renderCamera);

    const canvas = s.renderer.domElement;
    let dataUrl = '';

    if (mode === 'full-png') {
      dataUrl = canvas.toDataURL('image/png');
    } else {
      const thumb = document.createElement('canvas');
      thumb.width = 280;
      thumb.height = 280;
      const ctx = thumb.getContext('2d');
      if (ctx) {
        ctx.fillStyle = BG_CSS[displayRef.current.studioBackground];
        ctx.fillRect(0, 0, 280, 280);
        ctx.drawImage(canvas, 0, 0, 280, 280);
        dataUrl = thumb.toDataURL('image/jpeg', 0.85);
      }
    }

    s.scene.background = prevBg;
    s.floorGrid.visible = prevGrid;
    s.rig.setGuideVisible(prevGuide);
    s.rig.setSelectedBone(selectedBoneRef.current);
    s.ikPins.group.visible = prevIkVis;
    if (prevGizmoObj) s.transformControls.attach(prevGizmoObj);
    s.renderer.render(s.scene, s.camera);
    s.needsRender = false;
    return dataUrl;
  };

  useImperativeHandle(ref, () => ({
    captureThumbnail: () => captureCleanImage('square-thumb'),
    exportReferencePng: () => captureCleanImage('full-png'),

    setCameraPreset: (preset: CameraPreset) => frameView(viewDirection(...CAMERA_PRESETS[preset])),

    setRandomCamera: (elevationMode: 'level' | 'dynamic', pose?: PoseView) => {
      const elevation =
        elevationMode === 'dynamic' ? -34 + Math.random() * 86 : -10 + Math.random() * 28;
      frameView(viewDirection(Math.random() * 360, elevation), pose);
    },

    framePose: (pose?: PoseView) => frameView(pendingFrameRef.current?.dir ?? currentViewDir(), pose),

    flipCameraMirror: () => {
      const s = sceneRef.current;
      if (!s) return;
      s.camera.position.x = -s.camera.position.x;
      s.controls.target.x = -s.controls.target.x;
      s.controls.update();
      s.needsRender = true;
    },

    getCameraState: () => {
      const s = sceneRef.current;
      if (!s) {
        return {
          position: [1.1, 1.35, 3.6],
          target: [0, 0.88, 0],
          focalLength: displayRef.current.focalLength,
        };
      }
      return {
        position: [s.camera.position.x, s.camera.position.y, s.camera.position.z],
        target: [s.controls.target.x, s.controls.target.y, s.controls.target.z],
        focalLength: s.currentFocalLength,
      };
    },

    frameFromCamera: (state: CameraState, pose?: PoseView) => {
      const dir = new THREE.Vector3(...state.position).sub(new THREE.Vector3(...state.target));
      if (dir.lengthSq() < 1e-8) dir.copy(currentViewDir());
      frameView(dir.normalize(), pose);
    },

    applyCameraState: (state: CameraState) => {
      const s = sceneRef.current;
      if (!s) return;
      if (state.focalLength && state.focalLength !== s.currentFocalLength) {
        s.currentFocalLength = state.focalLength;
        s.camera.fov = focalLengthToVerticalFov(state.focalLength);
        s.camera.updateProjectionMatrix();
        callbacksRef.current.onFocalLengthSync?.(state.focalLength);
      }
      pendingFrameRef.current = null;
      s.autoFramed = false;
      s.camera.position.set(...state.position);
      s.controls.target.set(...state.target);
      s.controls.update();
      s.needsRender = true;
    },
  }));

  // Initialize Three.js Studio Scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const scene = new THREE.Scene();
    scene.background =
      photoOverlayModeRef.current === 'backdrop'
        ? null
        : new THREE.Color(BG_HEX[displayRef.current.studioBackground]);

    const initFov = focalLengthToVerticalFov(displayRef.current.focalLength);
    const camera = new THREE.PerspectiveCamera(initFov, width / height, 0.08, 60);
    camera.position
      .copy(viewDirection(...CAMERA_PRESETS.reset))
      .multiplyScalar(4.5)
      .add(DEFAULT_TARGET);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.52;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = true;
    controls.dampingFactor = 0.085;
    controls.minDistance = 0.6;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.94;
    controls.enabled = !cameraLockedRef.current;
    controls.update();

    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setMode('rotate');
    transformControls.setSpace('local');
    transformControls.setSize(0.75);
    scene.add(transformControls.getHelper());

    const gizmoProxy = new THREE.Object3D();
    scene.add(gizmoProxy);

    const ikPins = createIKPins();
    ikPins.group.visible = false;
    scene.add(ikPins.group);

    // Studio Lights
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbe0ea, 0.55);
    scene.add(hemiLight);

    const isCompactDevice =
      width < 768 || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    const shadowSize = isCompactDevice ? 1024 : 2048;

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.9);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = shadowSize;
    keyLight.shadow.mapSize.height = shadowSize;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    const d = 1.75;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.00025;
    keyLight.shadow.normalBias = 0.022;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0e7ff, 0.55);
    rimLight.position.set(-2.4, 2.6, -3.2);
    scene.add(rimLight);

    // Subtle floor grid & shadow catcher
    const floorGrid = new THREE.GridHelper(6, 24, 0xcfd5e0, 0xe4e8f0);
    scene.add(floorGrid);

    const shadowGeo = new THREE.PlaneGeometry(8, 8);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.16 });
    const shadowFloor = new THREE.Mesh(shadowGeo, shadowMat);
    shadowFloor.receiveShadow = true;
    shadowFloor.position.y = 0.001;
    scene.add(shadowFloor);

    const currentQuats = {} as Record<BoneName, THREE.Quaternion>;
    const startQuats = {} as Record<BoneName, THREE.Quaternion>;
    const targetQuats = {} as Record<BoneName, THREE.Quaternion>;
    const eInit = new THREE.Euler();
    for (const bone of BONE_LIST) {
      const [x, y, z] = rotationsRef.current[bone];
      eInit.set(x, y, z, 'XYZ');
      currentQuats[bone] = new THREE.Quaternion().setFromEuler(eInit);
      startQuats[bone] = currentQuats[bone].clone();
      targetQuats[bone] = currentQuats[bone].clone();
    }

    sceneRef.current = {
      scene,
      camera,
      renderer,
      controls,
      transformControls,
      gizmoProxy,
      ikPins,
      keyLight,
      rimLight,
      hemiLight,
      floorGrid,
      shadowFloor,
      rig: null,
      currentFocalLength: displayRef.current.focalLength,
      currentQuats,
      startQuats,
      targetQuats,
      animating: false,
      animStartTime: 0,
      currentLift: detailRef.current?.lift ?? 0,
      startLift: detailRef.current?.lift ?? 0,
      autoFramed: false,
      isDraggingGizmo: false,
      needsRender: true,
    };

    controls.addEventListener('change', () => {
      if (sceneRef.current) sceneRef.current.needsRender = true;
    });

    controls.addEventListener('start', () => {
      if (sceneRef.current) sceneRef.current.autoFramed = false;
    });

    transformControls.addEventListener('change', () => {
      if (sceneRef.current) sceneRef.current.needsRender = true;
    });

    // TransformControls Events
    transformControls.addEventListener('dragging-changed', (ev) => {
      const s = sceneRef.current;
      if (!s) return;
      const isDrag = Boolean(ev.value);
      s.isDraggingGizmo = isDrag;
      s.needsRender = true;
      controls.enabled = !isDrag && !cameraLockedRef.current;
      if (isDrag) {
        callbacksRef.current.onIkPoseStart();
      } else {
        callbacksRef.current.onIkPoseCommit();
      }
    });

    transformControls.addEventListener('objectChange', () => {
      const s = sceneRef.current;
      const bone = selectedBoneRef.current;
      if (!s || !s.rig || !s.isDraggingGizmo || !bone) return;
      const parentQ = s.rig.getBoneParentWorldQuaternion(bone, new THREE.Quaternion());
      const localQ = parentQ.invert().multiply(gizmoProxy.quaternion).normalize();
      const euler = new THREE.Euler().setFromQuaternion(localQ, 'XYZ');
      const next = cloneRotations(rotationsRef.current);
      next[bone] = [euler.x, euler.y, euler.z];
      callbacksRef.current.onIkPoseChange(next);
    });

    // Pointer Events: IK drag + Light drag (capture phase before OrbitControls) + Bone tap select
    const raycaster = new THREE.Raycaster();
    const pointerDownPos = { x: 0, y: 0 };
    let activeIkHandle: IKHandleId | null = null;
    let isDraggingLight = false;
    let lightStart = { x: 0, y: 0, az: 36, el: 46 };
    const ikDragPlane = new THREE.Plane();
    const ikStartHipsPos = new THREE.Vector3();
    let ikStartHipsRot: [number, number, number] = [0, 0, 0];
    const ikStartChestPos = new THREE.Vector3();
    let ikStartSpineRot: [number, number, number] = [0, 0, 0];
    let ikStartChestRot: [number, number, number] = [0, 0, 0];
    const ikHitPoint = new THREE.Vector3();
    const ikGrabOffset = new THREE.Vector3();

    const getNdc = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      return new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
    };

    const setPinScale = (handleId: IKHandleId | null, scale: number) => {
      if (!handleId) return;
      ikPins.pins[handleId]?.container.scale.setScalar(scale);
      if (sceneRef.current) sceneRef.current.needsRender = true;
    };

    const onPointerDownCapture = (e: PointerEvent) => {
      pointerDownPos.x = e.clientX;
      pointerDownPos.y = e.clientY;

      const s = sceneRef.current;
      if (!s || !s.rig) return;
      if (cameraLockedRef.current) return;

      // Light-drag mode: 1-finger drag rotates studio light
      if (interactionModeRef.current === 'light') {
        e.stopImmediatePropagation();
        e.preventDefault();
        isDraggingLight = true;
        controls.enabled = false;
        lightStart = {
          x: e.clientX,
          y: e.clientY,
          az: displayRef.current.lightAzimuth,
          el: displayRef.current.lightElevation,
        };
        return;
      }

      const ikActive =
        interactionModeRef.current === 'ik' ||
        (showGizmosRef.current && editToolModeRef.current === 'ik');
      if (!ikActive) return;

      raycaster.setFromCamera(getNdc(e), camera);
      const hits = raycaster.intersectObjects(ikPins.hitMeshes, false);
      if (hits.length === 0) return;

      const handleId = hits[0].object.userData.ikHandleId as IKHandleId | undefined;
      if (!handleId) return;

      e.stopImmediatePropagation();
      e.preventDefault();
      activeIkHandle = handleId;
      controls.enabled = false;
      setPinScale(handleId, 1.38);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(8);
      }

      const pinPos = ikPins.pins[handleId].container.position.clone();
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      ikDragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), pinPos);

      if (raycaster.ray.intersectPlane(ikDragPlane, ikHitPoint)) {
        ikGrabOffset.copy(pinPos).sub(ikHitPoint);
      } else {
        ikGrabOffset.set(0, 0, 0);
      }

      if (handleId === 'hips') {
        s.rig.getBoneWorldPosition('hips', ikStartHipsPos);
        ikStartHipsRot = [...rotationsRef.current.hips];
      } else if (handleId === 'chest') {
        s.rig.getBoneWorldPosition('chest', ikStartChestPos);
        ikStartChestPos.y += 0.04;
        ikStartSpineRot = [...rotationsRef.current.spine];
        ikStartChestRot = [...rotationsRef.current.chest];
      }

      const boneToSelect: BoneName =
        handleId === 'leftHand'
          ? 'leftHand'
          : handleId === 'rightHand'
            ? 'rightHand'
            : handleId === 'leftFoot'
              ? 'leftFoot'
              : handleId === 'rightFoot'
                ? 'rightFoot'
                : handleId;
      callbacksRef.current.onSelectBone(boneToSelect);
      callbacksRef.current.onIkPoseStart();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isDraggingLight) {
        const dx = e.clientX - lightStart.x;
        const dy = e.clientY - lightStart.y;
        let az = Math.round(lightStart.az + dx * 0.65);
        while (az > 180) az -= 360;
        while (az < -180) az += 360;
        const el = Math.round(clamp(lightStart.el - dy * 0.45, 5, 85));
        callbacksRef.current.onLightDrag?.(az, el);
        return;
      }

      if (!activeIkHandle) return;
      const s = sceneRef.current;
      if (!s || !s.rig) return;

      raycaster.setFromCamera(getNdc(e), camera);
      if (!raycaster.ray.intersectPlane(ikDragPlane, ikHitPoint)) return;
      const targetPos = ikHitPoint.clone().add(ikGrabOffset);
      const next = cloneRotations(rotationsRef.current);

      if (activeIkHandle === 'leftHand' || activeIkHandle === 'rightHand') {
        const isLeft = activeIkHandle === 'leftHand';
        const shBone: BoneName = isLeft ? 'leftShoulder' : 'rightShoulder';
        const uBone: BoneName = isLeft ? 'leftUpperArm' : 'rightUpperArm';
        const lBone: BoneName = isLeft ? 'leftLowerArm' : 'rightLowerArm';
        const hBone: BoneName = isLeft ? 'leftHand' : 'rightHand';

        const chestQ = s.rig.getBoneWorldQuaternion('chest');
        const chestFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(chestQ).normalize();
        const chestUp = new THREE.Vector3(0, 1, 0).applyQuaternion(chestQ).normalize();

        const res = solveArmIK({
          shoulderPos: s.rig.getBoneWorldPosition(uBone),
          elbowPos: s.rig.getBoneWorldPosition(lBone),
          wristPos: s.rig.getBoneWorldPosition(hBone),
          targetPos,
          parentWorldQ: s.rig.getBoneWorldQuaternion(shBone),
          chestForwardWorld: chestFwd,
          chestUpWorld: chestUp,
          side: isLeft ? 1 : -1,
        });
        next[uBone] = res.upperArm;
        next[lBone] = res.lowerArm;
      } else if (activeIkHandle === 'leftFoot' || activeIkHandle === 'rightFoot') {
        const isLeft = activeIkHandle === 'leftFoot';
        const uBone: BoneName = isLeft ? 'leftUpperLeg' : 'rightUpperLeg';
        const lBone: BoneName = isLeft ? 'leftLowerLeg' : 'rightLowerLeg';
        const fBone: BoneName = isLeft ? 'leftFoot' : 'rightFoot';

        const hipsQ = s.rig.getBoneWorldQuaternion('hips');
        const hipsFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hipsQ).normalize();

        const res = solveLegIK({
          hipPos: s.rig.getBoneWorldPosition(uBone),
          kneePos: s.rig.getBoneWorldPosition(lBone),
          anklePos: s.rig.getBoneWorldPosition(fBone),
          targetPos,
          parentWorldQ: hipsQ,
          hipsForwardWorld: hipsFwd,
        });
        next[uBone] = res.upperLeg;
        next[lBone] = res.lowerLeg;
      } else if (activeIkHandle === 'head') {
        const neckPos = s.rig.getBoneWorldPosition('neck');
        const headTarget = targetPos.clone();
        headTarget.y -= 0.14;
        const res = solveHeadLookIK({
          neckPos,
          targetPos: headTarget,
          chestWorldQ: s.rig.getBoneWorldQuaternion('chest'),
        });
        next.neck = res.neck;
        next.head = res.head;
      } else if (activeIkHandle === 'chest') {
        const res = solveChestDragIK(
          ikStartChestPos,
          targetPos,
          ikStartSpineRot,
          ikStartChestRot,
          s.rig.getBoneWorldQuaternion('hips'),
        );
        next.spine = res.spine;
        next.chest = res.chest;
      } else if (activeIkHandle === 'hips') {
        next.hips = solveHipsDragIK(ikStartHipsPos, targetPos, ikStartHipsRot);
      }

      callbacksRef.current.onIkPoseChange(next);
    };

    const onPointerUp = (e: PointerEvent) => {
      const s = sceneRef.current;
      if (isDraggingLight) {
        isDraggingLight = false;
        if (s && !s.isDraggingGizmo) controls.enabled = !cameraLockedRef.current;
        return;
      }
      if (activeIkHandle) {
        setPinScale(activeIkHandle, 1);
        activeIkHandle = null;
        if (s && !s.isDraggingGizmo) controls.enabled = !cameraLockedRef.current;
        callbacksRef.current.onIkPoseCommit();
        return;
      }

      if (!s || !s.rig || s.isDraggingGizmo || cameraLockedRef.current) return;
      if (interactionModeRef.current === 'light') return;
      const distMoved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (distMoved > 6) return;

      raycaster.setFromCamera(getNdc(e), camera);
      const hits = raycaster.intersectObjects(s.rig.interactiveMeshes, false);
      if (hits.length > 0) {
        const bone = hits[0].object.userData.boneName as BoneName | undefined;
        callbacksRef.current.onSelectBone(bone ?? null);
      } else if (editToolModeRef.current !== 'rotate') {
        callbacksRef.current.onSelectBone(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDownCapture, { capture: true });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 1);
      const h = Math.max(Math.floor(entry.contentRect.height), 1);
      camera.aspect = w / h;
      camera.fov = focalLengthToVerticalFov(
        sceneRef.current?.currentFocalLength ?? displayRef.current.focalLength,
      );
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (sceneRef.current) {
        sceneRef.current.needsRender = true;
        if (sceneRef.current.autoFramed) frameView(currentViewDir());
      }
    });
    ro.observe(container);

    let rafId = 0;
    const ANIM_DURATION_MS = 220;
    const interpRotations = cloneRotations(rotationsRef.current);
    const tmpEuler = new THREE.Euler();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const s = sceneRef.current;
      if (!s) return;

      let shouldRender = s.needsRender || s.animating || s.isDraggingGizmo;

      if (s.rig && s.animating) {
        const t = Math.min(1, (now - s.animStartTime) / ANIM_DURATION_MS);
        const eased = 1 - Math.pow(1 - t, 3);
        for (const bone of BONE_LIST) {
          s.currentQuats[bone].slerpQuaternions(
            s.startQuats[bone],
            s.targetQuats[bone],
            eased,
          );
          tmpEuler.setFromQuaternion(s.currentQuats[bone], 'XYZ');
          interpRotations[bone] = [tmpEuler.x, tmpEuler.y, tmpEuler.z];
        }
        const targetLift = detailRef.current?.lift ?? 0;
        s.currentLift = THREE.MathUtils.lerp(s.startLift, targetLift, eased);
        s.rig.applyPose(interpRotations, displayRef.current.handPose, {
          ...detailRef.current,
          lift: s.currentLift,
        });
        syncIKPinPositions(s.rig, s.ikPins);
        if (!s.isDraggingGizmo) {
          syncGizmoProxy(s.rig, s.transformControls, s.gizmoProxy);
        }
        if (t >= 1) {
          s.animating = false;
        }
        shouldRender = true;
      }

      if (controls.update()) {
        shouldRender = true;
      }

      if (shouldRender) {
        renderer.render(scene, camera);
        s.needsRender = false;
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDownCapture, { capture: true });
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      transformControls.dispose();
      controls.dispose();

      if (sceneRef.current?.rig) {
        scene.remove(sceneRef.current.rig.root);
        scene.remove(sceneRef.current.rig.guideGroup);
        scene.remove(sceneRef.current.rig.propGroup);
        sceneRef.current.rig.dispose();
      }
      for (const pin of Object.values(ikPins.pins)) {
        pin.visualMesh.geometry.dispose();
        (pin.visualMesh.material as THREE.Material).dispose();
        pin.hitMesh.geometry.dispose();
      }
      shadowGeo.dispose();
      shadowMat.dispose();
      floorGrid.geometry.dispose();
      if (Array.isArray(floorGrid.material)) {
        floorGrid.material.forEach((m) => m.dispose());
      } else {
        floorGrid.material.dispose();
      }
      envRT.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
    };
  }, []);

  // Load / Switch GLB Humanoid Model when modelPreset or customModelUrl changes
  useEffect(() => {
    let cancelled = false;
    setModelLoading(true);
    setLoadProgress(display.modelPreset === 'blocks' ? null : 0);
    setModelError(null);
    callbacksRef.current.onModelStatusChange?.({ loading: true, error: null, hasMorphs: false });

    loadHumanoidRig(
      display.modelPreset,
      display.customModelUrl,
      {
        renderStyle: displayRef.current.renderStyle,
        studioBackground: displayRef.current.studioBackground,
        silhouette: displayRef.current.silhouette,
        grayscale: displayRef.current.grayscale,
        showProps: displayRef.current.showProps,
        femaleWeight: Math.max(0, -displayRef.current.morphs.gender),
      },
      {
        onProgress: (pct) => {
          if (!cancelled) setLoadProgress(pct);
        },
        onAsyncTextureReady: () => {
          if (!cancelled && sceneRef.current) {
            sceneRef.current.needsRender = true;
          }
        },
      },
    )
      .then((rig) => {
        if (cancelled) {
          rig.dispose();
          return;
        }
        const s = sceneRef.current;
        if (!s) {
          rig.dispose();
          return;
        }

        if (s.rig) {
          s.scene.remove(s.rig.root);
          s.scene.remove(s.rig.guideGroup);
          s.scene.remove(s.rig.propGroup);
          s.rig.dispose();
        }

        s.rig = rig;
        s.scene.add(rig.root);
        s.scene.add(rig.guideGroup);
        s.scene.add(rig.propGroup);

        rig.applyPose(rotationsRef.current, displayRef.current.handPose, detailRef.current);
        rig.applyMorphs(displayRef.current.morphs);
        rig.setSelectedBone(selectedBoneRef.current);
        rig.setGuideVisible(displayRef.current.showCenterLine);
        syncIKPinPositions(rig, s.ikPins);
        syncGizmoProxy(rig, s.transformControls, s.gizmoProxy);
        s.animating = false;
        s.needsRender = true;
        if (pendingFrameRef.current) {
          const { dir, pose } = pendingFrameRef.current;
          pendingFrameRef.current = null;
          frameView(dir, pose);
        } else if (s.autoFramed) {
          frameView(currentViewDir());
        }

        setModelLoading(false);
        setLoadProgress(null);
        callbacksRef.current.onModelStatusChange?.({
          loading: false,
          error: null,
          hasMorphs: rig.hasMorphs,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '3Dモデルの読み込みに失敗しました。';
        setModelLoading(false);
        setLoadProgress(null);
        setModelError(msg);
        callbacksRef.current.onModelStatusChange?.({
          loading: false,
          error: msg,
          hasMorphs: false,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [display.modelPreset, display.customModelUrl]);

  // Update visual materials
  useEffect(() => {
    const s = sceneRef.current;
    if (!s?.rig) return;
    s.rig.updateVisuals({
      renderStyle: display.renderStyle,
      studioBackground: display.studioBackground,
      silhouette: display.silhouette,
      grayscale: display.grayscale,
      showProps: display.showProps,
      femaleWeight: Math.max(0, -display.morphs.gender),
    });
    s.needsRender = true;
  }, [
    display.renderStyle,
    display.studioBackground,
    display.silhouette,
    display.grayscale,
    display.showProps,
    display.morphs.gender,
  ]);

  // Apply morph targets
  useEffect(() => {
    const s = sceneRef.current;
    if (!s?.rig) return;
    s.rig.applyMorphs(display.morphs);
    syncIKPinPositions(s.rig, s.ikPins);
    if (!s.isDraggingGizmo) {
      syncGizmoProxy(s.rig, s.transformControls, s.gizmoProxy);
    }
    // A taller or wider body no longer fits the frame that was computed for the previous one
    if (s.autoFramed) frameView(currentViewDir());
    s.needsRender = true;
  }, [display.morphs]);

  // Sync selected bone, edit tool gizmos, interactionMode, and camera lock
  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    const showIkPins =
      !cameraLocked &&
      (interactionMode === 'ik' || (showGizmos && editToolMode === 'ik'));
    s.ikPins.group.visible = showIkPins;
    s.controls.enabled = !cameraLocked && !s.isDraggingGizmo;
    if (s.rig) {
      s.rig.setSelectedBone(selectedBone);
      syncIKPinPositions(s.rig, s.ikPins);
      syncGizmoProxy(s.rig, s.transformControls, s.gizmoProxy);
    } else {
      s.transformControls.detach();
    }
    s.needsRender = true;
  }, [selectedBone, editToolMode, showGizmos, interactionMode, cameraLocked]);

  // Sync pose rotations & hand pose
  useEffect(() => {
    const s = sceneRef.current;
    if (!s?.rig) return;

    if (!animatePoseTransition) {
      s.animating = false;
      const e = new THREE.Euler();
      for (const bone of BONE_LIST) {
        const [x, y, z] = rotations[bone];
        e.set(x, y, z, 'XYZ');
        s.currentQuats[bone].setFromEuler(e);
      }
      s.currentLift = detail?.lift ?? 0;
      s.rig.applyPose(rotations, display.handPose, detail);
      syncIKPinPositions(s.rig, s.ikPins);
      if (!s.isDraggingGizmo) {
        syncGizmoProxy(s.rig, s.transformControls, s.gizmoProxy);
      } else if (selectedBoneRef.current) {
        s.rig.getBoneWorldPosition(selectedBoneRef.current, s.gizmoProxy.position);
      }
      s.needsRender = true;
      return;
    }

    const e = new THREE.Euler();
    for (const bone of BONE_LIST) {
      s.startQuats[bone].copy(s.currentQuats[bone]);
      const [x, y, z] = rotations[bone];
      e.set(x, y, z, 'XYZ');
      s.targetQuats[bone].setFromEuler(e);
    }
    s.startLift = s.currentLift;
    s.animStartTime = performance.now();
    s.animating = true;
    s.needsRender = true;
  }, [rotations, detail, animatePoseTransition, display.handPose]);

  // Sync background, backdrop transparency, grids, guides, lighting, focal length
  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;

    const isBackdrop = photoOverlayMode === 'backdrop' && Boolean(photoPreviewUrl);
    s.scene.background = isBackdrop ? null : new THREE.Color(BG_HEX[display.studioBackground]);

    s.floorGrid.visible = display.showFloorGrid && !isBackdrop;
    const gridMats = Array.isArray(s.floorGrid.material)
      ? s.floorGrid.material
      : [s.floorGrid.material];
    const gridColors =
      display.studioBackground === 'white'
        ? [0xcbd2de, 0xe5e9f0]
        : display.studioBackground === 'gray'
          ? [0xb1b7c4, 0xc3c8d4]
          : [0x3b4252, 0x242936];
    gridMats.forEach((m, idx) => {
      if ('color' in m) {
        (m as THREE.LineBasicMaterial).color.setHex(gridColors[idx % 2]);
      }
    });

    (s.shadowFloor.material as THREE.ShadowMaterial).opacity =
      isBackdrop
        ? 0.08
        : display.studioBackground === 'white'
          ? 0.16
          : display.studioBackground === 'gray'
            ? 0.24
            : 0.36;

    if (s.rig) {
      s.rig.setGuideVisible(display.showCenterLine);
    }

    // Dolly-zoom focal length update
    if (Math.abs(s.currentFocalLength - display.focalLength) > 0.1) {
      const oldHalfTan = Math.tan(THREE.MathUtils.degToRad(s.camera.fov) * 0.5);
      s.currentFocalLength = display.focalLength;
      s.camera.fov = focalLengthToVerticalFov(display.focalLength);
      s.camera.updateProjectionMatrix();
      const newHalfTan = Math.tan(THREE.MathUtils.degToRad(s.camera.fov) * 0.5);
      if (newHalfTan > 0.01) {
        const offset = s.camera.position.clone().sub(s.controls.target);
        const newDist = THREE.MathUtils.clamp(
          offset.length() * (oldHalfTan / newHalfTan),
          0.7,
          24.0,
        );
        s.camera.position.copy(s.controls.target).add(offset.normalize().multiplyScalar(newDist));
        s.controls.update();
      }
    }

    // Lighting & RoomEnvironment contrast balance
    const az = THREE.MathUtils.degToRad(display.lightAzimuth);
    const el = THREE.MathUtils.degToRad(display.lightElevation);
    const lightDist = 5.5;
    s.keyLight.position.set(
      Math.sin(az) * Math.cos(el) * lightDist,
      0.9 + Math.sin(el) * lightDist,
      Math.cos(az) * Math.cos(el) * lightDist,
    );

    const contrast = THREE.MathUtils.clamp(display.lightContrast, 0.2, 1.0);
    s.keyLight.intensity = 1.25 + contrast * 1.45;
    s.hemiLight.intensity = 0.7 - contrast * 0.5;
    s.scene.environmentIntensity = 0.6 - contrast * 0.4;
    s.rimLight.intensity = display.lightPreset === 'rim' ? 1.55 : 0.45;
    s.needsRender = true;
  }, [display, photoOverlayMode, photoPreviewUrl]);

  const isBackdrop = photoOverlayMode === 'backdrop' && Boolean(photoPreviewUrl);

  return (
    <div
      className="relative h-full w-full select-none overflow-hidden"
      style={{ backgroundColor: BG_CSS[display.studioBackground] }}
    >
      {/* Onion-skin reference photo layer behind transparent WebGL canvas */}
      {isBackdrop && photoPreviewUrl && (
        <img
          src={photoPreviewUrl}
          alt="比較用の写真"
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          style={{ opacity: photoOpacity }}
        />
      )}

      {/* Three.js Canvas Mount */}
      <div
        ref={containerRef}
        className={`relative z-10 h-full w-full ${
          cameraLocked
            ? 'cursor-default'
            : interactionMode === 'light'
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
        }`}
        aria-label="3Dデッサン人体ビューポート"
      />

      {/* Model Loading Pill with Progress */}
      {modelLoading && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="w-56 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 text-center shadow-lg backdrop-blur-md">
            <p className="text-xs font-semibold text-slate-700">
              3Dモデルを読み込み中{loadProgress !== null ? ` (${loadProgress}%)` : '...'}
            </p>
            {loadProgress !== null && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all duration-150"
                  style={{ width: `${loadProgress}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {modelError && (
        <div className="pointer-events-none absolute inset-x-4 top-16 z-20 flex justify-center">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700 shadow">
            {modelError}
          </div>
        </div>
      )}
    </div>
  );
});
