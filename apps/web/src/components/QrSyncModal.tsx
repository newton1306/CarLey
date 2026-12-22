import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, RefreshCw, Smartphone, X } from 'lucide-react';
import type { Language } from '../i18n';
import { TRANSLATIONS } from '../i18n';

interface QrSyncModalProps {
  open: boolean;
  roomId: string;
  lang: Language;
  hubStatus: 'connecting' | 'ready' | 'error';
  connectedCount: number;
  onClose: () => void;
  onChangeRoom: (nextRoom: string) => void;
  onRetryHub?: () => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function QrSyncModal({
  open,
  roomId,
  lang,
  hubStatus,
  connectedCount,
  onClose,
  onChangeRoom,
  onRetryHub,
  onNotify,
}: QrSyncModalProps) {
  const t = TRANSLATIONS[lang];
  const [copied, setCopied] = useState(false);
  const [roomDraft, setRoomDraft] = useState(roomId);

  useEffect(() => {
    setRoomDraft(roomId);
  }, [roomId, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const baseDir = `${window.location.origin}${window.location.pathname.replace(/index\.html$/, '')}`;
  const normalizedBase = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;
  const mobileUrl = `${normalizedBase}mobile.html?room=${encodeURIComponent(roomId)}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(mobileUrl);
      setCopied(true);
      onNotify?.(t.copied, 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify?.(t.copyFailed, 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-sync-title"
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#16181D] border border-white/10 text-[#F4F5F7] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#3E6AE1]" />
              <h2 id="qr-sync-title" className="text-lg font-bold tracking-tight">
                {lang === 'th' ? 'เชื่อมต่อมือถือเข้ากับ iPad Hub' : 'Connect Phone to iPad Hub'}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
              <span className="font-mono font-bold px-2 py-0.5 rounded bg-white/10">
                {roomId}
              </span>
              <span
                className={`font-semibold ${
                  hubStatus === 'ready'
                    ? 'text-emerald-400'
                    : hubStatus === 'connecting'
                    ? 'text-amber-400'
                    : 'text-red-400'
                }`}
              >
                {hubStatus === 'ready'
                  ? `Hub Ready · ${connectedCount} paired`
                  : hubStatus === 'connecting'
                  ? 'Connecting Hub...'
                  : 'Hub Error'}
              </span>
              {hubStatus !== 'ready' && onRetryHub && (
                <button
                  type="button"
                  onClick={onRetryHub}
                  className="px-2 py-0.5 rounded bg-[#3E6AE1] hover:bg-[#3457B2] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{lang === 'th' ? 'เชื่อมต่อใหม่' : 'Retry Hub'}</span>
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.hidePanel}
            className="p-2 rounded-lg hover:bg-white/10 text-white/70 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center text-center">
          <div className="p-4 bg-white rounded-2xl mb-4">
            <QRCodeSVG value={mobileUrl} size={200} level="M" />
          </div>
          <p className="text-xs text-[#A3A7B0] leading-relaxed mb-4 max-w-xs">
            {lang === 'th'
              ? 'ห้องนี้ถูกล็อคไว้ถาวร หลังสแกนบนมือถือแล้วสามารถกด "Add to Home Screen" เพื่อเปิดซ้ำได้ทันทีโดยไม่ต้องสแกนใหม่'
              : 'This room is locked permanently. After opening on your phone, tap Add to Home Screen to reconnect anytime.'}
          </p>
          <button
            type="button"
            onClick={copyLink}
            className="w-full h-11 rounded-xl bg-[#3E6AE1] hover:bg-[#3457B2] text-white font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? t.copied : lang === 'th' ? 'คัดลอกลิงก์มือถือ' : 'Copy Companion Link'}</span>
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = roomDraft.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
              if (clean.length >= 3) onChangeRoom(clean);
            }}
            className="w-full flex items-center gap-2 mt-3 pt-3 border-t border-white/10"
          >
            <input
              type="text"
              value={roomDraft}
              onChange={(e) => setRoomDraft(e.target.value.toUpperCase())}
              maxLength={12}
              placeholder="Room Code"
              aria-label="Room Code"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-black/40 border border-white/10 text-base sm:text-xs font-mono uppercase outline-none focus:border-[#3E6AE1]"
            />
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold shrink-0"
            >
              {lang === 'th' ? 'ตั้งรหัสห้อง' : 'Set Room'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
