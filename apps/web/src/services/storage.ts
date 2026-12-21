import type { Language } from '../i18n';

export type ThemeMode = 'auto' | 'day' | 'night';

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
  note?: string;
}

export interface UserSettings {
  roomId: string;
  lang: Language;
  themeMode: ThemeMode;
  speedLimitKmh: number;
  voiceEnabled: boolean;
}

const KEYS = {
  settings: 'cardash_settings_v1',
  parking: 'cardash_parking_v1',
  favorites: 'cardash_favorites_v1',
  clientId: 'cardash_client_id_v1',
};

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(KEYS.clientId);
    if (existing) return existing;
    const id = `c_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(KEYS.clientId, id);
    return id;
  } catch {
    return `c_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function loadSettings(): UserSettings {
  const defaults: UserSettings = {
    roomId: generateRoomCode(),
    lang: 'th',
    themeMode: 'auto',
    speedLimitKmh: 90,
    voiceEnabled: true,
  };
  try {
    const raw = localStorage.getItem(KEYS.settings);
    if (!raw) {
      localStorage.setItem(KEYS.settings, JSON.stringify(defaults));
      return defaults;
    }
    return { ...defaults, ...(JSON.parse(raw) as Partial<UserSettings>) };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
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
