import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Compass, Copy, Music2, RefreshCw, X } from 'lucide-react';
import type { Language } from '../i18n';

interface QrSyncModalProps {
  open: boolean;
  roomId: string;
  lang: Language;
  gpsSendersCount: number;
  guestsCount: number;
  wsConnected: boolean;
  onClose: () => void;
  onRegenerateRoom: () => void;
}

export function QrSyncModal({
  open,
  roomId,
  lang,
  gpsSendersCount,
  guestsCount,
  wsConnected,
  onClose,
  onRegenerateRoom,
}: QrSyncModalProps) {
  const [copiedKey, setCopiedKey] = useState<'gps' | 'party' | null>(null);

  if (!open) return null;

  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const gpsUrl = `${baseUrl}#/gps?room=${encodeURIComponent(roomId)}`;
  const partyUrl = `${baseUrl}#/party?room=${encodeURIComponent(roomId)}`;

  const copyLink = async (key: 'gps' | 'party', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-3xl bg-slate-900/95 border border-white/15 text-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-extrabold tracking-tight">
                {lang === 'th' ? 'เชื่อมต่อมือถือเข้ากับ iPad' : 'Connect Phones to CarDash'}
              </h2>
              <span className="px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400/30 text-sky-300 font-mono font-bold text-sm">
                ROOM: {roomId}
              </span>
              <span
                className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
                  wsConnected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {wsConnected ? 'Sync Online' : 'Offline / Local'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {lang === 'th'
                ? 'สแกน QR ด้วยกล้องมือถือ (ไม่ต้องลงแอปเพิ่ม) — ใช้เน็ตจาก Hotspot เดียวกันหรือ 4G/5G ได้เลย'
                : 'Scan with any phone camera — works in mobile browser with no app install required.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRegenerateRoom}
              title="New Room Code"
              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 transition"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* QR 1: Phone GPS Bridge */}
          <div className="rounded-2xl bg-slate-800/80 border border-emerald-400/25 p-5 flex flex-col items-center text-center">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-base mb-1">
              <Compass className="w-5 h-5" />
              <span>{lang === 'th' ? '1. ส่ง GPS จากมือถือ' : '1. Phone GPS Bridge'}</span>
            </div>
            <p className="text-xs text-slate-300 mb-4">
              {lang === 'th'
                ? `สำหรับมือถือที่แชร์ Hotspot (${gpsSendersCount} เครื่องเชื่อมต่ออยู่)`
                : `Use on your hotspot phone (${gpsSendersCount} connected)`}
            </p>
            <div className="p-3 bg-white rounded-2xl shadow-inner mb-4">
              <QRCodeSVG value={gpsUrl} size={172} level="M" />
            </div>
            <button
              type="button"
              onClick={() => copyLink('gps', gpsUrl)}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-600/30 hover:bg-emerald-600/45 border border-emerald-400/30 text-xs font-bold text-emerald-200 transition"
            >
              {copiedKey === 'gps' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedKey === 'gps' ? 'Copied!' : lang === 'th' ? 'คัดลอกลิงก์ GPS Bridge' : 'Copy GPS Link'}</span>
            </button>
          </div>

          {/* QR 2: CarPool Music Party */}
          <div className="rounded-2xl bg-slate-800/80 border border-sky-400/25 p-5 flex flex-col items-center text-center">
            <div className="flex items-center gap-2 text-sky-400 font-bold text-base mb-1">
              <Music2 className="w-5 h-5" />
              <span>{lang === 'th' ? '2. เพื่อนเพิ่มเพลง (CarPool)' : '2. CarPool Music Guest'}</span>
            </div>
            <p className="text-xs text-slate-300 mb-4">
              {lang === 'th'
                ? `สแกนเพื่อค้นหาเพลงหรือวางลิงก์ YT Music (${guestsCount} คนในห้อง)`
                : `Scan to search & queue YouTube tracks (${guestsCount} guests)`}
            </p>
            <div className="p-3 bg-white rounded-2xl shadow-inner mb-4">
              <QRCodeSVG value={partyUrl} size={172} level="M" />
            </div>
            <button
              type="button"
              onClick={() => copyLink('party', partyUrl)}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-sky-600/30 hover:bg-sky-600/45 border border-sky-400/30 text-xs font-bold text-sky-200 transition"
            >
              {copiedKey === 'party' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedKey === 'party' ? 'Copied!' : lang === 'th' ? 'คัดลอกลิงก์เพิ่มเพลง' : 'Copy Party Link'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
