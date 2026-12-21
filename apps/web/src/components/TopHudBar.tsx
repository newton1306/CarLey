import { useEffect, useState } from 'react';
import {
  Cloud,
  CloudLightning,
  CloudRain,
  Compass,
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
  onUnlockAudio: () => void;
  onToggleVoice: () => void;
  onCycleTheme: () => void;
  onToggleLang: () => void;
  onOpenQr: () => void;
  onOpenDevicesTab: () => void;
}

function WeatherGlyph({ code }: { code: number }) {
  if (code === 0) return <Sun className="w-3.5 h-3.5 text-amber-400" />;
  if (code <= 48) return <Cloud className="w-3.5 h-3.5 opacity-70" />;
  if (code <= 82) return <CloudRain className="w-3.5 h-3.5 text-[#3E6AE1]" />;
  return <CloudLightning className="w-3.5 h-3.5 text-amber-400" />;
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
    <header className="pointer-events-none shrink-0 flex items-center justify-between gap-3 w-full">
      {/* Left: Minimal Tesla Status Cluster */}
      <div
        className={`pointer-events-auto h-10 px-3.5 rounded-xl border backdrop-blur-2xl shadow-sm flex items-center gap-3 text-xs font-semibold ${surfaceCls}`}
      >
        <span className="text-sm font-bold tabular-nums tracking-tight">{timeStr}</span>

        {weather && (
          <>
            <span className="opacity-20">|</span>
            <div className="flex items-center gap-1.5">
              <WeatherGlyph code={weather.weatherCode} />
              <span className="tabular-nums">{weather.tempC}°C</span>
            </div>
          </>
        )}

        <span className="opacity-20">|</span>

        <div className="flex items-center gap-1.5">
          <Compass
            className={`w-3.5 h-3.5 ${
              gpsSource === 'phone'
                ? 'text-emerald-500'
                : gpsSource === 'ipad'
                ? 'text-[#3E6AE1]'
                : 'text-amber-500'
            }`}
          />
          <span>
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
        className={`pointer-events-auto h-10 px-1.5 rounded-xl border backdrop-blur-2xl shadow-sm flex items-center gap-1 text-xs font-semibold ${surfaceCls}`}
      >
        <button
          type="button"
          onClick={onOpenDevicesTab}
          className={`h-7 px-2.5 rounded-lg flex items-center gap-1.5 transition ${subtleBtnCls}`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              hubStatus === 'ready'
                ? 'bg-emerald-500'
                : hubStatus === 'connecting'
                ? 'bg-amber-500'
                : 'bg-red-500'
            }`}
          />
          <Smartphone className="w-3.5 h-3.5" />
          <span className="tabular-nums">{connectedCount}</span>
        </button>

        <span className="opacity-15">|</span>

        <button
          type="button"
          onClick={audioUnlocked ? onToggleVoice : onUnlockAudio}
          className={`h-7 px-2.5 rounded-lg flex items-center gap-1.5 transition ${
            !audioUnlocked
              ? 'bg-[#3E6AE1] text-white'
              : voiceEnabled
              ? subtleBtnCls
              : 'text-red-500 hover:bg-red-500/10'
          }`}
        >
          {voiceEnabled || !audioUnlocked ? (
            <Volume2 className="w-3.5 h-3.5" />
          ) : (
            <VolumeX className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">{audioUnlocked ? t.audioReady : t.unlockAudio}</span>
        </button>

        <button
          type="button"
          onClick={onCycleTheme}
          className={`h-7 px-2.5 rounded-lg flex items-center gap-1.5 transition ${subtleBtnCls}`}
        >
          {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          <span>
            {themeMode === 'auto' ? t.themeAuto : themeMode === 'day' ? t.themeDay : t.themeNight}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleLang}
          className={`h-7 px-2 rounded-lg font-bold transition ${subtleBtnCls}`}
        >
          {lang.toUpperCase()}
        </button>

        <button
          type="button"
          onClick={onOpenQr}
          className="h-7 px-3 rounded-lg bg-[#3E6AE1] hover:bg-[#3457B2] text-white flex items-center gap-1.5 font-semibold transition active:scale-95"
        >
          <QrCode className="w-3.5 h-3.5" />
          <span>QR</span>
        </button>
      </div>
    </header>
  );
}
