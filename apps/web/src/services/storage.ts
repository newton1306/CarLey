import type { GpsPayload, MusicState, QueueTrack } from '@car-dash/shared';
import type { Language } from '../i18n';
import type { ActiveRoute } from './navigation';

export type ThemeMode = 'auto' | 'day' | 'night';
export type DeviceRolePref = 'ipad' | 'mobile';

export interface SavedPlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address?: string;
  kind: 'home' | 'work' | 'favorite';
}

export interface ParkingSpot {
  lat: number;
  lng: number;
  savedAt: number;
}

export interface PersistedTrip {
  distanceMeters: number;
  startedAt: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  updatedAt?: number;
}

export interface PersistedRouteEnvelope {
  route: ActiveRoute;
  currentStepIndex: number;
  savedAt: number;
}

export interface UserSettings {
  roomId: string;
  lang: Language;
  themeMode: ThemeMode;
  speedLimitKmh: number;
  voiceEnabled: boolean;
  ytApiKey: string;
}

export const DEFAULT_LOCKED_ROOM = 'CAR01';

const ROUTE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const TRIP_IDLE_TTL_MS = 10 * 60 * 60 * 1000; // 10 hours

const KEYS = {
  settings: 'cardash_settings_v3',
  parking: 'cardash_parking_v1',
  favorites: 'cardash_favorites_v1',
  clientId: 'cardash_client_id_v1',
  tabSessionId: 'cardash_tab_session_v1',
  deviceName: 'cardash_device_name_v1',
  deviceRole: 'cardash_device_role_v1',
  pairedRoom: 'cardash_paired_room_v1',
  mobileGpsSharing: 'cardash_mobile_gps_sharing_v1',
  musicState: 'cardash_music_state_v1',
  activeRoute: 'cardash_active_route_v2',
  tripStats: 'cardash_trip_stats_v1',
  lastGps: 'cardash_last_gps_v1',
};

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidQueueTrack(v: unknown): v is QueueTrack {
  return (
    isObj(v) &&
    typeof v.id === 'string' &&
    typeof v.videoId === 'string' &&
    typeof v.title === 'string' &&
    typeof v.artist === 'string' &&
    typeof v.thumbnail === 'string' &&
    typeof v.addedBy === 'string' &&
    isFiniteNum(v.votes) &&
    Array.isArray(v.votedBy)
  );
}

function isValidGpsPayload(v: unknown): v is GpsPayload {
  return (
    isObj(v) &&
    isFiniteNum(v.lat) &&
    isFiniteNum(v.lng) &&
    isFiniteNum(v.accuracy) &&
    isFiniteNum(v.timestamp)
  );
}

function isValidActiveRoute(v: unknown): v is ActiveRoute {
  return (
    isObj(v) &&
    isObj(v.destination) &&
    typeof v.destination.name === 'string' &&
    isFiniteNum(v.destination.lat) &&
    isFiniteNum(v.destination.lng) &&
    isObj(v.geometry) &&
    v.geometry.type === 'LineString' &&
    Array.isArray(v.geometry.coordinates) &&
    Array.isArray(v.coordinates) &&
    Array.isArray(v.steps) &&
    isFiniteNum(v.totalDistanceMeters) &&
    isFiniteNum(v.totalDurationSeconds)
  );
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Persistent browser-wide client ID (used for voting/ownership).
 */
export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(KEYS.clientId);
    if (existing && existing.length >= 4) return existing;
    const id = generateId('dev');
    localStorage.setItem(KEYS.clientId, id);
    return id;
  } catch {
    return generateId('dev');
  }
}

/**
 * Per-tab session ID stored in sessionStorage so 2 tabs in the same browser never collide on WebRTC.
 */
export function getOrCreateTabDeviceId(): string {
  try {
    const existing = sessionStorage.getItem(KEYS.tabSessionId);
    if (existing && existing.length >= 4) return existing;
    const id = generateId('mob');
    sessionStorage.setItem(KEYS.tabSessionId, id);
    return id;
  } catch {
    return generateId('mob');
  }
}

export function detectDefaultDeviceName(): string {
  try {
    const saved = localStorage.getItem(KEYS.deviceName);
    if (saved && saved.trim()) return saved;
  } catch {
    // Ignore
  }
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Phone';
  return 'Mobile Device';
}

export function saveDeviceName(name: string): void {
  try {
    localStorage.setItem(KEYS.deviceName, name);
  } catch {
    // Ignore
  }
}

export function loadDeviceRolePref(): DeviceRolePref | null {
  try {
    const v = localStorage.getItem(KEYS.deviceRole);
    return v === 'ipad' || v === 'mobile' ? v : null;
  } catch {
    return null;
  }
}

export function saveDeviceRolePref(role: DeviceRolePref): void {
  try {
    localStorage.setItem(KEYS.deviceRole, role);
  } catch {
    // Ignore
  }
}

export function loadPairedRoom(): string {
  try {
    const v = localStorage.getItem(KEYS.pairedRoom);
    return v && v.trim().length >= 3 ? v.trim().toUpperCase() : DEFAULT_LOCKED_ROOM;
  } catch {
    return DEFAULT_LOCKED_ROOM;
  }
}

export function savePairedRoom(roomId: string): void {
  try {
    localStorage.setItem(KEYS.pairedRoom, roomId.trim().toUpperCase() || DEFAULT_LOCKED_ROOM);
  } catch {
    // Ignore
  }
}

export function loadMobileGpsSharing(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.mobileGpsSharing);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveMobileGpsSharing(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.mobileGpsSharing, String(enabled));
  } catch {
    // Ignore
  }
}

export function loadSettings(): UserSettings {
  const defaults: UserSettings = {
    roomId: DEFAULT_LOCKED_ROOM,
    lang: 'th',
    themeMode: 'auto',
    speedLimitKmh: 90,
    voiceEnabled: true,
    ytApiKey: '',
  };
  try {
    const raw = localStorage.getItem(KEYS.settings);
    if (!raw) {
      localStorage.setItem(KEYS.settings, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw);
    if (!isObj(parsed)) {
      localStorage.removeItem(KEYS.settings);
      return defaults;
    }
    return {
      roomId:
        typeof parsed.roomId === 'string' && parsed.roomId.trim().length >= 3
          ? parsed.roomId.trim().toUpperCase()
          : defaults.roomId,
      lang: parsed.lang === 'en' ? 'en' : 'th',
      themeMode:
        parsed.themeMode === 'day' || parsed.themeMode === 'night' ? parsed.themeMode : 'auto',
      speedLimitKmh:
        isFiniteNum(parsed.speedLimitKmh) && parsed.speedLimitKmh >= 30 && parsed.speedLimitKmh <= 180
          ? parsed.speedLimitKmh
          : defaults.speedLimitKmh,
      voiceEnabled: typeof parsed.voiceEnabled === 'boolean' ? parsed.voiceEnabled : true,
      ytApiKey: typeof parsed.ytApiKey === 'string' ? parsed.ytApiKey : '',
    };
  } catch {
    try {
      localStorage.removeItem(KEYS.settings);
    } catch {
      // Ignore
    }
    return defaults;
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadParkingSpot(): ParkingSpot | null {
  try {
    const raw = localStorage.getItem(KEYS.parking);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isObj(parsed) || !isFiniteNum(parsed.lat) || !isFiniteNum(parsed.lng) || !isFiniteNum(parsed.savedAt)) {
      localStorage.removeItem(KEYS.parking);
      return null;
    }
    return { lat: parsed.lat, lng: parsed.lng, savedAt: parsed.savedAt };
  } catch {
    try {
      localStorage.removeItem(KEYS.parking);
    } catch {
      // Ignore
    }
    return null;
  }
}

export function saveParkingSpot(spot: ParkingSpot | null): void {
  try {
    if (!spot) localStorage.removeItem(KEYS.parking);
    else localStorage.setItem(KEYS.parking, JSON.stringify(spot));
  } catch {
    // Ignore
  }
}

export function loadFavorites(): SavedPlace[] {
  try {
    const raw = localStorage.getItem(KEYS.favorites);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      localStorage.removeItem(KEYS.favorites);
      return [];
    }
    return parsed.filter(
      (item): item is SavedPlace =>
        isObj(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        isFiniteNum(item.lat) &&
        isFiniteNum(item.lng) &&
        (item.kind === 'home' || item.kind === 'work' || item.kind === 'favorite')
    );
  } catch {
    try {
      localStorage.removeItem(KEYS.favorites);
    } catch {
      // Ignore
    }
    return [];
  }
}

export function saveFavorites(items: SavedPlace[]): void {
  try {
    localStorage.setItem(KEYS.favorites, JSON.stringify(items));
  } catch {
    // Ignore
  }
}

export function loadPersistedMusicState(): MusicState | null {
  try {
    const raw = localStorage.getItem(KEYS.musicState);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isObj(parsed) || !Array.isArray(parsed.queue) || !isObj(parsed.playback)) {
      localStorage.removeItem(KEYS.musicState);
      return null;
    }
    const queue = parsed.queue.filter(isValidQueueTrack);
    const history = Array.isArray(parsed.history) ? parsed.history.filter(isValidQueueTrack) : [];
    const currentTrack = isValidQueueTrack(parsed.playback.currentTrack)
      ? parsed.playback.currentTrack
      : null;

    // Always hydrate with isPlaying: false so UI matches Safari autoplay policy after reload
    return {
      queue,
      history,
      playback: {
        currentTrack,
        isPlaying: false,
        updatedAt: Date.now(),
      },
    };
  } catch {
    try {
      localStorage.removeItem(KEYS.musicState);
    } catch {
      // Ignore
    }
    return null;
  }
}

export function savePersistedMusicState(state: MusicState): void {
  try {
    localStorage.setItem(KEYS.musicState, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

export function loadPersistedRoute(): { route: ActiveRoute; currentStepIndex: number } | null {
  try {
    const raw = localStorage.getItem(KEYS.activeRoute);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !isObj(parsed) ||
      !isFiniteNum(parsed.savedAt) ||
      Date.now() - parsed.savedAt > ROUTE_TTL_MS ||
      !isValidActiveRoute(parsed.route)
    ) {
      localStorage.removeItem(KEYS.activeRoute);
      return null;
    }
    const stepIdx =
      isFiniteNum(parsed.currentStepIndex) &&
      parsed.currentStepIndex >= 0 &&
      parsed.currentStepIndex < parsed.route.steps.length
        ? parsed.currentStepIndex
        : 0;
    return { route: parsed.route, currentStepIndex: stepIdx };
  } catch {
    try {
      localStorage.removeItem(KEYS.activeRoute);
    } catch {
      // Ignore
    }
    return null;
  }
}

export function savePersistedRoute(route: ActiveRoute | null, currentStepIndex = 0): void {
  try {
    if (!route) {
      localStorage.removeItem(KEYS.activeRoute);
      return;
    }
    const envelope: PersistedRouteEnvelope = {
      route,
      currentStepIndex,
      savedAt: Date.now(),
    };
    localStorage.setItem(KEYS.activeRoute, JSON.stringify(envelope));
  } catch {
    // Ignore quota errors on large routes
  }
}

export function loadPersistedTrip(now = Date.now()): PersistedTrip {
  const fresh: PersistedTrip = {
    distanceMeters: 0,
    startedAt: now,
    maxSpeedKmh: 0,
    avgSpeedKmh: 0,
    updatedAt: now,
  };
  try {
    const raw = localStorage.getItem(KEYS.tripStats);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw);
    if (
      !isObj(parsed) ||
      !isFiniteNum(parsed.distanceMeters) ||
      !isFiniteNum(parsed.startedAt) ||
      !isFiniteNum(parsed.maxSpeedKmh)
    ) {
      localStorage.removeItem(KEYS.tripStats);
      return fresh;
    }
    const lastActive = isFiniteNum(parsed.updatedAt) ? parsed.updatedAt : parsed.startedAt;
    const sameDay =
      new Date(lastActive).toDateString() === new Date(now).toDateString();
    if (!sameDay || now - lastActive > TRIP_IDLE_TTL_MS) {
      localStorage.removeItem(KEYS.tripStats);
      return fresh;
    }
    return {
      distanceMeters: Math.max(0, parsed.distanceMeters),
      startedAt: parsed.startedAt,
      maxSpeedKmh: Math.max(0, parsed.maxSpeedKmh),
      avgSpeedKmh: isFiniteNum(parsed.avgSpeedKmh) ? Math.max(0, parsed.avgSpeedKmh) : 0,
      updatedAt: lastActive,
    };
  } catch {
    return fresh;
  }
}

export function savePersistedTrip(trip: PersistedTrip): void {
  try {
    localStorage.setItem(
      KEYS.tripStats,
      JSON.stringify({ ...trip, updatedAt: Date.now() })
    );
  } catch {
    // Ignore
  }
}

export function loadLastGps(): GpsPayload | null {
  try {
    const raw = localStorage.getItem(KEYS.lastGps);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isValidGpsPayload(parsed)) {
      localStorage.removeItem(KEYS.lastGps);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLastGps(gps: GpsPayload): void {
  try {
    localStorage.setItem(KEYS.lastGps, JSON.stringify(gps));
  } catch {
    // Ignore
  }
}

export function upsertSavedPlace(
  existing: SavedPlace[],
  input: {
    id?: string;
    name: string;
    lat: number;
    lng: number;
    address?: string;
    kind: 'home' | 'work' | 'favorite';
  },
  now = Date.now()
): SavedPlace[] {
  const cleanName = input.name.trim() || (input.kind === 'home' ? 'Home' : input.kind === 'work' ? 'Work' : 'Saved Place');
  if (input.kind === 'home' || input.kind === 'work') {
    const entry: SavedPlace = {
      id: `${input.kind}-${now}`,
      name: cleanName,
      lat: input.lat,
      lng: input.lng,
      address: input.address,
      kind: input.kind,
    };
    return [...existing.filter((f) => f.kind !== input.kind), entry];
  }

  const nearSameSpot = (a: SavedPlace) =>
    a.kind === 'favorite' &&
    Math.abs(a.lat - input.lat) < 0.00025 &&
    Math.abs(a.lng - input.lng) < 0.00025;

  const entry: SavedPlace = {
    id: input.id || `fav-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    lat: input.lat,
    lng: input.lng,
    address: input.address,
    kind: 'favorite',
  };

  const filtered = existing.filter(
    (item) => item.id !== entry.id && !nearSameSpot(item)
  );
  return [entry, ...filtered].slice(0, 30);
}

export function removeSavedPlace(existing: SavedPlace[], id: string): SavedPlace[] {
  return existing.filter((item) => item.id !== id);
}

export function renameSavedPlace(
  existing: SavedPlace[],
  id: string,
  nextName: string
): SavedPlace[] {
  const trimmed = nextName.trim();
  if (!trimmed) return existing;
  return existing.map((item) => (item.id === id ? { ...item, name: trimmed } : item));
}
