import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, Share2, Smartphone, X } from 'lucide-react';

interface ShareQrModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PRODUCTION_URL = 'https://4771tiger-collab.github.io/drawing-training/';

export function ShareQrModal({ isOpen, onClose }: ShareQrModalProps) {
  const isLocal =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const [targetType, setTargetType] = useState<'prod' | 'current'>('prod');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const shareUrl =
    !isLocal || targetType === 'current'
      ? typeof window !== 'undefined'
        ? window.location.href
        : PRODUCTION_URL
      : PRODUCTION_URL;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, shareUrl]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: 'PoseStudio — 3Dドローイング練習',
        text: 'スマホで動かせる3Dデッサン人体リファレンス',
        url: shareUrl,
      });
    } catch {
      // user cancelled
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/35 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">スマートフォンで開く</h2>
              <p className="text-[11px] text-slate-500">カメラでQRコードを読み取ってすぐ練習</p>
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

        <div className="studio-scroll flex-1 space-y-4 overflow-y-auto p-5">
          {isLocal && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTargetType('prod')}
                className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                  targetType === 'prod' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-600'
                }`}
              >
                本番公開URL (推奨)
              </button>
              <button
                type="button"
                onClick={() => setTargetType('current')}
                className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                  targetType === 'current' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-600'
                }`}
              >
                ローカルプレビューURL
              </button>
            </div>
          )}

          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="PoseStudio QRコード"
                className="h-48 w-48 rounded-xl border border-slate-200 bg-white p-2 shadow-2xs"
              />
            ) : (
              <div className="flex h-48 w-48 items-center justify-center rounded-xl bg-white text-xs text-slate-400">
                QRコード生成中...
              </div>
            )}
            <p className="mt-3 break-all text-center font-mono text-[11px] text-slate-600">
              {shareUrl}
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'コピーしました' : 'URLをコピー'}</span>
            </button>

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
              <button
                type="button"
                onClick={handleNativeShare}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>送る / 共有</span>
              </button>
            ) : (
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>新しいタブ</span>
              </a>
            )}
          </div>

          <div className="space-y-1.5 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-[11px] leading-relaxed text-indigo-950">
            <p className="font-bold">アプリとして使う（ホーム画面に追加）</p>
            <p>
              • <strong>iPhone (Safari)</strong>: 下の共有ボタン <span className="font-mono">[↑]</span> →「ホーム画面に追加」
            </p>
            <p>
              • <strong>Android (Chrome)</strong>: 右上メニュー <span className="font-mono">[⋮]</span> →「アプリをインストール」
            </p>
            <p className="text-indigo-700">
              一度読み込むと3Dモデルが端末にキャッシュされ、次回からはオフラインでも瞬時に起動します。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
