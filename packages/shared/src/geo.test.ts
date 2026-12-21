import { describe, expect, it } from 'vitest';
import {
  computeBearing,
  distanceToPolylineMeters,
  extractYouTubeVideoId,
  haversineDistanceMeters,
} from './geo.js';

describe('geo & YouTube utilities', () => {
  it('computes haversine distance accurately', () => {
    const bangkok = { lat: 13.7563, lng: 100.5018 };
    const nearby = { lat: 13.7653, lng: 100.5018 }; // ~1 km north
    const dist = haversineDistanceMeters(bangkok, nearby);
    expect(dist).toBeGreaterThan(950);
    expect(dist).toBeLessThan(1050);
  });

  it('computes bearing north ~0 and east ~90', () => {
    const a = { lat: 13.75, lng: 100.5 };
    expect(computeBearing(a, { lat: 13.76, lng: 100.5 })).toBeCloseTo(0, 0);
    expect(computeBearing(a, { lat: 13.75, lng: 100.51 })).toBeCloseTo(90, 0);
  });

  it('computes distance to polyline for off-route detection', () => {
    const line: [number, number][] = [
      [100.5, 13.75],
      [100.51, 13.75],
    ];
    const onLine = distanceToPolylineMeters({ lat: 13.75, lng: 100.505 }, line);
    const offLine = distanceToPolylineMeters({ lat: 13.751, lng: 100.505 }, line); // ~111m north
    expect(onLine).toBeLessThan(1);
    expect(offLine).toBeGreaterThan(100);
    expect(offLine).toBeLessThan(120);
  });

  it('extracts YouTube video IDs from youtube, music.youtube, youtu.be, and shorts', () => {
    expect(extractYouTubeVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc')).toBe(
      'dQw4w9WgXcQ'
    );
    expect(extractYouTubeVideoId('https://youtu.be/9bZkp7q19f0?t=10')).toBe('9bZkp7q19f0');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(extractYouTubeVideoId('not-a-valid-url')).toBeNull();
  });
});
