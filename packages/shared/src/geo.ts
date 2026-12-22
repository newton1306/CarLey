export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6371000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Great-circle distance in meters between two coordinates.
 */
export function haversineDistanceMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Compute bearing in degrees [0, 360) from a to b.
 */
export function computeBearing(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Shortest distance in meters from a point P to a line segment AB (local equirectangular projection).
 */
export function distanceToSegmentMeters(p: LatLng, a: LatLng, b: LatLng): number {
  const refLat = toRad((a.lat + b.lat) / 2);
  const mPerDegLat = 111132.92;
  const mPerDegLng = 111412.84 * Math.cos(refLat);

  const px = (p.lng - a.lng) * mPerDegLng;
  const py = (p.lat - a.lat) * mPerDegLat;
  const bx = (b.lng - a.lng) * mPerDegLng;
  const by = (b.lat - a.lat) * mPerDegLat;

  const lenSq = bx * bx + by * by;
  if (lenSq === 0) return Math.hypot(px, py);

  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Shortest distance in meters from point P to a polyline ([lng, lat][]).
 */
export function distanceToPolylineMeters(p: LatLng, coordsLngLat: [number, number][]): number {
  if (coordsLngLat.length === 0) return Infinity;
  if (coordsLngLat.length === 1) {
    return haversineDistanceMeters(p, { lat: coordsLngLat[0][1], lng: coordsLngLat[0][0] });
  }
  let min = Infinity;
  for (let i = 0; i < coordsLngLat.length - 1; i++) {
    const d = distanceToSegmentMeters(
      p,
      { lat: coordsLngLat[i][1], lng: coordsLngLat[i][0] },
      { lat: coordsLngLat[i + 1][1], lng: coordsLngLat[i + 1][0] }
    );
    if (d < min) min = d;
  }
  return min;
}

function extractUrlFromText(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  if (match) return match[0];
  return trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
}

/**
 * Extracts YouTube 11-char video ID from youtube.com, music.youtube.com, youtu.be, shorts, or raw ID.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(extractUrlFromText(trimmed));
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'm.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extracts YouTube / YouTube Music playlist ID from playlist/watch/youtu.be/browse URLs (or share text) or bare playlist IDs.
 */
export function extractYouTubePlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (/^(PL|OLAK5uy_|UU|FL|LL|RDCLAK5uy_)[a-zA-Z0-9_-]{6,128}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(extractUrlFromText(trimmed));
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (
      host === 'youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtu.be'
    ) {
      const list = url.searchParams.get('list');
      if (list && /^[a-zA-Z0-9_-]{6,128}$/.test(list)) {
        return list;
      }
      // YouTube Music share/browse playlist URLs: music.youtube.com/browse/VLPL...
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] === 'browse' && parts[1] && parts[1].startsWith('VL')) {
        const stripped = parts[1].slice(2);
        if (/^[a-zA-Z0-9_-]{6,128}$/.test(stripped)) {
          return stripped;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}
