import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  BookmarkPlus,
  Briefcase,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Fuel,
  Home,
  Hospital,
  MapPin,
  Mic,
  Navigation,
  ParkingCircle,
  Pencil,
  RotateCcw,
  Search,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import type { LatLng } from '@car-dash/shared';
import type { Language } from '../i18n';
import { TRANSLATIONS } from '../i18n';
import {
  formatDistance,
  formatDuration,
  getAppleMapsUrl,
  getGoogleMapsUrl,
  searchPlaces,
  type ActiveRoute,
  type PlaceSuggestion,
  type RouteStep,
} from '../services/navigation';
import type { PoiCategory, PoiResult } from '../services/poi';
import type { ParkingSpot, SavedPlace } from '../services/storage';

export interface TripStats {
  distanceMeters: number;
  startedAt: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
}

interface LeftHudColumnProps {
  open: boolean;
  onToggleOpen: () => void;
  isDark: boolean;
  lang: Language;
  currentPos: LatLng;
  speedKmh: number;
  speedLimitKmh: number;
  onChangeSpeedLimit: (next: number) => void;
  trip: TripStats;
  onResetTrip: () => void;
  route: ActiveRoute | null;
  currentStepIndex: number;
  nextStepDistanceMeters: number;
  remainingMeters: number;
  remainingSeconds: number;
  rerouting: boolean;
  onStartRoute: (dest: PlaceSuggestion) => void;
  onCancelRoute: () => void;
  pois: PoiResult[];
  activePoiCategory: PoiCategory | null;
  poiLoading?: boolean;
  poiStatusMsg?: string | null;
  onSearchPoi: (cat: PoiCategory) => void;
  onClearPois: () => void;
  favorites: SavedPlace[];
  onSaveFavorite: (place: PlaceSuggestion, kind: 'home' | 'work' | 'favorite', customName?: string) => void;
  onRemoveFavorite: (id: string) => void;
  onRenameFavorite: (id: string, nextName: string) => void;
  parkingSpot: ParkingSpot | null;
  onSaveParking: () => void;
  onClearParking: () => void;
}

function ManeuverGlyph({ step }: { step: RouteStep }) {
  const cls = 'w-7 h-7 text-[#3E6AE1] shrink-0';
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

export function LeftHudColumn({
  open,
  onToggleOpen,
  isDark,
  lang,
  currentPos,
  speedKmh,
  speedLimitKmh,
  onChangeSpeedLimit,
  trip,
  onResetTrip,
  route,
  currentStepIndex,
  nextStepDistanceMeters,
  remainingMeters,
  remainingSeconds,
  rerouting,
  onStartRoute,
  onCancelRoute,
  pois,
  activePoiCategory,
  poiLoading,
  poiStatusMsg,
  onSearchPoi,
  onClearPois,
  favorites,
  onSaveFavorite,
  onRemoveFavorite,
  onRenameFavorite,
  parkingSpot,
  onSaveParking,
  onClearParking,
}: LeftHudColumnProps) {
  const t = TRANSLATIONS[lang];
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [searchStatusMsg, setSearchStatusMsg] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [savingPlaceDraft, setSavingPlaceDraft] = useState<{
    place: PlaceSuggestion;
    name: string;
  } | null>(null);
  const [renamingFav, setRenamingFav] = useState<{ id: string; name: string } | null>(null);
  const [, setTick] = useState(0);

  const searchAbortRef = useRef<AbortController | null>(null);
  const speechRecRef = useRef<any>(null);

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 15000);
    return () => {
      clearInterval(id);
      searchAbortRef.current?.abort();
      try {
        speechRecRef.current?.abort?.();
      } catch {
        // Ignore
      }
    };
  }, []);

  const surfaceCls = isDark
    ? 'bg-[#16181D]/92 text-[#F4F5F7] border-white/[0.08]'
    : 'bg-[#F7F8FA]/94 text-[#171A20] border-black/[0.08]';
  const dividerCls = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const mutedCls = isDark ? 'text-[#8E939E]' : 'text-[#5C5E62]';
  const subtleBtnCls = isDark
    ? 'bg-white/[0.06] hover:bg-white/[0.11]'
    : 'bg-black/[0.05] hover:bg-black/[0.09]';

  const isOverspeed = speedKmh > speedLimitKmh && speedLimitKmh > 0;
  const isDriving = speedKmh >= 3;
  const elapsedSec = Math.max(0, Math.floor((Date.now() - trip.startedAt) / 1000));
  const mins = Math.floor(elapsedSec / 60);
  const hrs = Math.floor(mins / 60);
  const tripTimeStr = `${String(hrs).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

  const activeStep = route?.steps[currentStepIndex] ?? route?.steps[0];
  const displayStepDist =
    nextStepDistanceMeters > 0 ? nextStepDistanceMeters : (activeStep?.distanceMeters ?? remainingMeters);
  const etaDate = new Date(Date.now() + remainingSeconds * 1000);
  const etaStr = etaDate.toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const handleSearch = async (text = query) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setResults([]);
      setSearchStatusMsg(null);
      return;
    }
    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    setSearching(true);
    setSearchStatusMsg(null);
    try {
      const list = await searchPlaces(trimmed, currentPos, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setResults(list);
      if (list.length === 0) {
        setSearchStatusMsg(t.noPlacesFound);
      }
    } catch (err) {
      if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setResults([]);
      setSearchStatusMsg(t.searchError);
    } finally {
      if (!ctrl.signal.aborted) {
        setSearching(false);
      }
    }
  };

  const handleVoiceSearch = () => {
    const SR =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SR) return;
    try {
      try {
        speechRecRef.current?.abort?.();
      } catch {
        // Ignore
      }
      const recog = new SR();
      speechRecRef.current = recog;
      recog.lang = lang === 'th' ? 'th-TH' : 'en-US';
      recog.interimResults = false;
      setListening(true);
      recog.onresult = (e: any) => {
        const transcript = e.results?.[0]?.[0]?.transcript ?? '';
        setQuery(transcript);
        void handleSearch(transcript);
      };
      recog.onerror = () => setListening(false);
      recog.onend = () => setListening(false);
      recog.start();
    } catch {
      setListening(false);
    }
  };

  const homeFav = favorites.find((f) => f.kind === 'home');
  const workFav = favorites.find((f) => f.kind === 'work');
  const customFavs = favorites.filter((f) => f.kind === 'favorite');

  const openSaveDraft = (place: PlaceSuggestion, suggestedName?: string) => {
    setRenamingFav(null);
    setSavingPlaceDraft({ place, name: suggestedName ?? place.name });
  };

  const confirmSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!savingPlaceDraft) return;
    const finalName = savingPlaceDraft.name.trim() || savingPlaceDraft.place.name;
    onSaveFavorite(savingPlaceDraft.place, 'favorite', finalName);
    setSavingPlaceDraft(null);
  };

  if (!open) {
    return (
      <div className="relative z-10 pointer-events-auto self-start flex flex-col gap-2">
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label={t.showLeft}
          className={`px-3.5 py-2.5 rounded-xl border backdrop-blur-2xl shadow-sm flex items-center gap-2 text-xs font-semibold transition active:scale-95 ${surfaceCls}`}
        >
          <ChevronRight className="w-4 h-4 text-[#3E6AE1]" />
          <span>{t.showLeft}</span>
        </button>

        <div
          className={`px-4 py-2.5 rounded-xl border backdrop-blur-2xl shadow-sm text-center ${
            isOverspeed ? 'bg-red-600/90 border-red-400 text-white' : surfaceCls
          }`}
        >
          <div className="text-3xl font-semibold tabular-nums leading-none">
            {Math.round(speedKmh)}
          </div>
          <div className={`text-[10px] font-medium mt-1 ${isOverspeed ? 'text-white/90' : mutedCls}`}>
            km/h
          </div>
        </div>
      </div>
    );
  }

  return (
    <aside
      className={`relative z-10 pointer-events-auto h-full max-h-full w-[316px] max-w-[44vw] min-[900px]:max-w-[33vw] shrink-0 rounded-2xl border backdrop-blur-2xl shadow-xl flex flex-col overflow-hidden ${surfaceCls}`}
    >
      {/* 1. Tesla Speedometer & Gear Header */}
      <div className={`p-4 border-b shrink-0 ${dividerCls}`}>
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span
                className={`text-[11px] font-bold tracking-widest px-1.5 py-0.5 rounded ${
                  isDriving ? 'bg-[#3E6AE1] text-white' : subtleBtnCls
                }`}
              >
                {isDriving ? 'D' : 'P'}
              </span>
              {isOverspeed && (
                <span className="text-[11px] font-bold text-red-500">{t.overspeedWarning}</span>
              )}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-5xl min-[900px]:text-6xl font-medium tabular-nums tracking-tight leading-none ${
                  isOverspeed ? 'text-red-500' : ''
                }`}
              >
                {Math.round(speedKmh)}
              </span>
              <span className={`text-xs font-semibold ${mutedCls}`}>km/h</span>
            </div>
          </div>

          {/* Right side: Speed limit sign & collapse */}
          <div className="flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={onToggleOpen}
              title={t.hidePanel}
              aria-label={t.hidePanel}
              className={`p-1.5 rounded-lg transition ${subtleBtnCls}`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onChangeSpeedLimit(Math.max(30, speedLimitKmh - 10))}
                aria-label="Decrease speed limit"
                className={`w-6 h-6 rounded-md text-xs font-bold ${subtleBtnCls}`}
              >
                -
              </button>
              <div
                title={t.speedLimit}
                className="w-9 h-9 rounded-full border-[3px] border-red-600 bg-white text-[#171A20] font-bold text-xs tabular-nums flex items-center justify-center"
              >
                {speedLimitKmh}
              </div>
              <button
                type="button"
                onClick={() => onChangeSpeedLimit(Math.min(180, speedLimitKmh + 10))}
                aria-label="Increase speed limit"
                className={`w-6 h-6 rounded-md text-xs font-bold ${subtleBtnCls}`}
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Compact Trip Stats */}
        <div className={`grid grid-cols-3 gap-2 mt-3.5 pt-3 border-t text-xs ${dividerCls}`}>
          <div>
            <div className={`text-[10px] ${mutedCls}`}>{t.tripDistance}</div>
            <div className="font-semibold tabular-nums">
              {(trip.distanceMeters / 1000).toFixed(1)} km
            </div>
          </div>
          <div>
            <div className={`text-[10px] ${mutedCls}`}>{t.tripTime}</div>
            <div className="font-semibold tabular-nums">{tripTimeStr}</div>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <div className={`text-[10px] ${mutedCls}`}>{t.tripMax}</div>
              <div className="font-semibold tabular-nums">{Math.round(trip.maxSpeedKmh)}</div>
            </div>
            <button
              type="button"
              onClick={onResetTrip}
              title={t.resetTrip}
              aria-label={t.resetTrip}
              className={`p-1 rounded-md ${subtleBtnCls}`}
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Turn-by-Turn Navigation Block (renders whenever route exists, even if steps empty) */}
      {route && (
        <div className={`p-3.5 border-b shrink-0 ${dividerCls}`}>
          <div className={`flex items-center justify-between gap-1.5 text-[11px] font-semibold mb-2 ${mutedCls}`}>
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-[#3E6AE1] shrink-0" />
              <span className="truncate">
                {lang === 'th' ? 'กำลังไปที่:' : 'To:'}{' '}
                <strong className={isDark ? 'text-[#F4F5F7]' : 'text-[#171A20]'}>
                  {route.destination.name}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                openSaveDraft({
                  id: `route-${Date.now()}`,
                  name: route.destination.name,
                  subtitle: route.destination.subtitle,
                  lat: route.destination.lat,
                  lng: route.destination.lng,
                })
              }
              title={t.savePlace}
              aria-label={t.savePlace}
              className={`p-1 rounded-lg shrink-0 ${mutedCls} hover:text-[#3E6AE1]`}
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-start gap-3">
            <div className={`p-2 rounded-xl shrink-0 ${subtleBtnCls}`}>
              {activeStep ? (
                <ManeuverGlyph step={activeStep} />
              ) : (
                <Navigation className="w-7 h-7 text-[#3E6AE1] shrink-0" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-lg font-bold tabular-nums leading-tight">
                {rerouting ? t.rerouting : formatDistance(displayStepDist, lang)}
              </div>
              <p className="text-xs font-semibold leading-snug mt-0.5 line-clamp-2">
                {activeStep
                  ? lang === 'th'
                    ? activeStep.instructionTh
                    : activeStep.instructionEn
                  : route.destination.name}
              </p>
              <div className={`text-[11px] mt-1.5 flex items-center gap-1.5 flex-wrap ${mutedCls}`}>
                <span>{formatDistance(remainingMeters, lang)}</span>
                <span>·</span>
                <span>{formatDuration(remainingSeconds, lang)}</span>
                <span>·</span>
                <span>
                  {t.eta} {etaStr}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 mt-3">
            <button
              type="button"
              onClick={onCancelRoute}
              className="flex-1 h-8 rounded-lg bg-red-600/15 hover:bg-red-600/25 text-red-500 text-xs font-semibold transition"
            >
              {t.cancelNav}
            </button>
            <a
              href={getGoogleMapsUrl(route.destination)}
              target="_blank"
              rel="noreferrer"
              className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 ${subtleBtnCls}`}
            >
              <ExternalLink className="w-3 h-3" />
              <span>{t.openGoogleMaps}</span>
            </a>
            <a
              href={getAppleMapsUrl(route.destination)}
              target="_blank"
              rel="noreferrer"
              className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 ${subtleBtnCls}`}
            >
              <ExternalLink className="w-3 h-3" />
              <span>{t.openAppleMaps}</span>
            </a>
          </div>
        </div>
      )}

      {/* 3. Scrollable Search, POIs & Favorites */}
      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll p-3.5 flex flex-col gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSearch();
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1 min-w-0">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (searchStatusMsg) setSearchStatusMsg(null);
              }}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className={`w-full h-9 pl-8 pr-7 rounded-xl text-base sm:text-xs font-medium outline-none border transition ${
                isDark
                  ? 'bg-black/35 border-white/10 text-white placeholder:text-[#8E939E] focus:border-[#3E6AE1]'
                  : 'bg-white border-black/10 text-[#171A20] placeholder:text-[#5C5E62] focus:border-[#3E6AE1]'
              }`}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  setSearchStatusMsg(null);
                }}
                className={`absolute right-2 top-1/2 -translate-y-1/2 ${mutedCls}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {speechSupported && (
            <button
              type="button"
              onClick={handleVoiceSearch}
              aria-label={t.voiceSearch}
              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 transition ${
                listening ? 'bg-red-600 text-white' : subtleBtnCls
              }`}
            >
              <Mic className="w-4 h-4" />
            </button>
          )}
        </form>

        {searching && <div className={`text-xs ${mutedCls}`}>{t.searching}</div>}

        {!searching && searchStatusMsg && (
          <div className={`text-[11px] px-2.5 py-2 rounded-xl ${subtleBtnCls} ${mutedCls}`}>
            {searchStatusMsg}
          </div>
        )}

        {/* Inline Custom Name Place Save Form */}
        {savingPlaceDraft && (
          <form
            onSubmit={confirmSaveDraft}
            className={`p-2.5 rounded-xl border flex flex-col gap-2 ${
              isDark
                ? 'bg-[#3E6AE1]/10 border-[#3E6AE1]/40'
                : 'bg-[#3E6AE1]/5 border-[#3E6AE1]/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#3E6AE1] flex items-center gap-1">
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>{t.savePlace}</span>
              </span>
              <button
                type="button"
                onClick={() => setSavingPlaceDraft(null)}
                aria-label={t.cancelBtn}
                className={`p-0.5 rounded ${mutedCls}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={40}
              value={savingPlaceDraft.name}
              onChange={(e) =>
                setSavingPlaceDraft((d) => (d ? { ...d, name: e.target.value } : null))
              }
              placeholder={t.placeNamePrompt}
              aria-label={t.placeNamePrompt}
              className={`h-8 px-2.5 rounded-lg text-base sm:text-xs font-medium outline-none border ${
                isDark
                  ? 'bg-black/40 border-white/15 text-white placeholder:text-[#8E939E] focus:border-[#3E6AE1]'
                  : 'bg-white border-black/15 text-[#171A20] placeholder:text-[#5C5E62] focus:border-[#3E6AE1]'
              }`}
            />
            <div className="flex items-center gap-1.5 justify-end">
              <button
                type="button"
                onClick={() => setSavingPlaceDraft(null)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold ${subtleBtnCls}`}
              >
                {t.cancelBtn}
              </button>
              <button
                type="submit"
                className="h-7 px-3 rounded-lg bg-[#3E6AE1] hover:bg-[#3457B2] text-white text-[11px] font-semibold flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                <span>{t.saveBtn}</span>
              </button>
            </div>
          </form>
        )}

        {results.length > 0 && (
          <div className="flex flex-col gap-1">
            {results.map((r) => (
              <div
                key={r.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl transition ${subtleBtnCls}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onStartRoute(r);
                    setResults([]);
                    setSearchStatusMsg(null);
                  }}
                  className="text-left flex-1 min-w-0"
                >
                  <div className="text-xs font-semibold truncate">{r.name}</div>
                  {r.subtitle && <div className={`text-[10px] truncate ${mutedCls}`}>{r.subtitle}</div>}
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openSaveDraft(r)}
                    title={t.savePlace}
                    aria-label={t.savePlace}
                    className={`p-1.5 rounded-lg ${mutedCls} hover:text-emerald-500`}
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveFavorite(r, 'home')}
                    title={t.setHome}
                    aria-label={t.setHome}
                    className={`p-1.5 rounded-lg ${mutedCls} hover:text-[#3E6AE1]`}
                  >
                    <Home className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveFavorite(r, 'work')}
                    title={t.setWork}
                    aria-label={t.setWork}
                    className={`p-1.5 rounded-lg ${mutedCls} hover:text-amber-500`}
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Quick POI Buttons */}
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { cat: 'fuel', label: t.poiFuel, icon: Fuel },
              { cat: 'charging_station', label: t.poiEv, icon: Zap },
              { cat: 'restaurant', label: t.poiFood, icon: Utensils },
              { cat: 'hospital', label: t.poiHospital, icon: Hospital },
            ] as const
          ).map(({ cat, label, icon: Icon }) => {
            const active = activePoiCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => (active ? onClearPois() : onSearchPoi(cat))}
                className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl text-[10px] font-semibold transition ${
                  active ? 'bg-[#3E6AE1] text-white' : subtleBtnCls
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{label}</span>
              </button>
            );
          })}
        </div>

        {poiLoading && <div className={`text-xs ${mutedCls}`}>{t.searching}</div>}

        {!poiLoading && poiStatusMsg && (
          <div className={`text-[11px] px-2.5 py-2 rounded-xl ${subtleBtnCls} ${mutedCls}`}>
            {poiStatusMsg}
          </div>
        )}

        {/* Nearby POI List */}
        {pois.length > 0 && (
          <div className="flex flex-col gap-1">
            {pois.slice(0, 5).map((p) => (
              <div
                key={p.id}
                className={`flex items-center gap-1 rounded-xl transition ${subtleBtnCls}`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onStartRoute({
                      id: p.id,
                      name: p.name,
                      subtitle: formatDistance(p.distanceMeters, lang),
                      lat: p.lat,
                      lng: p.lng,
                    })
                  }
                  className="flex-1 min-w-0 flex items-center justify-between px-2.5 py-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="text-xs font-medium truncate">{p.name}</span>
                  </div>
                  <span className={`text-[11px] font-semibold shrink-0 ml-2 ${mutedCls}`}>
                    {formatDistance(p.distanceMeters, lang)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openSaveDraft({
                      id: p.id,
                      name: p.name,
                      subtitle: formatDistance(p.distanceMeters, lang),
                      lat: p.lat,
                      lng: p.lng,
                    })
                  }
                  title={t.savePlace}
                  aria-label={t.savePlace}
                  className={`p-2 rounded-xl shrink-0 ${mutedCls} hover:text-emerald-500`}
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Saved Favorites + Custom Named Places */}
        {(homeFav || workFav) && (
          <div className="flex items-center gap-1.5">
            {homeFav && (
              <button
                type="button"
                onClick={() =>
                  onStartRoute({
                    id: homeFav.id,
                    name: homeFav.name,
                    subtitle: t.home,
                    lat: homeFav.lat,
                    lng: homeFav.lng,
                  })
                }
                className={`flex-1 min-w-0 h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${subtleBtnCls}`}
              >
                <Home className="w-3.5 h-3.5 text-[#3E6AE1] shrink-0" />
                <span className="truncate">{t.home}</span>
              </button>
            )}
            {workFav && (
              <button
                type="button"
                onClick={() =>
                  onStartRoute({
                    id: workFav.id,
                    name: workFav.name,
                    subtitle: t.work,
                    lat: workFav.lat,
                    lng: workFav.lng,
                  })
                }
                className={`flex-1 min-w-0 h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${subtleBtnCls}`}
              >
                <Briefcase className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">{t.work}</span>
              </button>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-semibold ${mutedCls}`}>
              {t.savedPlaces} ({customFavs.length})
            </span>
            <button
              type="button"
              onClick={() =>
                openSaveDraft(
                  {
                    id: `here-${Date.now()}`,
                    name: lang === 'th' ? 'จุดปัจจุบัน' : 'Current Location',
                    subtitle: `${currentPos.lat.toFixed(5)}, ${currentPos.lng.toFixed(5)}`,
                    lat: currentPos.lat,
                    lng: currentPos.lng,
                  },
                  ''
                )
              }
              className="text-[11px] font-semibold text-[#3E6AE1] hover:underline flex items-center gap-1 shrink-0"
            >
              <BookmarkPlus className="w-3 h-3" />
              <span>{t.saveCurrentPlace}</span>
            </button>
          </div>

          {customFavs.map((fav) =>
            renamingFav?.id === fav.id ? (
              <form
                key={fav.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  const nextName = renamingFav.name.trim();
                  if (nextName) {
                    onRenameFavorite(fav.id, nextName);
                  }
                  setRenamingFav(null);
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="text"
                  autoFocus
                  maxLength={40}
                  value={renamingFav.name}
                  onChange={(e) =>
                    setRenamingFav((r) => (r ? { ...r, name: e.target.value } : null))
                  }
                  className={`flex-1 min-w-0 h-8 px-2 rounded-lg text-base sm:text-xs outline-none border ${
                    isDark
                      ? 'bg-black/40 border-white/15 text-white'
                      : 'bg-white border-black/15 text-[#171A20]'
                  }`}
                />
                <button
                  type="submit"
                  aria-label={t.saveBtn}
                  className="h-8 w-8 rounded-lg bg-[#3E6AE1] text-white flex items-center justify-center shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRenamingFav(null)}
                  aria-label={t.cancelBtn}
                  className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${subtleBtnCls}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <div
                key={fav.id}
                className={`flex items-center gap-1 rounded-xl px-2 py-1.5 transition ${subtleBtnCls}`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onStartRoute({
                      id: fav.id,
                      name: fav.name,
                      subtitle: fav.address ?? '',
                      lat: fav.lat,
                      lng: fav.lng,
                    })
                  }
                  className="flex-1 min-w-0 flex items-center gap-2 text-left"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#3E6AE1] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">{fav.name}</div>
                    {fav.address && (
                      <div className={`text-[10px] truncate ${mutedCls}`}>{fav.address}</div>
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSavingPlaceDraft(null);
                    setRenamingFav({ id: fav.id, name: fav.name });
                  }}
                  title={t.savePlace}
                  aria-label={`Rename ${fav.name}`}
                  className={`p-1 rounded-lg ${mutedCls} hover:text-[#3E6AE1] shrink-0`}
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveFavorite(fav.id)}
                  aria-label={`Delete ${fav.name}`}
                  className={`p-1 rounded-lg ${mutedCls} hover:text-red-500 shrink-0`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )
          )}
        </div>
      </div>

      {/* 4. Bottom Parking Bar */}
      <div className={`p-3 border-t shrink-0 flex items-center gap-1.5 ${dividerCls}`}>
        <button
          type="button"
          onClick={onSaveParking}
          className={`flex-1 min-w-0 h-9 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${subtleBtnCls}`}
        >
          <ParkingCircle className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="truncate">{t.saveParking}</span>
        </button>
        {parkingSpot && (
          <>
            <button
              type="button"
              onClick={() =>
                onStartRoute({
                  id: 'parking-spot',
                  name: lang === 'th' ? 'จุดจอดรถที่บันทึกไว้' : 'Saved Parking Spot',
                  subtitle: new Date(parkingSpot.savedAt).toLocaleTimeString(),
                  lat: parkingSpot.lat,
                  lng: parkingSpot.lng,
                })
              }
              title={t.goToParking}
              aria-label={t.goToParking}
              className="h-9 px-3 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <Car className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClearParking}
              aria-label="Clear saved parking spot"
              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${subtleBtnCls}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
