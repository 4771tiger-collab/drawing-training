import { Play, Smartphone, Timer, Volume2, VolumeX, X, Zap } from 'lucide-react';
import type { PracticeConfig, PracticeStats } from '../types/pose';

interface PracticeSetupModalProps {
  isOpen: boolean;
  config: PracticeConfig;
  stats: PracticeStats;
  savedCount: number;
  presetCount: number;
  availablePoolCount: number;
  onChangeConfig: (patch: Partial<PracticeConfig>) => void;
  onQuickStart: (patch: Partial<PracticeConfig>) => void;
  onStart: () => void;
  onClose: () => void;
}

const QUICK_COURSES: Array<{
  title: string;
  subtitle: string;
  badge: string;
  patch: Partial<PracticeConfig>;
}> = [
  {
    title: '30秒ジェスチャー',
    subtitle: '10体・水平中心・反転あり',
    badge: '定番',
    patch: {
      durationSec: 30,
      count: 10,
      source: 'all',
      randomAngle: true,
      angleElevationMode: 'level',
      randomMirror: true,
      restSec: 3,
    },
  },
  {
    title: '1分クロッキー',
    subtitle: '10体・立体アングルあり',
    badge: '人気',
    patch: {
      durationSec: 60,
      count: 10,
      source: 'all',
      randomAngle: true,
      angleElevationMode: 'dynamic',
      randomMirror: true,
      restSec: 3,
    },
  },
  {
    title: '2分構造アタリ',
    subtitle: '5体・アオリ俯瞰チャレンジ',
    badge: '構造',
    patch: {
      durationSec: 120,
      count: 5,
      source: 'all',
      randomAngle: true,
      angleElevationMode: 'dynamic',
      randomMirror: true,
      restSec: 5,
    },
  },
  {
    title: '5分じっくり陰影',
    subtitle: '3体・落ち着いて描写',
    badge: 'デッサン',
    patch: {
      durationSec: 300,
      count: 3,
      source: 'all',
      randomAngle: true,
      angleElevationMode: 'level',
      randomMirror: false,
      restSec: 5,
    },
  },
];

const DURATION_PRESETS = [
  { sec: 15, label: '15秒' },
  { sec: 30, label: '30秒' },
  { sec: 45, label: '45秒' },
  { sec: 60, label: '1分' },
  { sec: 90, label: '90秒' },
  { sec: 120, label: '2分' },
  { sec: 180, label: '3分' },
  { sec: 300, label: '5分' },
];

export function PracticeSetupModal({
  isOpen,
  config,
  stats,
  savedCount,
  presetCount,
  availablePoolCount,
  onChangeConfig,
  onQuickStart,
  onStart,
  onClose,
}: PracticeSetupModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/35 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Timer className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">タイマー練習</h2>
              <p className="text-[11px] text-slate-500">
                今日: {stats.todayCount}体 / 累計: {stats.totalCount}体
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="studio-scroll flex-1 space-y-5 overflow-y-auto p-5">
          {/* Quick-Start 1-Tap Courses */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Zap className="h-3.5 w-3.5 text-amber-500" />
              <span>ワンタップですぐ始める</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {QUICK_COURSES.map((course) => (
                <button
                  key={course.title}
                  type="button"
                  onClick={() => onQuickStart(course.patch)}
                  className="flex flex-col items-start rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/70 to-white p-2.5 text-left transition hover:border-amber-400 hover:shadow-sm active:scale-[0.98]"
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900">{course.title}</span>
                    <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                      {course.badge}
                    </span>
                  </div>
                  <span className="mt-0.5 text-[10px] text-slate-500">{course.subtitle}</span>
                </button>
              ))}
            </div>
          </section>

          <div className="h-px bg-slate-100" />

          {/* Duration */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">1体あたりの制限時間</span>
              <span className="font-mono text-xs font-bold text-amber-600">{config.durationSec}秒</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {DURATION_PRESETS.map((item) => (
                <button
                  key={item.sec}
                  type="button"
                  onClick={() => onChangeConfig({ durationSec: item.sec })}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    config.durationSec === item.sec
                      ? 'border-amber-500 bg-amber-50 text-amber-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          {/* Count */}
          <section className="space-y-2">
            <span className="text-xs font-semibold text-slate-800">出題数</span>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { val: 5, label: '5体' },
                { val: 10, label: '10体' },
                { val: 20, label: '20体' },
                { val: 0, label: 'エンドレス' },
              ].map((item) => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => onChangeConfig({ count: item.val })}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    config.count === item.val
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          {/* Source Pool */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">出題ポーズ</span>
              <span className="text-[11px] text-slate-500">対象: {availablePoolCount}ポーズ</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `すべて (${presetCount + savedCount})` },
                  { id: 'presets', label: `プリセット (${presetCount})` },
                  { id: 'saved', label: `保存ポーズ (${savedCount})` },
                  { id: 'standing', label: '立ち' },
                  { id: 'action', label: 'アクション' },
                  { id: 'sitting', label: '座り' },
                  { id: 'gesture', label: '表現' },
                  { id: 'reclining', label: '寝姿・床' },
                ] as Array<{ id: PracticeConfig['source']; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeConfig({ source: item.id })}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    config.source === item.id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {availablePoolCount === 0 && (
              <p className="text-xs text-rose-600">
                選択した対象にポーズがありません。別の出題対象を選んでください。
              </p>
            )}
          </section>

          {/* Random Angle & Mirror Options */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-800">ランダムアングル出題</p>
                <p className="text-[11px] text-slate-500">毎回カメラの向きをランダムに変えて出題</p>
              </div>
              <input
                type="checkbox"
                checked={config.randomAngle}
                onChange={(e) => onChangeConfig({ randomAngle: e.target.checked })}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>

            {config.randomAngle && (
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ angleElevationMode: 'level' })}
                  className={`rounded-xl border py-1.5 text-[11px] font-semibold transition ${
                    config.angleElevationMode === 'level'
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  水平・アイレベル中心
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ angleElevationMode: 'dynamic' })}
                  className={`rounded-xl border py-1.5 text-[11px] font-semibold transition ${
                    config.angleElevationMode === 'dynamic'
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  アオリ・フカンも含む
                </button>
              </div>
            )}

            <div className="h-px bg-slate-200" />

            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-800">ランダム左右反転</p>
                <p className="text-[11px] text-slate-500">左右をランダムに入れ替えてバリエーション倍増</p>
              </div>
              <input
                type="checkbox"
                checked={config.randomMirror}
                onChange={(e) => onChangeConfig({ randomMirror: e.target.checked })}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>

            <div className="h-px bg-slate-200" />

            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-800">男性と女性をランダムに出題</p>
                <p className="text-[11px] text-slate-500">
                  リアルモデルのときだけ有効。終了すると元の体型に戻ります
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.randomBody}
                onChange={(e) => onChangeConfig({ randomBody: e.target.checked })}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>
          </section>

          {/* Interval & Sound */}
          <div className="grid grid-cols-2 gap-3">
            <section className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-800">ポーズ間の休憩</span>
              <div className="grid grid-cols-3 gap-1">
                {[0, 3, 5].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onChangeConfig({ restSec: sec })}
                    className={`rounded-xl border py-1.5 text-[11px] font-semibold ${
                      config.restSec === sec
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {sec === 0 ? 'なし' : `${sec}秒`}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-800">カウントダウン音</span>
              <button
                type="button"
                onClick={() => onChangeConfig({ soundEnabled: !config.soundEnabled })}
                className={`flex w-full items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-semibold ${
                  config.soundEnabled
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                {config.soundEnabled ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>ON</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span>OFF</span>
                  </>
                )}
              </button>
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="space-y-2 border-t border-slate-100 bg-slate-50/80 p-4 pb-safe">
          <button
            type="button"
            disabled={availablePoolCount === 0}
            onClick={onStart}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 py-3 text-sm font-bold text-white shadow-md shadow-amber-500/20 transition hover:bg-amber-600 disabled:opacity-40"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>カスタム設定で始める</span>
          </button>
          <p className="flex items-center justify-center gap-1 text-[10px] text-slate-500">
            <Smartphone className="h-3 w-3 text-indigo-500" />
            <span>練習中はスマホの画面自動オフを防止します</span>
          </p>
        </div>
      </div>
    </div>
  );
}
