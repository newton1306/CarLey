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

export async function fetchNearbyPois(
  center: LatLng,
  category: PoiCategory,
  lang: 'th' | 'en',
  radiusMeters = 5000,
  signal?: AbortSignal
): Promise<PoiResult[]> {
  const query = `
    [out:json][timeout:10];
    (
      node["amenity"="${category}"](around:${radiusMeters},${center.lat},${center.lng});
      way["amenity"="${category}"](around:${radiusMeters},${center.lat},${center.lng});
    );
    out center 20;
  `;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Overpass timeout')), 10000);
  const onExternalAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  let resp: Response;
  try {
    resp = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: `data=${encodeURIComponent(query)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }

  if (!resp.ok) throw new Error(`Overpass error ${resp.status}`);
  const data = (await resp.json()) as {
    elements: Array<{
      id: number;
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  };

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

  return results.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 10);
}
