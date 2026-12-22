import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import {
  applyMusicAction,
  computeBearing,
  createInitialMusicState,
  distanceToPolylineMeters,
  haversineDistanceMeters,
  type ConnectedPhoneDevice,
  type GpsPayload,
  type MusicAction,
  type MusicState,
  type PhoneToHubMessage,
} from '@car-dash/shared';
import { DEFAULT_CENTER } from '../config';
import { TRANSLATIONS } from '../i18n';
import { FullscreenMap } from '../components/FullscreenMap';
import { LeftHudColumn, type TripStats } from '../components/LeftHudColumn';
import { RightHudColumn, type RightPanelTab } from '../components/RightHudColumn';
import { ToastBanner, type ToastItem } from '../components/ToastBanner';
import { TopHudBar, type GpsSourceKind } from '../components/TopHudBar';
import { fetchRoute, type ActiveRoute, type PlaceSuggestion } from '../services/navigation';
import { IpadPeerHub } from '../services/peerSync';
import { fetchNearbyPois, type PoiCategory, type PoiResult } from '../services/poi';
import {
  getOrCreateClientId,
  loadFavorites,
  loadLastGps,
  loadParkingSpot,
  loadPersistedMusicState,
  loadPersistedRoute,
  loadPersistedTrip,
  loadSettings,
  saveDeviceRolePref,
  saveFavorites,
  saveLastGps,
  saveParkingSpot,
  savePersistedMusicState,
  savePersistedRoute,
  savePersistedTrip,
  saveSettings,
  removeSavedPlace,
  renameSavedPlace,
  upsertSavedPlace,
  type ParkingSpot,
  type SavedPlace,
  type UserSettings,
} from '../services/storage';
import { resolvePlaylistTracks } from '../services/youtube';
import { playOverspeedChime, speakNavigation, unlockSpeechAndAudio } from '../services/voice';
import { wakeLockController } from '../services/wakeLock';
import { fetchWeather, type WeatherInfo } from '../services/weather';

const QrSyncModal = lazy(() =>
  import('../components/QrSyncModal').then((m) => ({ default: m.QrSyncModal }))
);

interface DashboardPageProps {
  swUpdateReady?: boolean;
  onApplySwUpdate?: () => void;
}

interface PhoneGpsEntry {
  payload: GpsPayload;
  receivedAt: number;
}

export function DashboardPage({ swUpdateReady, onApplySwUpdate }: DashboardPageProps) {
  const clientId = useMemo(() => getOrCreateClientId(), []);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [favorites, setFavorites] = useState<SavedPlace[]>(() => loadFavorites());
  const [parkingSpot, setParkingSpot] = useState<ParkingSpot | null>(() => loadParkingSpot());

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [rightTab, setRightTab] = useState<RightPanelTab>('media');
  const [qrOpen, setQrOpen] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  // Toast notifications
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);
  const toastTimersRef = useRef<Set<number>>(new Set());

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    const timer = window.setTimeout(() => {
      toastTimersRef.current.delete(timer);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3600);
    toastTimersRef.current.add(timer);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    return () => {
      for (const tId of toastTimersRef.current) clearTimeout(tId);
      toastTimersRef.current.clear();
    };
  }, []);

  // Auto-collapse right HUD when entering narrow Split View (<900px)
  useEffect(() => {
    let wasNarrow = window.innerWidth < 900;
    const handleResize = () => {
      const isNarrow = window.innerWidth < 900;
      if (isNarrow && !wasNarrow) {
        setRightOpen(false);
      }
      wasNarrow = isNarrow;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Real GPS Sources (Phone GPS primary, iPad GPS fallback, lastKnown for refresh continuity)
  const [lastKnownGps] = useState<GpsPayload | null>(() => loadLastGps());
  const [ipadGps, setIpadGps] = useState<GpsPayload | null>(null);
  const prevIpadPosRef = useRef<{ lat: number; lng: number; timestamp: number } | null>(null);
  const [phoneGpsMap, setPhoneGpsMap] = useState<Record<string, PhoneGpsEntry>>({});
  const [activeGpsDeviceId, setActiveGpsDeviceId] = useState<string | null>(null);
  const [gpsNow, setGpsNow] = useState(() => Date.now());
  const [followCar, setFollowCar] = useState(true);
  const [recenterTrigger, setRecenterTrigger] = useState(0);

  // Lock main iPad viewport strictly static while keeping inner scroll menus responsive
  useEffect(() => {
    document.documentElement.classList.add('dashboard-locked');
    return () => {
      document.documentElement.classList.remove('dashboard-locked');
    };
  }, []);

  // Multi-Device PeerJS WebRTC Hub + persisted music state
  const [hubStatus, setHubStatus] = useState<'connecting' | 'ready' | 'error'>('connecting');
  const [devices, setDevices] = useState<ConnectedPhoneDevice[]>([]);
  const [musicState, setMusicState] = useState<MusicState>(
    () => loadPersistedMusicState() ?? createInitialMusicState()
  );
  const hubRef = useRef<IpadPeerHub | null>(null);

  // Navigation State (persisted across refresh)
  const initialPersistedRoute = useMemo(() => loadPersistedRoute(), []);
  const [route, setRoute] = useState<ActiveRoute | null>(() => initialPersistedRoute?.route ?? null);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(
    () => initialPersistedRoute?.currentStepIndex ?? 0
  );
  const [rerouting, setRerouting] = useState(false);
  const lastSpokenStepRef = useRef<number>(-1);
  const announcedStageRef = useRef<{ stepIdx: number; stage: 'far' | 'near' } | null>(null);
  const lastRerouteAtRef = useRef<number>(0);
  const routeAbortRef = useRef<AbortController | null>(null);

  // Weather & POI
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const lastWeatherPosRef = useRef<{ lat: number; lng: number; fetchedAt: number } | null>(null);
  const [pois, setPois] = useState<PoiResult[]>([]);
  const [activePoiCat, setActivePoiCat] = useState<PoiCategory | null>(null);
  const [poiLoading, setPoiLoading] = useState(false);
  const [poiStatusMsg, setPoiStatusMsg] = useState<string | null>(null);
  const poiAbortRef = useRef<AbortController | null>(null);

  // Trip Computer (persisted across refresh)
  const [trip, setTrip] = useState<TripStats>(() => loadPersistedTrip());
  const prevTripPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastOverspeedBeepRef = useRef<number>(0);

  useEffect(() => {
    saveDeviceRolePref('ipad');
    return () => {
      routeAbortRef.current?.abort();
      poiAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    savePersistedMusicState(musicState);
  }, [musicState]);

  useEffect(() => {
    savePersistedRoute(route, currentStepIndex);
  }, [route, currentStepIndex]);

  useEffect(() => {
    savePersistedTrip(trip);
  }, [trip]);

  // Periodic GPS freshness ticker so Phone -> iPad failover triggers reliably after 15s silence
  useEffect(() => {
    const id = window.setInterval(() => setGpsNow(Date.now()), 3000);
    return () => clearInterval(id);
  }, []);

  const startRouteRef = useRef<(dest: PlaceSuggestion) => Promise<void>>(async () => {});
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Start iPad PeerJS Hub (cleanly resets room state when roomId changes)
  useEffect(() => {
    setDevices([]);
    setPhoneGpsMap({});
    setActiveGpsDeviceId(null);

    const hub = new IpadPeerHub(settings.roomId, {
      onStatus: (status) => setHubStatus(status),
      onDevicesChange: (nextDevices) => {
        setDevices(nextDevices);
        const liveIds = new Set(nextDevices.map((d) => d.deviceId));
        setPhoneGpsMap((prev) => {
          let changed = false;
          const next: Record<string, PhoneGpsEntry> = {};
          for (const [id, entry] of Object.entries(prev)) {
            if (liveIds.has(id)) next[id] = entry;
            else changed = true;
          }
          return changed ? next : prev;
        });
        setActiveGpsDeviceId((curr) => {
          if (curr && nextDevices.some((d) => d.deviceId === curr && d.gpsSharing)) {
            return curr;
          }
          const sharing = nextDevices.find((d) => d.gpsSharing);
          return sharing ? sharing.deviceId : null;
        });
      },
      onMessage: (deviceId, msg: PhoneToHubMessage) => {
        if (msg.type === 'phone:gps') {
          setPhoneGpsMap((prev) => ({
            ...prev,
            [deviceId]: { payload: msg.payload, receivedAt: Date.now() },
          }));
          setGpsNow(Date.now());
          setActiveGpsDeviceId((curr) => curr ?? deviceId);
          return;
        }
        if (msg.type === 'phone:gps_toggle') {
          if (msg.gpsSharing) {
            setActiveGpsDeviceId((curr) => curr ?? deviceId);
          } else {
            setActiveGpsDeviceId((curr) => (curr === deviceId ? null : curr));
          }
          return;
        }
        if (msg.type === 'music:add_playlist') {
          const curSettings = settingsRef.current;
          const tr = TRANSLATIONS[curSettings.lang];
          notify(tr.playlistResolving, 'info');
          const addTracksFromList = (
            list: Array<{
              videoId: string;
              title: string;
              artist: string;
              thumbnail: string;
              durationSec?: number;
            }>
          ) => {
            setMusicState((prev) =>
              applyMusicAction(prev, {
                type: 'music:add_batch',
                tracks: list.map((track) => ({
                  videoId: track.videoId,
                  title: track.title,
                  artist: track.artist,
                  thumbnail: track.thumbnail,
                  durationSec: track.durationSec,
                  addedBy: msg.addedBy || 'Phone',
                })),
              })
            );
          };
          void resolvePlaylistTracks(
            msg.playlistId,
            curSettings.ytApiKey,
            msg.startVideoId,
            (extra) => {
              addTracksFromList(extra);
              notify(`${tr.playlistAdded} (+${extra.length})`, 'success');
            }
          ).then((res) => {
            if (res.tracks.length > 0) {
              addTracksFromList(res.tracks);
              notify(`${tr.playlistAdded} (+${res.tracks.length})`, 'success');
            } else {
              notify(tr.playlistEmpty, 'error');
            }
          });
          return;
        }
        if (
          msg.type === 'music:add' ||
          msg.type === 'music:add_batch' ||
          msg.type === 'music:remove' ||
          msg.type === 'music:vote' ||
          msg.type === 'music:play_now' ||
          msg.type === 'music:control'
        ) {
          setMusicState((prev) => applyMusicAction(prev, msg));
          return;
        }
        if (msg.type === 'nav:set_destination') {
          void startRouteRef.current({
            id: `remote-${Date.now()}`,
            name: msg.destination.name,
            subtitle: msg.destination.subtitle,
            lat: msg.destination.lat,
            lng: msg.destination.lng,
          });
          return;
        }
        if (msg.type === 'nav:cancel') {
          routeAbortRef.current?.abort();
          setRerouting(false);
          setRoute(null);
        }
      },
    });
    hubRef.current = hub;
    hub.start();
    return () => {
      hub.destroy();
      hubRef.current = null;
    };
  }, [settings.roomId]);

  // iPad Geolocation Watcher (automatic fallback + derived speed/bearing + spike guard)
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nowTs = pos.timestamp || Date.now();
        const prev = prevIpadPosRef.current;
        if (prev && pos.coords.accuracy > 150) {
          return;
        }

        let speedKmh =
          typeof pos.coords.speed === 'number' && pos.coords.speed >= 0
            ? pos.coords.speed * 3.6
            : 0;
        let heading =
          typeof pos.coords.heading === 'number' &&
          Number.isFinite(pos.coords.heading) &&
          pos.coords.heading >= 0 &&
          pos.coords.heading <= 360
            ? pos.coords.heading
            : null;

        if (prev) {
          const dtSec = Math.max(0.5, (nowTs - prev.timestamp) / 1000);
          const dist = haversineDistanceMeters(prev, {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
          const derivedKmh = (dist / dtSec) * 3.6;
          if (dist > 1500 && derivedKmh > 220) {
            return;
          }
          if (!(typeof pos.coords.speed === 'number' && pos.coords.speed >= 0)) {
            speedKmh = dist >= 2 ? Math.min(220, derivedKmh) : 0;
          }
          if (heading === null && dist >= 4) {
            heading = computeBearing(prev, {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            });
          }
        }

        prevIpadPosRef.current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          timestamp: nowTs,
        };

        setIpadGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speedKmh: Math.min(220, speedKmh),
          heading,
          accuracy: pos.coords.accuracy,
          altitude: pos.coords.altitude,
          timestamp: nowTs,
        });
      },
      () => {
        // Wait for GPS lock
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Select Active Real GPS Source (clock-skew free using iPad receivedAt):
  // 1) Primary: Connected Phone GPS (received within 15s)
  // 2) Fallback: iPad's own network/GPS geolocation
  const { activeGps, gpsSource, gpsDeviceName } = useMemo<{
    activeGps: GpsPayload | null;
    gpsSource: GpsSourceKind;
    gpsDeviceName?: string;
  }>(() => {
    if (activeGpsDeviceId) {
      const entry = phoneGpsMap[activeGpsDeviceId];
      const dev = devices.find((d) => d.deviceId === activeGpsDeviceId);
      if (entry && gpsNow - entry.receivedAt < 15000) {
        return { activeGps: entry.payload, gpsSource: 'phone', gpsDeviceName: dev?.deviceName };
      }
    }
    for (const dev of devices) {
      if (!dev.gpsSharing) continue;
      const entry = phoneGpsMap[dev.deviceId];
      if (entry && gpsNow - entry.receivedAt < 15000) {
        return { activeGps: entry.payload, gpsSource: 'phone', gpsDeviceName: dev.deviceName };
      }
    }
    if (ipadGps) {
      return { activeGps: ipadGps, gpsSource: 'ipad' };
    }
    return { activeGps: null, gpsSource: 'waiting' };
  }, [activeGpsDeviceId, phoneGpsMap, devices, ipadGps, gpsNow]);

  useEffect(() => {
    if (activeGps) saveLastGps(activeGps);
  }, [activeGps]);

  const mapGps = activeGps ?? lastKnownGps;

  const fallbackMapGps = useMemo<GpsPayload>(
    () => ({
      ...DEFAULT_CENTER,
      speedKmh: 0,
      heading: 0,
      accuracy: 25,
      timestamp: 0,
    }),
    []
  );

  const currentPos = useMemo(
    () => ({
      lat: mapGps?.lat ?? DEFAULT_CENTER.lat,
      lng: mapGps?.lng ?? DEFAULT_CENTER.lng,
    }),
    [mapGps?.lat, mapGps?.lng]
  );

  const speedKmh = activeGps?.speedKmh ?? 0;

  // Trip Computer + Overspeed Chime
  useEffect(() => {
    if (!activeGps) return;
    const prev = prevTripPosRef.current;
    let delta = 0;
    if (prev) {
      const d = haversineDistanceMeters(prev, { lat: activeGps.lat, lng: activeGps.lng });
      if (d > 2 && d < 500) delta = d;
    }
    prevTripPosRef.current = { lat: activeGps.lat, lng: activeGps.lng };

    setTrip((old) => {
      const distanceMeters = old.distanceMeters + delta;
      const elapsedHrs = Math.max(1 / 3600, (Date.now() - old.startedAt) / 3600000);
      return {
        ...old,
        distanceMeters,
        maxSpeedKmh: Math.max(old.maxSpeedKmh, speedKmh),
        avgSpeedKmh: distanceMeters / 1000 / elapsedHrs,
      };
    });

    if (
      audioUnlocked &&
      settings.voiceEnabled &&
      settings.speedLimitKmh > 0 &&
      speedKmh > settings.speedLimitKmh + 5 &&
      Date.now() - lastOverspeedBeepRef.current > 10000
    ) {
      lastOverspeedBeepRef.current = Date.now();
      void playOverspeedChime();
    }
  }, [activeGps, speedKmh, audioUnlocked, settings.voiceEnabled, settings.speedLimitKmh]);

  // Fetch Weather every 15m OR immediately when moved > 5km
  useEffect(() => {
    const prev = lastWeatherPosRef.current;
    const moved = prev ? haversineDistanceMeters(prev, currentPos) : Infinity;
    const stale = prev ? Date.now() - prev.fetchedAt > 15 * 60 * 1000 : true;
    if (!stale && moved <= 5000) return;

    let cancelled = false;
    const run = async () => {
      try {
        const w = await fetchWeather(currentPos.lat, currentPos.lng);
        if (!cancelled) {
          lastWeatherPosRef.current = { lat: currentPos.lat, lng: currentPos.lng, fetchedAt: Date.now() };
          setWeather(w);
        }
      } catch {
        // Ignore
      }
    };
    void run();
    const id = window.setInterval(run, 15 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [currentPos]);

  const isDark = useMemo(() => {
    if (settings.themeMode === 'night') return true;
    if (settings.themeMode === 'day') return false;
    if (weather) return !weather.isDay;
    const hr = new Date().getHours();
    return hr < 6 || hr >= 18;
  }, [settings.themeMode, weather]);

  // Sync Safari iPadOS status bar theme-color meta tag
  useEffect(() => {
    const color = isDark ? '#16181D' : '#F7F8FA';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = color;
  }, [isDark]);

  const startRoute = useCallback(
    async (dest: PlaceSuggestion) => {
      routeAbortRef.current?.abort();
      const ctrl = new AbortController();
      routeAbortRef.current = ctrl;
      setRerouting(true);
      try {
        const nextRoute = await fetchRoute(currentPos, dest, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setRoute(nextRoute);
        setCurrentStepIndex(0);
        lastSpokenStepRef.current = -1;
        announcedStageRef.current = null;
        setFollowCar(true);
        const firstStep = nextRoute.steps[0];
        if (firstStep) {
          speakNavigation(
            settings.lang === 'th' ? firstStep.instructionTh : firstStep.instructionEn,
            settings.lang,
            settings.voiceEnabled
          );
          lastSpokenStepRef.current = 0;
        }
      } catch (err) {
        if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        notify(TRANSLATIONS[settings.lang].routeError, 'error');
      } finally {
        if (!ctrl.signal.aborted) {
          setRerouting(false);
        }
      }
    },
    [currentPos, settings.lang, settings.voiceEnabled, notify]
  );

  startRouteRef.current = startRoute;

  // Multi-step forward route tracking, 300m/80m pre-announcements, and auto-reroute
  useEffect(() => {
    if (!route || !activeGps) return;
    const pos = { lat: activeGps.lat, lng: activeGps.lng };

    if (haversineDistanceMeters(pos, route.destination) < 35) {
      speakNavigation(TRANSLATIONS[settings.lang].arrived, settings.lang, settings.voiceEnabled);
      setRoute(null);
      setCurrentStepIndex(0);
      return;
    }

    // Scan forward up to 6 steps so high speed / skipped intersections never lock progression
    if (route.steps.length > 1) {
      const scanEnd = Math.min(route.steps.length - 1, currentStepIndex + 6);
      let matchedIdx = -1;
      let matchedDist = Infinity;

      for (let idx = currentStepIndex + 1; idx <= scanEnd; idx++) {
        const s = route.steps[idx];
        const d = haversineDistanceMeters(pos, { lat: s.location[1], lng: s.location[0] });
        if (d < 45 && d < matchedDist) {
          matchedDist = d;
          matchedIdx = idx;
        }
      }

      if (matchedIdx > currentStepIndex) {
        const step = route.steps[matchedIdx];
        setCurrentStepIndex(matchedIdx);
        announcedStageRef.current = null;
        if (lastSpokenStepRef.current !== matchedIdx) {
          lastSpokenStepRef.current = matchedIdx;
          speakNavigation(
            settings.lang === 'th' ? step.instructionTh : step.instructionEn,
            settings.lang,
            settings.voiceEnabled
          );
        }
      } else {
        // Upcoming maneuver voice pre-announcement (300m and 80m)
        const nextIdx = Math.min(route.steps.length - 1, currentStepIndex + 1);
        if (nextIdx > currentStepIndex) {
          const nextStep = route.steps[nextIdx];
          const distToTurn = haversineDistanceMeters(pos, {
            lat: nextStep.location[1],
            lng: nextStep.location[0],
          });
          const instruction =
            settings.lang === 'th' ? nextStep.instructionTh : nextStep.instructionEn;
          const prevAnn = announcedStageRef.current;

          if (distToTurn <= 85 && !(prevAnn?.stepIdx === nextIdx && prevAnn.stage === 'near')) {
            announcedStageRef.current = { stepIdx: nextIdx, stage: 'near' };
            speakNavigation(instruction, settings.lang, settings.voiceEnabled);
          } else if (
            distToTurn > 110 &&
            distToTurn <= 310 &&
            prevAnn?.stepIdx !== nextIdx
          ) {
            announcedStageRef.current = { stepIdx: nextIdx, stage: 'far' };
            const prefix = settings.lang === 'th' ? 'อีก 300 เมตร ' : 'In 300 meters, ';
            speakNavigation(`${prefix}${instruction}`, settings.lang, settings.voiceEnabled);
          }
        }
      }
    }

    const offRouteDist = distanceToPolylineMeters(pos, route.coordinates);
    if (offRouteDist > 65 && !rerouting && Date.now() - lastRerouteAtRef.current > 12000) {
      lastRerouteAtRef.current = Date.now();
      void startRoute(route.destination);
    }
  }, [activeGps, route, currentStepIndex, rerouting, settings.lang, settings.voiceEnabled, startRoute]);

  // Accurate remaining distance, duration, and live next-turn countdown
  const { nextStepDistanceMeters, remainingMeters, remainingSeconds } = useMemo(() => {
    if (!route) {
      return { nextStepDistanceMeters: 0, remainingMeters: 0, remainingSeconds: 0 };
    }
    const pos = activeGps ? { lat: activeGps.lat, lng: activeGps.lng } : currentPos;
    const steps = route.steps;
    if (steps.length === 0) {
      const straight = Math.round(haversineDistanceMeters(pos, route.destination));
      return {
        nextStepDistanceMeters: straight,
        remainingMeters: Math.max(0, route.totalDistanceMeters),
        remainingSeconds: Math.max(60, route.totalDurationSeconds),
      };
    }

    const nextIdx = Math.min(steps.length - 1, currentStepIndex + 1);
    const liveDistToNext =
      nextIdx > currentStepIndex
        ? haversineDistanceMeters(pos, {
            lat: steps[nextIdx].location[1],
            lng: steps[nextIdx].location[0],
          })
        : Math.max(0, haversineDistanceMeters(pos, route.destination));

    let tailMeters = 0;
    let tailSeconds = 0;
    for (let i = currentStepIndex + 1; i < steps.length; i++) {
      tailMeters += steps[i].distanceMeters;
      tailSeconds += steps[i].durationSeconds;
    }

    const currStepDist = steps[currentStepIndex]?.distanceMeters ?? 0;
    const currStepDur = steps[currentStepIndex]?.durationSeconds ?? 0;
    const fracRemaining =
      currStepDist > 1 ? Math.min(1, Math.max(0, liveDistToNext / currStepDist)) : 0;

    return {
      nextStepDistanceMeters: Math.round(liveDistToNext),
      remainingMeters: Math.round(tailMeters + currStepDist * fracRemaining),
      remainingSeconds: Math.max(30, Math.round(tailSeconds + currStepDur * fracRemaining)),
    };
  }, [route, currentStepIndex, activeGps, currentPos]);

  // Throttled snapshot broadcaster (~250ms) to avoid flooding WebRTC when GPS ticks rapidly
  const snapshotBroadcastTimerRef = useRef<number | null>(null);
  const latestSnapshotRef = useRef({
    hubId: settings.roomId,
    activeGpsDeviceId,
    devices,
    queue: musicState.queue,
    playback: musicState.playback,
    speedKmh,
    destinationName: route?.destination.name ?? null,
    remainingMeters,
    remainingSeconds,
    isDark,
    ytApiKey: settings.ytApiKey || undefined,
  });
  latestSnapshotRef.current = {
    hubId: settings.roomId,
    activeGpsDeviceId,
    devices,
    queue: musicState.queue,
    playback: musicState.playback,
    speedKmh,
    destinationName: route?.destination.name ?? null,
    remainingMeters,
    remainingSeconds,
    isDark,
    ytApiKey: settings.ytApiKey || undefined,
  };

  useEffect(() => {
    if (snapshotBroadcastTimerRef.current !== null) return;
    snapshotBroadcastTimerRef.current = window.setTimeout(() => {
      snapshotBroadcastTimerRef.current = null;
      hubRef.current?.broadcastSnapshot(latestSnapshotRef.current);
    }, 250);
  }, [
    settings.roomId,
    settings.ytApiKey,
    activeGpsDeviceId,
    devices,
    musicState.queue,
    musicState.playback,
    Math.round(speedKmh),
    route?.destination.name,
    remainingMeters,
    remainingSeconds,
    isDark,
  ]);

  useEffect(() => {
    return () => {
      if (snapshotBroadcastTimerRef.current !== null) {
        clearTimeout(snapshotBroadcastTimerRef.current);
        snapshotBroadcastTimerRef.current = null;
      }
    };
  }, []);

  const dispatchMusic = (action: MusicAction) => {
    setMusicState((prev) => applyMusicAction(prev, action));
  };

  const handleUnlockAudio = () => {
    unlockSpeechAndAudio();
    void wakeLockController.enable();
    setAudioUnlocked(true);
    speakNavigation(
      settings.lang === 'th' ? 'ระบบเสียงและแผนที่พร้อมใช้งานแล้ว' : 'Audio and navigation ready',
      settings.lang,
      true
    );
  };

  const handleSearchPoi = async (cat: PoiCategory) => {
    poiAbortRef.current?.abort();
    const ctrl = new AbortController();
    poiAbortRef.current = ctrl;
    setActivePoiCat(cat);
    setPoiLoading(true);
    setPoiStatusMsg(null);
    try {
      const items = await fetchNearbyPois(currentPos, cat, settings.lang, 5000, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setPois(items);
      if (items.length === 0) {
        setPoiStatusMsg(TRANSLATIONS[settings.lang].poiEmpty);
        notify(TRANSLATIONS[settings.lang].poiEmpty, 'info');
      }
    } catch (err) {
      if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setPois([]);
      setActivePoiCat(null);
      setPoiStatusMsg(TRANSLATIONS[settings.lang].poiError);
      notify(TRANSLATIONS[settings.lang].poiError, 'error');
    } finally {
      if (!ctrl.signal.aborted) {
        setPoiLoading(false);
      }
    }
  };

  const handleSaveFavorite = (
    place: PlaceSuggestion,
    kind: 'home' | 'work' | 'favorite',
    customName?: string
  ) => {
    const next = upsertSavedPlace(favorites, {
      id: kind === 'favorite' ? undefined : `${kind}-${Date.now()}`,
      name: customName?.trim() || place.name,
      lat: place.lat,
      lng: place.lng,
      address: place.subtitle,
      kind,
    });
    setFavorites(next);
    saveFavorites(next);
    notify(TRANSLATIONS[settings.lang].favoriteSaved, 'success');
  };

  const handleRemoveFavorite = (id: string) => {
    const next = removeSavedPlace(favorites, id);
    setFavorites(next);
    saveFavorites(next);
    notify(TRANSLATIONS[settings.lang].favoriteDeleted, 'info');
  };

  const handleRenameFavorite = (id: string, nextName: string) => {
    const next = renameSavedPlace(favorites, id, nextName);
    setFavorites(next);
    saveFavorites(next);
    notify(TRANSLATIONS[settings.lang].favoriteSaved, 'success');
  };

  const handleSaveParking = () => {
    const spot: ParkingSpot = {
      lat: currentPos.lat,
      lng: currentPos.lng,
      savedAt: Date.now(),
    };
    setParkingSpot(spot);
    saveParkingSpot(spot);
    notify(TRANSLATIONS[settings.lang].parkingSavedToast, 'success');
  };

  const handleUserDrag = useCallback(() => setFollowCar(false), []);
  const handleSelectPoi = useCallback(
    (poi: PoiResult) =>
      void startRouteRef.current({
        id: poi.id,
        name: poi.name,
        subtitle: '',
        lat: poi.lat,
        lng: poi.lng,
      }),
    []
  );

  return (
    <main className="fixed inset-0 w-screen h-[100dvh] overflow-hidden overscroll-none select-none">
      {/* Layer 0: Always-behind Fullscreen Map */}
      <FullscreenMap
        isDark={isDark}
        gps={mapGps ?? fallbackMapGps}
        followCar={followCar}
        recenterTrigger={recenterTrigger}
        onUserDrag={handleUserDrag}
        route={route}
        pois={pois}
        parkingSpot={parkingSpot}
        leftCardOpen={leftOpen}
        rightCardOpen={rightOpen}
        onSelectPoi={handleSelectPoi}
      />

      <ToastBanner toasts={toasts} onDismiss={dismissToast} isDark={isDark} />

      {/* Layer 10: Structured Non-Overlapping Tesla HUD Grid (iPad Safe-Area Aware) */}
      <div className="pointer-events-none absolute inset-0 flex flex-col gap-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        <TopHudBar
          isDark={isDark}
          lang={settings.lang}
          themeMode={settings.themeMode}
          weather={weather}
          gpsSource={gpsSource}
          gpsDeviceName={gpsDeviceName}
          hubStatus={hubStatus}
          connectedCount={devices.length}
          audioUnlocked={audioUnlocked}
          voiceEnabled={settings.voiceEnabled}
          swUpdateAvailable={swUpdateReady}
          onApplySwUpdate={onApplySwUpdate}
          onUnlockAudio={handleUnlockAudio}
          onToggleVoice={() => setSettings((s) => ({ ...s, voiceEnabled: !s.voiceEnabled }))}
          onCycleTheme={() =>
            setSettings((s) => ({
              ...s,
              themeMode: s.themeMode === 'auto' ? 'day' : s.themeMode === 'day' ? 'night' : 'auto',
            }))
          }
          onToggleLang={() =>
            setSettings((s) => ({ ...s, lang: s.lang === 'th' ? 'en' : 'th' }))
          }
          onOpenQr={() => setQrOpen(true)}
          onOpenDevicesTab={() => {
            setRightOpen(true);
            setRightTab('devices');
          }}
        />

        {/* Middle Row: Left Card | Open Center Map | Right Card */}
        <div className="flex-1 min-h-0 flex items-stretch justify-between gap-3">
          <LeftHudColumn
            open={leftOpen}
            onToggleOpen={() => setLeftOpen((v) => !v)}
            isDark={isDark}
            lang={settings.lang}
            currentPos={currentPos}
            speedKmh={speedKmh}
            speedLimitKmh={settings.speedLimitKmh}
            onChangeSpeedLimit={(next) => setSettings((s) => ({ ...s, speedLimitKmh: next }))}
            trip={trip}
            onResetTrip={() => {
              prevTripPosRef.current = null;
              const reset = { distanceMeters: 0, startedAt: Date.now(), maxSpeedKmh: 0, avgSpeedKmh: 0 };
              setTrip(reset);
              savePersistedTrip(reset);
            }}
            route={route}
            currentStepIndex={currentStepIndex}
            nextStepDistanceMeters={nextStepDistanceMeters}
            remainingMeters={remainingMeters}
            remainingSeconds={remainingSeconds}
            rerouting={rerouting}
            onStartRoute={(dest) => void startRoute(dest)}
            onCancelRoute={() => {
              routeAbortRef.current?.abort();
              setRerouting(false);
              setRoute(null);
            }}
            pois={pois}
            activePoiCategory={activePoiCat}
            poiLoading={poiLoading}
            poiStatusMsg={poiStatusMsg}
            onSearchPoi={(cat) => void handleSearchPoi(cat)}
            onClearPois={() => {
              poiAbortRef.current?.abort();
              setPoiLoading(false);
              setPoiStatusMsg(null);
              setActivePoiCat(null);
              setPois([]);
            }}
            favorites={favorites}
            onSaveFavorite={handleSaveFavorite}
            onRemoveFavorite={handleRemoveFavorite}
            onRenameFavorite={handleRenameFavorite}
            parkingSpot={parkingSpot}
            onSaveParking={handleSaveParking}
            onClearParking={() => {
              setParkingSpot(null);
              saveParkingSpot(null);
            }}
          />

          {/* Open Map Center */}
          <div className="flex-1 min-w-0 relative z-10">
            {!followCar && (
              <button
                type="button"
                onClick={() => {
                  setFollowCar(true);
                  setRecenterTrigger((n) => n + 1);
                }}
                className={`pointer-events-auto absolute bottom-2 left-1/2 -translate-x-1/2 h-9 px-3.5 rounded-xl border backdrop-blur-2xl shadow-lg flex items-center gap-1.5 text-xs font-semibold transition active:scale-95 ${
                  isDark
                    ? 'bg-[#16181D]/92 text-white border-white/10'
                    : 'bg-[#F7F8FA]/94 text-[#171A20] border-black/10'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5 text-[#3E6AE1]" />
                <span>{TRANSLATIONS[settings.lang].recenter}</span>
              </button>
            )}
          </div>

          <RightHudColumn
            open={rightOpen}
            onToggleOpen={() => setRightOpen((v) => !v)}
            activeTab={rightTab}
            onChangeTab={setRightTab}
            isDark={isDark}
            lang={settings.lang}
            clientId={clientId}
            playback={musicState.playback}
            queue={musicState.queue}
            devices={devices}
            hubStatus={hubStatus}
            activeGpsDeviceId={activeGpsDeviceId}
            ytApiKey={settings.ytApiKey}
            onSaveYtApiKey={(ytApiKey) => setSettings((s) => ({ ...s, ytApiKey }))}
            onSelectGpsDevice={(id) => setActiveGpsDeviceId(id)}
            onKickDevice={(id) => hubRef.current?.kickDevice(id)}
            onRetryHub={() => hubRef.current?.forceReconnect()}
            onAddTrack={(track) => dispatchMusic({ type: 'music:add', track })}
            onAddTracksBatch={(tracks) => dispatchMusic({ type: 'music:add_batch', tracks })}
            onRemoveTrack={(trackId) => dispatchMusic({ type: 'music:remove', trackId })}
            onVoteTrack={(trackId) => dispatchMusic({ type: 'music:vote', trackId, clientId })}
            onPlayNow={(trackId) => dispatchMusic({ type: 'music:play_now', trackId })}
            onControl={(action, isPlaying) =>
              dispatchMusic({ type: 'music:control', action, isPlaying })
            }
            onOpenQr={() => setQrOpen(true)}
            onNotify={notify}
          />
        </div>
      </div>

      {/* Unified Locked-Room Pairing QR Modal (lazy-loaded) */}
      <Suspense fallback={null}>
        <QrSyncModal
          open={qrOpen}
          roomId={settings.roomId}
          lang={settings.lang}
          hubStatus={hubStatus}
          connectedCount={devices.length}
          onClose={() => setQrOpen(false)}
          onChangeRoom={(roomId) => setSettings((s) => ({ ...s, roomId }))}
          onRetryHub={() => hubRef.current?.forceReconnect()}
          onNotify={notify}
        />
      </Suspense>
    </main>
  );
}
