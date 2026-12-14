import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  Check,
  Download,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PoseCategory, PoseItem } from '../types/pose';
import { PoseMiniPreview } from './PoseMiniPreview';

interface LibraryPanelProps {
  presets: PoseItem[];
  savedPoses: PoseItem[];
  activePoseId: string | null;
  openSaveSignal: number;
  onSelectPose: (pose: PoseItem) => void;
  onSaveCurrentPose: (params: {
    name: string;
    category: PoseCategory;
    includeCamera: boolean;
  }) => Promise<void>;
  onDeleteSavedPose: (id: string) => Promise<void>;
  onRenameSavedPose: (id: string, nextName: string) => Promise<void>;
  onExportJson: () => void;
  onImportJsonFile: (file: File) => Promise<number>;
}

const CATEGORY_LABELS: Record<PoseCategory, string> = {
  standing: '立ち',
  action: 'アクション',
  sitting: '座り',
  gesture: '表現',
  reclining: '寝姿・床',
  custom: 'カスタム',
};

export function LibraryPanel({
  presets,
  savedPoses,
  activePoseId,
  openSaveSignal,
  onSelectPose,
  onSaveCurrentPose,
  onDeleteSavedPose,
  onRenameSavedPose,
  onExportJson,
  onImportJsonFile,
}: LibraryPanelProps) {
  const [sourceTab, setSourceTab] = useState<'all' | 'presets' | 'saved'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | PoseCategory>('all');
  const [query, setQuery] = useState('');

  const [saveOpen, setSaveOpen] = useState(false);
  const [poseName, setPoseName] = useState('');
  const [poseCategory, setPoseCategory] = useState<PoseCategory>('custom');
  const [includeCamera, setIncludeCamera] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (openSaveSignal > 0) {
      setSaveOpen(true);
    }
  }, [openSaveSignal]);

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      const now = new Date();
      const fallbackName = `マイポーズ ${now.getMonth() + 1}/${now.getDate()} ${String(
        now.getHours(),
      ).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      await onSaveCurrentPose({
        name: poseName.trim() || fallbackName,
        category: poseCategory,
        includeCamera,
      });
      setPoseName('');
      setSaveOpen(false);
      setSourceTab('saved');
      setStatusNote('ポーズを保存しました');
      setTimeout(() => setStatusNote(null), 2600);
    } finally {
      setIsSaving(false);
    }
  };

  const handleImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const count = await onImportJsonFile(files[0]);
      setSourceTab('saved');
      setStatusNote(`${count}件のポーズを読み込みました`);
      setTimeout(() => setStatusNote(null), 3000);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : '読み込みに失敗しました');
      setTimeout(() => setStatusNote(null), 4000);
    }
  };

  const combined =
    sourceTab === 'presets'
      ? presets
      : sourceTab === 'saved'
        ? savedPoses
        : [...savedPoses, ...presets];

  const normalizedQ = query.trim().toLowerCase();
  const filtered = combined.filter((p) => {
    if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
    if (!normalizedQ) return true;
    return (
      p.name.toLowerCase().includes(normalizedQ) ||
      p.tags.some((t) => t.toLowerCase().includes(normalizedQ))
    );
  });

  return (
    <div className="space-y-3.5">
      {/* Save Current Pose Card */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3">
        {!saveOpen ? (
          <button
            type="button"
            onClick={() => setSaveOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
          >
            <BookmarkPlus className="h-4 w-4" />
            <span>現在の3Dポーズを保存</span>
          </button>
        ) : (
          <form onSubmit={handleSaveSubmit} className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-indigo-950">現在のポーズを保存</span>
              <button
                type="button"
                onClick={() => setSaveOpen(false)}
                className="rounded p-0.5 text-slate-500 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              value={poseName}
              onChange={(e) => setPoseName(e.target.value)}
              placeholder="ポーズ名（空欄なら日時で自動命名）"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <select
                value={poseCategory}
                onChange={(e) => setPoseCategory(e.target.value as PoseCategory)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="custom">カスタム</option>
                <option value="standing">立ち</option>
                <option value="action">アクション</option>
                <option value="sitting">座り</option>
                <option value="gesture">表現</option>
                <option value="reclining">寝姿・床</option>
              </select>
              <label className="flex flex-1 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includeCamera}
                  onChange={(e) => setIncludeCamera(e.target.checked)}
                  className="rounded border-slate-300 accent-indigo-600"
                />
                <span>画角も保存</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={isSaving}
              className="w-full rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {isSaving ? 'サムネイル撮影＆保存中...' : '保存する'}
            </button>
          </form>
        )}
      </div>

      {statusNote && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-800">
          {statusNote}
        </div>
      )}

      {/* Source Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1">
        {[
          { id: 'all', label: `すべて (${presets.length + savedPoses.length})` },
          { id: 'presets', label: `プリセット (${presets.length})` },
          { id: 'saved', label: `保存済み (${savedPoses.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSourceTab(tab.id as 'all' | 'presets' | 'saved')}
            className={`rounded-xl py-1.5 text-[11px] font-semibold transition ${
              sourceTab === tab.id
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search & Category */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ポーズ名・タグで検索..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {(['all', 'standing', 'action', 'sitting', 'gesture', 'reclining', 'custom'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                categoryFilter === cat
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {cat === 'all' ? '全カテゴリ' : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {/* Pose Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 py-8 text-center text-xs text-slate-500">
          {sourceTab === 'saved' && savedPoses.length === 0
            ? '保存されたポーズはまだありません。上の「現在の3Dポーズを保存」から保存できます。'
            : '条件に一致するポーズがありません。'}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {filtered.map((pose) => {
            const isActive = activePoseId === pose.id;
            const isEditing = editingId === pose.id;
            const isConfirmDel = confirmDeleteId === pose.id;

            return (
              <div
                key={pose.id}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-white transition ${
                  isActive
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectPose(pose)}
                  className="flex flex-1 flex-col text-left"
                >
                  {pose.thumbnail ? (
                    <div className="relative aspect-square w-full overflow-hidden bg-slate-100">
                      <img
                        src={pose.thumbnail}
                        alt={pose.name}
                        className="h-full w-full object-cover"
                      />
                      {pose.camera && (
                        <span
                          title="保存された画角あり"
                          className="absolute top-1.5 right-1.5 rounded-full bg-white/90 p-1 text-indigo-600 shadow-2xs"
                        >
                          <Camera className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-gradient-to-br from-slate-50 to-indigo-50/40 p-2">
                      <PoseMiniPreview rotations={pose.rotations} category={pose.category} />
                      <span className="absolute bottom-1.5 left-1.5 rounded-full border border-slate-200/80 bg-white/90 px-2 py-0.5 text-[9px] font-semibold text-slate-600">
                        {CATEGORY_LABELS[pose.category]}
                      </span>
                    </div>
                  )}

                  <div className="p-2.5">
                    <p className="line-clamp-2 text-xs font-semibold text-slate-800">
                      {pose.name}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      {pose.isPreset ? 'プリセット' : '保存済み'}
                    </p>
                  </div>
                </button>

                {!pose.isPreset && (
                  <div className="border-t border-slate-100 px-2 py-1">
                    {isEditing ? (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (editingName.trim()) {
                            await onRenameSavedPose(pose.id, editingName.trim());
                          }
                          setEditingId(null);
                        }}
                        className="flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          autoFocus
                          className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-900 outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                      </form>
                    ) : isConfirmDel ? (
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-medium text-rose-600">削除？</span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteSavedPose(pose.id);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded bg-rose-600 px-1.5 py-0.5 text-white"
                          >
                            削除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700"
                          >
                            中止
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(pose.id);
                            setEditingName(pose.name);
                          }}
                          title="名前を変更"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(pose.id)}
                          title="削除"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Share / Backup JSON */}
      <div className="border-t border-slate-200 pt-3">
        <p className="mb-2 text-[11px] font-medium text-slate-500">スマホ・PC間の移行 / バックアップ</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={savedPoses.length === 0}
            onClick={onExportJson}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            <span>書き出し</span>
          </button>
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>読み込み</span>
          </button>
        </div>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            void handleImport(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
