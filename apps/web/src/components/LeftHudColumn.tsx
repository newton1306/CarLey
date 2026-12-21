import { useState } from 'react';
import {
  Car,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Fuel,
  Heart,
  Home,
  Briefcase,
  Hospital,
  MapPin,
  Mic,
  Navigation,
  ParkingCircle,
  RotateCcw,
  Search,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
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
} from '../services/navigation';
import type { PoiCategory, PoiResult } from '../services/poi';
import type { ParkingSpot, SavedPlace } from '../services/storage';
import type { LatLng } from '@car-dash/shared';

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
  followCar: boolean;
  onRecenter: () => void;
  route: ActiveRoute | null;
  remainingMeters: number;
  remainingSeconds: number;
  onStartRoute: (dest: PlaceSuggestion) => void;
  onCancelRoute: () => void;
  pois: PoiResult[];
  activePoiCategory: PoiCategory | null;
  onSearchPoi: (cat: PoiCategory) => void;
  onClearPois: () => void;
  favorites: SavedPlace[];
  onSaveFavorite: (place: PlaceSuggestion, kind: 'home' | 'work') => void;
  parkingSpot: ParkingSpot | null;
  onSaveParking: () => void;
  onClearParking: () => void;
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
  followCar,
  onRecenter,
  route,
  remainingMeters,
  remainingSeconds,
  onStartRoute,
  onCancelRoute,
  pois,
  activePoiCategory,
  onSearchPoi,
  onClearPois,
  favorites,
  onSaveFavorite,
  parkingSpot,
  onSaveParking,
  onClearParking,
}: LeftHudColumnProps) {
  const t = TRANSLATIONS[lang];
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [listening, setListening] = useState(false);

  const glassCls = isDark
    ? 'bg-slate-950/75 text-white border-white/15'
    : 'bg-white/82 text-slate-900 border-slate-900/12';
  const subCardCls = isDark ? 'bg-white/8 hover:bg-white/12' : 'bg-slate-900/6 hover:bg-slate-900/10';

  const isOverspeed = speedKmh > speedLimitKmh && speedLimitKmh > 0;
  const elapsedSec = Math.max(0, Math.floor((Date.now() - trip.startedAt) / 1000));
  const mins = Math.floor(elapsedSec / 60);
  const hrs = Math.floor(mins / 60);
  const tripTimeStr = `${String(hrs).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

  const handleSearch = async (text = query) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const list = await searchPlaces(trimmed, currentPos);
      setResults(list);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleVoiceSearch = () => {
    const SR =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SR) return;
    try {
      const recog = new SR();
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

  if (!open) {
    return (
      <div className="pointer-events-auto fixed left-3 top-20 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={onToggleOpen}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border backdrop-blur-xl shadow-xl font-bold text-sm transition active:scale-95 ${glassCls}`}
        >
          <ChevronRight className="w-4 h-4 text-sky-400" />
          <span>{t.showNav}</span>
        </button>
        {/* Compact Mini Speed Pill when collapsed */}
        <div
          className={`px-4 py-2 rounded-2xl border backdrop-blur-xl shadow-xl text-center ${
            isOverspeed ? 'bg-rose-600/85 border-rose-300 text-white animate-pulse' : glassCls
          }`}
        >
          <div className="text-3xl font-black tabular-nums leading-none">{Math.round(speedKmh)}</div>
          <div className="text-[10px] opacity-75 font-bold">km/h</div>
        </div>
      </div>
    );
  }

  return (
    <aside className="pointer-events-none fixed left-3 top-18 bottom-3 z-20 w-[305px] max-w-[33vw] flex flex-col justify-between gap-2.5">
      {/* Top Left Card: Search, POIs, Favorites & Route Actions */}
      <div
        className={`pointer-events-auto flex flex-col gap-2.5 p-3 rounded-3xl border backdrop-blur-xl shadow-2xl max-h-[55vh] overflow-y-auto hud-scroll ${glassCls}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-sky-400">
            <Navigation className="w-3.5 h-3.5" />
            <span>{lang === 'th' ? 'ระบบนำทาง & สถานที่' : 'Navigation & Places'}</span>
          </div>
          <div className="flex items-center gap-1">
            {!followCar && (
              <button
                type="button"
                onClick={onRecenter}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500 text-white text-[11px] font-bold shadow"
              >
                <Crosshair className="w-3 h-3" />
                <span>{t.recenter}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleOpen}
              title={t.hideCard}
              className={`p-1.5 rounded-xl transition ${subCardCls}`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSearch();
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className={`w-full pl-9 pr-8 py-2.5 rounded-xl text-xs font-semibold outline-none border ${
                isDark
                  ? 'bg-slate-900/80 border-white/15 text-white placeholder:text-slate-400 focus:border-sky-400'
                  : 'bg-white border-slate-900/15 text-slate-900 placeholder:text-slate-400 focus:border-sky-500'
              }`}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleVoiceSearch}
            title="Voice Search"
            className={`p-2.5 rounded-xl border transition active:scale-95 ${
              listening
                ? 'bg-rose-500 text-white border-rose-300 animate-pulse'
                : `${subCardCls} border-transparent`
            }`}
          >
            <Mic className="w-4 h-4" />
          </button>
        </form>

        {/* Search Results Dropdown */}
        {searching && <div className="text-xs opacity-70 px-1">{t.searching}</div>}
        {results.length > 0 && (
          <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto hud-scroll">
            {results.map((r) => (
              <div
                key={r.id}
                className={`flex items-center justify-between gap-2 p-2 rounded-xl transition ${subCardCls}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onStartRoute(r);
                    setResults([]);
                  }}
                  className="text-left flex-1 min-w-0"
                >
                  <div className="text-xs font-bold truncate">{r.name}</div>
                  {r.subtitle && <div className="text-[10px] opacity-65 truncate">{r.subtitle}</div>}
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSaveFavorite(r, 'home')}
                    title={t.setHome}
                    className="p-1.5 rounded-lg hover:bg-sky-500/20 text-sky-400"
                  >
                    <Home className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveFavorite(r, 'work')}
                    title={t.setWork}
                    className="p-1.5 rounded-lg hover:bg-amber-500/20 text-amber-400"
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
                className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl text-[10px] font-bold transition active:scale-95 ${
                  active
                    ? 'bg-emerald-500 text-white shadow'
                    : subCardCls
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{label}</span>
              </button>
            );
          })}
        </div>

        {/* Nearby POI List */}
        {pois.length > 0 && (
          <div className="flex flex-col gap-1 max-h-32 overflow-y-auto hud-scroll">
            {pois.slice(0, 5).map((p) => (
              <button
                key={p.id}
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
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left transition ${subCardCls}`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-xs font-semibold truncate">{p.name}</span>
                </div>
                <span className="text-[11px] font-bold text-emerald-400 shrink-0 ml-2">
                  {formatDistance(p.distanceMeters, lang)}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Saved Favorites Row */}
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
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-bold transition ${subCardCls}`}
              >
                <Home className="w-3.5 h-3.5 text-sky-400" />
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
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-bold transition ${subCardCls}`}
              >
                <Briefcase className="w-3.5 h-3.5 text-amber-400" />
                <span className="truncate">{t.work}</span>
              </button>
            )}
          </div>
        )}

        {/* Active Route Control + External Map Fallback */}
        {route && (
          <div className="pt-2 border-t border-white/10 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <div className="min-w-0">
                <div className="font-extrabold truncate">{route.destination.name}</div>
                <div className="text-[11px] opacity-75">
                  {formatDistance(remainingMeters, lang)} · {formatDuration(remainingSeconds, lang)}
                </div>
              </div>
              <button
                type="button"
                onClick={onCancelRoute}
                className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 font-bold text-xs shrink-0"
              >
                {t.cancelNav}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <a
                href={getGoogleMapsUrl(route.destination)}
                target="_blank"
                rel="noreferrer"
                className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-[11px] font-bold transition ${subCardCls}`}
              >
                <ExternalLink className="w-3 h-3" />
                <span>{t.openGoogleMaps}</span>
              </a>
              <a
                href={getAppleMapsUrl(route.destination)}
                target="_blank"
                rel="noreferrer"
                className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-[11px] font-bold transition ${subCardCls}`}
              >
                <ExternalLink className="w-3 h-3" />
                <span>{t.openAppleMaps}</span>
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Left Card: Speedometer, Trip Computer & Parking Saver */}
      <div
        className={`pointer-events-auto flex flex-col gap-2.5 p-3.5 rounded-3xl border backdrop-blur-xl shadow-2xl transition-colors ${
          isOverspeed
            ? 'bg-rose-950/85 border-rose-400 text-white shadow-rose-500/30'
            : glassCls
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-5xl font-black tabular-nums tracking-tight leading-none">
                {Math.round(speedKmh)}
              </span>
              <span className="text-xs font-bold opacity-70">km/h</span>
            </div>
            {isOverspeed && (
              <div className="text-[11px] font-extrabold text-rose-300 animate-pulse mt-0.5">
                {t.overspeedWarning}
              </div>
            )}
          </div>

          {/* Speed Limit Adjuster */}
          <div className="flex flex-col items-end gap-1">
            <span className="text-[10px] font-bold opacity-70">{t.speedLimit}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onChangeSpeedLimit(Math.max(30, speedLimitKmh - 10))}
                className={`w-7 h-7 rounded-lg font-bold text-sm ${subCardCls}`}
              >
                -
              </button>
              <span className="w-9 h-9 rounded-full border-2 border-rose-500 bg-white text-slate-900 font-black text-xs flex items-center justify-center">
                {speedLimitKmh}
              </span>
              <button
                type="button"
                onClick={() => onChangeSpeedLimit(Math.min(180, speedLimitKmh + 10))}
                className={`w-7 h-7 rounded-lg font-bold text-sm ${subCardCls}`}
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Trip Stats */}
        <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/10 text-center">
          <div>
            <div className="text-[10px] opacity-65 font-semibold">{t.tripDistance}</div>
            <div className="text-xs font-extrabold tabular-nums">
              {(trip.distanceMeters / 1000).toFixed(1)} km
            </div>
          </div>
          <div>
            <div className="text-[10px] opacity-65 font-semibold">{t.tripTime}</div>
            <div className="text-xs font-extrabold tabular-nums">{tripTimeStr}</div>
          </div>
          <div className="flex items-center justify-center gap-1">
            <div>
              <div className="text-[10px] opacity-65 font-semibold">{t.tripMax}</div>
              <div className="text-xs font-extrabold tabular-nums">
                {Math.round(trip.maxSpeedKmh)}
              </div>
            </div>
            <button
              type="button"
              onClick={onResetTrip}
              title={t.resetTrip}
              className={`p-1 rounded-lg ${subCardCls}`}
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Parking Saver */}
        <div className="flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={onSaveParking}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/30 text-amber-300 text-xs font-bold transition active:scale-95"
          >
            <ParkingCircle className="w-4 h-4" />
            <span>{t.saveParking}</span>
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
                className="p-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 border border-sky-400/30"
              >
                <Car className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClearParking}
                title="Clear Parking"
                className={`p-2 rounded-xl ${subCardCls}`}
              >
                <Heart className="w-4 h-4 hidden" />
                <X className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
