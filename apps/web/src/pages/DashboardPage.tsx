import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import {
  applyMusicAction,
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
import { QrSyncModal } from '../components/QrSyncModal';
import { RightHudColumn, type RightPanelTab } from '../components/RightHudColumn';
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
  const [rightTab, setRightTab] = useState<RightPanelTab>('media');
  const [qrOpen, setQrOpen] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  // Real GPS Sources (Phone GPS primary, iPad GPS fallback, lastKnown for refresh continuity)
  const [lastKnownGps] = useState<GpsPayload | null>(() => loadLastGps());
  const [ipadGps, setIpadGps] = useState<GpsPayload | null>(null);
  const [phoneGpsMap, setPhoneGpsMap] = useState<Record<string, GpsPayload>>({});
  const [activeGpsDeviceId, setActiveGpsDeviceId] = useState<string | null>(null);
  const [followCar, setFollowCar] = useState(true);

  // Multi-Device PeerJS WebRTC Hub + persisted music state
  const [hubStatus, setHubStatus] = useState<'connecting' | 'ready' | 'error'>('connecting');
  const [devices, setDevices] = useState<ConnectedPhoneDevice[]>([]);
  const [musicState, setMusicState] = useState<MusicState>(
    () => loadPersistedMusicState() ?? createInitialMusicState()
  );
  const hubRef = useRef<IpadPeerHub | null>(null);

  // Navigation State (persisted across refresh)
  const [route, setRoute] = useState<ActiveRoute | null>(() => loadPersistedRoute());
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [rerouting, setRerouting] = useState(false);
  const lastSpokenStepRef = useRef<number>(-1);
  const lastRerouteAtRef = useRef<number>(0);

  // Weather & POI
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [pois, setPois] = useState<PoiResult[]>([]);
  const [activePoiCat, setActivePoiCat] = useState<PoiCategory | null>(null);

  // Trip Computer (persisted across refresh)
  const [trip, setTrip] = useState<TripStats>(() => loadPersistedTrip());
  const prevTripPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastOverspeedBeepRef = useRef<number>(0);

  useEffect(() => {
    saveDeviceRolePref('ipad');
  }, []);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    savePersistedMusicState(musicState);
  }, [musicState]);

  useEffect(() => {
    savePersistedRoute(route);
  }, [route]);

  useEffect(() => {
    savePersistedTrip(trip);
  }, [trip]);

  const startRouteRef = useRef<(dest: PlaceSuggestion) => Promise<void>>(async () => {});

  // Start iPad PeerJS Hub
  useEffect(() => {
    const hub = new IpadPeerHub(settings.roomId, {
      onStatus: (status) => setHubStatus(status),
      onDevicesChange: (nextDevices) => {
        setDevices(nextDevices);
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
          setPhoneGpsMap((prev) => ({ ...prev, [deviceId]: msg.payload }));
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
        if (
          msg.type === 'music:add' ||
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

  // iPad Geolocation Watcher (automatic fallback when connected to internet without phone GPS)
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
          timestamp: pos.timestamp || Date.now(),
        });
      },
      () => {
        // Wait for GPS lock
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Select Active Real GPS Source:
  // 1) Primary: Connected Phone GPS (fresh within 15s)
  // 2) Fallback: iPad's own network/GPS geolocation
  const { activeGps, gpsSource, gpsDeviceName } = useMemo<{
    activeGps: GpsPayload | null;
    gpsSource: GpsSourceKind;
    gpsDeviceName?: string;
  }>(() => {
    const now = Date.now();
    if (activeGpsDeviceId) {
      const phoneGps = phoneGpsMap[activeGpsDeviceId];
      const dev = devices.find((d) => d.deviceId === activeGpsDeviceId);
      if (phoneGps && now - phoneGps.timestamp < 15000) {
        return { activeGps: phoneGps, gpsSource: 'phone', gpsDeviceName: dev?.deviceName };
      }
    }
    for (const dev of devices) {
      if (!dev.gpsSharing) continue;
      const g = phoneGpsMap[dev.deviceId];
      if (g && now - g.timestamp < 15000) {
        return { activeGps: g, gpsSource: 'phone', gpsDeviceName: dev.deviceName };
      }
    }
    if (ipadGps) {
      return { activeGps: ipadGps, gpsSource: 'ipad' };
    }
    return { activeGps: null, gpsSource: 'waiting' };
  }, [activeGpsDeviceId, phoneGpsMap, devices, ipadGps]);

  useEffect(() => {
    if (activeGps) saveLastGps(activeGps);
  }, [activeGps]);

  const mapGps = activeGps ?? lastKnownGps;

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
      playOverspeedChime();
    }
  }, [activeGps, speedKmh, audioUnlocked, settings.voiceEnabled, settings.speedLimitKmh]);

  // Fetch Weather every 15m
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const w = await fetchWeather(currentPos.lat, currentPos.lng);
        if (!cancelled) setWeather(w);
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
  }, [Math.round(currentPos.lat * 10), Math.round(currentPos.lng * 10)]);

  const isDark = useMemo(() => {
    if (settings.themeMode === 'night') return true;
    if (settings.themeMode === 'day') return false;
    if (weather) return !weather.isDay;
    const hr = new Date().getHours();
    return hr < 6 || hr >= 18;
  }, [settings.themeMode, weather]);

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
        // Keep current state
      } finally {
        setRerouting(false);
      }
    },
    [currentPos, settings.lang, settings.voiceEnabled]
  );

  startRouteRef.current = startRoute;

  useEffect(() => {
    if (!route || !activeGps) return;
    const pos = { lat: activeGps.lat, lng: activeGps.lng };

    if (haversineDistanceMeters(pos, route.destination) < 35) {
      speakNavigation(TRANSLATIONS[settings.lang].arrived, settings.lang, settings.voiceEnabled);
      setRoute(null);
      return;
    }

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

  useEffect(() => {
    hubRef.current?.broadcastSnapshot({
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

  return (
    <main className="relative w-screen h-[100dvh] overflow-hidden select-none">
      {/* Layer 0: Always-behind Fullscreen Map */}
      <FullscreenMap
        isDark={isDark}
        gps={
          mapGps ?? {
            ...DEFAULT_CENTER,
            speedKmh: 0,
            heading: 0,
            accuracy: 25,
            timestamp: Date.now(),
          }
        }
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

      {/* Layer 10: Structured Non-Overlapping Tesla HUD Grid */}
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col p-3 gap-2.5">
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
            remainingMeters={remainingMeters}
            remainingSeconds={remainingSeconds}
            rerouting={rerouting}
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

          {/* Open Map Center */}
          <div className="flex-1 min-w-0 relative">
            {!followCar && (
              <button
                type="button"
                onClick={() => setFollowCar(true)}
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
            activeGpsDeviceId={activeGpsDeviceId}
            ytApiKey={settings.ytApiKey}
            onSaveYtApiKey={(ytApiKey) => setSettings((s) => ({ ...s, ytApiKey }))}
            onSelectGpsDevice={(id) => setActiveGpsDeviceId(id)}
            onKickDevice={(id) => hubRef.current?.kickDevice(id)}
            onAddTrack={(track) => dispatchMusic({ type: 'music:add', track })}
            onRemoveTrack={(trackId) => dispatchMusic({ type: 'music:remove', trackId })}
            onVoteTrack={(trackId) => dispatchMusic({ type: 'music:vote', trackId, clientId })}
            onPlayNow={(trackId) => dispatchMusic({ type: 'music:play_now', trackId })}
            onControl={(action, isPlaying) =>
              dispatchMusic({ type: 'music:control', action, isPlaying })
            }
            onOpenQr={() => setQrOpen(true)}
          />
        </div>
      </div>

      {/* Unified Locked-Room Pairing QR Modal */}
      <QrSyncModal
        open={qrOpen}
        roomId={settings.roomId}
        lang={settings.lang}
        hubStatus={hubStatus}
        connectedCount={devices.length}
        onClose={() => setQrOpen(false)}
        onChangeRoom={(roomId) => setSettings((s) => ({ ...s, roomId }))}
      />
    </main>
  );
}
