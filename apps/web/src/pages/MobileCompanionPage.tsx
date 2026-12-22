import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ClipboardPaste,
  Compass,
  Download,
  ExternalLink,
  ListMusic,
  MapPin,
  Moon,
  Navigation,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  Smartphone,
  Sun,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  computeBearing,
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  haversineDistanceMeters,
  type GpsPayload,
  type HubSnapshot,
  type PhoneToHubMessage,
} from '@car-dash/shared';
import { formatDistance, formatDuration, searchPlaces, type PlaceSuggestion } from '../services/navigation';
import { PhonePeerClient } from '../services/peerSync';
import {
  detectDefaultDeviceName,
  getOrCreateClientId,
  getOrCreateTabDeviceId,
  loadFavorites,
  loadMobileGpsSharing,
  removeSavedPlace,
  saveDeviceName,
  saveFavorites,
  saveMobileGpsSharing,
  savePairedRoom,
  upsertSavedPlace,
  type SavedPlace,
  type ThemeMode,
} from '../services/storage';
import { wakeLockController } from '../services/wakeLock';
import { fetchWeather, type WeatherInfo } from '../services/weather';
import {
  resolvePlaylistTracks,
  searchYouTubeTracks,
  type YouTubeTrackCandidate,
} from '../services/youtube';

type MobileTab = 'music' | 'nav' | 'devices';
type SearchSheetKind = null | 'music' | 'nav';

const SNAPSHOT_CACHE_KEY = 'cardash_mobile_snapshot_v1';
const TAB_CACHE_KEY = 'cardash_mobile_tab_v1';
const MOBILE_THEME_KEY = 'cardash_mobile_theme_v1';

interface MobileCompanionPageProps {
  roomId: string;
  swUpdateReady?: boolean;
  onApplySwUpdate?: () => void;
}

export function MobileCompanionPage({
  roomId,
  swUpdateReady,
  onApplySwUpdate,
}: MobileCompanionPageProps) {
  const deviceId = useMemo(() => getOrCreateTabDeviceId(), []);
  const voteClientId = useMemo(() => getOrCreateClientId(), []);
  const [deviceName, setDeviceName] = useState(() => detectDefaultDeviceName());
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(deviceName);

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
      if (!raw) return null;
      const parsed = JSON.parse(raw) as HubSnapshot;
      if (parsed && typeof parsed.hubId === 'string' && Array.isArray(parsed.queue)) {
        return parsed;
      }
      return null;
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

  // Inline mobile banner for errors / feedback (works inside both main view and search sheet)
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'success' | 'info' } | null>(
    null
  );
  const noticeTimerRef = useRef<number | null>(null);
  const showNotice = useCallback(
    (text: string, tone: 'error' | 'success' | 'info' = 'info') => {
      setNotice({ text, tone });
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => {
        noticeTimerRef.current = null;
        setNotice(null);
      }, 3200);
    },
    []
  );

  // Dedicated full-screen Search Sheet so typing never gets covered by keyboard or shifts header
  const [searchSheet, setSearchSheet] = useState<SearchSheetKind>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [localGps, setLocalGps] = useState<GpsPayload | null>(null);
  const [localWeather, setLocalWeather] = useState<WeatherInfo | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const prevPosRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);

  // Music search
  const [songQuery, setSongQuery] = useState('');
  const [songSearching, setSongSearching] = useState(false);
  const [songResults, setSongResults] = useState<YouTubeTrackCandidate[]>([]);
  const [pendingPlaylist, setPendingPlaylist] = useState<{
    playlistId: string;
    startVideoId?: string;
    tracks: YouTubeTrackCandidate[];
    title?: string;
  } | null>(null);
  const [songSearchMsg, setSongSearchMsg] = useState<string | null>(null);
  const [pendingAddedIds, setPendingAddedIds] = useState<Set<string>>(() => new Set());

  // Nav search & Saved Places
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeSearching, setPlaceSearching] = useState(false);
  const [placeResults, setPlaceResults] = useState<PlaceSuggestion[]>([]);
  const [placeSearchMsg, setPlaceSearchMsg] = useState<string | null>(null);
  const [sentNavId, setSentNavId] = useState<string | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>(() => loadFavorites());
  const [savingPlaceDraft, setSavingPlaceDraft] = useState<{
    place: PlaceSuggestion;
    name: string;
  } | null>(null);
  const placeAbortRef = useRef<AbortController | null>(null);

  const clientRef = useRef<PhonePeerClient | null>(null);
  const identityRef = useRef({ deviceName, gpsSharing });
  identityRef.current = { deviceName, gpsSharing };

  useEffect(() => {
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
    return () => {
      placeAbortRef.current?.abort();
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Auto-focus input when search sheet opens
  useEffect(() => {
    if (!searchSheet) return;
    const t = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [searchSheet]);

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
          // Reconcile optimistic pending added set against live Hub queue/currentTrack
          setPendingAddedIds((prev) => {
            if (prev.size === 0) return prev;
            const liveIds = new Set<string>(snap.queue.map((t) => t.videoId));
            if (snap.playback.currentTrack) liveIds.add(snap.playback.currentTrack.videoId);
            const next = new Set<string>();
            for (const id of prev) {
              if (!liveIds.has(id)) next.add(id);
            }
            return next.size === prev.size ? prev : next;
          });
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
      prevPosRef.current = null;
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
        const prev = prevPosRef.current;

        // Filter out inaccurate jumps once we already have a lock
        if (prev && pos.coords.accuracy > 100) {
          return;
        }

        let speedKmh =
          typeof pos.coords.speed === 'number' && pos.coords.speed >= 0
            ? pos.coords.speed * 3.6
            : null;
        let heading =
          typeof pos.coords.heading === 'number' &&
          Number.isFinite(pos.coords.heading) &&
          pos.coords.heading >= 0 &&
          pos.coords.heading <= 360
            ? pos.coords.heading
            : null;

        if (prev && now > prev.ts) {
          const dist = haversineDistanceMeters(prev, { lat, lng });
          const dtSec = Math.max(0.3, (now - prev.ts) / 1000);
          const derivedKmh = (dist / dtSec) * 3.6;

          if (dist > 1500 && derivedKmh > 220) {
            return;
          }
          if (speedKmh === null && dist < 500) {
            speedKmh = dist >= 2 ? Math.min(220, derivedKmh) : 0;
          }
          if (heading === null && speedKmh !== null && speedKmh >= 5 && dist >= 6) {
            heading = computeBearing(prev, { lat, lng });
          }
        }
        prevPosRef.current = { lat, lng, ts: now };

        const payload: GpsPayload = {
          lat,
          lng,
          speedKmh: Math.min(220, speedKmh ?? 0),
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

  const sendToHub = useCallback(
    (msg: PhoneToHubMessage): boolean => {
      const ok = clientRef.current?.send(msg) ?? false;
      if (!ok) {
        showNotice('ยังไม่ได้เชื่อมต่อกับ iPad Hub — กรุณารอสักครู่หรือกดเชื่อมต่อใหม่', 'error');
      }
      return ok;
    },
    [showNotice]
  );

  const sendPlaylistToHub = (
    playlistId: string,
    tracks: YouTubeTrackCandidate[],
    startVideoId?: string
  ) => {
    const sender = deviceName.trim() || 'Phone';
    if (tracks.length > 0) {
      const ok = sendToHub({
        type: 'music:add_batch',
        tracks: tracks.map((t) => ({
          videoId: t.videoId,
          title: t.title,
          artist: t.artist,
          thumbnail: t.thumbnail,
          durationSec: t.durationSec,
          addedBy: sender,
        })),
        deviceName: sender,
      });
      if (ok) {
        showNotice(`เพิ่ม ${tracks.length} เพลงจาก Playlist ลงคิวแล้ว`, 'success');
        setPendingPlaylist(null);
        setSongResults([]);
        setSongQuery('');
        setSearchSheet(null);
      }
      return ok;
    }

    const ok = sendToHub({
      type: 'music:add_playlist',
      playlistId,
      startVideoId,
      addedBy: sender,
    });
    if (ok) {
      showNotice('ส่ง Playlist ให้ iPad โหลดคิวเพลงแล้ว', 'success');
      setPendingPlaylist(null);
      setSongResults([]);
      setSongQuery('');
      setSearchSheet(null);
    }
    return ok;
  };

  const confirmSavePlace = (e: React.FormEvent) => {
    e.preventDefault();
    if (!savingPlaceDraft) return;
    const finalName = savingPlaceDraft.name.trim() || savingPlaceDraft.place.name;
    const next = upsertSavedPlace(savedPlaces, {
      name: finalName,
      lat: savingPlaceDraft.place.lat,
      lng: savingPlaceDraft.place.lng,
      address: savingPlaceDraft.place.subtitle,
      kind: 'favorite',
    });
    setSavedPlaces(next);
    saveFavorites(next);
    setSavingPlaceDraft(null);
    showNotice(`บันทึก "${finalName}" แล้ว`, 'success');
  };

  const deleteSavedPlaceById = (id: string) => {
    const next = removeSavedPlace(savedPlaces, id);
    setSavedPlaces(next);
    saveFavorites(next);
    showNotice('ลบสถานที่ที่บันทึกไว้แล้ว', 'info');
  };

  const runSongSearch = async (queryText: string) => {
    const q = queryText.trim();
    if (!q) {
      setSongResults([]);
      setPendingPlaylist(null);
      setSongSearchMsg(null);
      return;
    }
    setSongSearching(true);
    setPendingPlaylist(null);
    setSongSearchMsg(null);
    try {
      const playlistId = extractYouTubePlaylistId(q);
      const videoId = extractYouTubeVideoId(q);

      if (playlistId) {
        const isPurePlaylist = !videoId || /\/playlist\b/i.test(q);
        const appendUniqueTracks = (extra: YouTubeTrackCandidate[]) => {
          const mergeList = (prev: YouTubeTrackCandidate[]) => {
            const seen = new Set(prev.map((t) => t.videoId));
            const additions = extra.filter((t) => !seen.has(t.videoId));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          };
          setSongResults(mergeList);
          setPendingPlaylist((p) => (p ? { ...p, tracks: mergeList(p.tracks) } : p));
        };
        const [plRes, singleRes] = await Promise.all([
          resolvePlaylistTracks(playlistId, snapshot?.ytApiKey, videoId ?? undefined, appendUniqueTracks),
          !isPurePlaylist && videoId ? searchYouTubeTracks(q, snapshot?.ytApiKey) : Promise.resolve(null),
        ]);

        if (plRes.error === 'invalid_key' || singleRes?.error === 'invalid_key') {
          setSongSearchMsg('YouTube API Key ไม่ถูกต้อง (ตรวจสอบในการตั้งค่าบน iPad)');
          return;
        }

        if (isPurePlaylist) {
          setSongResults(plRes.tracks);
          setPendingPlaylist({
            playlistId,
            startVideoId: videoId ?? undefined,
            tracks: plRes.tracks,
            title: plRes.title,
          });
          setSongSearchMsg(
            plRes.tracks.length === 0
              ? 'ยังไม่พบรายชื่อเพลงอัตโนมัติ — กดปุ่มด้านบนเพื่อส่ง Playlist ให้ iPad โหลดคิวได้เลย'
              : null
          );
          return;
        }

        const singleTracks = singleRes?.results ?? [];
        setPendingPlaylist({
          playlistId,
          startVideoId: videoId ?? undefined,
          tracks: plRes.tracks,
          title: plRes.title,
        });
        if (singleTracks.length > 0) {
          setSongResults(singleTracks);
          return;
        }
        if (plRes.tracks.length > 0) {
          setSongResults(plRes.tracks);
          return;
        }
      }

      const { results, error } = await searchYouTubeTracks(q, snapshot?.ytApiKey);
      setSongResults(results);
      if (error === 'invalid_key') {
        setSongSearchMsg('YouTube API Key ไม่ถูกต้อง (ตรวจสอบในการตั้งค่าบน iPad)');
      } else if (error === 'network' && results.length === 0) {
        setSongSearchMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ค้นหาเพลงได้ — ลองวางลิงก์ YouTube แทน');
      } else if (results.length === 0) {
        setSongSearchMsg('ไม่พบเพลงที่ค้นหา — ลองวางลิงก์ YouTube / YT Music แทน');
      }
    } catch {
      setSongResults([]);
      setSongSearchMsg('เกิดข้อผิดพลาดในการค้นหาเพลง');
    } finally {
      setSongSearching(false);
    }
  };

  const runPlaceSearch = async (queryText: string) => {
    const q = queryText.trim();
    if (!q) {
      setPlaceResults([]);
      setPlaceSearchMsg(null);
      return;
    }
    placeAbortRef.current?.abort();
    const ctrl = new AbortController();
    placeAbortRef.current = ctrl;
    setPlaceSearching(true);
    setPlaceSearchMsg(null);
    try {
      const near = localGps ? { lat: localGps.lat, lng: localGps.lng } : undefined;
      const list = await searchPlaces(q, near, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setPlaceResults(list);
      if (list.length === 0) {
        setPlaceSearchMsg('ไม่พบสถานที่ที่ค้นหา');
      }
    } catch (err) {
      if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setPlaceResults([]);
      setPlaceSearchMsg('เกิดข้อผิดพลาดในการค้นหาสถานที่');
    } finally {
      if (!ctrl.signal.aborted) {
        setPlaceSearching(false);
      }
    }
  };

  const handlePasteSongLink = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        setSearchSheet('music');
        showNotice('กดค้างแล้ววางลิงก์ในช่องค้นหาได้เลย', 'info');
        return;
      }
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setSearchSheet('music');
        showNotice('คลิปบอร์ดว่างเปล่า — คัดลอกลิงก์จาก YT Music แล้วลองใหม่', 'info');
        return;
      }
      setSongQuery(text);
      setSearchSheet('music');
      void runSongSearch(text);
    } catch {
      setSearchSheet('music');
      showNotice('เปิดช่องวางลิงก์แล้ว — กดวางในช่องค้นหาได้เลย', 'info');
    }
  };

  const isMyGpsActiveOnHub = snapshot?.activeGpsDeviceId === deviceId;

  const pageBg = isDark ? 'bg-[#111317] text-[#F4F5F7]' : 'bg-[#F4F5F7] text-[#171A20]';
  const headerBg = isDark
    ? 'bg-[#111317] border-white/[0.08]'
    : 'bg-[#F4F5F7] border-black/[0.08]';
  const cardCls = isDark
    ? 'bg-[#181B21] border-white/[0.08]'
    : 'bg-white border-black/[0.08] shadow-xs';
  const dividerCls = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const mutedCls = isDark ? 'text-[#8E939E]' : 'text-[#5C5E62]';
  const inputCls = isDark
    ? 'bg-black/35 border-white/10 text-white placeholder:text-[#8E939E]'
    : 'bg-white border-black/10 text-[#171A20] placeholder:text-[#5C5E62]';
  const subtleBtnCls = isDark
    ? 'bg-white/[0.07] hover:bg-white/[0.12]'
    : 'bg-black/[0.05] hover:bg-black/[0.09]';
  const activeTabCls = isDark ? 'bg-[#2A2D35] text-white shadow-xs' : 'bg-[#F4F5F7] text-[#171A20] shadow-xs';

  return (
    <div className={`min-h-[100dvh] w-full max-w-lg mx-auto flex flex-col ${pageBg}`}>
      {/* Safe-Area Sticky Header (always clears iPhone notch/Dynamic Island in standalone PWA) */}
      <header
        style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top, 0px) + 10px))' }}
        className={`sticky top-0 z-20 px-3.5 sm:px-4 pb-3 border-b flex items-center justify-between gap-2 ${headerBg}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#3E6AE1]/15 text-[#3E6AE1] flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] sm:text-sm font-bold whitespace-nowrap">CarDash Mobile</div>
            <div className={`text-[11px] font-mono ${mutedCls}`}>ROOM: {roomId}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              setThemeMode((m) => (m === 'auto' ? 'day' : m === 'day' ? 'night' : 'auto'))
            }
            aria-label="Toggle theme mode"
            className={`h-7 px-2 sm:px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 ${subtleBtnCls}`}
            title="Theme (Auto / Day / Night)"
          >
            {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span className="hidden min-[390px]:inline">
              {themeMode === 'auto' ? 'Auto' : themeMode === 'day' ? 'Day' : 'Night'}
            </span>
          </button>

          <span
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 shrink-0 ${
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
                ? 'Removed'
                : 'Connecting...'}
            </span>
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 28px)' }}
        className="flex-1 px-4 pt-3.5 flex flex-col gap-3.5"
      >
        {/* Non-intrusive PWA Update Prompt */}
        {swUpdateReady && onApplySwUpdate && (
          <div className="rounded-xl px-3.5 py-2.5 bg-emerald-600 text-white flex items-center justify-between gap-2 text-xs font-semibold">
            <div className="flex items-center gap-2 min-w-0">
              <Download className="w-4 h-4 shrink-0" />
              <span className="truncate">มีเวอร์ชันใหม่พร้อมอัปเดต</span>
            </div>
            <button
              type="button"
              onClick={onApplySwUpdate}
              className="h-7 px-2.5 rounded-lg bg-white text-emerald-700 font-bold shrink-0"
            >
              อัปเดตเลย
            </button>
          </div>
        )}

        {/* Kicked / Removed Reconnect Banner */}
        {connStatus === 'kicked' && (
          <div className="rounded-xl px-3.5 py-3 bg-red-500/15 border border-red-500/30 text-red-500 flex items-center justify-between gap-2 text-xs font-semibold">
            <span>ถูกตัดการเชื่อมต่อจาก iPad Hub แล้ว</span>
            <button
              type="button"
              onClick={() => clientRef.current?.manualReconnect()}
              className="h-8 px-3 rounded-lg bg-red-600 text-white font-semibold flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>เชื่อมต่อใหม่</span>
            </button>
          </div>
        )}

        {/* Inline Feedback Notice */}
        {notice && (
          <div
            role="status"
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border ${
              notice.tone === 'error'
                ? 'bg-red-500/15 border-red-500/30 text-red-500'
                : notice.tone === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                : `${cardCls}`
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="p-0.5 opacity-70 hover:opacity-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Device Name + Live Hub Telemetry */}
        <section className={`rounded-2xl border p-3.5 flex flex-col gap-3 ${cardCls}`}>
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const next = nameDraft.trim() || 'Mobile Device';
                setDeviceName(next);
                setEditingName(false);
                sendToHub({
                  type: 'phone:rename',
                  deviceId,
                  deviceName: next,
                });
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                autoFocus
                value={nameDraft}
                maxLength={24}
                onChange={(e) => setNameDraft(e.target.value)}
                aria-label="Device name"
                className={`flex-1 min-w-0 border rounded-lg px-2.5 py-1.5 text-base font-semibold outline-none focus:border-[#3E6AE1] ${inputCls}`}
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-[#3E6AE1] text-white text-xs font-semibold shrink-0"
              >
                บันทึก
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`text-xs shrink-0 ${mutedCls}`}>ชื่อเครื่อง:</span>
                <span className="text-sm font-bold truncate">{deviceName}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNameDraft(deviceName);
                  setEditingName(true);
                }}
                aria-label="Edit device name"
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0 ${subtleBtnCls}`}
              >
                <Pencil className="w-3 h-3" />
                <span>แก้ไข</span>
              </button>
            </div>
          )}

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
        </section>

        {/* GPS Sharing Switch */}
        <section className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${cardCls}`}>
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
            aria-label="Toggle GPS sharing"
            className={`h-9 px-3.5 rounded-xl text-xs font-semibold shrink-0 ${
              gpsSharing ? 'bg-emerald-600 text-white' : subtleBtnCls
            }`}
          >
            {gpsSharing ? 'ON' : 'OFF'}
          </button>
        </section>

        {/* Unified Segmented Navigation Tabs */}
        <div className={`grid grid-cols-3 p-1 rounded-xl border ${cardCls}`}>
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
            {/* Search Trigger + Quick Paste */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchSheet('music')}
                className={`flex-1 min-w-0 h-11 px-3.5 rounded-xl border flex items-center gap-2.5 text-left ${cardCls}`}
              >
                <Search className={`w-4 h-4 shrink-0 ${mutedCls}`} />
                <span className={`text-xs font-medium truncate ${mutedCls}`}>
                  {songQuery || 'วางลิงก์เพลง / Playlist YT Music หรือค้นหา...'}
                </span>
              </button>
              <button
                type="button"
                onClick={handlePasteSongLink}
                title="วางลิงก์ที่คัดลอกไว้"
                className="h-11 px-3.5 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <ClipboardPaste className="w-4 h-4" />
                <span>วางลิงก์</span>
              </button>
            </div>

            <a
              href="https://music.youtube.com"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-[#3E6AE1] flex items-center gap-1 self-end"
            >
              <ExternalLink className="w-3 h-3" />
              <span>เปิด YouTube Music เพื่อคัดลอกลิงก์เพลง / Playlist</span>
            </a>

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
                      : 'กดช่องค้นหาด้านบนเพื่อเพิ่มเพลง'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  aria-label="Previous track"
                  onClick={() => sendToHub({ type: 'music:control', action: 'prev', deviceName })}
                  className={`h-9 rounded-xl flex items-center justify-center ${subtleBtnCls}`}
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Play or Pause"
                  onClick={() =>
                    sendToHub({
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
                  aria-label="Next track"
                  onClick={() => sendToHub({ type: 'music:control', action: 'next', deviceName })}
                  className={`h-9 rounded-xl flex items-center justify-center ${subtleBtnCls}`}
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className={`text-[11px] font-semibold ${mutedCls}`}>
                รายการเพลง ({(snapshot?.queue.length ?? 0) + (snapshot?.playback.currentTrack ? 1 : 0)})
              </div>

              {snapshot?.playback.currentTrack && (
                <button
                  type="button"
                  onClick={() =>
                    sendToHub({
                      type: 'music:control',
                      action: snapshot.playback.isPlaying ? 'pause' : 'play',
                      deviceName,
                    })
                  }
                  className="flex items-center gap-2.5 p-2 rounded-xl border border-[#3E6AE1]/60 bg-[#3E6AE1]/15 text-left transition-all duration-300"
                >
                  <img
                    src={snapshot.playback.currentTrack.thumbnail}
                    alt=""
                    className="w-12 h-8 rounded-lg object-cover shrink-0 ring-2 ring-[#3E6AE1]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#3E6AE1] animate-pulse shrink-0" />
                      <span className="text-[10px] font-bold text-[#3E6AE1] uppercase">
                        {snapshot.playback.isPlaying ? 'กำลังเล่น' : 'หยุดชั่วคราว'}
                      </span>
                    </div>
                    <div className="text-xs font-bold truncate">
                      {snapshot.playback.currentTrack.title}
                    </div>
                    <div className={`text-[10px] truncate ${mutedCls}`}>
                      {snapshot.playback.currentTrack.artist} · {snapshot.playback.currentTrack.addedBy}
                    </div>
                  </div>
                </button>
              )}

              {(snapshot?.queue ?? []).map((track) => {
                const voted = track.votedBy.includes(voteClientId);
                return (
                  <div
                    key={track.id}
                    className={`flex items-center gap-2.5 p-2 rounded-xl border transition-all duration-300 ${cardCls}`}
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
                        sendToHub({
                          type: 'music:vote',
                          trackId: track.id,
                          clientId: voteClientId,
                        })
                      }
                      aria-label={`Vote for ${track.title}`}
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

        {/* Tab 2: Remote Destination Search & Saved Places -> Push to iPad */}
        {activeTab === 'nav' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchSheet('nav')}
                className={`flex-1 min-w-0 h-11 px-3.5 rounded-xl border flex items-center gap-2.5 text-left ${cardCls}`}
              >
                <Search className={`w-4 h-4 shrink-0 ${mutedCls}`} />
                <span className={`text-xs font-medium truncate ${mutedCls}`}>
                  {placeQuery || 'แตะเพื่อค้นหาจุดหมายส่งไปที่ iPad...'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!localGps) {
                    showNotice('กำลังรอสัญญาณ GPS ของเครื่องนี้สักครู่...', 'info');
                    return;
                  }
                  setSavingPlaceDraft({
                    place: {
                      id: `here-${Date.now()}`,
                      name: 'ตำแหน่งปัจจุบัน',
                      subtitle: `${localGps.lat.toFixed(5)}, ${localGps.lng.toFixed(5)}`,
                      lat: localGps.lat,
                      lng: localGps.lng,
                    },
                    name: '',
                  });
                }}
                title="บันทึกตำแหน่งปัจจุบัน"
                className={`h-11 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 ${cardCls}`}
              >
                <BookmarkPlus className="w-4 h-4 text-[#3E6AE1]" />
                <span>เซฟตำแหน่งนี้</span>
              </button>
            </div>

            {savingPlaceDraft && !searchSheet && (
              <form
                onSubmit={confirmSavePlace}
                className={`p-3 rounded-2xl border flex flex-col gap-2 ${cardCls}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#3E6AE1] flex items-center gap-1.5">
                    <BookmarkPlus className="w-4 h-4" />
                    <span>ตั้งชื่อสถานที่ที่บันทึก</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSavingPlaceDraft(null)}
                    aria-label="Cancel saving place"
                    className={`p-1 rounded-lg ${mutedCls}`}
                  >
                    <X className="w-4 h-4" />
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
                  placeholder="ตั้งชื่อสถานที่ (เช่น บ้านแฟน, คาเฟ่)"
                  className={`h-10 px-3 rounded-xl border text-base font-medium outline-none focus:border-[#3E6AE1] ${inputCls}`}
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSavingPlaceDraft(null)}
                    className={`h-9 px-3 rounded-xl text-xs font-semibold ${subtleBtnCls}`}
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-4 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>บันทึก</span>
                  </button>
                </div>
              </form>
            )}

            {snapshot?.destinationName && (
              <div className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${cardCls}`}>
                <div className="min-w-0">
                  <div className={`text-[10px] ${mutedCls}`}>กำลังนำทางบน iPad</div>
                  <div className="text-xs font-bold truncate">{snapshot.destinationName}</div>
                </div>
                <button
                  type="button"
                  onClick={() => sendToHub({ type: 'nav:cancel', deviceName })}
                  className="h-8 px-3 rounded-lg bg-red-600/15 text-red-500 text-xs font-semibold shrink-0"
                >
                  ยกเลิก
                </button>
              </div>
            )}

            {/* Saved Places on Mobile */}
            <div className="flex flex-col gap-1.5">
              <div className={`text-[11px] font-semibold ${mutedCls}`}>
                สถานที่ที่บันทึกไว้ ({savedPlaces.length})
              </div>
              {savedPlaces.length === 0 ? (
                <div className={`p-4 rounded-xl border text-center text-xs ${cardCls} ${mutedCls}`}>
                  ยังไม่มีสถานที่บันทึกไว้ — ค้นหาจุดหมายหรือกด "เซฟตำแหน่งนี้"
                </div>
              ) : (
                savedPlaces.map((place) => (
                  <div
                    key={place.id}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border ${cardCls}`}
                  >
                    <MapPin className="w-4 h-4 text-[#3E6AE1] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold truncate">{place.name}</div>
                      {place.address && (
                        <div className={`text-[10px] truncate ${mutedCls}`}>{place.address}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const ok = sendToHub({
                          type: 'nav:set_destination',
                          destination: {
                            name: place.name,
                            subtitle: place.address ?? '',
                            lat: place.lat,
                            lng: place.lng,
                            requestedBy: deviceName,
                          },
                        });
                        if (ok) {
                          showNotice(`ส่งจุดหมาย "${place.name}" ไปที่ iPad แล้ว`, 'success');
                        }
                      }}
                      className="h-8 px-3 rounded-lg bg-[#3E6AE1] text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                    >
                      <Navigation className="w-3 h-3" />
                      <span>นำทาง</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSavedPlaceById(place.id)}
                      aria-label={`Delete ${place.name}`}
                      className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${subtleBtnCls} hover:text-red-500`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 3: All Connected Devices */}
        {activeTab === 'devices' && (
          <div className="flex flex-col gap-2">
            {(!snapshot?.devices || snapshot.devices.length === 0) && (
              <div className={`p-5 rounded-xl border text-center text-xs ${cardCls} ${mutedCls}`}>
                ยังไม่มีอุปกรณ์เชื่อมต่อกับ iPad Hub
              </div>
            )}
            {(snapshot?.devices ?? []).map((dev) => (
              <div
                key={dev.deviceId}
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${cardCls}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="text-xs font-bold truncate">
                      {dev.deviceName} {dev.deviceId === deviceId ? '(เครื่องนี้)' : ''}
                    </span>
                  </div>
                  <div className={`text-[10px] mt-0.5 ${mutedCls}`}>
                    {dev.platform} · {dev.gpsSharing ? 'Sharing GPS' : 'Remote Control'}
                  </div>
                </div>
                {snapshot?.activeGpsDeviceId === dev.deviceId && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-500 font-semibold shrink-0">
                    GPS Active
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Dedicated Full-Screen Search Sheet (Input stays pinned below notch & above keyboard!) */}
      {searchSheet && (
        <div
          style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top, 0px) + 10px))' }}
          className={`fixed inset-0 z-50 flex flex-col ${pageBg}`}
        >
          <div className={`px-4 pb-3 border-b flex flex-col gap-2.5 ${headerBg}`}>
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">
                {searchSheet === 'music' ? 'เพิ่มเพลง YouTube Music' : 'ค้นหาจุดหมายไปที่ iPad'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSearchSheet(null);
                  setSavingPlaceDraft(null);
                }}
                aria-label="Close search sheet"
                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1 ${subtleBtnCls}`}
              >
                <X className="w-3.5 h-3.5" />
                <span>ปิด</span>
              </button>
            </div>

            {searchSheet === 'music' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSongSearch(songQuery);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1">
                  <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={songQuery}
                    onChange={(e) => {
                      setSongQuery(e.target.value);
                      if (songSearchMsg) setSongSearchMsg(null);
                      if (pendingPlaylist) setPendingPlaylist(null);
                    }}
                    placeholder="วางลิงก์เพลง / Playlist YT Music หรือชื่อเพลง..."
                    className={`w-full h-11 pl-9 pr-3 rounded-xl border text-base font-medium outline-none focus:border-[#3E6AE1] ${inputCls}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={songSearching}
                  className="h-11 px-4 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold shrink-0 disabled:opacity-50"
                >
                  {songSearching ? '...' : 'ค้นหา'}
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runPlaceSearch(placeQuery);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1">
                  <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={placeQuery}
                    onChange={(e) => {
                      setPlaceQuery(e.target.value);
                      if (placeSearchMsg) setPlaceSearchMsg(null);
                    }}
                    placeholder="พิมพ์ชื่อสถานที่..."
                    className={`w-full h-11 pl-9 pr-3 rounded-xl border text-base font-medium outline-none focus:border-[#3E6AE1] ${inputCls}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={placeSearching}
                  className="h-11 px-4 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold shrink-0 disabled:opacity-50"
                >
                  {placeSearching ? '...' : 'ค้นหา'}
                </button>
              </form>
            )}
          </div>

          {/* Results Scroll Area between Search Input and Keyboard */}
          <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-2">
            {notice && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold ${
                  notice.tone === 'error'
                    ? 'bg-red-500/15 border-red-500/30 text-red-500'
                    : notice.tone === 'success'
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                    : `${cardCls}`
                }`}
              >
                {notice.text}
              </div>
            )}

            {((searchSheet === 'music' && songSearching) ||
              (searchSheet === 'nav' && placeSearching)) && (
              <div className={`p-4 rounded-xl border text-center text-xs ${cardCls} ${mutedCls}`}>
                {searchSheet === 'music' ? 'กำลังดึงรายการเพลง...' : 'กำลังค้นหาสถานที่...'}
              </div>
            )}

            {searchSheet === 'music' && pendingPlaylist && (
              <button
                type="button"
                onClick={() =>
                  sendPlaylistToHub(
                    pendingPlaylist.playlistId,
                    pendingPlaylist.tracks,
                    pendingPlaylist.startVideoId
                  )
                }
                className="w-full h-11 px-4 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0"
              >
                <ListMusic className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {pendingPlaylist.tracks.length > 0
                    ? `เพิ่มทั้งหมด (${pendingPlaylist.tracks.length} เพลง) ลงคิว`
                    : 'ส่งทั้ง Playlist ให้ iPad โหลดคิวเพลง'}
                </span>
              </button>
            )}

            {searchSheet === 'music' && songSearchMsg && !songSearching && (
              <div className={`p-4 rounded-xl border text-center text-xs ${cardCls} ${mutedCls}`}>
                {songSearchMsg}
              </div>
            )}

            {searchSheet === 'nav' && savingPlaceDraft && (
              <form
                onSubmit={confirmSavePlace}
                className={`p-3 rounded-2xl border flex flex-col gap-2 shrink-0 ${cardCls}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#3E6AE1] flex items-center gap-1.5">
                    <BookmarkPlus className="w-4 h-4" />
                    <span>ตั้งชื่อสถานที่ที่บันทึก</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSavingPlaceDraft(null)}
                    aria-label="Cancel saving place"
                    className={`p-1 rounded-lg ${mutedCls}`}
                  >
                    <X className="w-4 h-4" />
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
                  placeholder="ตั้งชื่อสถานที่ (เช่น บ้านแฟน, คาเฟ่)"
                  className={`h-10 px-3 rounded-xl border text-base font-medium outline-none focus:border-[#3E6AE1] ${inputCls}`}
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSavingPlaceDraft(null)}
                    className={`h-9 px-3 rounded-xl text-xs font-semibold ${subtleBtnCls}`}
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-4 rounded-xl bg-[#3E6AE1] text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>บันทึก</span>
                  </button>
                </div>
              </form>
            )}

            {searchSheet === 'nav' && placeSearchMsg && !placeSearching && (
              <div className={`p-4 rounded-xl border text-center text-xs ${cardCls} ${mutedCls}`}>
                {placeSearchMsg}
              </div>
            )}

            {searchSheet === 'music' &&
              songResults.map((item) => {
                const inHub =
                  snapshot?.playback.currentTrack?.videoId === item.videoId ||
                  (snapshot?.queue ?? []).some((q) => q.videoId === item.videoId);
                const added = inHub || pendingAddedIds.has(item.videoId);
                return (
                  <div
                    key={item.videoId}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${cardCls}`}
                  >
                    <img
                      src={item.thumbnail}
                      alt=""
                      className="w-14 h-10 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{item.title}</div>
                      <div className={`text-[10px] truncate ${mutedCls}`}>{item.artist}</div>
                    </div>
                    <button
                      type="button"
                      disabled={added}
                      onClick={() => {
                        const ok = sendToHub({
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
                        if (ok) {
                          setPendingAddedIds((s) => new Set(s).add(item.videoId));
                        }
                      }}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold shrink-0 flex items-center gap-1 ${
                        added ? 'bg-emerald-600/20 text-emerald-500' : 'bg-[#3E6AE1] text-white'
                      }`}
                    >
                      {added ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                      <span>{added ? 'เพิ่มแล้ว' : 'เพิ่ม'}</span>
                    </button>
                  </div>
                );
              })}

            {searchSheet === 'nav' &&
              placeResults.map((p) => {
                const sent = sentNavId === p.id;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 p-3 rounded-xl border ${cardCls}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{p.name}</div>
                      {p.subtitle && <div className={`text-[10px] truncate ${mutedCls}`}>{p.subtitle}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSavingPlaceDraft({ place: p, name: p.name })}
                        title="บันทึกสถานที่นี้"
                        aria-label={`Save ${p.name}`}
                        className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${subtleBtnCls}`}
                      >
                        <BookmarkPlus className="w-4 h-4 text-[#3E6AE1]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const ok = sendToHub({
                            type: 'nav:set_destination',
                            destination: {
                              name: p.name,
                              subtitle: p.subtitle,
                              lat: p.lat,
                              lng: p.lng,
                              requestedBy: deviceName,
                            },
                          });
                          if (ok) {
                            setSentNavId(p.id);
                            showNotice(`ส่งจุดหมาย "${p.name}" ไปที่ iPad แล้ว`, 'success');
                            setSearchSheet(null);
                          }
                        }}
                        className={`h-9 px-3.5 rounded-lg text-xs font-semibold shrink-0 flex items-center gap-1 ${
                          sent ? 'bg-emerald-600 text-white' : 'bg-[#3E6AE1] text-white'
                        }`}
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>{sent ? 'ส่งแล้ว' : 'นำทาง'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
