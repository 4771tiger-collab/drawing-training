import { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Camera,
  FlipHorizontal2,
  ImagePlus,
  Layers,
  Loader2,
  Move,
  PictureInPicture2,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  PhotoOverlayMode,
  PoseDetectionQuality,
  PoseDetectionResult,
} from '../types/pose';
import { POSE_SKELETON_CONNECTIONS } from '../lib/mediapipePose';

interface PhotoPosePanelProps {
  isDetecting: boolean;
  progressMessage: string;
  errorMessage: string | null;
  quality: PoseDetectionQuality;
  lastResult: PoseDetectionResult | null;
  photoOverlayMode: PhotoOverlayMode;
  photoOpacity: number;
  onChangeQuality: (q: PoseDetectionQuality) => void;
  onSelectCandidate: (index: number) => void;
  onChangeOverlayMode: (mode: PhotoOverlayMode) => void;
  onChangePhotoOpacity: (opacity: number) => void;
  onProcessFile: (file: File) => void;
  onMirrorPose: () => void;
  onGoToEditor: () => void;
  onGoToSave: () => void;
}

export function PhotoPosePanel({
  isDetecting,
  progressMessage,
  errorMessage,
  quality,
  lastResult,
  photoOverlayMode,
  photoOpacity,
  onChangeQuality,
  onSelectCandidate,
  onChangeOverlayMode,
  onChangePhotoOpacity,
  onProcessFile,
  onMirrorPose,
  onGoToEditor,
  onGoToSave,
}: PhotoPosePanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const selfieInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file.type.startsWith('image/')) return;
    onProcessFile(file);
  };

  const activeCandidate = lastResult
    ? lastResult.candidates[lastResult.selectedIndex] ?? lastResult.candidates[0]
    : null;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-800">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        <span>
          写真はスマホ・PC内のブラウザだけで解析されます。外部サーバーに送信されることはありません。
        </span>
      </div>

      {/* Accuracy Selector */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <span className="text-xs font-medium text-slate-700">AI解析精度</span>
        <div className="flex rounded-lg bg-slate-100 p-0.5">
          {(
            [
              { id: 'heavy', label: '高精度 Heavy' },
              { id: 'full', label: '高速 Full' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeQuality(item.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                quality === item.id
                  ? 'bg-white text-indigo-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Camera & File Buttons */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={isDetecting}
          onClick={() => cameraInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-indigo-200 bg-indigo-50 px-2 py-3 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
        >
          <Camera className="h-4.5 w-4.5 text-indigo-600" />
          <span>外カメラ</span>
        </button>

        <button
          type="button"
          disabled={isDetecting}
          onClick={() => selfieInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-sky-200 bg-sky-50 px-2 py-3 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50"
        >
          <Users className="h-4.5 w-4.5 text-sky-600" />
          <span>自撮り</span>
        </button>

        <button
          type="button"
          disabled={isDetecting}
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-slate-200 bg-white px-2 py-3 text-[11px] font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50"
        >
          <ImagePlus className="h-4.5 w-4.5 text-slate-600" />
          <span>写真を選ぶ</span>
        </button>
      </div>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={selfieInputRef}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => !isDetecting && fileInputRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed px-4 py-4 text-center text-xs transition ${
          isDragging
            ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
            : 'border-slate-200 bg-slate-50/70 text-slate-500 hover:border-slate-300 hover:bg-slate-50'
        }`}
      >
        <p className="font-semibold text-slate-700">写真をここにドラッグ＆ドロップ</p>
        <p className="mt-1 text-[11px] text-slate-500">
          PCなら <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]">Ctrl+V</kbd> で画像貼り付けもOK
        </p>
      </div>

      {/* Loading Indicator */}
      {isDetecting && (
        <div className="flex items-center gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-3.5 py-3 text-xs text-indigo-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
          <div>
            <p className="font-semibold">3Dポーズを高精度解析中...</p>
            {progressMessage && <p className="mt-0.5 text-[11px] text-indigo-700">{progressMessage}</p>}
          </div>
        </div>
      )}

      {/* Error */}
      {errorMessage && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Result Card */}
      {lastResult && activeCandidate && !isDetecting && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              抽出結果
            </span>
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
              2D×3D 補正済み
            </span>
          </div>

          {/* Multi-person Switcher */}
          {lastResult.candidates.length > 1 && (
            <div className="space-y-1.5 rounded-xl bg-slate-50 p-2">
              <div className="flex items-center gap-1 text-[11px] font-medium text-slate-600">
                <Users className="h-3.5 w-3.5" />
                <span>複数の人物を検出しました（切替可）</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {lastResult.candidates.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSelectCandidate(idx)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      lastResult.selectedIndex === idx
                        ? 'border-indigo-500 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    人物 {idx + 1}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2D Skeleton Preview */}
          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <img
              src={lastResult.previewDataUrl}
              alt="解析した写真"
              className="mx-auto max-h-48 w-full object-contain"
            />
            <svg
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {POSE_SKELETON_CONNECTIONS.map(([a, b], idx) => {
                const pa = activeCandidate.landmarks2D[a];
                const pb = activeCandidate.landmarks2D[b];
                if (!pa || !pb) return null;
                if ((pa.visibility ?? 1) < 0.25 || (pb.visibility ?? 1) < 0.25) return null;
                return (
                  <line
                    key={idx}
                    x1={pa.x}
                    y1={pa.y}
                    x2={pb.x}
                    y2={pb.y}
                    stroke="#4f46e5"
                    strokeWidth="0.009"
                    strokeOpacity="0.9"
                  />
                );
              })}
              {activeCandidate.landmarks2D.map((lm, idx) => {
                if (idx < 11 && idx !== 0) return null;
                if ((lm.visibility ?? 1) < 0.25) return null;
                return (
                  <circle
                    key={idx}
                    cx={lm.x}
                    cy={lm.y}
                    r="0.011"
                    fill="#f59e0b"
                    fillOpacity="0.95"
                  />
                );
              })}
            </svg>
          </div>

          {/* 3D Comparison Overlay Controls */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
              <span className="flex items-center gap-1">
                <Layers className="h-3.5 w-3.5 text-indigo-600" />
                元写真と見比べる
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'none', label: '比較なし', icon: null },
                  { id: 'pip', label: '小窓表示', icon: PictureInPicture2 },
                  { id: 'backdrop', label: '重ね比較', icon: Layers },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onChangeOverlayMode(mode.id)}
                  className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                    photoOverlayMode === mode.id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
            {photoOverlayMode === 'backdrop' && (
              <div className="space-y-1 pt-1">
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>写真の濃さ</span>
                  <span className="font-mono">{Math.round(photoOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={85}
                  step={5}
                  value={Math.round(photoOpacity * 100)}
                  onChange={(e) => onChangePhotoOpacity(Number(e.target.value) / 100)}
                  className="studio-range w-full"
                />
              </div>
            )}
          </div>

          {activeCandidate.warnings.length > 0 && (
            <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              {activeCandidate.warnings.map((w, i) => (
                <p key={i}>• {w}</p>
              ))}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onMirrorPose}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span>反転</span>
            </button>
            <button
              type="button"
              onClick={onGoToEditor}
              className="flex items-center justify-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2 py-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Move className="h-3.5 w-3.5" />
              <span>IK微調整</span>
            </button>
            <button
              type="button"
              onClick={onGoToSave}
              className="flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-2 py-2 text-[11px] font-semibold text-white hover:bg-indigo-500"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>保存</span>
            </button>
          </div>
        </div>
      )}

      {/* Tips */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-[11px] leading-relaxed text-slate-600">
        <p className="font-semibold text-slate-800">精度をさらに活かすコツ</p>
        <ul className="mt-1 space-y-0.5">
          <li>• 周りに少し余白がある写真でも15%パディングで自動補正します</li>
          <li>• 「重ね比較」をONにして青いIKピンで手足を引っ張ると完璧に合わせられます</li>
        </ul>
      </div>
    </div>
  );
}
