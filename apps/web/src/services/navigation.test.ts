import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodePolyline6,
  fetchRoute,
  formatDistance,
  formatDuration,
  formatManeuverInstruction,
} from './navigation';

describe('navigation formatting & Valhalla polyline6 fallback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formats distance and duration cleanly in Thai and English', () => {
    expect(formatDistance(245, 'th')).toBe('250 ม.');
    expect(formatDistance(1460, 'en')).toBe('1.5 km');
    expect(formatDuration(900, 'th')).toBe('15 นาที');
    expect(formatDuration(4500, 'en')).toBe('1h 15m');
    expect(formatManeuverInstruction('turn', 'left', 'Rama IV', 'th')).toContain('เลี้ยวซ้าย');
    expect(formatManeuverInstruction('arrive', undefined, '', 'en')).toBe('Arrive at destination');
  });

  it('decodes Valhalla 1e-6 precision polyline strings accurately', () => {
    // 1e-6 encoding for (13.75, 100.50) -> (13.76, 100.51)
    const encodeSigned = (val: number) => {
      let v = val < 0 ? ~(val << 1) : val << 1;
      let out = '';
      while (v >= 0x20) {
        out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
        v >>= 5;
      }
      out += String.fromCharCode(v + 63);
      return out;
    };
    const lat1 = 13_750_000;
    const lng1 = 100_500_000;
    const lat2 = 13_760_000;
    const lng2 = 100_510_000;
    const encoded =
      encodeSigned(lat1) + encodeSigned(lng1) + encodeSigned(lat2 - lat1) + encodeSigned(lng2 - lng1);

    const decoded = decodePolyline6(encoded);
    expect(decoded).toHaveLength(2);
    expect(decoded[0][0]).toBeCloseTo(100.5, 5);
    expect(decoded[0][1]).toBeCloseTo(13.75, 5);
    expect(decoded[1][0]).toBeCloseTo(100.51, 5);
    expect(decoded[1][1]).toBeCloseTo(13.76, 5);
  });

  it('falls back to Valhalla when OSRM fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('OSRM down', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            trip: {
              summary: { length: 3.2, time: 310 },
              legs: [
                {
                  shape: 'qykq@cbydE',
                  maneuvers: [
                    {
                      type: 10,
                      street_names: ['Sukhumvit'],
                      length: 3.2,
                      time: 310,
                      begin_shape_index: 0,
                    },
                  ],
                },
              ],
            },
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);

    const route = await fetchRoute(
      { lat: 13.75, lng: 100.5 },
      { id: 'dest', name: 'Asok', subtitle: 'BKK', lat: 13.74, lng: 100.56 }
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(route.totalDistanceMeters).toBeCloseTo(3200, 1);
    expect(route.steps[0].modifier).toBe('right');
    expect(route.steps[0].streetName).toBe('Sukhumvit');
  });
});
