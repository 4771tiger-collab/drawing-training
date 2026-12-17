import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  ChevronLeft,
  ChevronRight,
  Layers,
  Maximize2,
  Minimize2,
  Move,
  Sliders,
  Smartphone,
  Timer,
  X,
} from 'lucide-react';
import type {
  BoneName,
  BoneRotations,
  CameraState,
  CanvasInteractionMode,
  DisplaySettings,
  EditToolMode,
  HandPosePreset,
  ModelPreset,
  MorphSettings,
  PhotoOverlayMode,
  PoseCategory,
  PoseDetail,
  PoseDetectionQuality,
  PoseDetectionResult,
  PoseItem,
  PracticeConfig,
  PracticeStats,
} from './types/pose';
import {
  cloneRotations,
  copySideDetail,
  copySideRotations,
  createNeutralRotations,
  mirrorDetail,
  mirrorRotations,
  withoutFingers,
} from './lib/poseMath';
import { assetUrl } from './lib/assetUrl';
import { PRESET_POSES } from './data/presetPoses';
import { FEMALE_BODY, MALE_BODY } from './data/bodyPresets';
import { detectPoseFromFile } from './lib/mediapipePose';
import {
  deletePoseFromDb,
  exportPosesToJson,
  getAllSavedPoses,
  getPracticeStats,
  loadDisplaySettings,
  loadPracticeConfig,
  parseImportedPosesJson,
  recordPracticePose,
  saveDisplaySettings,
  savePoseToDb,
  savePracticeConfig,
} from './lib/storage';
import { playPoseChange, playSessionComplete, playTick, unlockAudio } from './lib/sound';
import { useScreenWakeLock } from './lib/wakeLock';
import { Viewport3D, type CameraPreset, type Viewport3DHandle } from './components/Viewport3D';
import { ViewportOverlays } from './components/ViewportOverlays';
import { PhotoPosePanel } from './components/PhotoPosePanel';
import { PoseEditorPanel } from './components/PoseEditorPanel';
import { DisplayPanel } from './components/DisplayPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { PracticeSetupModal } from './components/PracticeSetupModal';
import { PracticeHUD } from './components/PracticeHUD';
import { ShareQrModal } from './components/ShareQrModal';

type PanelTab = 'photo' | 'edit' | 'display' | 'library';

const GUIDE_DISMISSED_KEY = 'posestudio-guide-dismissed-v1';

const DEFAULT_DISPLAY: DisplaySettings = {
  modelPreset: 'realistic',
  renderStyle: 'clay',
  studioBackground: 'white',
  handPose: 'relaxed',
  morphs: MALE_BODY,
  silhouette: false,
  grayscale: false,
  showFloorGrid: true,
  showProps: true,
  showCenterLine: false,
  overlayGrid: 'none',
  focalLength: 50,
  lightPreset: 'studio',
  lightAzimuth: 36,
  lightElevation: 46,
  lightContrast: 0.52,
};

const DEFAULT_PRACTICE_CONFIG: PracticeConfig = {
  durationSec: 30,
  count: 10,
  source: 'all',
  randomAngle: true,
  angleElevationMode: 'level',
  randomMirror: true,
  randomBody: true,
  restSec: 3,
  soundEnabled: true,
};

interface PracticeSessionState {
  active: boolean;
  isResting: boolean;
  isPaused: boolean;
  isCompleted: boolean;
  remainingSec: number;
  totalSecForStep: number;
  currentIndex: number;
  currentPose: PoseItem | null;
  isMirrored: boolean;
  completedInSession: number;
  elapsedSessionSec: number;
}

interface PoseSnapshot {
  rotations: BoneRotations;
  detail?: PoseDetail;
  handPose: HandPosePreset;
  name: string;
  id: string | null;
}

interface PoseHistory {
  past: PoseSnapshot[];
  future: PoseSnapshot[];
}

const HISTORY_LIMIT = 40;

/** Toolbar heights that the figure should stay clear of, in CSS pixels */
const UI_INSETS = {
  studio: { top: 60, bottom: 112 },
  practice: { top: 84, bottom: 104 },
  zen: { top: 12, bottom: 12 },
};

interface PracticeHistoryEntry {
  pose: PoseItem;
  mirrored: boolean;
  morphs: MorphSettings | null;
  camera?: CameraState;
}

const INITIAL_PRACTICE_STATE: PracticeSessionState = {
  active: false,
  isResting: false,
  isPaused: false,
  isCompleted: false,
  remainingSec: 30,
  totalSecForStep: 30,
  currentIndex: 1,
  currentPose: null,
  isMirrored: false,
  completedInSession: 0,
  elapsedSessionSec: 0,
};

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getPoolForSource(
  source: PracticeConfig['source'],
  savedPoses: PoseItem[],
): PoseItem[] {
  const all = [...savedPoses, ...PRESET_POSES];
  switch (source) {
    case 'all':
      return all;
    case 'presets':
      return PRESET_POSES;
    case 'saved':
      return savedPoses;
    default:
      return all.filter((p) => p.category === source);
  }
}

export function App() {
  const viewportRef = useRef<Viewport3DHandle | null>(null);

  // Pose & Undo/Redo state
  const [rotations, setRotations] = useState<BoneRotations>(() =>
    cloneRotations(PRESET_POSES[0].rotations),
  );
  const [detail, setDetail] = useState<PoseDetail | undefined>(PRESET_POSES[0].detail);
  const [animateTransition, setAnimateTransition] = useState(true);
  const [history, setHistory] = useState<PoseHistory>({ past: [], future: [] });
  /** State before the running slider, gizmo or IK drag */
  const dragAnchorRef = useRef<PoseSnapshot | null>(null);
  const historyRef = useRef(history);
  historyRef.current = history;

  const [activePoseId, setActivePoseId] = useState<string | null>(PRESET_POSES[0].id);
  const [activePoseName, setActivePoseName] = useState<string>(PRESET_POSES[0].name);
  const [selectedBone, setSelectedBone] = useState<BoneName | null>(null);
  const [editToolMode, setEditToolMode] = useState<EditToolMode>('ik');

  // Direct canvas interaction & lock
  const [interactionMode, setInteractionMode] = useState<CanvasInteractionMode>('view');
  const [cameraLocked, setCameraLocked] = useState(false);

  // Display & Model settings (persisted)
  const [display, setDisplay] = useState<DisplaySettings>(() =>
    loadDisplaySettings(DEFAULT_DISPLAY),
  );
  const currentPose: PoseSnapshot = {
    rotations,
    detail,
    handPose: display.handPose,
    name: activePoseName,
    id: activePoseId,
  };
  const currentPoseRef = useRef(currentPose);
  currentPoseRef.current = currentPose;
  const [hasMorphs, setHasMorphs] = useState(true);
  const [zenMode, setZenMode] = useState(false);

  useEffect(() => {
    saveDisplaySettings(display);
  }, [display]);

  // Navigation panels
  const [desktopTab, setDesktopTab] = useState<PanelTab>('display');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileTab, setMobileTab] = useState<PanelTab | null>(null);
  const [mobileSheetCompact, setMobileSheetCompact] = useState(false);
  const [openSaveSignal, setOpenSaveSignal] = useState(0);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [toastNote, setToastNote] = useState<string | null>(null);
  const [quickGuideOpen, setQuickGuideOpen] = useState(() => {
    try {
      return localStorage.getItem(GUIDE_DISMISSED_KEY) !== '1';
    } catch {
      return false;
    }
  });

  // Photo pose extraction & comparison state
  const [detectionQuality, setDetectionQuality] = useState<PoseDetectionQuality>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'full' : 'heavy',
  );
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectProgress, setDetectProgress] = useState('');
  const [detectError, setDetectError] = useState<string | null>(null);
  const [lastDetection, setLastDetection] = useState<PoseDetectionResult | null>(null);
  const [photoOverlayMode, setPhotoOverlayMode] = useState<PhotoOverlayMode>('none');
  const [photoOpacity, setPhotoOpacity] = useState(0.42);

  // Saved poses (IndexedDB)
  const [savedPoses, setSavedPoses] = useState<PoseItem[]>([]);

  // Practice mode
  const [practiceConfig, setPracticeConfig] = useState<PracticeConfig>(() =>
    loadPracticeConfig(DEFAULT_PRACTICE_CONFIG),
  );
  const [practiceModalOpen, setPracticeModalOpen] = useState(false);
  const [practice, setPractice] = useState<PracticeSessionState>(INITIAL_PRACTICE_STATE);
  const [stats, setStats] = useState<PracticeStats>(() => getPracticeStats());

  useEffect(() => {
    savePracticeConfig(practiceConfig);
  }, [practiceConfig]);

  /** Body of the current practice pose; the user's own body settings stay untouched */
  const [practiceMorphs, setPracticeMorphs] = useState<MorphSettings | null>(null);
  const viewDisplay = useMemo(
    () => (practice.active && practiceMorphs ? { ...display, morphs: practiceMorphs } : display),
    [display, practice.active, practiceMorphs],
  );

  const wakeLock = useScreenWakeLock(practice.active);

  const practiceQueueRef = useRef<PoseItem[]>([]);
  const practiceCursorRef = useRef<number>(0);
  const practiceHistoryRef = useRef<PracticeHistoryEntry[]>([]);
  const practiceHistoryIdxRef = useRef<number>(-1);
  const nonBlockModelRef = useRef<ModelPreset>(
    display.modelPreset === 'blocks' ? 'realistic' : display.modelPreset,
  );
  if (display.modelPreset !== 'blocks' && display.modelPreset !== 'custom') {
    nonBlockModelRef.current = display.modelPreset;
  }

  const showToast = useCallback((msg: string) => {
    setToastNote(msg);
    window.setTimeout(() => {
      setToastNote((cur) => (cur === msg ? null : cur));
    }, 2400);
  }, []);

  const dismissQuickGuide = useCallback(() => {
    setQuickGuideOpen(false);
    try {
      localStorage.setItem(GUIDE_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  // Revoke custom GLB object URL on cleanup/change
  const customUrlRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const prev = customUrlRef.current;
    if (prev && prev !== display.customModelUrl && prev.startsWith('blob:')) {
      URL.revokeObjectURL(prev);
    }
    customUrlRef.current = display.customModelUrl;
  }, [display.customModelUrl]);

  // Load saved poses on mount
  useEffect(() => {
    let mounted = true;
    getAllSavedPoses()
      .then((items) => {
        if (mounted) setSavedPoses(items);
      })
      .catch(() => {
        // IndexedDB unavailable in restricted mode
      });
    return () => {
      mounted = false;
    };
  }, []);

  // History helpers
  const pushHistory = useCallback((snapshot: PoseSnapshot) => {
    setHistory((h) => ({ past: [...h.past.slice(1 - HISTORY_LIMIT), snapshot], future: [] }));
  }, []);

  const showSnapshot = useCallback((snapshot: PoseSnapshot) => {
    setAnimateTransition(true);
    setRotations(cloneRotations(snapshot.rotations));
    setDetail(snapshot.detail);
    setDisplay((prev) => ({ ...prev, handPose: snapshot.handPose }));
    setActivePoseName(snapshot.name);
    setActivePoseId(snapshot.id);
  }, []);

  const finishDrag = useCallback(() => {
    const anchor = dragAnchorRef.current;
    dragAnchorRef.current = null;
    // A click that moved nothing must not leave an empty undo step
    if (anchor && anchor.rotations !== currentPoseRef.current.rotations) pushHistory(anchor);
  }, [pushHistory]);

  const commitPoseChange = useCallback(
    (
      nextRotations: BoneRotations,
      opts: {
        animate?: boolean;
        label: string;
        id?: string | null;
        detail: PoseDetail | undefined;
        handPose?: HandPosePreset;
      },
    ) => {
      finishDrag();
      pushHistory(currentPoseRef.current);
      setAnimateTransition(opts.animate ?? true);
      setRotations(cloneRotations(nextRotations));
      setDetail(opts.detail);
      const { handPose } = opts;
      if (handPose) setDisplay((prev) => ({ ...prev, handPose }));
      setActivePoseName(opts.label);
      setActivePoseId(opts.id ?? null);
    },
    [finishDrag, pushHistory],
  );

  const handleMirrorPose = useCallback(() => {
    const cur = currentPoseRef.current;
    commitPoseChange(mirrorRotations(cur.rotations), {
      label: `${cur.name} (反転)`,
      detail: mirrorDetail(cur.detail),
    });
  }, [commitPoseChange]);

  const handleChangeHandPose = useCallback(
    (handPose: HandPosePreset) => {
      const cur = currentPoseRef.current;
      commitPoseChange(cur.rotations, {
        label: cur.name,
        id: cur.id,
        detail: withoutFingers(cur.detail),
        handPose,
      });
    },
    [commitPoseChange],
  );

  const handleDragStart = useCallback(() => {
    dragAnchorRef.current ??= currentPoseRef.current;
  }, []);

  const handleChangeBoneAxis = useCallback(
    (bone: BoneName, axis: 0 | 1 | 2, rad: number) => {
      setAnimateTransition(false);
      setRotations((prev) => {
        const next = cloneRotations(prev);
        next[bone][axis] = rad;
        return next;
      });
      setActivePoseId(null);
      setActivePoseName('カスタム調整');
    },
    [],
  );

  const handleIkPoseChange = useCallback((nextRotations: BoneRotations) => {
    setAnimateTransition(false);
    setRotations(cloneRotations(nextRotations));
    setActivePoseId(null);
    setActivePoseName('IK微調整');
  }, []);

  const handleUndo = useCallback(() => {
    const anchor = dragAnchorRef.current;
    if (anchor) {
      dragAnchorRef.current = null;
      showSnapshot(anchor);
      return;
    }
    const previous = historyRef.current.past.at(-1);
    if (!previous) return;
    const current = currentPoseRef.current;
    setHistory((h) => ({ past: h.past.slice(0, -1), future: [current, ...h.future] }));
    showSnapshot(previous);
  }, [showSnapshot]);

  const handleRedo = useCallback(() => {
    const next = historyRef.current.future[0];
    if (!next) return;
    const current = currentPoseRef.current;
    setHistory((h) => ({ past: [...h.past, current], future: h.future.slice(1) }));
    showSnapshot(next);
  }, [showSnapshot]);

  // Photo Pose Detection
  const handleProcessFile = useCallback(
    async (file: File) => {
      setIsDetecting(true);
      setDetectError(null);
      setDetectProgress('画像を準備中...');
      try {
        const result = await detectPoseFromFile(file, {
          quality: detectionQuality,
          onProgress: setDetectProgress,
        });
        setLastDetection(result);
        const primary = result.candidates[result.selectedIndex] ?? result.candidates[0];
        if (primary) {
          commitPoseChange(primary.rotations, {
            animate: true,
            label: '写真抽出ポーズ',
            detail: undefined,
          });
          viewportRef.current?.framePose({
            rotations: primary.rotations,
            handPose: currentPoseRef.current.handPose,
          });
        }
        if (window.innerWidth < 1024) {
          setMobileTab(null);
          setPhotoOverlayMode((prev) => (prev === 'none' ? 'pip' : prev));
        }
      } catch (err) {
        setDetectError(
          err instanceof Error
            ? err.message
            : 'ポーズの解析中にエラーが発生しました。別の写真でお試しください。',
        );
      } finally {
        setIsDetecting(false);
        setDetectProgress('');
      }
    },
    [commitPoseChange, detectionQuality],
  );

  const handleSelectCandidate = useCallback(
    (index: number) => {
      if (!lastDetection) return;
      const cand = lastDetection.candidates[index];
      if (!cand) return;
      setLastDetection({ ...lastDetection, selectedIndex: index });
      commitPoseChange(cand.rotations, {
        animate: true,
        label: `写真抽出（人物${index + 1}）`,
        detail: undefined,
      });
    },
    [commitPoseChange, lastDetection],
  );

  // Select Preset / Saved Pose
  const showPose = useCallback(
    (pose: PoseItem) => {
      const handPose = pose.handPose ?? currentPoseRef.current.handPose;
      commitPoseChange(pose.rotations, {
        label: pose.name,
        id: pose.id,
        detail: pose.detail,
        handPose,
      });
      if (pose.camera) {
        viewportRef.current?.applyCameraState(pose.camera);
      } else {
        viewportRef.current?.framePose({ rotations: pose.rotations, handPose, detail: pose.detail });
      }
    },
    [commitPoseChange],
  );

  const handleSelectPose = useCallback(
    (pose: PoseItem) => {
      showPose(pose);
      if (window.innerWidth < 1024) {
        setMobileSheetCompact(true);
      }
    },
    [showPose],
  );

  // Quick 1-Tap Artist Actions
  const handleRandomPose = useCallback(() => {
    const pool = [...savedPoses, ...PRESET_POSES].filter((p) => p.id !== activePoseId);
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (!picked) return;
    showPose(picked);
    showToast(`ポーズ: ${picked.name}`);
  }, [activePoseId, savedPoses, showPose, showToast]);

  const handleMirrorViewCheck = useCallback(() => {
    const cur = currentPoseRef.current;
    commitPoseChange(mirrorRotations(cur.rotations), {
      animate: false,
      label: `${cur.name} (鏡面)`,
      detail: mirrorDetail(cur.detail),
    });
    viewportRef.current?.flipCameraMirror();
    setDisplay((prev) => ({
      ...prev,
      lightAzimuth: prev.lightAzimuth === 0 ? 0 : -prev.lightAzimuth,
    }));
    showToast('鏡面反転チェックを適用');
  }, [commitPoseChange, showToast]);

  const handleExportReferencePng = useCallback(() => {
    const dataUrl = viewportRef.current?.exportReferencePng();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `posestudio-ref-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    showToast('リファレンス画像を書き出しました');
  }, [showToast]);

  // Save Current Pose
  const handleSaveCurrentPose = useCallback(
    async ({
      name,
      category,
      includeCamera,
    }: {
      name: string;
      category: PoseCategory;
      includeCamera: boolean;
    }) => {
      finishDrag();
      const thumbnail = viewportRef.current?.captureThumbnail() ?? '';
      const camera = includeCamera ? viewportRef.current?.getCameraState() : undefined;
      const newItem: PoseItem = {
        id: `pose-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        category,
        tags: [category === 'custom' ? 'カスタム' : category],
        rotations: cloneRotations(rotations),
        handPose: display.handPose,
        detail,
        camera,
        thumbnail: thumbnail || undefined,
        createdAt: Date.now(),
        isPreset: false,
      };
      await savePoseToDb(newItem);
      setSavedPoses((prev) => [newItem, ...prev]);
      setActivePoseId(newItem.id);
      setActivePoseName(newItem.name);
    },
    [detail, display.handPose, finishDrag, rotations],
  );

  const handleDeleteSavedPose = useCallback(async (id: string) => {
    await deletePoseFromDb(id);
    setSavedPoses((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleRenameSavedPose = useCallback(
    async (id: string, nextName: string) => {
      const target = savedPoses.find((p) => p.id === id);
      if (!target) return;
      const updated: PoseItem = { ...target, name: nextName };
      await savePoseToDb(updated);
      setSavedPoses((prev) => prev.map((p) => (p.id === id ? updated : p)));
      if (activePoseId === id) setActivePoseName(nextName);
    },
    [activePoseId, savedPoses],
  );

  const handleExportJson = useCallback(() => {
    const json = exportPosesToJson(savedPoses);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `posestudio-poses-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [savedPoses]);

  const handleImportJsonFile = useCallback(async (file: File): Promise<number> => {
    const text = await file.text();
    const items = parseImportedPosesJson(text);
    for (const item of items) {
      await savePoseToDb(item);
    }
    const refreshed = await getAllSavedPoses();
    setSavedPoses(refreshed);
    return items.length;
  }, []);

  // Practice Pool Calculation
  const practicePool = useMemo(
    () => getPoolForSource(practiceConfig.source, savedPoses),
    [practiceConfig.source, savedPoses],
  );

  const applyPracticePose = useCallback(
    (
      entry: PracticeHistoryEntry,
      view: { randomize: boolean; elevationMode: PracticeConfig['angleElevationMode'] },
    ) => {
      const { pose, mirrored, morphs } = entry;
      const poseView = {
        rotations: mirrored ? mirrorRotations(pose.rotations) : cloneRotations(pose.rotations),
        handPose: pose.handPose ?? currentPoseRef.current.handPose,
        detail: mirrored ? mirrorDetail(pose.detail) : pose.detail,
      };
      setAnimateTransition(true);
      setRotations(poseView.rotations);
      setDetail(poseView.detail);
      setDisplay((prev) => ({ ...prev, handPose: poseView.handPose }));
      setPracticeMorphs(morphs);
      setActivePoseId(pose.id);
      setActivePoseName(pose.name);
      if (entry.camera) {
        viewportRef.current?.frameFromCamera(entry.camera, poseView);
      } else if (view.randomize) {
        viewportRef.current?.setRandomCamera(view.elevationMode, poseView);
      } else if (pose.camera && !mirrored) {
        viewportRef.current?.applyCameraState(pose.camera);
      } else {
        viewportRef.current?.framePose(poseView);
      }
    },
    [],
  );

  const makePracticeEntry = useCallback(
    (pose: PoseItem, config: PracticeConfig): PracticeHistoryEntry => ({
      pose,
      mirrored: config.randomMirror && Math.random() < 0.5,
      morphs:
        config.randomBody && display.modelPreset === 'realistic'
          ? Math.random() < 0.5
            ? MALE_BODY
            : FEMALE_BODY
          : null,
    }),
    [display.modelPreset],
  );

  const drawNextPoseFromQueue = useCallback((pool: PoseItem[]): PoseItem | null => {
    if (pool.length === 0) return null;
    if (
      practiceQueueRef.current.length === 0 ||
      practiceCursorRef.current >= practiceQueueRef.current.length
    ) {
      practiceQueueRef.current = shuffleArray(pool);
      practiceCursorRef.current = 0;
    }
    const pose = practiceQueueRef.current[practiceCursorRef.current];
    practiceCursorRef.current += 1;
    return pose;
  }, []);

  const startPracticeSession = useCallback(
    (overridePatch?: Partial<PracticeConfig>) => {
      const effectiveConfig: PracticeConfig = overridePatch
        ? { ...practiceConfig, ...overridePatch }
        : practiceConfig;
      if (overridePatch) {
        setPracticeConfig(effectiveConfig);
      }

      const pool = getPoolForSource(effectiveConfig.source, savedPoses);
      if (pool.length === 0) return;

      if (effectiveConfig.soundEnabled) unlockAudio();
      finishDrag();
      pushHistory(currentPoseRef.current);
      setSelectedBone(null);
      setCameraLocked(false);
      setInteractionMode('view');
      setPracticeModalOpen(false);
      setMobileTab(null);
      setPhotoOverlayMode('none');

      practiceQueueRef.current = shuffleArray(pool);
      practiceCursorRef.current = 0;
      const firstPose = drawNextPoseFromQueue(pool);
      if (!firstPose) return;

      const entry = makePracticeEntry(firstPose, effectiveConfig);
      applyPracticePose(entry, {
        randomize: effectiveConfig.randomAngle,
        elevationMode: effectiveConfig.angleElevationMode,
      });
      entry.camera = viewportRef.current?.getCameraState();
      practiceHistoryRef.current = [entry];
      practiceHistoryIdxRef.current = 0;

      if (effectiveConfig.soundEnabled) playPoseChange();

      setPractice({
        active: true,
        isResting: false,
        isPaused: false,
        isCompleted: false,
        remainingSec: effectiveConfig.durationSec,
        totalSecForStep: effectiveConfig.durationSec,
        currentIndex: 1,
        currentPose: firstPose,
        isMirrored: entry.mirrored,
        completedInSession: 0,
        elapsedSessionSec: 0,
      });
    },
    [
      applyPracticePose,
      drawNextPoseFromQueue,
      finishDrag,
      makePracticeEntry,
      practiceConfig,
      pushHistory,
      savedPoses,
    ],
  );

  const practiceRef = useRef(practice);
  practiceRef.current = practice;

  const advanceToNextPose = useCallback(
    (countCompleted: boolean) => {
      const cur = practiceRef.current;
      if (!cur.active) return;

      let nextCompleted = cur.completedInSession;
      if (countCompleted) {
        nextCompleted += 1;
        const updatedStats = recordPracticePose(cur.totalSecForStep);
        setStats(updatedStats);
      }

      if (practiceConfig.count > 0 && nextCompleted >= practiceConfig.count) {
        if (practiceConfig.soundEnabled) playSessionComplete();
        setPractice({
          ...cur,
          active: false,
          isCompleted: true,
          completedInSession: nextCompleted,
        });
        return;
      }

      const practiceView = {
        randomize: practiceConfig.randomAngle,
        elevationMode: practiceConfig.angleElevationMode,
      };

      // If user stepped backward, replay forward through history first
      const nextHistIdx = practiceHistoryIdxRef.current + 1;
      let nextEntry: PracticeHistoryEntry | undefined = practiceHistoryRef.current[nextHistIdx];

      if (nextEntry) {
        practiceHistoryIdxRef.current = nextHistIdx;
        applyPracticePose(nextEntry, practiceView);
      } else {
        const nextPose = drawNextPoseFromQueue(practicePool);
        if (!nextPose) return;
        nextEntry = makePracticeEntry(nextPose, practiceConfig);
        applyPracticePose(nextEntry, practiceView);
        nextEntry.camera = viewportRef.current?.getCameraState();
        practiceHistoryRef.current.push(nextEntry);
        practiceHistoryIdxRef.current = practiceHistoryRef.current.length - 1;
      }

      const useRest = practiceConfig.restSec > 0;
      if (practiceConfig.soundEnabled) playPoseChange();

      setPractice({
        ...cur,
        isResting: useRest,
        remainingSec: useRest ? practiceConfig.restSec : practiceConfig.durationSec,
        totalSecForStep: useRest ? practiceConfig.restSec : practiceConfig.durationSec,
        currentIndex: cur.currentIndex + 1,
        currentPose: nextEntry.pose,
        isMirrored: nextEntry.mirrored,
        completedInSession: nextCompleted,
      });
    },
    [
      applyPracticePose,
      drawNextPoseFromQueue,
      makePracticeEntry,
      practiceConfig,
      practicePool,
    ],
  );

  const goToPrevPracticePose = useCallback(() => {
    const cur = practiceRef.current;
    if (!cur.active || practiceHistoryIdxRef.current <= 0) return;

    practiceHistoryIdxRef.current -= 1;
    const prevEntry = practiceHistoryRef.current[practiceHistoryIdxRef.current];
    if (!prevEntry) return;

    applyPracticePose(prevEntry, {
      randomize: false,
      elevationMode: practiceConfig.angleElevationMode,
    });
    if (practiceConfig.soundEnabled) playPoseChange();

    setPractice({
      ...cur,
      isResting: false,
      remainingSec: practiceConfig.durationSec,
      totalSecForStep: practiceConfig.durationSec,
      currentIndex: Math.max(1, cur.currentIndex - 1),
      currentPose: prevEntry.pose,
      isMirrored: prevEntry.mirrored,
    });
  }, [
    applyPracticePose,
    practiceConfig.angleElevationMode,
    practiceConfig.durationSec,
    practiceConfig.soundEnabled,
  ]);

  useEffect(() => {
    if (!practice.active || practice.isPaused || practice.isCompleted) return;

    // Measured against the clock: intervals are throttled in background tabs and drift under load
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const passed = (now - last) / 1000;
      last = now;
      const cur = practiceRef.current;
      if (!cur.active || cur.isPaused || cur.isCompleted) return;

      const nextRem = Math.max(0, cur.remainingSec - passed);
      const secondChanged = Math.ceil(nextRem) !== Math.ceil(cur.remainingSec);
      const tickFrom = cur.isResting ? 3 : 5;
      if (practiceConfig.soundEnabled && nextRem > 0 && secondChanged && nextRem <= tickFrom) {
        playTick();
      }

      const updated: PracticeSessionState = {
        ...cur,
        remainingSec: nextRem,
        elapsedSessionSec: cur.isResting
          ? cur.elapsedSessionSec
          : cur.elapsedSessionSec + Math.min(passed, cur.remainingSec),
      };
      practiceRef.current = updated;

      if (nextRem > 0) {
        setPractice(updated);
      } else if (cur.isResting) {
        if (practiceConfig.soundEnabled) playPoseChange();
        setPractice({
          ...updated,
          isResting: false,
          remainingSec: practiceConfig.durationSec,
          totalSecForStep: practiceConfig.durationSec,
        });
      } else {
        advanceToNextPose(true);
      }
    }, 200);

    return () => window.clearInterval(timer);
  }, [
    advanceToNextPose,
    practice.active,
    practice.isCompleted,
    practice.isPaused,
    practiceConfig.durationSec,
    practiceConfig.soundEnabled,
  ]);

  // Global Paste (Ctrl+V image) and Keyboard Shortcuts
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            setDesktopTab('photo');
            setSidebarOpen(true);
            if (window.innerWidth < 1024) setMobileTab('photo');
            void handleProcessFile(file);
            break;
          }
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        const key = e.key.toLowerCase();
        if (!e.altKey && (key === 'z' || key === 'y') && !practiceRef.current.active) {
          e.preventDefault();
          if (key === 'y' || e.shiftKey) handleRedo();
          else handleUndo();
        }
        // Everything else (Ctrl+R, Ctrl+H, Alt+←...) belongs to the browser
        return;
      }

      if (e.key === 'Escape') {
        setPracticeModalOpen(false);
        setQrModalOpen(false);
        return;
      }

      if (e.key.toLowerCase() === 'h' && !practiceRef.current.active) {
        e.preventDefault();
        setZenMode((z) => !z);
        return;
      }

      if (e.key.toLowerCase() === 'r' && !practiceRef.current.active) {
        e.preventDefault();
        viewportRef.current?.setCameraPreset('reset');
        return;
      }

      if (e.code === 'Space' && practiceRef.current.active) {
        e.preventDefault();
        setPractice((p) => ({ ...p, isPaused: !p.isPaused }));
        return;
      }

      if (e.key === 'ArrowRight' && practiceRef.current.active) {
        e.preventDefault();
        advanceToNextPose(false);
        return;
      }

      if (e.key === 'ArrowLeft' && practiceRef.current.active) {
        e.preventDefault();
        goToPrevPracticePose();
      }
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [advanceToNextPose, goToPrevPracticePose, handleProcessFile, handleRedo, handleUndo]);

  const canUndo = history.past.length > 0 || dragAnchorRef.current !== null;
  const canRedo = history.future.length > 0;

  const openSaveDialog = () => {
    setDesktopTab('library');
    setSidebarOpen(true);
    if (window.innerWidth < 1024) {
      setMobileTab('library');
      setMobileSheetCompact(false);
    }
    setOpenSaveSignal((s) => s + 1);
  };

  const openEditorTab = (mode?: EditToolMode) => {
    if (mode) setEditToolMode(mode);
    setDesktopTab('edit');
    setSidebarOpen(true);
    if (window.innerWidth < 1024) {
      setMobileTab('edit');
      setMobileSheetCompact(false);
    }
  };

  const renderPanelContent = (tab: PanelTab) => {
    switch (tab) {
      case 'photo':
        return (
          <PhotoPosePanel
            isDetecting={isDetecting}
            progressMessage={detectProgress}
            errorMessage={detectError}
            quality={detectionQuality}
            lastResult={lastDetection}
            photoOverlayMode={photoOverlayMode}
            photoOpacity={photoOpacity}
            onChangeQuality={setDetectionQuality}
            onSelectCandidate={handleSelectCandidate}
            onChangeOverlayMode={setPhotoOverlayMode}
            onChangePhotoOpacity={setPhotoOpacity}
            onProcessFile={handleProcessFile}
            onMirrorPose={handleMirrorPose}
            onGoToEditor={() => openEditorTab('ik')}
            onGoToSave={openSaveDialog}
          />
        );
      case 'edit':
        return (
          <PoseEditorPanel
            rotations={rotations}
            selectedBone={selectedBone}
            editToolMode={editToolMode}
            handPose={detail?.fingers ? null : display.handPose}
            onChangeEditToolMode={setEditToolMode}
            onChangeHandPose={handleChangeHandPose}
            onSelectBone={setSelectedBone}
            onSliderStart={handleDragStart}
            onSliderCommit={finishDrag}
            onChangeBoneAxis={handleChangeBoneAxis}
            onResetBone={(bone) => {
              const next = cloneRotations(rotations);
              next[bone] = [0, 0, 0];
              commitPoseChange(next, { label: 'カスタム調整', detail });
            }}
            onResetAll={() =>
              commitPoseChange(createNeutralRotations(), {
                label: 'ニュートラル直立',
                detail: undefined,
              })
            }
            onMirror={handleMirrorPose}
            onCopySide={(from) =>
              commitPoseChange(copySideRotations(rotations, from), {
                label: 'カスタム調整',
                detail: copySideDetail(detail, from),
              })
            }
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={handleUndo}
            onRedo={handleRedo}
          />
        );
      case 'display':
        return (
          <DisplayPanel
            display={display}
            hasMorphs={hasMorphs}
            onUpdate={(patch) =>
              setDisplay((prev) => {
                const next = { ...prev, ...patch };
                const needsEcorche = next.renderStyle === 'skeleton' || next.renderStyle === 'xray';
                if ((patch.renderStyle === 'skeleton' || patch.renderStyle === 'xray') && next.modelPreset !== 'ecorche') {
                  next.modelPreset = 'ecorche';
                } else if (
                  patch.modelPreset === 'ecorche' &&
                  prev.modelPreset !== 'ecorche' &&
                  prev.renderStyle === 'clay'
                ) {
                  next.renderStyle = 'muscle-color';
                } else if (
                  patch.modelPreset &&
                  patch.modelPreset !== 'ecorche' &&
                  needsEcorche
                ) {
                  next.renderStyle = patch.modelPreset === 'blocks' ? 'clay' : 'muscle-color';
                }
                return next;
              })
            }
            onSelectCustomGlb={(file) => {
              const url = URL.createObjectURL(file);
              setDisplay((prev) => ({
                ...prev,
                modelPreset: 'custom',
                customModelUrl: url,
                customModelName: file.name,
                renderStyle:
                  prev.renderStyle === 'skeleton' || prev.renderStyle === 'xray'
                    ? 'clay'
                    : prev.renderStyle,
              }));
            }}
          />
        );
      case 'library':
        return (
          <LibraryPanel
            presets={PRESET_POSES}
            savedPoses={savedPoses}
            activePoseId={activePoseId}
            openSaveSignal={openSaveSignal}
            onSelectPose={handleSelectPose}
            onSaveCurrentPose={handleSaveCurrentPose}
            onDeleteSavedPose={handleDeleteSavedPose}
            onRenameSavedPose={handleRenameSavedPose}
            onExportJson={handleExportJson}
            onImportJsonFile={handleImportJsonFile}
          />
        );
    }
  };

  const tabMeta: Array<{ id: PanelTab; label: string; icon: typeof Camera }> = [
    { id: 'photo', label: '写真変換', icon: Camera },
    { id: 'edit', label: '微調整', icon: Move },
    { id: 'display', label: 'モデル・光', icon: Sliders },
    { id: 'library', label: 'ポーズ', icon: Layers },
  ];

  const hideStudioChrome = zenMode || practice.active;
  const showGizmos =
    !hideStudioChrome &&
    ((sidebarOpen && desktopTab === 'edit') || mobileTab === 'edit');


  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#f5f6f8] text-slate-900">
      {/* Minimal White Studio Header */}
      {!hideStudioChrome && (
        <header className="z-20 flex h-13 shrink-0 items-center justify-between border-b border-slate-200/80 bg-white/85 px-3 backdrop-blur-md sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <img src={assetUrl('icon.svg')} alt="" className="h-7 w-7 rounded-lg shadow-2xs" />
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-slate-900">PoseStudio</h1>
              <span className="hidden max-w-[200px] truncate rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 sm:inline-block">
                {activePoseName}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              title="スマホで開く・ホーム画面に追加"
              className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              <Smartphone className="h-3.5 w-3.5 text-indigo-600" />
              <span className="hidden sm:inline">スマホ</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDesktopTab('photo');
                setSidebarOpen(true);
                if (window.innerWidth < 1024) setMobileTab('photo');
              }}
              className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 sm:flex"
            >
              <Camera className="h-3.5 w-3.5 text-indigo-600" />
              <span>写真から抽出</span>
            </button>

            <button
              type="button"
              onClick={() => setPracticeModalOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm shadow-amber-500/20 transition hover:bg-amber-600"
            >
              <Timer className="h-3.5 w-3.5" />
              <span className="sm:hidden">練習</span>
              <span className="hidden sm:inline">30秒ドローイング</span>
            </button>

            <button
              type="button"
              onClick={openSaveDialog}
              title="現在のポーズを保存"
              className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">保存</span>
            </button>

            <button
              type="button"
              onClick={() => setSidebarOpen((s) => !s)}
              title={sidebarOpen ? 'パネルを閉じる' : 'パネルを開く'}
              className="hidden items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 shadow-2xs transition hover:bg-slate-50 lg:flex"
            >
              {sidebarOpen ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>
      )}

      {/* Main Content */}
      <div className="relative flex min-h-0 flex-1">
        {/* 3D Viewport Area */}
        <main className="relative min-w-0 flex-1 overflow-hidden">
          <Viewport3D
            ref={viewportRef}
            rotations={rotations}
            detail={detail}
            uiInsets={practice.active ? UI_INSETS.practice : zenMode ? UI_INSETS.zen : UI_INSETS.studio}
            animatePoseTransition={animateTransition}
            display={viewDisplay}
            selectedBone={selectedBone}
            editToolMode={editToolMode}
            interactionMode={interactionMode}
            cameraLocked={cameraLocked}
            showGizmos={showGizmos}
            photoOverlayMode={photoOverlayMode}
            photoPreviewUrl={lastDetection?.previewDataUrl}
            photoOpacity={photoOpacity}
            onSelectBone={setSelectedBone}
            onIkPoseStart={handleDragStart}
            onIkPoseChange={handleIkPoseChange}
            onIkPoseCommit={finishDrag}
            onLightDrag={(az, el) =>
              setDisplay((prev) => ({ ...prev, lightAzimuth: az, lightElevation: el }))
            }
            onModelStatusChange={(info) => {
              if (!info.loading) setHasMorphs(info.hasMorphs);
            }}
            onFocalLengthSync={(f) => setDisplay((prev) => ({ ...prev, focalLength: f }))}
          />

          <ViewportOverlays
            overlayGrid={display.overlayGrid}
            studioBackground={display.studioBackground}
            zenMode={zenMode}
            isPracticing={practice.active}
            interactionMode={interactionMode}
            cameraLocked={cameraLocked}
            mobileSheetOpen={Boolean(mobileTab)}
            selectedBone={selectedBone}
            canUndo={canUndo}
            canRedo={canRedo}
            lightAzimuth={display.lightAzimuth}
            lightElevation={display.lightElevation}
            onToggleZenMode={() => setZenMode((z) => !z)}
            onChangeInteractionMode={(m) => {
              setInteractionMode(m);
              if (m !== 'view' && cameraLocked) setCameraLocked(false);
            }}
            onToggleCameraLock={() => setCameraLocked((l) => !l)}
            onCameraPreset={(preset: CameraPreset) => viewportRef.current?.setCameraPreset(preset)}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onMirrorPose={handleMirrorPose}
            onRandomPose={handleRandomPose}
            onRandomAngle={() => viewportRef.current?.setRandomCamera('dynamic')}
            onMirrorViewCheck={handleMirrorViewCheck}
            onExportPng={handleExportReferencePng}
            onResetLight={() =>
              setDisplay((prev) => ({
                ...prev,
                lightPreset: 'studio',
                lightAzimuth: 36,
                lightElevation: 46,
                lightContrast: 0.52,
              }))
            }
            onOpenBoneEditor={() => openEditorTab(editToolMode)}
            onClearSelectedBone={() => setSelectedBone(null)}
            onShowQuickGuide={() => setQuickGuideOpen(true)}
          />

          {/* First-time 3-Line Quick Guide */}
          {quickGuideOpen && !hideStudioChrome && !mobileTab && (
            <div className="pointer-events-auto absolute top-14 left-3 z-20 w-72 rounded-2xl border border-indigo-200/90 bg-white/95 p-3.5 text-xs text-slate-700 shadow-xl backdrop-blur-md">
              <div className="flex items-center justify-between">
                <span className="font-bold text-indigo-950">かんたん操作ガイド</span>
                <button
                  type="button"
                  onClick={dismissQuickGuide}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-slate-600">
                <li>
                  • <strong className="text-slate-900">1本指ドラッグ</strong>で視点回転・ピンチで拡大
                </li>
                <li>
                  • 右上の<strong className="text-indigo-700">「ポーズ」</strong>で手足や胸を直接ドラッグ
                </li>
                <li>
                  • <strong className="text-amber-700">「練習」</strong>でスリープ防止つきタイマー開始
                </li>
              </ul>
            </div>
          )}

          {/* Transient Feedback Toast */}
          {toastNote && (
            <div className="pointer-events-none absolute inset-x-0 top-16 z-30 flex justify-center px-4">
              <div className="rounded-full border border-slate-200/80 bg-slate-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md">
                {toastNote}
              </div>
            </div>
          )}

          {/* PiP Reference Photo Floating Window */}
          {photoOverlayMode === 'pip' && lastDetection && !hideStudioChrome && (
            <div className="absolute top-14 left-3 z-20 w-32 overflow-hidden rounded-2xl border border-slate-200/90 bg-white/90 shadow-lg backdrop-blur-md sm:w-40">
              <div className="flex items-center justify-between border-b border-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">
                <span>元写真比較</span>
                <button
                  type="button"
                  onClick={() => setPhotoOverlayMode('none')}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <img
                src={lastDetection.previewDataUrl}
                alt="参考写真"
                className="max-h-40 w-full bg-slate-100 object-contain"
              />
            </div>
          )}
        </main>

        {/* Desktop Frosted Glass Sidebar */}
        {!hideStudioChrome && sidebarOpen && (
          <aside className="hidden w-[372px] shrink-0 flex-col border-l border-slate-200/90 bg-white/92 backdrop-blur-xl lg:flex">
            <div className="grid grid-cols-4 border-b border-slate-200/80 bg-slate-50/70 p-1.5">
              {tabMeta.map((tab) => {
                const Icon = tab.icon;
                const active = desktopTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDesktopTab(tab.id)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-semibold transition ${
                      active
                        ? 'bg-white text-indigo-600 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="studio-scroll flex-1 overflow-y-auto p-4">
              {renderPanelContent(desktopTab)}
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Bottom Sheet */}
      {!hideStudioChrome && mobileTab && (
        <div
          className={`z-20 flex flex-col rounded-t-3xl border-t border-slate-200 bg-white/95 shadow-2xl backdrop-blur-xl transition-all lg:hidden ${
            mobileSheetCompact ? 'max-h-[34dvh]' : 'max-h-[54dvh]'
          }`}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-2">
            <span className="text-xs font-bold text-slate-800">
              {tabMeta.find((t) => t.id === mobileTab)?.label}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMobileSheetCompact((c) => !c)}
                title={mobileSheetCompact ? 'パネルを広げる' : 'モデルが見やすいよう小さくする'}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                {mobileSheetCompact ? (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>広げる</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    <span>小さく</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setMobileTab(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="studio-scroll flex-1 overflow-y-auto p-3.5">
            {renderPanelContent(mobileTab)}
          </div>
        </div>
      )}

      {/* Mobile Bottom Dock */}
      {!hideStudioChrome && (
        <nav className="z-20 grid shrink-0 grid-cols-5 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-md lg:hidden">
          <button
            type="button"
            onClick={() => {
              setMobileSheetCompact(false);
              setMobileTab((t) => (t === 'photo' ? null : 'photo'));
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
              mobileTab === 'photo' ? 'text-indigo-600' : 'text-slate-500'
            }`}
          >
            <Camera className="h-4 w-4" />
            <span>写真</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSheetCompact(false);
              setMobileTab((t) => (t === 'edit' ? null : 'edit'));
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
              mobileTab === 'edit' ? 'text-indigo-600' : 'text-slate-500'
            }`}
          >
            <Move className="h-4 w-4" />
            <span>微調整</span>
          </button>

          <button
            type="button"
            onClick={() => setPracticeModalOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-bold text-amber-600"
          >
            <Timer className="h-4 w-4" />
            <span>練習</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSheetCompact(false);
              setMobileTab((t) => (t === 'display' ? null : 'display'));
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
              mobileTab === 'display' ? 'text-indigo-600' : 'text-slate-500'
            }`}
          >
            <Sliders className="h-4 w-4" />
            <span>モデル</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSheetCompact(false);
              setMobileTab((t) => (t === 'library' ? null : 'library'));
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
              mobileTab === 'library' ? 'text-indigo-600' : 'text-slate-500'
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>ポーズ</span>
          </button>
        </nav>
      )}

      {/* Share / QR Modal */}
      <ShareQrModal isOpen={qrModalOpen} onClose={() => setQrModalOpen(false)} />

      {/* Practice Setup Modal */}
      <PracticeSetupModal
        isOpen={practiceModalOpen}
        config={practiceConfig}
        stats={stats}
        savedCount={savedPoses.length}
        presetCount={PRESET_POSES.length}
        availablePoolCount={practicePool.length}
        onChangeConfig={(patch) => setPracticeConfig((prev) => ({ ...prev, ...patch }))}
        onQuickStart={(patch) => startPracticeSession(patch)}
        onStart={() => startPracticeSession()}
        onClose={() => setPracticeModalOpen(false)}
      />

      {/* Practice Floating HUD & Completion */}
      <PracticeHUD
        active={practice.active}
        isResting={practice.isResting}
        isPaused={practice.isPaused}
        isCompleted={practice.isCompleted}
        remainingSec={practice.remainingSec}
        totalSecForStep={practice.totalSecForStep}
        currentIndex={
          practiceConfig.count > 0
            ? Math.min(practice.completedInSession + 1, practiceConfig.count)
            : practice.currentIndex
        }
        targetCount={practiceConfig.count}
        poseName={practice.currentPose?.name ?? activePoseName}
        isMirrored={practice.isMirrored}
        completedInSession={practice.completedInSession}
        elapsedSessionSec={practice.elapsedSessionSec}
        stats={stats}
        studioBackground={display.studioBackground}
        canGoPrev={practiceHistoryIdxRef.current > 0}
        wakeLockActive={wakeLock.active}
        showCenterLine={display.showCenterLine}
        silhouette={display.silhouette}
        isBlockMode={display.modelPreset === 'blocks'}
        onTogglePause={() => setPractice((p) => ({ ...p, isPaused: !p.isPaused }))}
        onAddTime={() =>
          setPractice((p) => ({
            ...p,
            remainingSec: p.remainingSec + 15,
            totalSecForStep: p.totalSecForStep + 15,
          }))
        }
        onShuffleAngle={() => viewportRef.current?.setRandomCamera(practiceConfig.angleElevationMode)}
        onPrevPose={goToPrevPracticePose}
        onSkipNext={() => advanceToNextPose(false)}
        onStop={() => setPractice(INITIAL_PRACTICE_STATE)}
        onRestart={() => startPracticeSession()}
        onCloseComplete={() => setPractice(INITIAL_PRACTICE_STATE)}
        onToggleCenterLine={() =>
          setDisplay((prev) => ({ ...prev, showCenterLine: !prev.showCenterLine }))
        }
        onToggleSilhouette={() =>
          setDisplay((prev) => ({ ...prev, silhouette: !prev.silhouette }))
        }
        onToggleBlockMode={() =>
          setDisplay((prev) => ({
            ...prev,
            modelPreset: prev.modelPreset === 'blocks' ? nonBlockModelRef.current : 'blocks',
            renderStyle:
              prev.modelPreset !== 'blocks' &&
              (prev.renderStyle === 'skeleton' || prev.renderStyle === 'xray')
                ? 'clay'
                : prev.renderStyle,
          }))
        }
      />
    </div>
  );
}

export default App;
