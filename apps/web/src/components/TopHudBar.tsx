import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Clock,
  Cloud,
  CloudLightning,
  CloudRain,
  Compass,
  Navigation,
  QrCode,
  RotateCcw,
  Sun,
  Moon,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type { Language } from '../i18n';
import { TRANSLATIONS } from '../i18n';
import type { ActiveRoute, RouteStep } from '../services/navigation';
import { formatDistance, formatDuration } from '../services/navigation';
import type { ThemeMode } from '../services/storage';
import type { WeatherInfo } from '../services/weather';

export type GpsSourceKind = 'phone' | 'ipad' | 'demo';

interface TopHudBarProps {
  isDark: boolean;
  lang: Language;
  themeMode: ThemeMode;
  weather: WeatherInfo | null;
  gpsSource: GpsSourceKind;
  wsConnected: boolean;
  gpsSendersCount: number;
  guestsCount: number;
  audioUnlocked: boolean;
  voiceEnabled: boolean;
  route: ActiveRoute | null;
  currentStepIndex: number;
  remainingMeters: number;
  remainingSeconds: number;
  rerouting: boolean;
  onUnlockAudio: () => void;
  onToggleVoice: () => void;
  onCycleTheme: () => void;
  onToggleLang: () => void;
  onOpenQr: () => void;
  onToggleDemoGps: () => void;
}

function ManeuverIcon({ step }: { step: RouteStep }) {
  const cls = 'w-8 h-8 text-sky-400 shrink-0';
  if (step.maneuverType === 'arrive') return <Navigation className={cls} />;
  if (step.maneuverType === 'roundabout' || step.maneuverType === 'rotary') {
    return <RotateCcw className={cls} />;
  }
  switch (step.modifier) {
    case 'left':
    case 'sharp left':
      return <ArrowLeft className={cls} />;
    case 'slight left':
      return <ArrowUpLeft className={cls} />;
    case 'right':
    case 'sharp right':
      return <ArrowRight className={cls} />;
    case 'slight right':
      return <ArrowUpRight className={cls} />;
    case 'uturn':
      return <RotateCcw className={cls} />;
    default:
      return <ArrowUp className={cls} />;
  }
}

function WeatherIcon({ code }: { code: number }) {
  if (code === 0) return <Sun className="w-4 h-4 text-amber-400" />;
  if (code <= 48) return <Cloud className="w-4 h-4 text-slate-300" />;
  if (code <= 82) return <CloudRain className="w-4 h-4 text-sky-400" />;
  return <CloudLightning className="w-4 h-4 text-amber-300" />;
}

export function TopHudBar({
  isDark,
  lang,
  themeMode,
  weather,
  gpsSource,
  wsConnected,
  gpsSendersCount,
  guestsCount,
  audioUnlocked,
  voiceEnabled,
  route,
  currentStepIndex,
  remainingMeters,
  remainingSeconds,
  rerouting,
  onUnlockAudio,
  onToggleVoice,
  onCycleTheme,
  onToggleLang,
  onOpenQr,
  onToggleDemoGps,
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

  const etaDate = new Date(now.getTime() + remainingSeconds * 1000);
  const etaStr = etaDate.toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const glassCls = isDark
    ? 'bg-slate-950/75 text-white border-white/15'
    : 'bg-white/82 text-slate-900 border-slate-900/10';

  const activeStep = route?.steps[currentStepIndex] ?? route?.steps[0];

  return (
    <header className="pointer-events-none fixed top-0 inset-x-0 z-20 flex items-start justify-between gap-3 px-4 pt-3">
      {/* Left/Center: Turn-by-Turn Banner OR Ambient Clock/Weather Pill */}
      <div className="pointer-events-auto flex items-center gap-2.5 max-w-[56vw]">
        {route && activeStep ? (
          <div
            className={`flex items-center gap-3.5 px-4 py-2.5 rounded-2xl border backdrop-blur-xl shadow-2xl ${glassCls}`}
          >
            <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-sky-500/20 border border-sky-400/30">
              <ManeuverIcon step={activeStep} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xl font-extrabold tracking-tight text-sky-400">
                  {rerouting ? t.rerouting : formatDistance(activeStep.distanceMeters, lang)}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-semibold">
                  {formatDistance(remainingMeters, lang)} · {formatDuration(remainingSeconds, lang)} · {t.eta} {etaStr}
                </span>
              </div>
              <p className="text-sm sm:text-base font-bold truncate max-w-[38vw]">
                {lang === 'th' ? activeStep.instructionTh : activeStep.instructionEn}
              </p>
            </div>
          </div>
        ) : (
          <div
            className={`flex items-center gap-3 px-4 py-2 rounded-2xl border backdrop-blur-xl shadow-xl ${glassCls}`}
          >
            <div className="flex items-center gap-1.5 font-extrabold text-lg tabular-nums">
              <Clock className="w-4 h-4 text-sky-400" />
              <span>{timeStr}</span>
            </div>
            {weather && (
              <>
                <span className="opacity-30">|</span>
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <WeatherIcon code={weather.weatherCode} />
                  <span>{weather.tempC}°C</span>
                  <span className="text-xs opacity-70 hidden sm:inline">
                    ({weather.rainProbPct}% rain)
                  </span>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Right: System Controls & Status Pills */}
      <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
        {/* GPS Source Pill (click to toggle Demo GPS for easy testing) */}
        <button
          type="button"
          onClick={onToggleDemoGps}
          title="Click to toggle Demo Drive Simulation"
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold backdrop-blur-xl shadow-lg transition active:scale-95 ${
            gpsSource === 'phone'
              ? isDark
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                : 'bg-emerald-500/25 border-emerald-600/40 text-emerald-900'
              : gpsSource === 'demo'
              ? isDark
                ? 'bg-amber-500/25 border-amber-400/40 text-amber-300'
                : 'bg-amber-400/85 border-amber-600/50 text-slate-950'
              : `${glassCls}`
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>
            {gpsSource === 'phone'
              ? `${t.phoneGps} (${gpsSendersCount})`
              : gpsSource === 'demo'
              ? t.demoGps
              : t.ipadGps}
          </span>
        </button>

        {/* Audio / Voice Unlock */}
        <button
          type="button"
          onClick={audioUnlocked ? onToggleVoice : onUnlockAudio}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold backdrop-blur-xl shadow-lg transition active:scale-95 ${
            !audioUnlocked
              ? 'bg-sky-500 text-white border-sky-300 animate-pulse'
              : voiceEnabled
              ? `${glassCls}`
              : 'bg-rose-500/20 border-rose-400/40 text-rose-300'
          }`}
        >
          {voiceEnabled || !audioUnlocked ? (
            <Volume2 className="w-3.5 h-3.5" />
          ) : (
            <VolumeX className="w-3.5 h-3.5" />
          )}
          <span>{audioUnlocked ? t.audioReady : t.unlockAudio}</span>
        </button>

        {/* Theme Mode */}
        <button
          type="button"
          onClick={onCycleTheme}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold backdrop-blur-xl shadow-lg transition active:scale-95 ${glassCls}`}
        >
          {isDark ? <Moon className="w-3.5 h-3.5 text-indigo-400" /> : <Sun className="w-3.5 h-3.5 text-amber-500" />}
          <span>
            {themeMode === 'auto' ? t.themeAuto : themeMode === 'day' ? t.themeDay : t.themeNight}
          </span>
        </button>

        {/* Language */}
        <button
          type="button"
          onClick={onToggleLang}
          className={`px-3 py-2 rounded-xl border text-xs font-extrabold backdrop-blur-xl shadow-lg transition active:scale-95 ${glassCls}`}
        >
          {lang.toUpperCase()}
        </button>

        {/* Room QR Sync */}
        <button
          type="button"
          onClick={onOpenQr}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white border border-sky-400/40 text-xs font-bold shadow-lg transition active:scale-95"
        >
          <QrCode className="w-4 h-4" />
          <span>{t.qrConnect}</span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/25 text-[11px]">
            <Wifi className={`w-3 h-3 ${wsConnected ? 'text-emerald-300' : 'text-rose-300'}`} />
            {guestsCount + gpsSendersCount}
          </span>
        </button>
      </div>
    </header>
  );
}
