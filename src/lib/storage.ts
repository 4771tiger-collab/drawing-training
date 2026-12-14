import type {
  DisplaySettings,
  HandPosePreset,
  PoseDetail,
  PoseItem,
  PracticeConfig,
  PracticeStats,
  PropKind,
} from '../types/pose';
import { cloneRotations, createNeutralRotations } from './poseMath';

const DB_NAME = 'pose-studio-db';
const DB_VERSION = 1;
const STORE_NAME = 'poses';
const STATS_KEY = 'pose-studio-practice-stats-v1';
const DISPLAY_KEY = 'pose-studio-display-settings-v1';
const PRACTICE_CONFIG_KEY = 'pose-studio-practice-config-v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function getAllSavedPoses(): Promise<PoseItem[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as PoseItem[]) || [];
      items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      resolve(items);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read poses'));
    tx.oncomplete = () => db.close();
  });
}

export async function savePoseToDb(pose: PoseItem): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({
      ...pose,
      isPreset: false,
      rotations: cloneRotations(pose.rotations),
    });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save pose'));
    };
  });
}

export async function deletePoseFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete pose'));
    };
  });
}

export function exportPosesToJson(poses: PoseItem[]): string {
  const payload = {
    app: 'PoseStudio',
    version: 1,
    exportedAt: new Date().toISOString(),
    poses: poses.map((p) => ({
      ...p,
      isPreset: false,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

function isValidVec3(v: unknown): v is [number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    typeof v[0] === 'number' &&
    Number.isFinite(v[0]) &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[1]) &&
    typeof v[2] === 'number' &&
    Number.isFinite(v[2])
  );
}

const HAND_POSES: HandPosePreset[] = ['relaxed', 'grace', 'open', 'fist', 'grip', 'point'];
const PROP_KINDS: PropKind[] = ['seat', 'rail', 'bar', 'sword', 'swords', 'spear', 'club', 'bow'];

function parseCurls(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length !== 15) return null;
  if (!v.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  return v.map((n: number) => Math.max(-0.6, Math.min(2, n)));
}

function parseDetail(raw: unknown): PoseDetail | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const detail: PoseDetail = {};
  if (obj.fingers && typeof obj.fingers === 'object') {
    const f = obj.fingers as Record<string, unknown>;
    const left = parseCurls(f.left);
    const right = parseCurls(f.right);
    if (left && right) detail.fingers = { left, right };
  }
  if (typeof obj.lift === 'number' && Number.isFinite(obj.lift) && obj.lift > 0) {
    detail.lift = Math.min(2, obj.lift);
  }
  const prop = PROP_KINDS.find((kind) => kind === obj.prop);
  if (prop) detail.prop = prop;
  return Object.keys(detail).length > 0 ? detail : undefined;
}

export function parseImportedPosesJson(jsonText: string): PoseItem[] {
  const parsed = JSON.parse(jsonText) as { poses?: unknown } | unknown[];
  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray(parsed.poses)
      ? parsed.poses
      : null;

  if (!rawList) {
    throw new Error('有効なポーズデータ形式ではありません。');
  }

  const valid: PoseItem[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawRot = obj.rotations;
    if (!rawRot || typeof rawRot !== 'object') continue;

    const base = createNeutralRotations();
    const rotObj = rawRot as Record<string, unknown>;
    for (const key of Object.keys(base) as Array<keyof typeof base>) {
      if (isValidVec3(rotObj[key])) {
        base[key] = [rotObj[key][0], rotObj[key][1], rotObj[key][2]];
      }
    }

    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'インポートポーズ';
    const rawCat = obj.category;
    const category: PoseItem['category'] =
      rawCat === 'standing' ||
      rawCat === 'action' ||
      rawCat === 'sitting' ||
      rawCat === 'gesture' ||
      rawCat === 'reclining' ||
      rawCat === 'custom'
        ? rawCat
        : 'custom';

    const tags = Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === 'string')
      : [];

    let camera: PoseItem['camera'];
    if (obj.camera && typeof obj.camera === 'object') {
      const c = obj.camera as Record<string, unknown>;
      if (isValidVec3(c.position) && isValidVec3(c.target) && typeof c.focalLength === 'number') {
        camera = {
          position: c.position,
          target: c.target,
          focalLength: c.focalLength,
        };
      }
    }

    valid.push({
      id: `pose-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      category,
      tags,
      rotations: base,
      handPose: HAND_POSES.find((h) => h === obj.handPose),
      detail: parseDetail(obj.detail),
      camera,
      thumbnail: typeof obj.thumbnail === 'string' ? obj.thumbnail : undefined,
      createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
      isPreset: false,
    });
  }

  if (valid.length === 0) {
    throw new Error('読み込めるポーズが見つかりませんでした。');
  }

  return valid;
}

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPracticeStats(): PracticeStats {
  const today = getTodayKey();
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) {
      return { dateKey: today, todayCount: 0, totalCount: 0, totalSeconds: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<PracticeStats>;
    return {
      dateKey: today,
      todayCount: parsed.dateKey === today ? parsed.todayCount ?? 0 : 0,
      totalCount: parsed.totalCount ?? 0,
      totalSeconds: parsed.totalSeconds ?? 0,
    };
  } catch {
    return { dateKey: today, todayCount: 0, totalCount: 0, totalSeconds: 0 };
  }
}

export function recordPracticePose(secondsSpent: number): PracticeStats {
  const current = getPracticeStats();
  const next: PracticeStats = {
    dateKey: current.dateKey,
    todayCount: current.todayCount + 1,
    totalCount: current.totalCount + 1,
    totalSeconds: current.totalSeconds + Math.max(0, Math.round(secondsSpent)),
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function loadDisplaySettings(defaults: DisplaySettings): DisplaySettings {
  try {
    const raw = localStorage.getItem(DISPLAY_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DisplaySettings>;
    const modelPreset =
      parsed.modelPreset && parsed.modelPreset !== 'custom' ? parsed.modelPreset : defaults.modelPreset;
    return {
      ...defaults,
      ...parsed,
      modelPreset,
      customModelUrl: undefined,
      customModelName: undefined,
      morphs: {
        ...defaults.morphs,
        ...(parsed.morphs ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

export function saveDisplaySettings(settings: DisplaySettings): void {
  try {
    const toSave: DisplaySettings = {
      ...settings,
      modelPreset: settings.modelPreset === 'custom' ? 'realistic' : settings.modelPreset,
      customModelUrl: undefined,
      customModelName: undefined,
    };
    localStorage.setItem(DISPLAY_KEY, JSON.stringify(toSave));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPracticeConfig(defaults: PracticeConfig): PracticeConfig {
  try {
    const raw = localStorage.getItem(PRACTICE_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PracticeConfig>;
    return {
      ...defaults,
      ...parsed,
    };
  } catch {
    return defaults;
  }
}

export function savePracticeConfig(config: PracticeConfig): void {
  try {
    localStorage.setItem(PRACTICE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}
