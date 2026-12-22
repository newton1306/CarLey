import { useEffect, useState } from 'react';
import {
  Cloud,
  CloudLightning,
  CloudRain,
  Compass,
  Download,
  Moon,
  QrCode,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Language } from '../i18n';
import { TRANSLATIONS } from '../i18n';
import type { ThemeMode } from '../services/storage';
import type { WeatherInfo } from '../services/weather';

export type GpsSourceKind = 'phone' | 'ipad' | 'waiting';

interface TopHudBarProps {
  isDark: boolean;
  lang: Language;
  themeMode: ThemeMode;
  weather: WeatherInfo | null;
  gpsSource: GpsSourceKind;
  gpsDeviceName?: string;
  hubStatus: 'connecting' | 'ready' | 'error';
  connectedCount: number;
  audioUnlocked: boolean;
  voiceEnabled: boolean;
  swUpdateAvailable?: boolean;
  onApplySwUpdate?: () => void;
  onUnlockAudio: () => void;
  onToggleVoice: () => void;
  onCycleTheme: () => void;
  onToggleLang: () => void;
  onOpenQr: () => void;
  onOpenDevicesTab: () => void;
}

function WeatherGlyph({ code }: { code: number }) {
  if (code === 0) return <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  if (code <= 48) return <Cloud className="w-3.5 h-3.5 opacity-70 shrink-0" />;
  if (code <= 82) return <CloudRain className="w-3.5 h-3.5 text-[#3E6AE1] shrink-0" />;
  return <CloudLightning className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
}

export function TopHudBar({
  isDark,
  lang,
  themeMode,
  weather,
  gpsSource,
  gpsDeviceName,
  hubStatus,
  connectedCount,
  audioUnlocked,
  voiceEnabled,
  swUpdateAvailable,
  onApplySwUpdate,
  onUnlockAudio,
  onToggleVoice,
  onCycleTheme,
  onToggleLang,
  onOpenQr,
  onOpenDevicesTab,
}: TopHudBarProps) {
  const t = TRANSLATIONS[lang];
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(id);
  }, []);

  const timeStr = now.toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const surfaceCls = isDark
    ? 'bg-[#16181D]/90 text-[#F4F5F7] border-white/[0.08]'
    : 'bg-[#F7F8FA]/92 text-[#171A20] border-black/[0.08]';

  const subtleBtnCls = isDark
    ? 'hover:bg-white/[0.08] text-[#D0D3D9]'
    : 'hover:bg-black/[0.06] text-[#393C41]';

  return (
    <header className="relative z-10 pointer-events-none shrink-0 flex items-center justify-between gap-2 sm:gap-3 w-full">
      {/* Left: Minimal Tesla Status Cluster */}
      <div
        className={`pointer-events-auto min-w-0 h-10 px-2.5 sm:px-3.5 rounded-xl border backdrop-blur-2xl shadow-sm flex items-center gap-2 sm:gap-3 text-xs font-semibold ${surfaceCls}`}
      >
        <span className="text-sm font-bold tabular-nums tracking-tight shrink-0">{timeStr}</span>

        {weather && (
          <>
            <span className="opacity-20 shrink-0">|</span>
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <WeatherGlyph code={weather.weatherCode} />
              <span className="tabular-nums">{weather.tempC}°C</span>
            </div>
          </>
        )}

        <span className="opacity-20 shrink-0">|</span>

        <div className="flex items-center gap-1.5 min-w-0">
          <Compass
            className={`w-3.5 h-3.5 shrink-0 ${
              gpsSource === 'phone'
                ? 'text-emerald-500'
                : gpsSource === 'ipad'
                ? 'text-[#3E6AE1]'
                : 'text-amber-500'
            }`}
          />
          <span className="truncate whitespace-nowrap max-w-[130px] sm:max-w-[200px]">
            {gpsSource === 'phone'
              ? `${t.phoneGps}${gpsDeviceName ? `: ${gpsDeviceName}` : ''}`
              : gpsSource === 'ipad'
              ? t.ipadGps
              : t.waitingGps}
          </span>
        </div>
      </div>

      {/* Right: Disciplined Utility Segmented Controls */}
      <div
        className={`pointer-events-auto shrink-0 h-10 px-1 sm:px-1.5 rounded-xl border backdrop-blur-2xl shadow-sm flex items-center gap-0.5 sm:gap-1 text-xs font-semibold ${surfaceCls}`}
      >
        {swUpdateAvailable && onApplySwUpdate && (
          <button
            type="button"
            onClick={onApplySwUpdate}
            title={t.swUpdateReady}
            aria-label={t.swUpdateReady}
            className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition"
          >
            <Download className="w-3 h-3" />
            <span className="hidden md:inline">{t.swUpdateNow}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenDevicesTab}
          aria-label={`${t.connectedDevices} (${connectedCount})`}
          className={`h-7 px-2 sm:px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap transition ${subtleBtnCls}`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              hubStatus === 'ready'
                ? 'bg-emerald-500'
                : hubStatus === 'connecting'
                ? 'bg-amber-500 animate-pulse'
                : 'bg-red-500'
            }`}
          />
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span className="tabular-nums">
            {hubStatus === 'ready'
              ? connectedCount
              : hubStatus === 'connecting'
              ? lang === 'th'
                ? 'กำลังเชื่อม'
                : 'Connecting'
              : lang === 'th'
              ? 'หลุด'
              : 'Error'}
          </span>
        </button>

        <span className="opacity-15">|</span>

        <button
          type="button"
          onClick={audioUnlocked ? onToggleVoice : onUnlockAudio}
          aria-label={audioUnlocked ? t.audioReady : t.unlockAudio}
          className={`h-7 px-2 sm:px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap transition ${
            !audioUnlocked
              ? 'bg-[#3E6AE1] text-white'
              : voiceEnabled
              ? subtleBtnCls
              : 'text-red-500 hover:bg-red-500/10'
          }`}
        >
          {voiceEnabled || !audioUnlocked ? (
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="hidden md:inline">{audioUnlocked ? t.audioReady : t.unlockAudio}</span>
        </button>

        <button
          type="button"
          onClick={onCycleTheme}
          aria-label="Toggle theme mode"
          className={`h-7 px-2 sm:px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap transition ${subtleBtnCls}`}
        >
          {isDark ? <Moon className="w-3.5 h-3.5 shrink-0" /> : <Sun className="w-3.5 h-3.5 shrink-0" />}
          <span className="hidden sm:inline">
            {themeMode === 'auto' ? t.themeAuto : themeMode === 'day' ? t.themeDay : t.themeNight}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleLang}
          aria-label="Toggle language"
          className={`h-7 px-2 rounded-lg font-bold whitespace-nowrap transition ${subtleBtnCls}`}
        >
          {lang.toUpperCase()}
        </button>

        <button
          type="button"
          onClick={onOpenQr}
          aria-label={t.pairPhone}
          className="h-7 px-2.5 sm:px-3 rounded-lg bg-[#3E6AE1] hover:bg-[#3457B2] text-white flex items-center gap-1.5 font-semibold whitespace-nowrap transition active:scale-95"
        >
          <QrCode className="w-3.5 h-3.5 shrink-0" />
          <span>QR</span>
        </button>
      </div>
    </header>
  );
}
