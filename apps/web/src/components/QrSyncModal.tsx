import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, RefreshCw, Smartphone, X } from 'lucide-react';
import type { Language } from '../i18n';

interface QrSyncModalProps {
  open: boolean;
  roomId: string;
  lang: Language;
  hubStatus: 'connecting' | 'ready' | 'error';
  connectedCount: number;
  onClose: () => void;
  onRegenerateRoom: () => void;
}

export function QrSyncModal({
  open,
  roomId,
  lang,
  hubStatus,
  connectedCount,
  onClose,
  onRegenerateRoom,
}: QrSyncModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const mobileUrl = `${baseUrl}#/mobile?room=${encodeURIComponent(roomId)}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(mobileUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#16181D] border border-white/10 text-[#F4F5F7] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#3E6AE1]" />
              <h2 className="text-lg font-bold tracking-tight">
                {lang === 'th' ? 'เชื่อมต่อมือถือเข้ากับ iPad Hub' : 'Connect Phone to iPad Hub'}
              </h2>
            </div>
            <div className="flex items-center gap-2 mt-1.5 text-xs">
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
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRegenerateRoom}
              title="New Room Code"
              className="p-2 rounded-lg hover:bg-white/10 text-white/70 hover:text-white transition"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/10 text-white/70 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-col items-center text-center">
          <div className="p-4 bg-white rounded-2xl mb-4">
            <QRCodeSVG value={mobileUrl} size={210} level="M" />
          </div>
          <p className="text-xs text-[#A3A7B0] leading-relaxed mb-4 max-w-xs">
            {lang === 'th'
              ? 'สแกนด้วยมือถือได้พร้อมกันหลายเครื่อง ทุกเครื่องจะเห็นหน้าควบคุมเดียวกัน (ส่ง GPS, เพิ่มเพลง YouTube, หรือสั่งนำทางไปที่ iPad)'
              : 'Scan from any number of phones. Every phone shares the same companion controls: GPS sharing, YouTube queue, and remote navigation.'}
          </p>
          <button
            type="button"
            onClick={copyLink}
            className="w-full h-11 rounded-xl bg-[#3E6AE1] hover:bg-[#3457B2] text-white font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied Link' : lang === 'th' ? 'คัดลอกลิงก์มือถือ' : 'Copy Companion Link'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
