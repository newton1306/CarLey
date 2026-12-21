import type { LatLng } from '@car-dash/shared';
import type { Language } from '../i18n';

export interface PlaceSuggestion {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
}

export interface RouteStep {
  instructionTh: string;
  instructionEn: string;
  maneuverType: string;
  modifier?: string;
  streetName: string;
  distanceMeters: number;
  durationSeconds: number;
  location: [number, number]; // [lng, lat]
}

export interface RouteGeometry {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface ActiveRoute {
  destination: PlaceSuggestion;
  geometry: RouteGeometry;
  coordinates: [number, number][]; // [lng, lat][]
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  steps: RouteStep[];
}

export function formatDistance(meters: number, lang: Language): string {
  if (meters < 1000) {
    const rounded = Math.max(10, Math.round(meters / 10) * 10);
    return lang === 'th' ? `${rounded} ม.` : `${rounded} m`;
  }
  const km = meters / 1000;
  const formatted = km >= 10 ? km.toFixed(0) : km.toFixed(1);
  return lang === 'th' ? `${formatted} กม.` : `${formatted} km`;
}

export function formatDuration(seconds: number, lang: Language): string {
  const totalMin = Math.max(1, Math.round(seconds / 60));
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs === 0) return lang === 'th' ? `${mins} นาที` : `${mins} min`;
  return lang === 'th' ? `${hrs} ชม. ${mins} นาที` : `${hrs}h ${mins}m`;
}

export function formatManeuverInstruction(
  type: string,
  modifier: string | undefined,
  streetName: string,
  lang: Language
): string {
  const road = streetName ? (lang === 'th' ? ` เข้าสู่ ${streetName}` : ` onto ${streetName}`) : '';

  if (lang === 'th') {
    if (type === 'arrive') return 'ถึงจุดหมายปลายทางแล้ว';
    if (type === 'depart') return `ออกเดินทาง${road}`;
    if (type === 'roundabout' || type === 'rotary') return `เข้าวงเวียน${road}`;
    switch (modifier) {
      case 'left':
        return `เลี้ยวซ้าย${road}`;
      case 'sharp left':
        return `เลี้ยวซ้ายหักศอก${road}`;
      case 'slight left':
        return `เบี่ยงซ้าย${road}`;
      case 'right':
        return `เลี้ยวขวา${road}`;
      case 'sharp right':
        return `เลี้ยวขวาหักศอก${road}`;
      case 'slight right':
        return `เบี่ยงขวา${road}`;
      case 'uturn':
        return `กลับรถ${road}`;
      default:
        return `ตรงไป${road}`;
    }
  }

  if (type === 'arrive') return 'Arrive at destination';
  if (type === 'depart') return `Head out${road}`;
  if (type === 'roundabout' || type === 'rotary') return `Enter roundabout${road}`;
  switch (modifier) {
    case 'left':
      return `Turn left${road}`;
    case 'sharp left':
      return `Sharp left${road}`;
    case 'slight left':
      return `Keep left${road}`;
    case 'right':
      return `Turn right${road}`;
    case 'sharp right':
      return `Sharp right${road}`;
    case 'slight right':
      return `Keep right${road}`;
    case 'uturn':
      return `Make a U-turn${road}`;
    default:
      return `Continue straight${road}`;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 9000,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Request timeout')), timeoutMs);
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export function decodePolyline6(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lng / 1e6, lat / 1e6]);
  }
  return coords;
}

export async function searchPlaces(
  query: string,
  near?: LatLng,
  signal?: AbortSignal
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  // Primary: Photon (komoot) — fast OSM autocomplete, no API key
  try {
    const nearParams = near ? `&lat=${near.lat}&lon=${near.lng}` : '';
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=7${nearParams}`;
    const resp = await fetchWithTimeout(url, {}, 8000, signal);
    if (resp.ok) {
      const json = (await resp.json()) as {
        features: Array<{
          geometry: { coordinates: [number, number] };
          properties: {
            osm_id?: number;
            name?: string;
            street?: string;
            city?: string;
            state?: string;
            country?: string;
          };
        }>;
      };
      const items = (json.features ?? [])
        .filter(
          (f) =>
            f.geometry?.coordinates?.length === 2 &&
            Number.isFinite(f.geometry.coordinates[0]) &&
            Number.isFinite(f.geometry.coordinates[1])
        )
        .map((f, idx) => {
          const p = f.properties;
          const name = p.name || p.street || trimmed;
          const parts = [p.street, p.city, p.state, p.country].filter(
            (x) => x && x !== name
          );
          return {
            id: `photon-${p.osm_id ?? idx}-${idx}`,
            name,
            subtitle: parts.join(', '),
            lng: f.geometry.coordinates[0],
            lat: f.geometry.coordinates[1],
          };
        });
      if (items.length > 0) return items;
    }
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw err;
    }
    // Fallback to Nominatim
  }

  // Fallback: Nominatim
  const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(trimmed)}&limit=6`;
  const resp = await fetchWithTimeout(nomUrl, {}, 8000, signal);
  if (!resp.ok) throw new Error(`Geocoding error ${resp.status}`);
  const list = (await resp.json()) as Array<{
    place_id: number;
    display_name: string;
    lat: string;
    lon: string;
  }>;
  return list
    .map((item) => {
      const [first, ...rest] = item.display_name.split(',');
      return {
        id: `nom-${item.place_id}`,
        name: first.trim(),
        subtitle: rest.join(',').trim(),
        lat: Number(item.lat),
        lng: Number(item.lon),
      };
    })
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng));
}

interface OsrmResponse {
  code: string;
  routes: Array<{
    distance: number;
    duration: number;
    geometry: RouteGeometry;
    legs: Array<{
      steps: Array<{
        name: string;
        distance: number;
        duration: number;
        maneuver: {
          type: string;
          modifier?: string;
          location: [number, number];
        };
      }>;
    }>;
  }>;
}

interface ValhallaResponse {
  trip?: {
    summary: { length: number; time: number };
    legs: Array<{
      shape: string;
      maneuvers: Array<{
        type: number;
        instruction?: string;
        street_names?: string[];
        length: number;
        time: number;
        begin_shape_index: number;
      }>;
    }>;
  };
}

function mapValhallaManeuver(typeNum: number): { type: string; modifier?: string } {
  switch (typeNum) {
    case 1:
    case 2:
    case 3:
      return { type: 'depart' };
    case 4:
    case 5:
    case 6:
      return { type: 'arrive' };
    case 9:
      return { type: 'turn', modifier: 'slight right' };
    case 10:
      return { type: 'turn', modifier: 'right' };
    case 11:
      return { type: 'turn', modifier: 'sharp right' };
    case 12:
    case 13:
      return { type: 'turn', modifier: 'uturn' };
    case 14:
      return { type: 'turn', modifier: 'sharp left' };
    case 15:
      return { type: 'turn', modifier: 'left' };
    case 16:
      return { type: 'turn', modifier: 'slight left' };
    case 26:
    case 27:
      return { type: 'roundabout' };
    default:
      return { type: 'continue', modifier: 'straight' };
  }
}

async function fetchValhallaRoute(
  from: LatLng,
  destination: PlaceSuggestion,
  signal?: AbortSignal
): Promise<ActiveRoute> {
  const payload = {
    locations: [
      { lat: from.lat, lon: from.lng },
      { lat: destination.lat, lon: destination.lng },
    ],
    costing: 'auto',
    directions_options: { units: 'kilometers' },
  };
  const url = `https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(payload))}`;
  const resp = await fetchWithTimeout(url, {}, 9000, signal);
  if (!resp.ok) throw new Error(`Valhalla routing error ${resp.status}`);
  const data = (await resp.json()) as ValhallaResponse;
  const leg = data.trip?.legs?.[0];
  if (!data.trip || !leg?.shape) {
    throw new Error('No driving route found');
  }

  const coordinates = decodePolyline6(leg.shape);
  const steps: RouteStep[] = (leg.maneuvers ?? []).map((m) => {
    const mapped = mapValhallaManeuver(m.type);
    const streetName = m.street_names?.[0] ?? '';
    const loc = coordinates[m.begin_shape_index] ?? [destination.lng, destination.lat];
    return {
      instructionTh: formatManeuverInstruction(mapped.type, mapped.modifier, streetName, 'th'),
      instructionEn: formatManeuverInstruction(mapped.type, mapped.modifier, streetName, 'en'),
      maneuverType: mapped.type,
      modifier: mapped.modifier,
      streetName,
      distanceMeters: (m.length ?? 0) * 1000,
      durationSeconds: m.time ?? 0,
      location: loc,
    };
  });

  return {
    destination,
    geometry: { type: 'LineString', coordinates },
    coordinates,
    totalDistanceMeters: (data.trip.summary.length ?? 0) * 1000,
    totalDurationSeconds: data.trip.summary.time ?? 0,
    steps,
  };
}

export async function fetchRoute(
  from: LatLng,
  destination: PlaceSuggestion,
  signal?: AbortSignal
): Promise<ActiveRoute> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${destination.lng},${destination.lat}?steps=true&geometries=geojson&overview=full`;
    const resp = await fetchWithTimeout(url, {}, 9000, signal);
    if (!resp.ok) throw new Error(`OSRM routing error ${resp.status}`);
    const data = (await resp.json()) as OsrmResponse;
    if (data.code !== 'Ok' || !data.routes?.length) {
      throw new Error('No driving route found');
    }

    const route = data.routes[0];
    const rawSteps = route.legs[0]?.steps ?? [];
    const steps: RouteStep[] = rawSteps.map((s) => ({
      instructionTh: formatManeuverInstruction(s.maneuver.type, s.maneuver.modifier, s.name, 'th'),
      instructionEn: formatManeuverInstruction(s.maneuver.type, s.maneuver.modifier, s.name, 'en'),
      maneuverType: s.maneuver.type,
      modifier: s.maneuver.modifier,
      streetName: s.name,
      distanceMeters: s.distance,
      durationSeconds: s.duration,
      location: s.maneuver.location,
    }));

    return {
      destination,
      geometry: route.geometry,
      coordinates: route.geometry.coordinates as [number, number][],
      totalDistanceMeters: route.distance,
      totalDurationSeconds: route.duration,
      steps,
    };
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw err;
    }
    return fetchValhallaRoute(from, destination, signal);
  }
}

export function getGoogleMapsUrl(dest: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}&travelmode=driving`;
}

export function getAppleMapsUrl(dest: LatLng): string {
  return `https://maps.apple.com/?daddr=${dest.lat},${dest.lng}&dirflg=d`;
}
