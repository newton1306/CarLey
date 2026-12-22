import { haversineDistanceMeters, type LatLng } from '@car-dash/shared';

export type PoiCategory = 'fuel' | 'charging_station' | 'restaurant' | 'hospital';

export interface PoiResult {
  id: string;
  name: string;
  category: PoiCategory;
  lat: number;
  lng: number;
  distanceMeters: number;
  brand?: string;
}

const DEFAULT_NAMES: Record<PoiCategory, { th: string; en: string }> = {
  fuel: { th: 'สถานีบริการน้ำมัน', en: 'Gas Station' },
  charging_station: { th: 'จุดชาร์จ EV', en: 'EV Charger' },
  restaurant: { th: 'ร้านอาหาร', en: 'Restaurant' },
  hospital: { th: 'โรงพยาบาล', en: 'Hospital' },
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

async function fetchFromOverpass(
  endpoint: string,
  query: string,
  center: LatLng,
  category: PoiCategory,
  lang: 'th' | 'en',
  signal?: AbortSignal
): Promise<PoiResult[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Overpass timeout')), 6000);
  const onExternalAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      body: `data=${encodeURIComponent(query)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: controller.signal,
    });
    if (!resp.ok) return null;

    // Guard against HTML rate-limit/error responses with HTTP 200
    const contentType = resp.headers?.get?.('content-type') || '';
    if (contentType && contentType.includes('text/html')) {
      return null;
    }

    const data = (await resp.json()) as {
      elements?: Array<{
        id: number;
        type: string;
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    };
    if (!Array.isArray(data?.elements)) return null;

    const results: PoiResult[] = [];
    for (const el of data.elements) {
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      if (typeof lat !== 'number' || typeof lng !== 'number') continue;

      const tags = el.tags ?? {};
      const name =
        (lang === 'th' ? tags['name:th'] : tags['name:en']) ||
        tags.name ||
        tags.brand ||
        DEFAULT_NAMES[category][lang];

      results.push({
        id: `${el.type}-${el.id}`,
        name,
        category,
        lat,
        lng,
        brand: tags.brand,
        distanceMeters: haversineDistanceMeters(center, { lat, lng }),
      });
    }
    return results;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function fetchFromNominatim(
  center: LatLng,
  category: PoiCategory,
  lang: 'th' | 'en',
  radiusMeters: number,
  signal?: AbortSignal
): Promise<PoiResult[]> {
  const latDelta = radiusMeters / 111320;
  const cosLat = Math.max(0.2, Math.cos((center.lat * Math.PI) / 180));
  const lngDelta = radiusMeters / (111320 * cosLat);

  const west = (center.lng - lngDelta).toFixed(5);
  const east = (center.lng + lngDelta).toFixed(5);
  const north = (center.lat + latDelta).toFixed(5);
  const south = (center.lat - latDelta).toFixed(5);

  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2` +
    `&q=${encodeURIComponent(`[amenity=${category}]`)}` +
    `&viewbox=${west},${north},${east},${south}&bounded=1&limit=25`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Nominatim POI timeout')), 7000);
  const onExternalAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const resp = await fetch(url, {
      headers: { 'Accept-Language': lang === 'th' ? 'th,en' : 'en,th' },
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`Nominatim POI error ${resp.status}`);
    const items = (await resp.json()) as Array<{
      place_id: number | string;
      osm_type?: string;
      osm_id?: number;
      name?: string;
      display_name?: string;
      lat: string;
      lon: string;
    }>;
    if (!Array.isArray(items)) return [];

    const results: PoiResult[] = [];
    for (const item of items) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const firstSegment = item.display_name?.split(',')[0]?.trim();
      const name = item.name?.trim() || firstSegment || DEFAULT_NAMES[category][lang];
      const dist = haversineDistanceMeters(center, { lat, lng });

      results.push({
        id: `${item.osm_type || 'osm'}-${item.osm_id ?? item.place_id}`,
        name,
        category,
        lat,
        lng,
        distanceMeters: dist,
      });
    }
    return results;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function fetchNearbyPois(
  center: LatLng,
  category: PoiCategory,
  lang: 'th' | 'en',
  radiusMeters = 5000,
  signal?: AbortSignal
): Promise<PoiResult[]> {
  const query = `
    [out:json][timeout:8];
    (
      node["amenity"="${category}"](around:${radiusMeters},${center.lat},${center.lng});
      way["amenity"="${category}"](around:${radiusMeters},${center.lat},${center.lng});
    );
    out center 20;
  `;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    const overpassResults = await fetchFromOverpass(endpoint, query, center, category, lang, signal);
    if (overpassResults && overpassResults.length > 0) {
      return overpassResults.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 10);
    }
  }

  // Reliable fallback via Nominatim OSM tag bounding box search
  const fallback = await fetchFromNominatim(center, category, lang, radiusMeters, signal);
  return fallback.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 10);
}
