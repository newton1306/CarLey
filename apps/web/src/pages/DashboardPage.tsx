import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeBearing,
  distanceToPolylineMeters,
  haversineDistanceMeters,
  type GpsPayload,
  type PlaybackState,
  type QueueTrack,
  type RoomState,
} from '@car-dash/shared';
import { DEFAULT_CENTER } from '../config';
import { TRANSLATIONS } from '../i18n';
import { FullscreenMap } from '../components/FullscreenMap';
import { LeftHudColumn, type TripStats } from '../components/LeftHudColumn';
import { QrSyncModal } from '../components/QrSyncModal';
import { RightHudColumn } from '../components/RightHudColumn';
import { TopHudBar, type GpsSourceKind } from '../components/TopHudBar';
import { fetchRoute, type ActiveRoute, type PlaceSuggestion } from '../services/navigation';
import { fetchNearbyPois, type PoiCategory, type PoiResult } from '../services/poi';
import { RoomClient } from '../services/roomClient';
import {
  generateRoomCode,
  getOrCreateClientId,
  loadFavorites,
  loadParkingSpot,
  loadSettings,
  saveFavorites,
  saveParkingSpot,
  saveSettings,
  type ParkingSpot,
  type SavedPlace,
  type UserSettings,
} from '../services/storage';
import { playOverspeedChime, speakNavigation, unlockSpeechAndAudio } from '../services/voice';
import { wakeLockController } from '../services/wakeLock';
import { fetchWeather, type WeatherInfo } from '../services/weather';

export function DashboardPage() {
  const clientId = useMemo(() => getOrCreateClientId(), []);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [favorites, setFavorites] = useState<SavedPlace[]>(() => loadFavorites());
  const [parkingSpot, setParkingSpot] = useState<ParkingSpot | null>(() => loadParkingSpot());

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  // GPS & Demo Mode
  const [demoMode, setDemoMode] = useState(false);
  const [ipadGps, setIpadGps] = useState<GpsPayload | null>(null);
  const [phoneGps, setPhoneGps] = useState<GpsPayload | null>(null);
  const [demoGps, setDemoGps] = useState<GpsPayload | null>(null);
  const [followCar, setFollowCar] = useState(true);

  // Room Sync State
  const [wsConnected, setWsConnected] = useState(false);
  const [roomState, setRoomState] = useState<RoomState>(() => ({
    roomId: settings.roomId,
    gps: null,
    queue: [],
    playback: { currentTrack: null, isPlaying: false, updatedAt: Date.now() },
    clients: { hosts: 1, gpsSenders: 0, guests: 0 },
  }));
  const roomClientRef = useRef<RoomClient | null>(null);

  // Navigation State
  const [route, setRoute] = useState<ActiveRoute | null>(null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [rerouting, setRerouting] = useState(false);
  const lastSpokenStepRef = useRef<number>(-1);
  const lastRerouteAtRef = useRef<number>(0);

  // Weather & POI
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [pois, setPois] = useState<PoiResult[]>([]);
  const [activePoiCat, setActivePoiCat] = useState<PoiCategory | null>(null);

  // Trip Computer
  const [trip, setTrip] = useState<TripStats>(() => ({
    distanceMeters: 0,
    startedAt: Date.now(),
    maxSpeedKmh: 0,
    avgSpeedKmh: 0,
  }));
  const prevTripPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastOverspeedBeepRef = useRef<number>(0);

  // Persist settings changes
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Connect RoomClient WebSocket as Host
  useEffect(() => {
    const client = new RoomClient(settings.roomId, 'host', clientId, {
      onState: (next) => {
        setRoomState(next);
        if (next.gps) setPhoneGps(next.gps);
      },
      onGps: (gpsPayload) => {
        setPhoneGps(gpsPayload);
      },
      onConnectionChange: (connected) => {
        setWsConnected(connected);
      },
    });
    roomClientRef.current = client;
    client.connect();
    return () => {
      client.disconnect();
      roomClientRef.current = null;
    };
  }, [settings.roomId, clientId]);

  // iPad Geolocation Watcher (baseline/fallback)
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const speedKmh =
          typeof pos.coords.speed === 'number' && pos.coords.speed >= 0
            ? pos.coords.speed * 3.6
            : 0;
        setIpadGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speedKmh,
          heading: pos.coords.heading ?? null,
          accuracy: pos.coords.accuracy,
          altitude: pos.coords.altitude,
          timestamp: pos.timestamp,
        });
      },
      () => {
        // Silently keep last known or default center
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Optional Demo GPS simulation for testing without driving
  useEffect(() => {
    if (!demoMode) {
      setDemoGps(null);
      return;
    }
    let idx = 0;
    const id = window.setInterval(() => {
      if (route && route.coordinates.length > 1) {
        const pt = route.coordinates[idx % route.coordinates.length];
        const nextPt = route.coordinates[(idx + 1) % route.coordinates.length];
        const bearing = computeBearing(
          { lat: pt[1], lng: pt[0] },
          { lat: nextPt[1], lng: nextPt[0] }
        );
        idx++;
        setDemoGps({
          lat: pt[1],
          lng: pt[0],
          speedKmh: 62 + Math.round(Math.sin(idx / 3) * 14),
          heading: bearing,
          accuracy: 5,
          timestamp: Date.now(),
        });
      } else {
        idx++;
        const angle = (idx * 0.08) % (Math.PI * 2);
        const lat = DEFAULT_CENTER.lat + Math.sin(angle) * 0.008;
        const lng = DEFAULT_CENTER.lng + Math.cos(angle) * 0.008;
        setDemoGps({
          lat,
          lng,
          speedKmh: 58 + Math.round(Math.cos(idx / 2) * 10),
          heading: ((angle * 180) / Math.PI + 90) % 360,
          accuracy: 5,
          timestamp: Date.now(),
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [demoMode, route]);

  // Select Active GPS Source (Demo > fresh Phone GPS Bridge > iPad GPS)
  const { activeGps, gpsSource } = useMemo<{
    activeGps: GpsPayload | null;
    gpsSource: GpsSourceKind;
  }>(() => {
    if (demoMode && demoGps) {
      return { activeGps: demoGps, gpsSource: 'demo' };
    }
    const phoneFresh = phoneGps && Date.now() - phoneGps.timestamp < 15000;
    if (phoneFresh) {
      return { activeGps: phoneGps, gpsSource: 'phone' };
    }
    if (ipadGps) {
      return { activeGps: ipadGps, gpsSource: 'ipad' };
    }
    return { activeGps: null, gpsSource: 'ipad' };
  }, [demoMode, demoGps, phoneGps, ipadGps]);

  const currentPos = useMemo(
    () => ({
      lat: activeGps?.lat ?? DEFAULT_CENTER.lat,
      lng: activeGps?.lng ?? DEFAULT_CENTER.lng,
    }),
    [activeGps?.lat, activeGps?.lng]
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
        avgSpeedKmh: (distanceMeters / 1000) / elapsedHrs,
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
      playOverspeedChime();
    }
  }, [activeGps, speedKmh, audioUnlocked, settings.voiceEnabled, settings.speedLimitKmh]);

  // Fetch Weather every 15 minutes
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const w = await fetchWeather(currentPos.lat, currentPos.lng);
        if (!cancelled) setWeather(w);
      } catch {
        // Ignore offline weather error
      }
    };
    void run();
    const id = window.setInterval(run, 15 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [Math.round(currentPos.lat * 10), Math.round(currentPos.lng * 10)]);

  // Determine Day/Night theme
  const isDark = useMemo(() => {
    if (settings.themeMode === 'night') return true;
    if (settings.themeMode === 'day') return false;
    if (weather) return !weather.isDay;
    const hr = new Date().getHours();
    return hr < 6 || hr >= 18;
  }, [settings.themeMode, weather]);

  // Route Progression, Voice Guidance & Auto Re-route
  const startRoute = useCallback(
    async (dest: PlaceSuggestion) => {
      setRerouting(true);
      try {
        const nextRoute = await fetchRoute(currentPos, dest);
        setRoute(nextRoute);
        setCurrentStepIndex(0);
        lastSpokenStepRef.current = -1;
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
      } catch {
        // Keep previous route if fetch fails
      } finally {
        setRerouting(false);
      }
    },
    [currentPos, settings.lang, settings.voiceEnabled]
  );

  useEffect(() => {
    if (!route || !activeGps) return;
    const pos = { lat: activeGps.lat, lng: activeGps.lng };

    // Check arrival (< 35m from destination)
    const distToDest = haversineDistanceMeters(pos, route.destination);
    if (distToDest < 35) {
      speakNavigation(TRANSLATIONS[settings.lang].arrived, settings.lang, settings.voiceEnabled);
      setRoute(null);
      return;
    }

    // Advance maneuver step when within 40m of next step's maneuver point
    const nextIdx = Math.min(route.steps.length - 1, currentStepIndex + 1);
    const nextStep = route.steps[nextIdx];
    if (nextStep && nextIdx > currentStepIndex) {
      const distToNext = haversineDistanceMeters(pos, {
        lat: nextStep.location[1],
        lng: nextStep.location[0],
      });
      if (distToNext < 45) {
        setCurrentStepIndex(nextIdx);
        if (lastSpokenStepRef.current !== nextIdx) {
          lastSpokenStepRef.current = nextIdx;
          speakNavigation(
            settings.lang === 'th' ? nextStep.instructionTh : nextStep.instructionEn,
            settings.lang,
            settings.voiceEnabled
          );
        }
      }
    }

    // Auto re-route if off-route > 65m (throttled every 12s)
    const offRouteDist = distanceToPolylineMeters(pos, route.coordinates);
    if (offRouteDist > 65 && !rerouting && Date.now() - lastRerouteAtRef.current > 12000) {
      lastRerouteAtRef.current = Date.now();
      void startRoute(route.destination);
    }
  }, [activeGps, route, currentStepIndex, rerouting, settings.lang, settings.voiceEnabled, startRoute]);

  const { remainingMeters, remainingSeconds } = useMemo(() => {
    if (!route) return { remainingMeters: 0, remainingSeconds: 0 };
    const ratio = Math.max(
      0.05,
      (route.steps.length - currentStepIndex) / Math.max(1, route.steps.length)
    );
    return {
      remainingMeters: Math.round(route.totalDistanceMeters * ratio),
      remainingSeconds: Math.round(route.totalDurationSeconds * ratio),
    };
  }, [route, currentStepIndex]);

  // Handlers for Audio Unlock, POIs, Favorites, Parking, Music Pool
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
    setActivePoiCat(cat);
    try {
      const items = await fetchNearbyPois(currentPos, cat, settings.lang);
      setPois(items);
    } catch {
      setPois([]);
    }
  };

  const handleSaveFavorite = (place: PlaceSuggestion, kind: 'home' | 'work') => {
    const next = [
      ...favorites.filter((f) => f.kind !== kind),
      {
        id: `${kind}-${Date.now()}`,
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        address: place.subtitle,
        kind,
      },
    ];
    setFavorites(next);
    saveFavorites(next);
  };

  const handleSaveParking = () => {
    const spot: ParkingSpot = {
      lat: currentPos.lat,
      lng: currentPos.lng,
      savedAt: Date.now(),
    };
    setParkingSpot(spot);
    saveParkingSpot(spot);
  };

  // Music Pool actions (sync via Worker when online, or mutate local state offline)
  const sendOrMutateMusic = (
    msg:
      | { type: 'music:add'; track: Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'> }
      | { type: 'music:remove'; trackId: string }
      | { type: 'music:vote'; trackId: string; clientId: string }
      | { type: 'music:play_now'; trackId: string }
      | { type: 'music:control'; action: 'play' | 'pause' | 'next' | 'prev' | 'sync_state'; isPlaying?: boolean }
  ) => {
    const sent = roomClientRef.current?.send(msg);
    if (sent) return;

    // Offline local fallback so YouTube player works even without Worker running
    setRoomState((prev) => {
      const now = Date.now();
      if (msg.type === 'music:add') {
        const track: QueueTrack = {
          ...msg.track,
          id: `local-${now}`,
          votes: 1,
          votedBy: [],
          addedAt: now,
        };
        if (!prev.playback.currentTrack) {
          return {
            ...prev,
            playback: { currentTrack: track, isPlaying: true, updatedAt: now },
          };
        }
        return { ...prev, queue: [...prev.queue, track] };
      }
      if (msg.type === 'music:remove') {
        return { ...prev, queue: prev.queue.filter((q) => q.id !== msg.trackId) };
      }
      if (msg.type === 'music:play_now') {
        const found = prev.queue.find((q) => q.id === msg.trackId);
        if (!found) return prev;
        return {
          ...prev,
          queue: prev.queue.filter((q) => q.id !== msg.trackId),
          playback: { currentTrack: found, isPlaying: true, updatedAt: now },
        };
      }
      if (msg.type === 'music:control') {
        if (msg.action === 'next') {
          const [next, ...rest] = prev.queue;
          return {
            ...prev,
            queue: rest,
            playback: { currentTrack: next ?? null, isPlaying: Boolean(next), updatedAt: now },
          };
        }
        if (msg.action === 'play' || msg.action === 'pause') {
          return {
            ...prev,
            playback: { ...prev.playback, isPlaying: msg.action === 'play', updatedAt: now },
          };
        }
        if (msg.action === 'sync_state' && typeof msg.isPlaying === 'boolean') {
          return {
            ...prev,
            playback: { ...prev.playback, isPlaying: msg.isPlaying, updatedAt: now },
          };
        }
      }
      return prev;
    });
  };

  return (
    <main className="relative w-screen h-screen overflow-hidden select-none">
      {/* Layer 0: Always-behind Fullscreen Map */}
      <FullscreenMap
        isDark={isDark}
        gps={activeGps ?? { ...DEFAULT_CENTER, speedKmh: 0, heading: 0, accuracy: 20, timestamp: Date.now() }}
        followCar={followCar}
        onUserDrag={() => setFollowCar(false)}
        route={route}
        pois={pois}
        parkingSpot={parkingSpot}
        leftCardOpen={leftOpen}
        rightCardOpen={rightOpen}
        onSelectPoi={(poi) =>
          void startRoute({
            id: poi.id,
            name: poi.name,
            subtitle: '',
            lat: poi.lat,
            lng: poi.lng,
          })
        }
      />

      {/* Layer 20: Floating Top HUD Bar */}
      <TopHudBar
        isDark={isDark}
        lang={settings.lang}
        themeMode={settings.themeMode}
        weather={weather}
        gpsSource={gpsSource}
        wsConnected={wsConnected}
        gpsSendersCount={roomState.clients.gpsSenders}
        guestsCount={roomState.clients.guests}
        audioUnlocked={audioUnlocked}
        voiceEnabled={settings.voiceEnabled}
        route={route}
        currentStepIndex={currentStepIndex}
        remainingMeters={remainingMeters}
        remainingSeconds={remainingSeconds}
        rerouting={rerouting}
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
        onToggleDemoGps={() => setDemoMode((d) => !d)}
      />

      {/* Layer 20: Left Floating Card Column */}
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
          setTrip({ distanceMeters: 0, startedAt: Date.now(), maxSpeedKmh: 0, avgSpeedKmh: 0 });
        }}
        followCar={followCar}
        onRecenter={() => setFollowCar(true)}
        route={route}
        remainingMeters={remainingMeters}
        remainingSeconds={remainingSeconds}
        onStartRoute={(dest) => void startRoute(dest)}
        onCancelRoute={() => setRoute(null)}
        pois={pois}
        activePoiCategory={activePoiCat}
        onSearchPoi={(cat) => void handleSearchPoi(cat)}
        onClearPois={() => {
          setActivePoiCat(null);
          setPois([]);
        }}
        favorites={favorites}
        onSaveFavorite={handleSaveFavorite}
        parkingSpot={parkingSpot}
        onSaveParking={handleSaveParking}
        onClearParking={() => {
          setParkingSpot(null);
          saveParkingSpot(null);
        }}
      />

      {/* Layer 20: Right Floating Card Column */}
      <RightHudColumn
        open={rightOpen}
        onToggleOpen={() => setRightOpen((v) => !v)}
        isDark={isDark}
        lang={settings.lang}
        clientId={clientId}
        playback={roomState.playback}
        queue={roomState.queue}
        guestsCount={roomState.clients.guests}
        onAddTrack={(track) => sendOrMutateMusic({ type: 'music:add', track })}
        onRemoveTrack={(trackId) => sendOrMutateMusic({ type: 'music:remove', trackId })}
        onVoteTrack={(trackId) => sendOrMutateMusic({ type: 'music:vote', trackId, clientId })}
        onPlayNow={(trackId) => sendOrMutateMusic({ type: 'music:play_now', trackId })}
        onControl={(action, isPlaying) =>
          sendOrMutateMusic({ type: 'music:control', action, isPlaying })
        }
        onOpenQr={() => setQrOpen(true)}
      />

      {/* Layer 50: QR Connect Modal */}
      <QrSyncModal
        open={qrOpen}
        roomId={settings.roomId}
        lang={settings.lang}
        gpsSendersCount={roomState.clients.gpsSenders}
        guestsCount={roomState.clients.guests}
        wsConnected={wsConnected}
        onClose={() => setQrOpen(false)}
        onRegenerateRoom={() => setSettings((s) => ({ ...s, roomId: generateRoomCode() }))}
      />
    </main>
  );
}
