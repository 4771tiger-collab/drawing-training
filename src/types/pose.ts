export type BoneName =
  | 'hips'
  | 'spine'
  | 'chest'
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
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot';

export type Vec3 = [number, number, number];

export type BoneRotations = Record<BoneName, Vec3>;

export type PoseCategory = 'standing' | 'action' | 'sitting' | 'gesture' | 'reclining' | 'custom';

export interface CameraState {
  position: Vec3;
  target: Vec3;
  focalLength: number;
}

/** Curl angles in radians: thumb, index, middle, ring, pinky x three joints each. */
export type FingerCurls = number[];

/** Simple studio props that are fitted to the pose automatically. */
export type PropKind =
  | 'seat'
  | 'rail'
  | 'bar'
  | 'sword'
  | 'swords'
  | 'spear'
  | 'club'
  | 'bow';

/** Everything that belongs to a pose besides the 19 joint rotations. */
export interface PoseDetail {
  /** Per-hand finger curls. Without them the global hand preset is used. */
  fingers?: { left: FingerCurls; right: FingerCurls };
  /** Height of the lowest body point above the floor in metres (jumps, hanging). */
  lift?: number;
  prop?: PropKind;
}

export interface PoseItem {
  id: string;
  name: string;
  category: PoseCategory;
  tags: string[];
  rotations: BoneRotations;
  handPose?: HandPosePreset;
  detail?: PoseDetail;
  camera?: CameraState;
  thumbnail?: string;
  createdAt: number;
  isPreset?: boolean;
}

export type ModelPreset =
  | 'blocks'
  | 'realistic'
  | 'ecorche'
  | 'mannequin-male'
  | 'mannequin-female'
  | 'custom';

export type RenderStyle =
  | 'clay'
  | 'muscle-color'
  | 'muscle-red'
  | 'skeleton'
  | 'xray'
  | 'realistic'
  | 'planes'
  | 'anatomy';

export type StudioBackground = 'white' | 'gray' | 'dark';
export type HandPosePreset = 'relaxed' | 'grace' | 'open' | 'fist' | 'grip' | 'point';
export type EditToolMode = 'ik' | 'rotate' | 'sliders';
export type CanvasInteractionMode = 'view' | 'ik' | 'light';
export type PhotoOverlayMode = 'none' | 'pip' | 'backdrop';
export type PoseDetectionQuality = 'heavy' | 'full';
export type OverlayGridType = 'none' | 'thirds' | 'crosshair' | 'proportions';
export type LightPreset = 'studio' | 'top' | 'dramatic' | 'rim';

export interface MorphSettings {
  /** -1 (female) .. 0 (neutral) .. +1 (male) */
  gender: number;
  /** -1 (slim) .. 0 (normal) .. +1 (muscular) */
  muscle: number;
  /** -1 (lean) .. 0 (normal) .. +1 (heavy) */
  weight: number;
  /** -1 (short) .. 0 (normal) .. +1 (tall) */
  height: number;
  /** -1 (young) .. 0 (adult) .. +1 (older) */
  age: number;
  /** 0 (natural) .. 1 (heroic 8-head proportions) */
  idealProportions: number;
}

export interface DisplaySettings {
  modelPreset: ModelPreset;
  customModelUrl?: string;
  customModelName?: string;
  renderStyle: RenderStyle;
  studioBackground: StudioBackground;
  handPose: HandPosePreset;
  morphs: MorphSettings;
  silhouette: boolean;
  grayscale: boolean;
  showFloorGrid: boolean;
  showProps: boolean;
  showCenterLine: boolean;
  overlayGrid: OverlayGridType;
  focalLength: number;
  lightPreset: LightPreset;
  lightAzimuth: number;
  lightElevation: number;
  lightContrast: number;
}

export interface PracticeConfig {
  durationSec: number;
  count: number; // 0 = endless
  source: 'all' | 'presets' | 'saved' | PoseCategory;
  randomAngle: boolean;
  angleElevationMode: 'level' | 'dynamic';
  randomMirror: boolean;
  /** Alternates between the male and the female body (realistic model only) */
  randomBody: boolean;
  restSec: number;
  soundEnabled: boolean;
}

export interface PracticeStats {
  dateKey: string;
  todayCount: number;
  totalCount: number;
  totalSeconds: number;
}

export interface Landmark2D {
  x: number;
  y: number;
  visibility?: number;
}

export interface PoseDetectionCandidate {
  rotations: BoneRotations;
  warnings: string[];
  landmarks2D: Landmark2D[];
  score: number;
}

export interface PoseDetectionResult {
  previewDataUrl: string;
  imageAspect: number;
  candidates: PoseDetectionCandidate[];
  selectedIndex: number;
}
