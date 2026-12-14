import {
  Camera,
  Dices,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Hand,
  HelpCircle,
  Lock,
  Redo2,
  RefreshCw,
  RotateCcw,
  Sun,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import type { BoneName, CanvasInteractionMode, OverlayGridType, StudioBackground } from '../types/pose';
import { BONE_META } from '../lib/poseMath';
import type { CameraPreset } from './Viewport3D';

interface ViewportOverlaysProps {
  overlayGrid: OverlayGridType;
  studioBackground: StudioBackground;
  zenMode: boolean;
  isPracticing: boolean;
  interactionMode: CanvasInteractionMode;
  cameraLocked: boolean;
  mobileSheetOpen: boolean;
  selectedBone: BoneName | null;
  canUndo: boolean;
  canRedo: boolean;
  lightAzimuth: number;
  lightElevation: number;
  onToggleZenMode: () => void;
  onChangeInteractionMode: (mode: CanvasInteractionMode) => void;
  onToggleCameraLock: () => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onUndo: () => void;
  onRedo: () => void;
  onMirrorPose: () => void;
  onRandomPose: () => void;
  onRandomAngle: () => void;
  onMirrorViewCheck: () => void;
  onExportPng: () => void;
  onResetLight: () => void;
  onOpenBoneEditor: () => void;
  onClearSelectedBone: () => void;
  onShowQuickGuide: () => void;
}

const CAMERA_BUTTONS: Array<{ preset: CameraPreset; label: string }> = [
  { preset: 'front', label: '正面' },
  { preset: 'threeQuarter', label: '斜め' },
  { preset: 'left', label: '左' },
  { preset: 'right', label: '右' },
  { preset: 'back', label: '背面' },
  { preset: 'high', label: '俯瞰' },
  { preset: 'low', label: 'アオリ' },
];

export function ViewportOverlays({
  overlayGrid,
  studioBackground,
  zenMode,
  isPracticing,
  interactionMode,
  cameraLocked,
  mobileSheetOpen,
  selectedBone,
  canUndo,
  canRedo,
  lightAzimuth,
  lightElevation,
  onToggleZenMode,
  onChangeInteractionMode,
  onToggleCameraLock,
  onCameraPreset,
  onUndo,
  onRedo,
  onMirrorPose,
  onRandomPose,
  onRandomAngle,
  onMirrorViewCheck,
  onExportPng,
  onResetLight,
  onOpenBoneEditor,
  onClearSelectedBone,
  onShowQuickGuide,
}: ViewportOverlaysProps) {
  const isDark = studioBackground === 'dark';
  const strokeColor = isDark ? 'rgba(226, 232, 240, 0.24)' : 'rgba(15, 23, 42, 0.18)';
  const accentStroke = isDark ? 'rgba(129, 140, 248, 0.35)' : 'rgba(79, 70, 229, 0.32)';

  const pillSurface = isDark
    ? 'border-white/15 bg-slate-900/75 text-slate-200 shadow-lg'
    : 'border-slate-200/90 bg-white/88 text-slate-700 shadow-sm shadow-slate-900/5';

  const pillHover = isDark
    ? 'hover:bg-white/10 hover:text-white'
    : 'hover:bg-slate-100 hover:text-slate-950';

  const modeMeta: Array<{ id: CanvasInteractionMode; label: string; icon: typeof Eye }> = [
    { id: 'view', label: '視点', icon: Eye },
    { id: 'ik', label: 'ポーズ', icon: Hand },
    { id: 'light', label: '光', icon: Sun },
  ];

  return (
    <>
      {/* 2D Screen Guide SVG */}
      {overlayGrid !== 'none' && (
        <svg
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {overlayGrid === 'thirds' && (
            <>
              <line x1="33.33%" y1="0%" x2="33.33%" y2="100%" stroke={strokeColor} strokeWidth="1" />
              <line x1="66.66%" y1="0%" x2="66.66%" y2="100%" stroke={strokeColor} strokeWidth="1" />
              <line x1="0%" y1="33.33%" x2="100%" y2="33.33%" stroke={strokeColor} strokeWidth="1" />
              <line x1="0%" y1="66.66%" x2="100%" y2="66.66%" stroke={strokeColor} strokeWidth="1" />
            </>
          )}
          {overlayGrid === 'crosshair' && (
            <>
              <line
                x1="50%"
                y1="0%"
                x2="50%"
                y2="100%"
                stroke={accentStroke}
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <line
                x1="0%"
                y1="50%"
                x2="100%"
                y2="50%"
                stroke={strokeColor}
                strokeWidth="1"
                strokeDasharray="4 4"
              />
            </>
          )}
          {overlayGrid === 'proportions' && (
            <>
              <line
                x1="50%"
                y1="8%"
                x2="50%"
                y2="92%"
                stroke={accentStroke}
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {Array.from({ length: 9 }).map((_, idx) => {
                const yPct = 10 + idx * 10;
                const isMid = idx === 4;
                return (
                  <line
                    key={idx}
                    x1="20%"
                    y1={`${yPct}%`}
                    x2="80%"
                    y2={`${yPct}%`}
                    stroke={isMid ? accentStroke : strokeColor}
                    strokeWidth={isMid ? '1.5' : '1'}
                    strokeDasharray={idx === 0 || idx === 8 ? undefined : '4 4'}
                  />
                );
              })}
            </>
          )}
        </svg>
      )}

      {/* Top-Left Utility Pills (Zen, Lock, Quick Guide) */}
      {!isPracticing && (
        <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleZenMode}
            title={zenMode ? 'UIを表示 (H)' : 'UIを隠して全画面表示 (H)'}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition ${pillSurface} ${pillHover}`}
          >
            {zenMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{zenMode ? 'UI表示' : '全画面'}</span>
          </button>

          {!zenMode && (
            <>
              <button
                type="button"
                onClick={onToggleCameraLock}
                title={cameraLocked ? '画面ロック解除' : '誤タッチ防止で画面を固定'}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
                  cameraLocked
                    ? 'border-indigo-500 bg-indigo-600 text-white shadow-md'
                    : `${pillSurface} ${pillHover}`
                }`}
              >
                {cameraLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{cameraLocked ? '固定中' : '固定'}</span>
              </button>

              <button
                type="button"
                onClick={onShowQuickGuide}
                title="使い方ヒント"
                className={`flex items-center justify-center rounded-full border p-1.5 backdrop-blur-md transition ${pillSurface} ${pillHover}`}
              >
                <HelpCircle className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      )}

      {/* Top-Right Direct Interaction Mode Switcher & Contextual Pills */}
      {!zenMode && !isPracticing && (
        <div className="pointer-events-none absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5">
          <div
            className={`pointer-events-auto flex items-center rounded-full border p-0.5 backdrop-blur-md ${pillSurface}`}
          >
            {modeMeta.map((m) => {
              const Icon = m.icon;
              const active = interactionMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeInteractionMode(m.id)}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? m.id === 'light'
                        ? 'bg-amber-500 text-white shadow-sm'
                        : 'bg-indigo-600 text-white shadow-sm'
                      : pillHover
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          {/* Direct IK Quick Controls (without needing to open bottom sheet!) */}
          {interactionMode === 'ik' && !cameraLocked && (
            <div
              className={`pointer-events-auto flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] backdrop-blur-md ${pillSurface}`}
            >
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="元に戻す"
                className={`rounded-full p-1 transition disabled:opacity-35 ${pillHover}`}
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                title="やり直す"
                className={`rounded-full p-1 transition disabled:opacity-35 ${pillHover}`}
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <div className={`h-3.5 w-px ${isDark ? 'bg-white/15' : 'bg-slate-200'}`} />
              <button
                type="button"
                onClick={onMirrorPose}
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 font-medium transition ${pillHover}`}
              >
                <FlipHorizontal2 className="h-3 w-3" />
                <span>左右反転</span>
              </button>
            </div>
          )}

          {/* Direct Light Drag Pill */}
          {interactionMode === 'light' && !cameraLocked && (
            <div
              className={`pointer-events-auto flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] backdrop-blur-md ${pillSurface}`}
            >
              <span className="font-mono">
                {lightAzimuth}° / 高さ{lightElevation}°
              </span>
              <button
                type="button"
                onClick={onResetLight}
                className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 hover:bg-amber-500/25"
              >
                標準光
              </button>
            </div>
          )}

          {/* Selected Joint Quick Pill */}
          {selectedBone && (
            <div
              className={`pointer-events-auto flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium backdrop-blur-md ${pillSurface}`}
            >
              <span className="h-2 w-2 rounded-full bg-indigo-600" />
              <span>{BONE_META[selectedBone].label}</span>
              <button
                type="button"
                onClick={onOpenBoneEditor}
                className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                調整
              </button>
              <button
                type="button"
                onClick={onClearSelectedBone}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bottom Camera Presets + 1-Tap Quick Actions (hidden while mobile sheet is open) */}
      {!zenMode && !isPracticing && !mobileSheetOpen && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col items-start gap-1.5">
          {/* Row 1: Camera Presets */}
          <div
            className={`no-scrollbar pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border px-1.5 py-1 backdrop-blur-md ${pillSurface}`}
          >
            {CAMERA_BUTTONS.map((btn) => (
              <button
                key={btn.preset}
                type="button"
                onClick={() => onCameraPreset(btn.preset)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${pillHover}`}
              >
                {btn.label}
              </button>
            ))}
            <div className={`mx-1 h-3.5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-slate-200'}`} />
            <button
              type="button"
              onClick={() => onCameraPreset('reset')}
              title="視点リセット (R)"
              className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${pillHover}`}
            >
              <RotateCcw className="h-3 w-3" />
              <span>リセット</span>
            </button>
          </div>

          {/* Row 2: Instant Artist Actions */}
          <div className="no-scrollbar pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={onRandomPose}
              className={`flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-md transition ${pillSurface} ${pillHover}`}
            >
              <Dices className="h-3.5 w-3.5 text-indigo-500" />
              <span>ランダム</span>
            </button>

            <button
              type="button"
              onClick={onRandomAngle}
              className={`flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-md transition ${pillSurface} ${pillHover}`}
            >
              <RefreshCw className="h-3.5 w-3.5 text-sky-500" />
              <span>別アングル</span>
            </button>

            <button
              type="button"
              onClick={onMirrorViewCheck}
              title="モデルとカメラを左右反転してデッサンの狂いを確認"
              className={`flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-md transition ${pillSurface} ${pillHover}`}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5 text-amber-500" />
              <span>鏡面チェック</span>
            </button>

            <button
              type="button"
              onClick={onExportPng}
              title="現在の3DポーズをPNG画像として保存"
              className={`flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-md transition ${pillSurface} ${pillHover}`}
            >
              <Camera className="h-3.5 w-3.5 text-emerald-500" />
              <span>画像保存</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
