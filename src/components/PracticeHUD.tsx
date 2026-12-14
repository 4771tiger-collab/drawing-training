import {
  Award,
  Box,
  Compass,
  Contrast,
  Pause,
  Play,
  Plus,
  RefreshCw,
  SkipBack,
  SkipForward,
  Square,
} from 'lucide-react';
import type { PracticeStats, StudioBackground } from '../types/pose';

interface PracticeHUDProps {
  active: boolean;
  isResting: boolean;
  isPaused: boolean;
  isCompleted: boolean;
  remainingSec: number;
  totalSecForStep: number;
  currentIndex: number;
  targetCount: number;
  poseName: string;
  isMirrored: boolean;
  completedInSession: number;
  elapsedSessionSec: number;
  stats: PracticeStats;
  studioBackground: StudioBackground;
  canGoPrev: boolean;
  wakeLockActive: boolean;
  showCenterLine: boolean;
  silhouette: boolean;
  isBlockMode: boolean;
  onTogglePause: () => void;
  onAddTime: () => void;
  onShuffleAngle: () => void;
  onPrevPose: () => void;
  onSkipNext: () => void;
  onStop: () => void;
  onRestart: () => void;
  onCloseComplete: () => void;
  onToggleCenterLine: () => void;
  onToggleSilhouette: () => void;
  onToggleBlockMode: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}:${String(rem).padStart(2, '0')}` : `${rem}s`;
}

export function PracticeHUD({
  active,
  isResting,
  isPaused,
  isCompleted,
  remainingSec,
  totalSecForStep,
  currentIndex,
  targetCount,
  poseName,
  isMirrored,
  completedInSession,
  elapsedSessionSec,
  stats,
  studioBackground,
  canGoPrev,
  wakeLockActive,
  showCenterLine,
  silhouette,
  isBlockMode,
  onTogglePause,
  onAddTime,
  onShuffleAngle,
  onPrevPose,
  onSkipNext,
  onStop,
  onRestart,
  onCloseComplete,
  onToggleCenterLine,
  onToggleSilhouette,
  onToggleBlockMode,
}: PracticeHUDProps) {
  const isDark = studioBackground === 'dark';

  if (isCompleted) {
    const mins = Math.floor(Math.round(elapsedSessionSec) / 60);
    const secs = Math.round(elapsedSessionSec) % 60;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-sm">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xl">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-500">
            <Award className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">おつかれさまでした！</h2>
          <p className="mt-1 text-xs text-slate-500">今回のドローイングセッションが完了しました</p>

          <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <div>
              <p className="text-[11px] text-slate-500">今回</p>
              <p className="mt-0.5 text-lg font-bold text-amber-600">{completedInSession}体</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">時間</p>
              <p className="mt-0.5 text-lg font-bold text-slate-900">
                {mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">今日の累計</p>
              <p className="mt-0.5 text-lg font-bold text-indigo-600">{stats.todayCount}体</p>
            </div>
          </div>

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={onCloseComplete}
              className="flex-1 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              通常モードへ
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="flex-1 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-white transition hover:bg-amber-600"
            >
              もう1セット
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!active) return null;

  const progressPct =
    totalSecForStep > 0 ? Math.max(0, Math.min(100, (remainingSec / totalSecForStep) * 100)) : 0;
  const isUrgent = !isResting && remainingSec <= 5;

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/85 text-slate-100 shadow-xl'
    : 'border-slate-200/90 bg-white/90 text-slate-800 shadow-lg shadow-slate-900/10';

  const toggleBtnCls = (on: boolean) =>
    on
      ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
      : isDark
        ? 'border-white/15 bg-slate-900/75 text-slate-200 hover:bg-white/10'
        : 'border-slate-200/90 bg-white/85 text-slate-600 hover:bg-slate-100';

  return (
    <>
      {/* Top Edge Progress Bar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-30 h-1 bg-slate-200/60">
        <div
          className={`h-full transition-all duration-300 ${
            isResting ? 'bg-indigo-500' : isUrgent ? 'bg-rose-500' : 'bg-amber-500'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Top Info Pill */}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-30 flex flex-col items-center gap-1.5 px-3 pt-safe">
        <div
          className={`pointer-events-auto flex items-center gap-2.5 rounded-full border px-3.5 py-1.5 backdrop-blur-md sm:gap-3 sm:px-4 ${surfaceCls}`}
        >
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
              isDark ? 'bg-white/10 text-slate-200' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {targetCount > 0 ? `${currentIndex} / ${targetCount}` : `#${currentIndex}`}
          </span>

          <span
            className={`font-mono text-xl font-bold tabular-nums ${
              isResting
                ? 'text-indigo-500'
                : isUrgent
                  ? 'text-rose-500'
                  : 'text-amber-600'
            }`}
          >
            {isResting ? `準備 ${Math.ceil(remainingSec)}` : formatClock(remainingSec)}
          </span>

          <div className={`hidden h-4 w-px sm:block ${isDark ? 'bg-white/15' : 'bg-slate-200'}`} />

          <div className="hidden items-center gap-1.5 sm:flex">
            <span className="max-w-[180px] truncate text-xs font-medium">{poseName}</span>
            {isMirrored && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                反転
              </span>
            )}
          </div>

          {wakeLockActive && (
            <span
              title="画面スリープ防止中"
              className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span className="hidden sm:inline">常時ON</span>
            </span>
          )}
        </div>

        <div className="pointer-events-none flex items-center gap-1.5 sm:hidden">
          <span
            className={`max-w-[220px] truncate rounded-full border px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-md ${surfaceCls}`}
          >
            {poseName}
            {isMirrored ? ' (反転)' : ''}
          </span>
        </div>
      </div>

      {/* Rest Banner */}
      {isResting && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-30 flex justify-center px-4">
          <div className="rounded-2xl border border-indigo-200 bg-white/95 px-4 py-2 text-center shadow-md backdrop-blur-md">
            <p className="text-xs font-semibold text-indigo-800">
              次のポーズ「{poseName}」{isMirrored ? '（反転）' : ''} — まもなく開始 ({Math.ceil(remainingSec)}s)
            </p>
          </div>
        </div>
      )}

      {/* Bottom Study Toggles + Compact Controls */}
      <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex flex-col items-center gap-2 px-3 pb-safe">
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleCenterLine}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md transition ${toggleBtnCls(
              showCenterLine,
            )}`}
          >
            <Compass className="h-3 w-3" />
            <span>重心線</span>
          </button>
          <button
            type="button"
            onClick={onToggleSilhouette}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md transition ${toggleBtnCls(
              silhouette,
            )}`}
          >
            <Contrast className="h-3 w-3" />
            <span>シルエット</span>
          </button>
          <button
            type="button"
            onClick={onToggleBlockMode}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md transition ${toggleBtnCls(
              isBlockMode,
            )}`}
          >
            <Box className="h-3 w-3" />
            <span>ブロック確認</span>
          </button>
        </div>

        <div
          className={`no-scrollbar pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full border p-1.5 backdrop-blur-md ${surfaceCls}`}
        >
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={onPrevPose}
            title="前のポーズに戻る (←)"
            className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-2 text-xs font-medium transition disabled:opacity-35 ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
            }`}
          >
            <SkipBack className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">前へ</span>
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            title={isPaused ? '再開 (Space)' : '一時停止 (Space)'}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition ${
              isDark ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
            }`}
          >
            {isPaused ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
            <span>{isPaused ? '再開' : '停止'}</span>
          </button>

          <button
            type="button"
            onClick={onAddTime}
            title="制限時間を15秒延長"
            className={`flex shrink-0 items-center gap-0.5 rounded-full px-2.5 py-2 text-xs font-medium transition ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>15s</span>
          </button>

          <button
            type="button"
            onClick={onShuffleAngle}
            title="カメラ画角を別アングルへ変更"
            className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-2 text-xs font-medium transition ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">別アングル</span>
          </button>

          <button
            type="button"
            onClick={onSkipNext}
            title="次のポーズへ (→)"
            className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-2 text-xs font-medium transition ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
            }`}
          >
            <SkipForward className="h-3.5 w-3.5" />
            <span>次へ</span>
          </button>

          <button
            type="button"
            onClick={onStop}
            title="練習を終了"
            className="flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-100"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>終了</span>
          </button>
        </div>
      </div>
    </>
  );
}
