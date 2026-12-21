import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCKED_ROOM,
  getOrCreateClientId,
  getOrCreateTabDeviceId,
  loadFavorites,
  loadParkingSpot,
  loadPersistedMusicState,
  loadPersistedRoute,
  loadPersistedTrip,
  loadSettings,
  removeSavedPlace,
  renameSavedPlace,
  saveFavorites,
  saveParkingSpot,
  savePersistedMusicState,
  savePersistedRoute,
  savePersistedTrip,
  saveSettings,
  upsertSavedPlace,
} from './storage';
import type { ActiveRoute } from './navigation';

function createStorageMock(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  };
}

describe('storage service guards & TTLs', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorageMock());
    vi.stubGlobal('sessionStorage', createStorageMock());
    vi.useRealTimers();
  });

  it('uses distinct per-tab deviceId via sessionStorage while keeping shared clientId', () => {
    const c1 = getOrCreateClientId();
    const c2 = getOrCreateClientId();
    expect(c1).toBe(c2);

    const d1 = getOrCreateTabDeviceId();
    expect(getOrCreateTabDeviceId()).toBe(d1);

    // Simulate opening a second tab (fresh sessionStorage, same localStorage)
    vi.stubGlobal('sessionStorage', createStorageMock());
    const d2 = getOrCreateTabDeviceId();
    expect(d2).not.toBe(d1);
    expect(getOrCreateClientId()).toBe(c1);
  });

  it('cleans corrupted JSON in settings, favorites, and parking spot', () => {
    localStorage.setItem('cardash_settings_v3', '{broken json');
    localStorage.setItem('cardash_favorites_v1', 'not-an-array');
    localStorage.setItem('cardash_parking_v1', '{"lat":"bad"}');

    const s = loadSettings();
    expect(s.roomId).toBe(DEFAULT_LOCKED_ROOM);
    expect(localStorage.getItem('cardash_settings_v3')).toBeNull();

    expect(loadFavorites()).toEqual([]);
    expect(localStorage.getItem('cardash_favorites_v1')).toBeNull();

    expect(loadParkingSpot()).toBeNull();
    expect(localStorage.getItem('cardash_parking_v1')).toBeNull();
  });

  it('hydrates music state with isPlaying forced to false after page reload', () => {
    savePersistedMusicState({
      queue: [],
      history: [],
      playback: {
        currentTrack: {
          id: 'trk-1',
          videoId: 'abc12345678',
          title: 'Track',
          artist: 'Artist',
          thumbnail: '',
          addedBy: 'iPad',
          votes: 0,
          votedBy: [],
          addedAt: 1000,
        },
        isPlaying: true,
        updatedAt: 1000,
      },
    });
    const hydrated = loadPersistedMusicState();
    expect(hydrated?.playback.currentTrack?.videoId).toBe('abc12345678');
    expect(hydrated?.playback.isPlaying).toBe(false);
  });

  it('persists route with currentStepIndex and expires routes older than 6 hours', () => {
    const baseTime = new Date('2026-12-21T10:00:00Z').getTime();
    vi.useFakeTimers();
    vi.setSystemTime(baseTime);

    const dummySteps = Array.from({ length: 5 }, (_, idx) => ({
      instructionTh: `ขั้นที่ ${idx}`,
      instructionEn: `Step ${idx}`,
      maneuverType: 'turn',
      streetName: 'Sukhumvit',
      distanceMeters: 1000,
      durationSeconds: 120,
      location: [100.5 + idx * 0.01, 13.75] as [number, number],
    }));

    const sampleRoute: ActiveRoute = {
      destination: { id: 'd1', name: 'Central', subtitle: 'BKK', lat: 13.75, lng: 100.54 },
      geometry: {
        type: 'LineString',
        coordinates: [
          [100.5, 13.75],
          [100.54, 13.75],
        ],
      },
      coordinates: [
        [100.5, 13.75],
        [100.54, 13.75],
      ],
      totalDistanceMeters: 5200,
      totalDurationSeconds: 600,
      steps: dummySteps,
    };

    savePersistedRoute(sampleRoute, 3);
    const loaded = loadPersistedRoute();
    expect(loaded?.route.destination.name).toBe('Central');
    expect(loaded?.currentStepIndex).toBe(3);

    // Advance 7 hours -> should auto-expire
    vi.setSystemTime(baseTime + 7 * 60 * 60 * 1000);
    expect(loadPersistedRoute()).toBeNull();
  });

  it('resets trip computer across calendar days or after 10 hours', () => {
    const morning = new Date('2026-12-21T08:00:00Z').getTime();
    vi.useFakeTimers();
    vi.setSystemTime(morning);

    savePersistedTrip({
      distanceMeters: 12000,
      startedAt: morning,
      maxSpeedKmh: 95,
      avgSpeedKmh: 50,
    });
    expect(loadPersistedTrip().distanceMeters).toBe(12000);

    // Next day
    const nextDay = new Date('2026-12-22T01:00:00Z').getTime();
    vi.setSystemTime(nextDay);
    const reset = loadPersistedTrip();
    expect(reset.distanceMeters).toBe(0);
    expect(reset.maxSpeedKmh).toBe(0);
  });

  it('round-trips valid settings, favorites, and parking spot', () => {
    saveSettings({
      themeMode: 'night',
      lang: 'en',
      speedLimitKmh: 110,
      voiceEnabled: false,
      roomId: 'ROOM9',
      ytApiKey: 'AIza123',
    });
    expect(loadSettings()).toEqual({
      themeMode: 'night',
      lang: 'en',
      speedLimitKmh: 110,
      voiceEnabled: false,
      roomId: 'ROOM9',
      ytApiKey: 'AIza123',
    });

    saveFavorites([{ id: 'h1', name: 'Home', lat: 13.7, lng: 100.5, kind: 'home' }]);
    expect(loadFavorites()).toHaveLength(1);

    saveParkingSpot({ lat: 13.7, lng: 100.5, savedAt: 12345 });
    expect(loadParkingSpot()?.savedAt).toBe(12345);
  });

  it('upserts, renames, and removes custom saved places while keeping single home/work', () => {
    let list = upsertSavedPlace([], {
      name: 'บ้านหลังแรก',
      lat: 13.7,
      lng: 100.5,
      kind: 'home',
    }, 100);
    list = upsertSavedPlace(list, {
      name: 'บ้านใหม่',
      lat: 13.71,
      lng: 100.51,
      kind: 'home',
    }, 200);
    expect(list.filter((p) => p.kind === 'home')).toHaveLength(1);
    expect(list[0].name).toBe('บ้านใหม่');

    list = upsertSavedPlace(list, {
      name: 'ร้านกาแฟประจำ',
      lat: 13.74,
      lng: 100.54,
      address: 'Sukhumvit',
      kind: 'favorite',
    }, 300);
    list = upsertSavedPlace(list, {
      name: 'บ้านแฟน',
      lat: 13.75,
      lng: 100.55,
      kind: 'favorite',
    }, 400);
    expect(list).toHaveLength(3);

    const cafe = list.find((p) => p.name === 'ร้านกาแฟประจำ')!;
    list = renameSavedPlace(list, cafe.id, 'คาเฟ่ลับ');
    expect(list.find((p) => p.id === cafe.id)?.name).toBe('คาเฟ่ลับ');

    list = removeSavedPlace(list, cafe.id);
    expect(list.some((p) => p.id === cafe.id)).toBe(false);
    expect(list).toHaveLength(2);
  });
});
