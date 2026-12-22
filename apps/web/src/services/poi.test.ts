import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchNearbyPois } from './poi';

describe('fetchNearbyPois', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back cleanly to Nominatim bounded search when Overpass fails or returns HTML', async () => {
    const fetchMock = vi
      .fn()
      // 1) Primary Overpass fails 504
      .mockResolvedValueOnce({ ok: false, status: 504, headers: new Headers() })
      // 2) Secondary Overpass returns HTML rate-limit notice with status 200
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
        json: async () => {
          throw new Error('Unexpected token <');
        },
      })
      // 3) Nominatim returns localized nearby fuel stations
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [
          {
            place_id: 1,
            osm_type: 'node',
            osm_id: 101,
            name: 'ปตท. ไกลกว่า',
            lat: '13.78',
            lon: '100.52',
          },
          {
            place_id: 2,
            osm_type: 'node',
            osm_id: 102,
            name: 'บางจาก ใกล้สุด',
            lat: '13.757',
            lon: '100.502',
          },
        ],
      });

    vi.stubGlobal('fetch', fetchMock);

    const results = await fetchNearbyPois({ lat: 13.7563, lng: 100.5018 }, 'fuel', 'th');
    expect(results).toHaveLength(2);
    expect(results[0].name).toBe('บางจาก ใกล้สุด');
    expect(results[1].name).toBe('ปตท. ไกลกว่า');
    expect(results[0].distanceMeters).toBeLessThan(results[1].distanceMeters);
  });
});
