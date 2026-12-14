import { FilesetResolver, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import type {
  Landmark2D,
  PoseDetectionCandidate,
  PoseDetectionQuality,
  PoseDetectionResult,
} from '../types/pose';
import { retargetPoseFromWorldLandmarks } from './poseRetargeter';

const JSDELIVR_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const UNPKG_WASM_URL = 'https://unpkg.com/@mediapipe/tasks-vision@1.2.3/wasm';

const HEAVY_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';
const FULL_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
const LITE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const landmarkerCache = new Map<PoseDetectionQuality, Promise<PoseLandmarker>>();

async function resolveVisionFileset(onProgress?: (msg: string) => void) {
  onProgress?.('AIエンジン（WebAssembly）を読み込み中...');
  try {
    return await FilesetResolver.forVisionTasks(JSDELIVR_WASM_URL);
  } catch {
    return await FilesetResolver.forVisionTasks(UNPKG_WASM_URL);
  }
}

async function createPoseLandmarker(
  quality: PoseDetectionQuality,
  onProgress?: (msg: string) => void,
): Promise<PoseLandmarker> {
  const vision = await resolveVisionFileset(onProgress);
  onProgress?.(
    quality === 'heavy'
      ? '高精度ポーズ推定モデル (Heavy) を読み込み中（初回のみ数秒かかります）...'
      : '高速ポーズ推定モデル (Full) を読み込み中...',
  );

  const modelOrder =
    quality === 'heavy'
      ? [HEAVY_MODEL_URL, FULL_MODEL_URL, LITE_MODEL_URL]
      : [FULL_MODEL_URL, LITE_MODEL_URL];

  let lastError: unknown;
  for (const modelAssetPath of modelOrder) {
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        return await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath, delegate },
          runningMode: 'IMAGE',
          numPoses: 3,
          minPoseDetectionConfidence: 0.4,
          minPosePresenceConfidence: 0.4,
          minTrackingConfidence: 0.4,
        });
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('ポーズ推定モデルの初期化に失敗しました。ネットワーク接続を確認してください。');
}

function getLandmarker(
  quality: PoseDetectionQuality,
  onProgress?: (msg: string) => void,
): Promise<PoseLandmarker> {
  const cached = landmarkerCache.get(quality);
  if (cached) return cached;
  const promise = createPoseLandmarker(quality, onProgress).catch((err) => {
    landmarkerCache.delete(quality);
    throw err;
  });
  landmarkerCache.set(quality, promise);
  return promise;
}

interface PreparedImage {
  previewCanvas: HTMLCanvasElement;
  paddedCanvas: HTMLCanvasElement;
  imageAspect: number;
  padRatio: number;
}

async function fileToPreparedCanvases(
  file: Blob,
  maxEdge = 1024,
  padRatio = 0.15,
): Promise<PreparedImage> {
  let width: number;
  let height: number;
  let drawSource: CanvasImageSource;
  let cleanup: () => void = () => {};

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    width = bitmap.width;
    height = bitmap.height;
    drawSource = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像の読み込みに失敗しました。'));
      el.src = url;
    });
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
    drawSource = img;
    cleanup = () => URL.revokeObjectURL(url);
  }

  try {
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = targetW;
    previewCanvas.height = targetH;
    const pCtx = previewCanvas.getContext('2d');
    if (!pCtx) throw new Error('描画コンテキストの初期化に失敗しました。');
    pCtx.drawImage(drawSource, 0, 0, targetW, targetH);

    // 15% border padding prevents edge cropping from degrading edge landmark accuracy
    const padX = Math.round(targetW * padRatio);
    const padY = Math.round(targetH * padRatio);
    const paddedCanvas = document.createElement('canvas');
    paddedCanvas.width = targetW + padX * 2;
    paddedCanvas.height = targetH + padY * 2;
    const padCtx = paddedCanvas.getContext('2d');
    if (!padCtx) throw new Error('描画コンテキストの初期化に失敗しました。');
    padCtx.fillStyle = '#e5e7eb';
    padCtx.fillRect(0, 0, paddedCanvas.width, paddedCanvas.height);
    padCtx.drawImage(previewCanvas, padX, padY, targetW, targetH);

    return {
      previewCanvas,
      paddedCanvas,
      imageAspect: targetW / targetH,
      padRatio,
    };
  } finally {
    cleanup();
  }
}

function unpadLandmarks(landmarks: NormalizedLandmark[], padRatio: number): Landmark2D[] {
  const scale = 1 + 2 * padRatio;
  return landmarks.map((lm) => ({
    x: (lm.x * scale - padRatio),
    y: (lm.y * scale - padRatio),
    visibility: lm.visibility,
  }));
}

function scoreCandidate(landmarks2D: Landmark2D[]): number {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  let visSum = 0;
  let count = 0;
  let cxSum = 0;
  let cySum = 0;

  for (const lm of landmarks2D) {
    const v = lm.visibility ?? 1;
    if (v < 0.25) continue;
    minX = Math.min(minX, lm.x);
    maxX = Math.max(maxX, lm.x);
    minY = Math.min(minY, lm.y);
    maxY = Math.max(maxY, lm.y);
    cxSum += lm.x;
    cySum += lm.y;
    visSum += v;
    count++;
  }

  if (count === 0) return 0;
  const area = Math.max(0.01, (maxX - minX) * (maxY - minY));
  const cx = cxSum / count;
  const cy = cySum / count;
  const distFromCenter = Math.hypot(cx - 0.5, cy - 0.5);
  const centrality = Math.max(0.35, 1 - distFromCenter * 0.8);
  const avgVis = visSum / count;
  return area * centrality * avgVis;
}

export const POSE_SKELETON_CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [27, 29],
  [27, 31],
  [29, 31],
  [28, 30],
  [28, 32],
  [30, 32],
  [0, 11],
  [0, 12],
];

export async function detectPoseFromFile(
  file: Blob,
  options?: {
    quality?: PoseDetectionQuality;
    onProgress?: (msg: string) => void;
  },
): Promise<PoseDetectionResult> {
  const quality = options?.quality ?? 'heavy';
  const onProgress = options?.onProgress;

  const [prepared, landmarker] = await Promise.all([
    fileToPreparedCanvases(file, 1024, 0.15),
    getLandmarker(quality, onProgress),
  ]);

  onProgress?.('写真から3D骨格を高精度解析中...');
  const result = landmarker.detect(prepared.paddedCanvas);

  if (!result.worldLandmarks?.length || !result.landmarks?.length) {
    throw new Error(
      '写真から人物のポーズを検出できませんでした。人物が大きくはっきり写っている画像でお試しください。',
    );
  }

  const candidates: PoseDetectionCandidate[] = [];
  const count = Math.min(result.worldLandmarks.length, result.landmarks.length);

  for (let i = 0; i < count; i++) {
    const lms2D = unpadLandmarks(result.landmarks[i], prepared.padRatio);
    const { rotations, warnings } = retargetPoseFromWorldLandmarks(result.worldLandmarks[i], {
      landmarks2D: lms2D,
      imageAspect: prepared.imageAspect,
    });
    candidates.push({
      rotations,
      warnings,
      landmarks2D: lms2D,
      score: scoreCandidate(lms2D),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const previewDataUrl = prepared.previewCanvas.toDataURL('image/jpeg', 0.88);

  return {
    previewDataUrl,
    imageAspect: prepared.imageAspect,
    candidates,
    selectedIndex: 0,
  };
}
