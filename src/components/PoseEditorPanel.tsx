import { useEffect, useState } from 'react';
import {
  Copy,
  FlipHorizontal2,
  Hand,
  Move,
  Redo2,
  Rotate3d,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import type { BoneName, BoneRotations, EditToolMode, HandPosePreset } from '../types/pose';
import {
  BONE_GROUP_LABELS,
  BONE_LIST,
  BONE_META,
  type BoneGroup,
  degToRad,
  radToDeg,
} from '../lib/poseMath';
import { BodyMapPicker } from './BodyMapPicker';

interface PoseEditorPanelProps {
  rotations: BoneRotations;
  selectedBone: BoneName | null;
  editToolMode: EditToolMode;
  handPose: HandPosePreset | null;
  onChangeEditToolMode: (mode: EditToolMode) => void;
  onChangeHandPose: (hand: HandPosePreset) => void;
  onSelectBone: (bone: BoneName | null) => void;
  onSliderStart: () => void;
  onSliderCommit: () => void;
  onChangeBoneAxis: (bone: BoneName, axis: 0 | 1 | 2, rad: number) => void;
  onResetBone: (bone: BoneName) => void;
  onResetAll: () => void;
  onMirror: () => void;
  onCopySide: (from: 'left' | 'right') => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

const GROUPS: BoneGroup[] = ['torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

const HAND_PRESETS: Array<{ id: HandPosePreset; label: string }> = [
  { id: 'relaxed', label: '自然' },
  { id: 'grace', label: 'しなやか' },
  { id: 'open', label: 'パー' },
  { id: 'grip', label: '軽く握る' },
  { id: 'fist', label: 'グー' },
  { id: 'point', label: '指差し' },
];

export function PoseEditorPanel({
  rotations,
  selectedBone,
  editToolMode,
  handPose,
  onChangeEditToolMode,
  onChangeHandPose,
  onSelectBone,
  onSliderStart,
  onSliderCommit,
  onChangeBoneAxis,
  onResetBone,
  onResetAll,
  onMirror,
  onCopySide,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: PoseEditorPanelProps) {
  const activeBone: BoneName = selectedBone ?? 'chest';
  const [activeGroup, setActiveGroup] = useState<BoneGroup>(BONE_META[activeBone].group);

  useEffect(() => {
    if (selectedBone) {
      setActiveGroup(BONE_META[selectedBone].group);
    }
  }, [selectedBone]);

  const bonesInGroup = BONE_LIST.filter((b) => BONE_META[b].group === activeGroup);
  const meta = BONE_META[activeBone];
  const currentVec = rotations[activeBone];

  const normalizeDeg = (rad: number) => {
    let deg = Math.round(radToDeg(rad));
    while (deg > 180) deg -= 360;
    while (deg < -180) deg += 360;
    return deg;
  };

  const isLimb =
    activeGroup === 'leftArm' ||
    activeGroup === 'rightArm' ||
    activeGroup === 'leftLeg' ||
    activeGroup === 'rightLeg';

  return (
    <div className="space-y-4">
      {/* Quick Action Row */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="元に戻す (Ctrl+Z)"
          className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" />
          <span>戻す</span>
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title="やり直す (Ctrl+Shift+Z)"
          className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-40"
        >
          <Redo2 className="h-3.5 w-3.5" />
          <span>やり直す</span>
        </button>
        <button
          type="button"
          onClick={onMirror}
          className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
        >
          <FlipHorizontal2 className="h-3.5 w-3.5" />
          <span>左右反転</span>
        </button>
        <button
          type="button"
          onClick={onResetAll}
          className="ml-auto flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>直立</span>
        </button>
      </div>

      {/* Edit Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1">
        {(
          [
            { id: 'ik', label: '引っ張る', icon: Move },
            { id: 'rotate', label: '3Dリング', icon: Rotate3d },
            { id: 'sliders', label: '詳細数値', icon: SlidersHorizontal },
          ] as const
        ).map((mode) => {
          const Icon = mode.icon;
          const active = editToolMode === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => onChangeEditToolMode(mode.id)}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{mode.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mode Hint */}
      {editToolMode === 'ik' && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-2.5 text-xs leading-relaxed text-indigo-900">
          3Dモデル上の<strong className="font-semibold">青いピン（手・足・頭）</strong>や
          <strong className="font-semibold text-amber-700">オレンジのピン（腰）</strong>
          をそのままドラッグしてポーズを直感的に直せます。
        </div>
      )}

      {editToolMode === 'rotate' && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2.5 text-xs leading-relaxed text-sky-900">
          下の人体マップまたは3Dモデルから関節を選ぶと、3D回転リングで好きな軸に回せます。
        </div>
      )}

      {/* Hand Finger Pose Presets */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <Hand className="h-3.5 w-3.5 text-indigo-600" />
          <span>手の形（5本指）</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {HAND_PRESETS.map((hp) => (
            <button
              key={hp.id}
              type="button"
              onClick={() => onChangeHandPose(hp.id)}
              className={`rounded-xl border py-1.5 text-xs font-medium transition ${
                handPose === hp.id
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {hp.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive 2D Body Map Picker */}
      <BodyMapPicker
        selectedBone={selectedBone}
        onSelectBone={(bone) => {
          onSelectBone(bone);
          if (editToolMode === 'ik') {
            // Keep IK mode or let user tap body map to inspect/reset bone
          }
        }}
      />

      {/* Selected Bone Quick Reset & Mirror Copy */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <div>
          <p className="text-xs font-semibold text-slate-900">{meta.label}</p>
          <p className="text-[10px] text-slate-500">
            {editToolMode === 'sliders' ? '下のスライダーで角度を調整' : '現在選択中の部位'}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {isLimb && (
            <button
              type="button"
              onClick={() =>
                onCopySide(activeGroup === 'leftArm' || activeGroup === 'leftLeg' ? 'left' : 'right')
              }
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              <Copy className="h-3 w-3" />
              <span>{activeGroup.startsWith('left') ? '左→右' : '右→左'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onResetBone(activeBone)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            部位リセット
          </button>
        </div>
      </div>

      {/* Detailed Numeric Sliders (Always available in sliders mode, or collapsible access) */}
      {editToolMode === 'sliders' && (
        <div className="space-y-3">
          <div className="grid grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1">
            {GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setActiveGroup(g);
                  const first = BONE_LIST.find((b) => BONE_META[b].group === g);
                  if (first) onSelectBone(first);
                }}
                className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
                  activeGroup === g
                    ? 'bg-white text-indigo-600 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {BONE_GROUP_LABELS[g]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {bonesInGroup.map((b) => {
              const isSelected = b === activeBone;
              return (
                <button
                  key={b}
                  type="button"
                  onClick={() => onSelectBone(b)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {BONE_META[b].label}
                </button>
              );
            })}
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5">
            {([0, 1, 2] as const).map((axisIdx) => {
              const axisMeta = meta.axes[axisIdx];
              const degVal = normalizeDeg(currentVec[axisIdx]);
              const min = Math.min(axisMeta.min, degVal);
              const max = Math.max(axisMeta.max, degVal);
              return (
                <div key={axisIdx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{axisMeta.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="w-11 text-right font-mono text-[11px] font-semibold text-indigo-600">
                        {degVal}°
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onSliderStart();
                          onChangeBoneAxis(activeBone, axisIdx, 0);
                          onSliderCommit();
                        }}
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        0°
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={1}
                    value={degVal}
                    onPointerDown={onSliderStart}
                    onKeyDown={onSliderStart}
                    onPointerUp={onSliderCommit}
                    onKeyUp={onSliderCommit}
                    onBlur={onSliderCommit}
                    onChange={(e) =>
                      onChangeBoneAxis(activeBone, axisIdx, degToRad(Number(e.target.value)))
                    }
                    className="studio-range w-full"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
