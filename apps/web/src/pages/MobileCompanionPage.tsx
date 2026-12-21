import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Compass,
  ExternalLink,
  ListMusic,
  Monitor,
  Moon,
  Navigation,
  Pause,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  Smartphone,
  Sun,
  ThumbsUp,
  Users,
} from 'lucide-react';
import {
  computeBearing,
  haversineDistanceMeters,
  type GpsPayload,
  type HubSnapshot,
} from '@car-dash/shared';
import { formatDistance, formatDuration, searchPlaces, type PlaceSuggestion } from '../services/navigation';
import { PhonePeerClient } from '../services/peerSync';
import {
  detectDefaultDeviceName,
  getOrCreateClientId,
  loadMobileGpsSharing,
  saveDeviceName,
  saveDeviceRolePref,
  saveMobileGpsSharing,
  savePairedRoom,
  type ThemeMode,
} from '../services/storage';
import { wakeLockController } from '../services/wakeLock';
import { fetchWeather, type WeatherInfo } from '../services/weather';
import { searchYouTubeTracks, type YouTubeTrackCandidate } from '../services/youtube';

type MobileTab = 'music' | 'nav' | 'devices';

const SNAPSHOT_CACHE_KEY = 'cardash_mobile_snapshot_v1';
const TAB_CACHE_KEY = 'cardash_mobile_tab_v1';
const MOBILE_THEME_KEY = 'cardash_mobile_theme_v1';

export function MobileCompanionPage({
  roomId,
  onSwitchToIpad,
}: {
  roomId: string;
  onSwitchToIpad?: () => void;
}) {
  const deviceId = useMemo(() => getOrCreateClientId(), []);
  const [deviceName, setDeviceName] = useState(() => detectDefaultDeviceName());
  const [gpsSharing, setGpsSharing] = useState(() => loadMobileGpsSharing());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const v = localStorage.getItem(MOBILE_THEME_KEY);
      return v === 'day' || v === 'night' ? v : 'auto';
    } catch {
      return 'auto';
    }
  });

  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'kicked'>('connecting');
  const [snapshot, setSnapshot] = useState<HubSnapshot | null>(() => {
    try {
      const raw = localStorage.getItem(SNAPSHOT_CACHE_KEY);
      return raw ? (JSON.parse(raw) as HubSnapshot) : null;
    } catch {
      return null;
    }
  });
  const [activeTab, setActiveTab] = useState<MobileTab>(() => {
    try {
      const raw = localStorage.getItem(TAB_CACHE_KEY);
      return raw === 'nav' || raw === 'devices' ? raw : 'music';
    } catch {
      return 'music';
    }
  });

  // Track visualViewport height so iOS keyboard smoothly shrinks scroll area without hiding top header
  const [viewportHeight, setViewportHeight] = useState<number | null>(() =>
    typeof window !== 'undefined' && window.visualViewport ? window.visualViewport.height : null
  );
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const [localGps, setLocalGps] = useState<GpsPayload | null>(null);
  const [localWeather, setLocalWeather] = useState<WeatherInfo | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const prevPosRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);

  // Music search
  const [songQuery, setSongQuery] = useState('');
  const [songSearching, setSongSearching] = useState(false);
  const [songResults, setSongResults] = useState<YouTubeTrackCandidate[]>([]);
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());

  // Nav search
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeSearching, setPlaceSearching] = useState(false);
  const [placeResults, setPlaceResults] = useState<PlaceSuggestion[]>([]);
  const [sentNavId, setSentNavId] = useState<string | null>(null);

  const clientRef = useRef<PhonePeerClient | null>(null);
  const identityRef = useRef({ deviceName, gpsSharing });
  identityRef.current = { deviceName, gpsSharing };

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const baselineHeight = Math.max(window.innerHeight, vv.height);
    const syncViewport = () => {
      setViewportHeight(vv.height);
      setKeyboardOpen(baselineHeight - vv.height > 140);
      // Prevent iOS Safari from shifting the outer document upward when focusing an input
      if (window.scrollY !== 0 || vv.offsetTop !== 0) {
        window.scrollTo(0, 0);
      }
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  const handleInputFocus = (el: HTMLElement) => {
    window.setTimeout(() => {
      window.scrollTo(0, 0);
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 180);
  };

  useEffect(() => {
    saveDeviceRolePref('mobile');
    savePairedRoom(roomId);
  }, [roomId]);

  useEffect(() => {
    saveDeviceName(deviceName);
  }, [deviceName]);

  useEffect(() => {
    saveMobileGpsSharing(gpsSharing);
  }, [gpsSharing]);

  useEffect(() => {
    try {
      localStorage.setItem(MOBILE_THEME_KEY, themeMode);
    } catch {
      // Ignore
    }
  }, [themeMode]);

  useEffect(() => {
    try {
      localStorage.setItem(TAB_CACHE_KEY, activeTab);
    } catch {
      // Ignore
    }
  }, [activeTab]);

  useEffect(() => {
    const lat = localGps?.lat ?? 13.7563;
    const lng = localGps?.lng ?? 100.5018;
    let cancelled = false;
    void fetchWeather(lat, lng)
      .then((w) => {
        if (!cancelled) setLocalWeather(w);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [Math.round((localGps?.lat ?? 13.75) * 10), Math.round((localGps?.lng ?? 100.5) * 10)]);

  const isDark = useMemo(() => {
    if (themeMode === 'night') return true;
    if (themeMode === 'day') return false;
    if (typeof snapshot?.isDark === 'boolean') return snapshot.isDark;
    if (localWeather) return !localWeather.isDay;
    const hr = new Date().getHours();
    return hr < 6 || hr >= 18;
  }, [themeMode, snapshot?.isDark, localWeather]);

  useEffect(() => {
    const bg = isDark ? '#111317' : '#F4F5F7';
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
  }, [isDark]);

  useEffect(() => {
    const client = new PhonePeerClient(
      roomId,
      deviceId,
      () => identityRef.current,
      {
        onStatus: (s) => setConnStatus(s),
        onSnapshot: (snap) => {
          setSnapshot(snap);
          try {
            localStorage.setItem(SNAPSHOT_CACHE_KEY, JSON.stringify(snap));
          } catch {
            // Ignore
          }
        },
      }
    );
    clientRef.current = client;
    client.connect();
    return () => {
      client.destroy();
      clientRef.current = null;
    };
  }, [roomId, deviceId]);

  useEffect(() => {
    clientRef.current?.send({
      type: 'phone:gps_toggle',
      deviceId,
      gpsSharing,
    });

    if (!gpsSharing) {
      void wakeLockController.disable();
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsError('Browser does not support Geolocation');
      return;
    }

    void wakeLockController.enable();
    setGpsError(null);

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = pos.timestamp || Date.now();
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;

        let speedKmh =
          typeof pos.coords.speed === 'number' && pos.coords.speed >= 0
            ? pos.coords.speed * 3.6
            : null;
        let heading =
          typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
            ? pos.coords.heading
            : null;

        const prev = prevPosRef.current;
        if (prev && now > prev.ts) {
          const dist = haversineDistanceMeters(prev, { lat, lng });
          const dtSec = (now - prev.ts) / 1000;
          if (speedKmh === null && dtSec > 0.3 && dist < 500) {
            speedKmh = (dist / dtSec) * 3.6;
          }
          if (heading === null && speedKmh !== null && speedKmh >= 5 && dist >= 6) {
            heading = computeBearing(prev, { lat, lng });
          }
        }
        prevPosRef.current = { lat, lng, ts: now };

        const payload: GpsPayload = {
          lat,
          lng,
          speedKmh: speedKmh ?? 0,
          heading,
          accuracy: pos.coords.accuracy,
          altitude: pos.coords.altitude,
          timestamp: now,
        };
        setLocalGps(payload);
        clientRef.current?.send({ type: 'phone:gps', deviceId, payload });
      },
      (err) => setGpsError(err.message),
      { enableHighAccuracy: true, maximumAge: 500, timeout: 8000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [gpsSharing, deviceId]);

  const handleSongSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = songQuery.trim();
    if (!q) return;
    setSongSearching(true);
    try {
      const list = await searchYouTubeTracks(q, snapshot?.ytApiKey);
      setSongResults(list);
    } catch {
      setSongResults([]);
    } finally {
      setSongSearching(false);
    }
  };

  const handlePlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = placeQuery.trim();
    if (!q) return;
    setPlaceSearching(true);
    try {
      const near = localGps ? { lat: localGps.lat, lng: localGps.lng } : undefined;
      const list = await searchPlaces(q, near);
      setPlaceResults(list);
    } catch {
      setPlaceResults([]);
    } finally {
      setPlaceSearching(false);
    }
  };

  const isMyGpsActiveOnHub = snapshot?.activeGpsDeviceId === deviceId;

  const pageBg = isDark ? 'bg-[#111317] text-[#F4F5F7]' : 'bg-[#F4F5F7] text-[#171A20]';
  const headerBg = isDark
    ? 'bg-[#111317]/95 border-white/[0.08]'
    : 'bg-[#F4F5F7]/95 border-black/[0.08]';
  const cardCls = isDark
    ? 'bg-[#181B21] border-white/[0.08]'
    : 'bg-white border-black/[0.08] shadow-xs';
  const dividerCls = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const mutedCls = isDark ? 'text-[#8E939E]' : 'text-[#5C5E62]';
  const inputCls = isDark
    ? 'bg-black/30 border-white/10 text-white placeholder:text-[#8E939E]'
    : 'bg-[#F4F5F7] border-black/10 text-[#171A20] placeholder:text-[#5C5E62]';
  const subtleBtnCls = isDark
    ? 'bg-white/[0.07] hover:bg-white/[0.12]'
    : 'bg-black/[0.05] hover:bg-black/[0.09]';
  const activeTabCls = isDark ? 'bg-[#2A2D35] text-white shadow-xs' : 'bg-[#F4F5F7] text-[#171A20] shadow-xs';

  return (
    <div
      style={{ height: viewportHeight ? `${viewportHeight}px` : '100dvh' }}
      className={`w-full max-w-lg mx-auto flex flex-col overflow-hidden transition-colors ${pageBg}`}
    >
      {/* Safe-Area Pinned Top Header (never buried under notch or pushed offscreen by keyboard) */}
      <header
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        className={`shrink-0 px-4 pb-3 border-b backdrop-blur-xl flex items-center justify-between gap-2 z-20 ${headerBg}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#3E6AE1]/15 text-[#3E6AE1] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">CarDash Mobile</div>
            <div className={`text-[11px] font-mono ${mutedCls}`}>ROOM: {roomId}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setThemeMode((m) => (m === 'auto' ? 'day' : m === 'day' ? 'night' : 'auto'))
            }
            className={`h-7 px-2 rounded-lg text-[11px] font-semibold flex items-center gap-1 ${subtleBtnCls}`}
            title="Theme (Auto / Day / Night)"
          >
            {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>{themeMode === 'auto' ? 'Auto' : themeMode === 'day' ? 'Day' : 'Night'}</span>
          </button>

          {onSwitchToIpad && (
            <button
              type="button"
              onClick={onSwitchToIpad}
              title="Switch to iPad Mode"
              className={`h-7 w-7 rounded-lg flex items-center justify-center ${subtleBtnCls} ${mutedCls}`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          )}

          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 shrink-0 ${
              connStatus === 'connected'
                ? 'bg-emerald-500/15 text-emerald-500'
                : connStatus === 'kicked'
                ? 'bg-red-500/15 text-red-500'
                : 'bg-amber-500/15 text-amber-500'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                connStatus === 'connected'
                  ? 'bg-emerald-500'
                  : connStatus === 'kicked'
                  ? 'bg-red-500'
                  : 'bg-amber-500'
              }`}
            />
            <span>
              {connStatus === 'connected'
                ? 'Connected'
                : connStatus === 'kicked'
                ? 'Disconnected'
                : 'Connecting...'}
            </span>
          </span>
        </div>
      </header>

      {/* Scrollable Body Area (shrinks smoothly when keyboard opens) */}
      <div
        ref={scrollAreaRef}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 flex flex-col gap-3"
      >
        {/* Device Name + Live Hub Telemetry (compact telemetry when keyboard open) */}
        <section className={`rounded-2xl border p-3.5 flex flex-col gap-3 shrink-0 ${cardCls}`}>
          <div className="flex items-center gap-2">
            <span className={`text-xs shrink-0 ${mutedCls}`}>ชื่อเครื่อง:</span>
            <input
              type="text"
              value={deviceName}
              maxLength={24}
              onFocus={(e) => handleInputFocus(e.currentTarget)}
              onChange={(e) => setDeviceName(e.target.value)}
              onBlur={() =>
                clientRef.current?.send({
                  type: 'phone:rename',
                  deviceId,
                  deviceName: deviceName.trim() || 'Mobile Device',
                })
              }
              className={`flex-1 min-w-0 border rounded-lg px-2.5 py-1.5 text-base font-semibold outline-none focus:border-[#3E6AE1] ${inputCls}`}
            />
          </div>

          {!keyboardOpen && (
            <div className={`grid grid-cols-3 gap-2 pt-2.5 border-t text-center ${dividerCls}`}>
              <div>
                <div className={`text-[10px] ${mutedCls}`}>ความเร็วรถ</div>
                <div className="text-lg font-semibold tabular-nums">
                  {Math.round(snapshot?.speedKmh ?? 0)}{' '}
                  <span className={`text-[10px] ${mutedCls}`}>km/h</span>
                </div>
              </div>
              <div>
                <div className={`text-[10px] ${mutedCls}`}>ปลายทาง</div>
                <div className="text-xs font-semibold truncate mt-1">
                  {snapshot?.destinationName || '—'}
                </div>
              </div>
              <div>
                <div className={`text-[10px] ${mutedCls}`}>ถึงใน</div>
                <div className="text-xs font-semibold tabular-nums mt-1">
                  {snapshot?.destinationName
                    ? `${formatDistance(snapshot.remainingMeters, 'th')} · ${formatDuration(snapshot.remainingSeconds, 'th')}`
                    : '—'}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* GPS Sharing Switch (hidden while typing to maximize search/results room) */}
        {!keyboardOpen && (
          <section className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 shrink-0 ${cardCls}`}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Compass className={`w-4 h-4 ${gpsSharing ? 'text-emerald-500' : mutedCls}`} />
                <span className="text-xs font-bold">ส่ง GPS จากเครื่องนี้ไปที่ iPad</span>
                {isMyGpsActiveOnHub && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-500 font-semibold">
                    Active
                  </span>
                )}
              </div>
              <div className={`text-[11px] mt-0.5 ${mutedCls}`}>
                {gpsError
                  ? gpsError
                  : gpsSharing && localGps
                  ? `${Math.round(localGps.speedKmh ?? 0)} km/h · ±${Math.round(localGps.accuracy)} m`
                  : gpsSharing
                  ? 'กำลังจับสัญญาณ GPS มือถือ...'
                  : 'ปิดการส่ง GPS (ใช้ควบคุมเพลง/นำทางอย่างเดียว)'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setGpsSharing((v) => !v)}
              className={`h-9 px-3.5 rounded-xl text-xs font-semibold shrink-0 transition ${
                gpsSharing ? 'bg-emerald-600 text-white' : subtleBtnCls
              }`}
            >
              {gpsSharing ? 'ON' : 'OFF'}
            </button>
          </section>
        )}

        {/* Unified Segmented Navigation Tabs */}
        <div className={`grid grid-cols-3 p-1 rounded-xl border shrink-0 ${cardCls}`}>
          <button
            type="button"
            onClick={() => setActiveTab('music')}
            className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
              activeTab === 'music' ? activeTabCls : mutedCls
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>เพลง</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('nav')}
            className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
              activeTab === 'nav' ? activeTabCls : mutedCls
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>นำทาง</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('devices')}
            className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
              activeTab === 'devices' ? activeTabCls : mutedCls
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>เครื่อง ({snapshot?.devices.length ?? 0})</span>
          </button>
        </div>

        {/* Tab 1: Collaborative YouTube Music */}
        {activeTab === 'music' && (
          <div className="flex flex-col gap-3">
            <form onSubmit={handleSongSearch} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
                <input
                  type="text"
                  value={songQuery}
                  onFocus={(e) => handleInputFocus(e.currentTarget)}
                  onChange={(e) => setSongQuery(e.target.value)}
                  placeholder="วางลิงก์ YouTube Music หรือค้นหา..."
                  className={`w-full h-11 pl-9 pr-3 rounded-xl border text-base font-medium outline-none focus:border-[#3E6AE1] ${inputCls}`}
                />
              </div>
              <button
                type="submit"
                disabled={songSearching}
                className="h-11 px-4 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold shrink-0 disabled:opacity-50"
              >
                {songSearching ? '...' : 'เพิ่ม/ค้นหา'}
              </button>
            </form>

            <a
              href="https://music.youtube.com"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-[#3E6AE1] flex items-center gap-1 self-end"
            >
              <ExternalLink className="w-3 h-3" />
              <span>เปิด YouTube Music เพื่อคัดลอกลิงก์เพลง</span>
            </a>

            {songResults.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {songResults.map((item) => {
                  const added = addedIds.has(item.videoId);
                  return (
                    <div
                      key={item.videoId}
                      className={`flex items-center gap-2.5 p-2 rounded-xl border ${cardCls}`}
                    >
                      <img
                        src={item.thumbnail}
                        alt=""
                        className="w-12 h-8 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{item.title}</div>
                        <div className={`text-[10px] truncate ${mutedCls}`}>{item.artist}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          clientRef.current?.send({
                            type: 'music:add',
                            track: {
                              videoId: item.videoId,
                              title: item.title,
                              artist: item.artist,
                              thumbnail: item.thumbnail,
                              durationSec: item.durationSec,
                              addedBy: deviceName.trim() || 'Phone',
                            },
                            deviceName,
                          });
                          setAddedIds((s) => new Set(s).add(item.videoId));
                        }}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold shrink-0 flex items-center gap-1 ${
                          added ? 'bg-emerald-600/20 text-emerald-500' : 'bg-[#3E6AE1] text-white'
                        }`}
                      >
                        {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className={`rounded-2xl border p-3.5 flex flex-col gap-2.5 ${cardCls}`}>
              <div className="flex items-center gap-3">
                {snapshot?.playback.currentTrack ? (
                  <img
                    src={snapshot.playback.currentTrack.thumbnail}
                    alt=""
                    className="w-14 h-10 rounded-lg object-cover shrink-0"
                  />
                ) : (
                  <div className={`w-14 h-10 rounded-lg flex items-center justify-center shrink-0 ${subtleBtnCls}`}>
                    <ListMusic className={`w-4 h-4 ${mutedCls}`} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">
                    {snapshot?.playback.currentTrack?.title ?? 'ยังไม่มีเพลงที่เล่นอยู่'}
                  </div>
                  <div className={`text-[11px] truncate ${mutedCls}`}>
                    {snapshot?.playback.currentTrack
                      ? `${snapshot.playback.currentTrack.artist} · ${snapshot.playback.currentTrack.addedBy}`
                      : 'วางลิงก์ YouTube Music ด้านบนเพื่อเปิด'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    clientRef.current?.send({ type: 'music:control', action: 'prev', deviceName })
                  }
                  className={`h-9 rounded-xl flex items-center justify-center ${subtleBtnCls}`}
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    clientRef.current?.send({
                      type: 'music:control',
                      action: snapshot?.playback.isPlaying ? 'pause' : 'play',
                      deviceName,
                    })
                  }
                  className="h-9 rounded-xl bg-[#3E6AE1] text-white flex items-center justify-center"
                >
                  {snapshot?.playback.isPlaying ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    clientRef.current?.send({ type: 'music:control', action: 'next', deviceName })
                  }
                  className={`h-9 rounded-xl flex items-center justify-center ${subtleBtnCls}`}
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className={`text-[11px] font-semibold ${mutedCls}`}>
                คิวถัดไป ({snapshot?.queue.length ?? 0})
              </div>
              {(snapshot?.queue ?? []).map((track) => {
                const voted = track.votedBy.includes(deviceId);
                return (
                  <div
                    key={track.id}
                    className={`flex items-center gap-2.5 p-2 rounded-xl border ${cardCls}`}
                  >
                    <img
                      src={track.thumbnail}
                      alt=""
                      className="w-12 h-8 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{track.title}</div>
                      <div className={`text-[10px] truncate ${mutedCls}`}>{track.addedBy}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        clientRef.current?.send({
                          type: 'music:vote',
                          trackId: track.id,
                          clientId: deviceId,
                        })
                      }
                      className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0 ${
                        voted ? 'bg-[#3E6AE1] text-white' : subtleBtnCls
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" />
                      <span>{track.votes}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 2: Remote Destination Search -> Push to iPad */}
        {activeTab === 'nav' && (
          <div className="flex flex-col gap-3">
            <form onSubmit={handlePlaceSearch} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
                <input
                  type="text"
                  value={placeQuery}
                  onFocus={(e) => handleInputFocus(e.currentTarget)}
                  onChange={(e) => setPlaceQuery(e.target.value)}
                  placeholder="ค้นหาจุดหมายเพื่อส่งไปหน้าจอ iPad..."
                  className={`w-full h-11 pl-9 pr-3 rounded-xl border text-base font-medium outline-none focus:border-[#3E6AE1] ${inputCls}`}
                />
              </div>
              <button
                type="submit"
                disabled={placeSearching}
                className="h-11 px-4 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold shrink-0"
              >
                {placeSearching ? '...' : 'ค้นหา'}
              </button>
            </form>

            {snapshot?.destinationName && (
              <div className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${cardCls}`}>
                <div className="min-w-0">
                  <div className={`text-[10px] ${mutedCls}`}>กำลังนำทางบน iPad</div>
                  <div className="text-xs font-bold truncate">{snapshot.destinationName}</div>
                </div>
                <button
                  type="button"
                  onClick={() => clientRef.current?.send({ type: 'nav:cancel', deviceName })}
                  className="h-8 px-3 rounded-lg bg-red-600/15 text-red-500 text-xs font-semibold shrink-0"
                >
                  ยกเลิก
                </button>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              {placeResults.map((p) => {
                const sent = sentNavId === p.id;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${cardCls}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{p.name}</div>
                      {p.subtitle && <div className={`text-[10px] truncate ${mutedCls}`}>{p.subtitle}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        clientRef.current?.send({
                          type: 'nav:set_destination',
                          destination: {
                            name: p.name,
                            subtitle: p.subtitle,
                            lat: p.lat,
                            lng: p.lng,
                            requestedBy: deviceName,
                          },
                        });
                        setSentNavId(p.id);
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold shrink-0 flex items-center gap-1 ${
                        sent ? 'bg-emerald-600 text-white' : 'bg-[#3E6AE1] text-white'
                      }`}
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>{sent ? 'ส่งแล้ว' : 'นำทาง'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: All Connected Devices */}
        {activeTab === 'devices' && (
          <div className="flex flex-col gap-2">
            {(snapshot?.devices ?? []).map((dev) => (
              <div
                key={dev.deviceId}
                className={`p-3 rounded-xl border flex items-center justify-between ${cardCls}`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span className="text-xs font-bold">
                      {dev.deviceName} {dev.deviceId === deviceId ? '(เครื่องนี้)' : ''}
                    </span>
                  </div>
                  <div className={`text-[10px] mt-0.5 ${mutedCls}`}>
                    {dev.platform} · {dev.gpsSharing ? 'Sharing GPS' : 'Remote Control'}
                  </div>
                </div>
                {snapshot?.activeGpsDeviceId === dev.deviceId && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-500 font-semibold">
                    GPS Active
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
