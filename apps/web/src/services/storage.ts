import type { GpsPayload, MusicState } from '@car-dash/shared';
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

const KEYS = {
  settings: 'cardash_settings_v3',
  parking: 'cardash_parking_v1',
  favorites: 'cardash_favorites_v1',
  clientId: 'cardash_client_id_v1',
  deviceName: 'cardash_device_name_v1',
  deviceRole: 'cardash_device_role_v1',
  pairedRoom: 'cardash_paired_room_v1',
  mobileGpsSharing: 'cardash_mobile_gps_sharing_v1',
  musicState: 'cardash_music_state_v1',
  activeRoute: 'cardash_active_route_v1',
  tripStats: 'cardash_trip_stats_v1',
  lastGps: 'cardash_last_gps_v1',
};

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(KEYS.clientId);
    if (existing) return existing;
    const id = `dev_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(KEYS.clientId, id);
    return id;
  } catch {
    return `dev_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function detectDefaultDeviceName(): string {
  try {
    const saved = localStorage.getItem(KEYS.deviceName);
    if (saved) return saved;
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
    return localStorage.getItem(KEYS.pairedRoom) || DEFAULT_LOCKED_ROOM;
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
    // Default true on phone so primary GPS works automatically when opened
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
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return { ...defaults, ...parsed, roomId: parsed.roomId || DEFAULT_LOCKED_ROOM };
  } catch {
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
    return raw ? (JSON.parse(raw) as ParkingSpot) : null;
  } catch {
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
    return raw ? (JSON.parse(raw) as SavedPlace[]) : [];
  } catch {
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
    return raw ? (JSON.parse(raw) as MusicState) : null;
  } catch {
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

export function loadPersistedRoute(): ActiveRoute | null {
  try {
    const raw = localStorage.getItem(KEYS.activeRoute);
    return raw ? (JSON.parse(raw) as ActiveRoute) : null;
  } catch {
    return null;
  }
}

export function savePersistedRoute(route: ActiveRoute | null): void {
  try {
    if (!route) localStorage.removeItem(KEYS.activeRoute);
    else localStorage.setItem(KEYS.activeRoute, JSON.stringify(route));
  } catch {
    // Ignore
  }
}

export function loadPersistedTrip(): PersistedTrip {
  try {
    const raw = localStorage.getItem(KEYS.tripStats);
    if (raw) return JSON.parse(raw) as PersistedTrip;
  } catch {
    // Ignore
  }
  return { distanceMeters: 0, startedAt: Date.now(), maxSpeedKmh: 0, avgSpeedKmh: 0 };
}

export function savePersistedTrip(trip: PersistedTrip): void {
  try {
    localStorage.setItem(KEYS.tripStats, JSON.stringify(trip));
  } catch {
    // Ignore
  }
}

export function loadLastGps(): GpsPayload | null {
  try {
    const raw = localStorage.getItem(KEYS.lastGps);
    return raw ? (JSON.parse(raw) as GpsPayload) : null;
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
