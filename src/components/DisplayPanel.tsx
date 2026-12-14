import { useRef } from 'react';
import { FolderUp, Sun, User } from 'lucide-react';
import type {
  DisplaySettings,
  LightPreset,
  ModelPreset,
  MorphSettings,
  OverlayGridType,
  RenderStyle,
  StudioBackground,
} from '../types/pose';

interface DisplayPanelProps {
  display: DisplaySettings;
  hasMorphs: boolean;
  onUpdate: (patch: Partial<DisplaySettings>) => void;
  onSelectCustomGlb: (file: File) => void;
}

const LIGHT_PRESETS: Array<{
  id: LightPreset;
  label: string;
  azimuth: number;
  elevation: number;
  contrast: number;
}> = [
  { id: 'studio', label: '標準スタジオ', azimuth: 36, elevation: 46, contrast: 0.52 },
  { id: 'top', label: 'レンブラント', azimuth: 22, elevation: 72, contrast: 0.72 },
  { id: 'dramatic', label: '強コントラスト', azimuth: -62, elevation: 26, contrast: 0.9 },
  { id: 'rim', label: '逆光・リム', azimuth: 155, elevation: 30, contrast: 0.76 },
];

const MORPH_PRESETS: Array<{ label: string; morphs: MorphSettings }> = [
  {
    label: '標準',
    morphs: { gender: 0, muscle: 0.2, weight: 0, height: 0, age: 0, idealProportions: 0.35 },
  },
  {
    label: '男性',
    morphs: { gender: 0.85, muscle: 0.35, weight: 0, height: 0.15, age: 0, idealProportions: 0.45 },
  },
  {
    label: '女性',
    morphs: { gender: -0.9, muscle: 0.05, weight: -0.05, height: -0.1, age: 0, idealProportions: 0.4 },
  },
  {
    label: 'マッチョ',
    morphs: { gender: 1.0, muscle: 0.9, weight: 0.05, height: 0.25, age: 0, idealProportions: 0.55 },
  },
  {
    label: 'スリム',
    morphs: { gender: -0.35, muscle: -0.2, weight: -0.7, height: 0.2, age: -0.1, idealProportions: 0.6 },
  },
  {
    label: 'ふくよか',
    morphs: { gender: 0, muscle: -0.15, weight: 0.75, height: 0, age: 0, idealProportions: 0 },
  },
  {
    label: '少年・少女',
    morphs: { gender: -0.1, muscle: -0.25, weight: -0.2, height: -0.65, age: -0.75, idealProportions: 0 },
  },
  {
    label: '長身モデル',
    morphs: { gender: 0, muscle: 0.15, weight: -0.25, height: 0.85, age: 0, idealProportions: 0.9 },
  },
];

function SunDirectionPad({
  azimuth,
  elevation,
  onChange,
}: {
  azimuth: number;
  elevation: number;
  onChange: (az: number, el: number) => void;
}) {
  const padRef = useRef<HTMLDivElement | null>(null);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.4;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.min(maxR, Math.hypot(dx, dy));
    const nextEl = Math.round(85 - (dist / maxR) * 80);
    const nextAz = Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
    onChange(nextAz, Math.max(5, Math.min(85, nextEl)));
  };

  const normR = Math.max(0, Math.min(1, (85 - elevation) / 80));
  const azRad = (azimuth * Math.PI) / 180;
  const dotX = 50 + Math.sin(azRad) * normR * 40;
  const dotY = 50 + Math.cos(azRad) * normR * 40;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
      <div
        ref={padRef}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 0 && e.pointerType === 'mouse') return;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            updateFromPointer(e.clientX, e.clientY);
          }
        }}
        className="relative h-22 w-22 shrink-0 cursor-crosshair touch-none rounded-full border border-slate-300 bg-gradient-to-b from-slate-200/70 via-white to-amber-50/70 shadow-inner"
        aria-label="光源方向パッド"
      >
        {/* Crosshair + center figure dot */}
        <div className="pointer-events-none absolute top-1/2 left-2 right-2 h-px -translate-y-1/2 bg-slate-200" />
        <div className="pointer-events-none absolute top-2 bottom-2 left-1/2 w-px -translate-x-1/2 bg-slate-200" />
        <div className="pointer-events-none absolute top-1/2 left-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-400 bg-slate-300" />
        <span className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 text-[8px] font-bold text-slate-400">
          前
        </span>
        {/* Draggable Sun */}
        <div
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-amber-500 shadow-md"
          style={{ left: `${dotX}%`, top: `${dotY}%` }}
        />
      </div>
      <div className="min-w-0 flex-1 space-y-1 text-[11px] text-slate-600">
        <p className="font-semibold text-slate-800">指でなぞって太陽を動かす</p>
        <p className="text-[10px] leading-relaxed text-slate-500">
          中心に近いほど真上からの光、外側ほど低い逆光・横光になります。
        </p>
      </div>
    </div>
  );
}

export function DisplayPanel({
  display,
  hasMorphs,
  onUpdate,
  onSelectCustomGlb,
}: DisplayPanelProps) {
  const glbInputRef = useRef<HTMLInputElement | null>(null);

  const updateMorph = (key: keyof MorphSettings, value: number) => {
    onUpdate({
      morphs: {
        ...display.morphs,
        [key]: value,
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* 3D Model Selection */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <User className="h-3.5 w-3.5 text-indigo-600" />
            <span>3D人体モデル</span>
          </h3>
          <button
            type="button"
            onClick={() => glbInputRef.current?.click()}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
          >
            <FolderUp className="h-3 w-3" />
            <span>手持ちGLB</span>
          </button>
          <input
            ref={glbInputRef}
            type="file"
            accept=".glb,.gltf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onSelectCustomGlb(f);
              e.target.value = '';
            }}
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onUpdate({ modelPreset: 'blocks' })}
            className={`col-span-2 flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              display.modelPreset === 'blocks'
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>立体ブロック人形（面の向き・顔の十字線）</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
              即表示・0KB
            </span>
          </button>

          {(
            [
              { id: 'realistic', label: 'リアル人体' },
              { id: 'ecorche', label: '立体エコルシェ' },
              { id: 'mannequin-male', label: 'マネキン男' },
              { id: 'mannequin-female', label: 'マネキン女' },
            ] as Array<{ id: ModelPreset; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onUpdate({ modelPreset: item.id })}
              className={`rounded-xl border py-2 text-xs font-semibold transition ${
                display.modelPreset === item.id
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {display.modelPreset === 'custom' && display.customModelName && (
          <p className="truncate rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] text-indigo-700">
            読み込み中: {display.customModelName}
          </p>
        )}
      </section>

      {/* Body Morphs (Available on realistic model) */}
      {hasMorphs && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800">体型カスタマイズ</h3>
            <span className="text-[10px] text-slate-400">92モーフ連動</span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {MORPH_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onUpdate({ morphs: { ...preset.morphs } })}
                className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[10px] font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5 pt-1">
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">性別バランス（女性 ↔ 男性）</span>
                <span className="font-mono text-indigo-600">{display.morphs.gender.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={display.morphs.gender}
                onChange={(e) => updateMorph('gender', Number(e.target.value))}
                className="studio-range w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">筋肉量（細身 ↔ 筋肉質）</span>
                <span className="font-mono text-indigo-600">{display.morphs.muscle.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={display.morphs.muscle}
                onChange={(e) => updateMorph('muscle', Number(e.target.value))}
                className="studio-range w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">体格（痩せ ↔ ふくよか）</span>
                <span className="font-mono text-indigo-600">{display.morphs.weight.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={display.morphs.weight}
                onChange={(e) => updateMorph('weight', Number(e.target.value))}
                className="studio-range w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">身長（小柄 ↔ 長身）</span>
                <span className="font-mono text-indigo-600">{display.morphs.height.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={display.morphs.height}
                onChange={(e) => updateMorph('height', Number(e.target.value))}
                className="studio-range w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">年齢感（少年少女 ↔ シニア）</span>
                <span className="font-mono text-indigo-600">{display.morphs.age.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={display.morphs.age}
                onChange={(e) => updateMorph('age', Number(e.target.value))}
                className="studio-range w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">8頭身・理想比率</span>
                <span className="font-mono text-indigo-600">
                  {Math.round(display.morphs.idealProportions * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={display.morphs.idealProportions}
                onChange={(e) => updateMorph('idealProportions', Number(e.target.value))}
                className="studio-range w-full"
              />
            </div>
          </div>
        </section>
      )}

      {/* Render Style */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-slate-700">デッサン・解剖学スタイル</h3>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'clay', label: '石膏クレイ' },
              { id: 'muscle-color', label: '筋肉色分け' },
              { id: 'muscle-red', label: 'リアル筋肉' },
              { id: 'xray', label: '透視X線（骨＋筋）' },
              { id: 'skeleton', label: '骨格のみ' },
              { id: 'realistic', label: 'リアル肌' },
              { id: 'planes', label: '面の解析' },
              { id: 'anatomy', label: '彫刻テラコッタ' },
            ] as Array<{ id: RenderStyle; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onUpdate({ renderStyle: item.id })}
              className={`rounded-xl border py-2 text-xs font-semibold transition ${
                display.renderStyle === item.id
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/* Studio Background & Toggles */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-slate-700">スタジオ背景・補助表示</h3>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'white', label: '純白' },
              { id: 'gray', label: 'グレー' },
              { id: 'dark', label: 'ダーク' },
            ] as Array<{ id: StudioBackground; label: string }>
          ).map((bg) => (
            <button
              key={bg.id}
              type="button"
              onClick={() => onUpdate({ studioBackground: bg.id })}
              className={`rounded-xl border py-1.5 text-xs font-medium transition ${
                display.studioBackground === bg.id
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {bg.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {[
            { key: 'silhouette', label: 'シルエット' },
            { key: 'grayscale', label: 'モノクロ陰影' },
            { key: 'showFloorGrid', label: '床グリッド' },
            { key: 'showCenterLine', label: '正中線・重心' },
          ].map((item) => {
            const active = Boolean(display[item.key as keyof DisplaySettings]);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  onUpdate({ [item.key]: !active } as Partial<DisplaySettings>)
                }
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Screen Grid Overlay */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-slate-700">画面ガイド線</h3>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'none', label: 'なし' },
              { id: 'thirds', label: '三分割' },
              { id: 'crosshair', label: '十字' },
              { id: 'proportions', label: '頭身定規' },
            ] as Array<{ id: OverlayGridType; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onUpdate({ overlayGrid: item.id })}
              className={`rounded-xl border py-1.5 text-[11px] font-medium transition ${
                display.overlayGrid === item.id
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/* Focal Length */}
      <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">パース（焦点距離）</span>
          <span className="font-mono font-semibold text-indigo-600">{display.focalLength}mm</span>
        </div>
        <input
          type="range"
          min={24}
          max={120}
          step={1}
          value={display.focalLength}
          onChange={(e) => onUpdate({ focalLength: Number(e.target.value) })}
          className="studio-range w-full"
        />
        <div className="grid grid-cols-3 gap-1.5 pt-1">
          {[
            { focal: 28, label: '28mm 広角' },
            { focal: 50, label: '50mm 標準' },
            { focal: 85, label: '85mm 望遠' },
          ].map((item) => (
            <button
              key={item.focal}
              type="button"
              onClick={() => onUpdate({ focalLength: item.focal })}
              className={`rounded-lg border py-1 text-[11px] font-medium transition ${
                Math.abs(display.focalLength - item.focal) <= 2
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/* Lighting */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Sun className="h-3.5 w-3.5 text-amber-500" />
          <span>ライティング</span>
        </div>

        <SunDirectionPad
          azimuth={display.lightAzimuth}
          elevation={display.lightElevation}
          onChange={(az, el) => onUpdate({ lightAzimuth: az, lightElevation: el })}
        />

        <div className="grid grid-cols-2 gap-1.5">
          {LIGHT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() =>
                onUpdate({
                  lightPreset: preset.id,
                  lightAzimuth: preset.azimuth,
                  lightElevation: preset.elevation,
                  lightContrast: preset.contrast,
                })
              }
              className={`rounded-xl border px-2 py-1.5 text-[11px] font-medium transition ${
                display.lightPreset === preset.id
                  ? 'border-amber-400 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">光源の水平角度</span>
              <span className="font-mono text-slate-700">{display.lightAzimuth}°</span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={display.lightAzimuth}
              onChange={(e) => onUpdate({ lightAzimuth: Number(e.target.value) })}
              className="studio-range w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">光源の高さ</span>
              <span className="font-mono text-slate-700">{display.lightElevation}°</span>
            </div>
            <input
              type="range"
              min={5}
              max={85}
              step={1}
              value={display.lightElevation}
              onChange={(e) => onUpdate({ lightElevation: Number(e.target.value) })}
              className="studio-range w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">陰影のコントラスト</span>
              <span className="font-mono text-slate-700">
                {Math.round(display.lightContrast * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={100}
              step={1}
              value={Math.round(display.lightContrast * 100)}
              onChange={(e) =>
                onUpdate({ lightContrast: Number(e.target.value) / 100 })
              }
              className="studio-range w-full"
            />
          </div>
        </div>
      </section>

      <p className="text-center text-[10px] leading-relaxed text-slate-400">
        Anatomy: BodyParts3D / Z-Anatomy / Charleeh (CC BY-SA 4.0)
        <br />
        Base Rigs: MakeHuman / Mesh2Motion (CC0 1.0)
      </p>
    </div>
  );
}
