import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import type { GpsPayload } from '@car-dash/shared';
import { DEFAULT_CENTER, MAP_STYLES } from '../config';
import type { ActiveRoute } from '../services/navigation';
import type { PoiResult } from '../services/poi';
import type { ParkingSpot } from '../services/storage';

interface FullscreenMapProps {
  isDark: boolean;
  gps: GpsPayload | null;
  followCar: boolean;
  onUserDrag: () => void;
  route: ActiveRoute | null;
  pois: PoiResult[];
  parkingSpot: ParkingSpot | null;
  leftCardOpen: boolean;
  rightCardOpen: boolean;
  onSelectPoi?: (poi: PoiResult) => void;
}

export function FullscreenMap({
  isDark,
  gps,
  followCar,
  onUserDrag,
  route,
  pois,
  parkingSpot,
  leftCardOpen,
  rightCardOpen,
  onSelectPoi,
}: FullscreenMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const carMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const parkingMarkerRef = useRef<maplibregl.Marker | null>(null);
  const poiMarkersRef = useRef<maplibregl.Marker[]>([]);
  const currentStyleRef = useRef<'day' | 'night'>(isDark ? 'night' : 'day');
  const styleLoadedRef = useRef(false);

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialStyle = isDark ? MAP_STYLES.night : MAP_STYLES.day;
    currentStyleRef.current = isDark ? 'night' : 'day';

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: initialStyle,
      center: [gps?.lng ?? DEFAULT_CENTER.lng, gps?.lat ?? DEFAULT_CENTER.lat],
      zoom: 15.5,
      pitch: 45,
      bearing: gps?.heading ?? 0,
      attributionControl: false,
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const handleDragStart = () => onUserDrag();
    map.on('dragstart', handleDragStart);
    map.on('wheel', handleDragStart);

    const ensureRouteLayer = () => {
      if (map.getSource('active-route')) return;
      map.addSource('active-route', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [],
        },
      });
      map.addLayer({
        id: 'active-route-casing',
        type: 'line',
        source: 'active-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#0369a1',
          'line-width': 11,
          'line-opacity': 0.85,
        },
      });
      map.addLayer({
        id: 'active-route-line',
        type: 'line',
        source: 'active-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#38bdf8',
          'line-width': 6,
          'line-opacity': 0.95,
        },
      });
    };

    map.on('style.load', () => {
      styleLoadedRef.current = true;
      ensureRouteLayer();
    });

    // Build custom car navigation puck element
    const el = document.createElement('div');
    el.className = 'relative flex items-center justify-center w-12 h-12';
    el.innerHTML = `
      <div style="position:absolute;inset:0;border-radius:9999px;background:rgba(56,189,248,0.28);animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></div>
      <div style="width:36px;height:36px;border-radius:9999px;background:#0284c7;border:3px solid #fff;box-shadow:0 4px 16px rgba(2,132,199,0.7);display:flex;align-items:center;justify-content:center;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#ffffff">
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
        </svg>
      </div>
    `;

    carMarkerRef.current = new maplibregl.Marker({
      element: el,
      rotationAlignment: 'map',
      pitchAlignment: 'map',
    })
      .setLngLat([gps?.lng ?? DEFAULT_CENTER.lng, gps?.lat ?? DEFAULT_CENTER.lat])
      .addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      carMarkerRef.current = null;
    };
  }, []);

  // Switch Day / Night OpenFreeMap style dynamically
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const nextKey = isDark ? 'night' : 'day';
    if (currentStyleRef.current === nextKey) return;
    currentStyleRef.current = nextKey;
    styleLoadedRef.current = false;
    map.setStyle(MAP_STYLES[nextKey]);
  }, [isDark]);

  // Update car marker position & smooth follow camera with dynamic card padding
  useEffect(() => {
    const map = mapRef.current;
    const marker = carMarkerRef.current;
    if (!map || !marker || !gps) return;

    marker.setLngLat([gps.lng, gps.lat]);
    if (typeof gps.heading === 'number' && !Number.isNaN(gps.heading)) {
      marker.setRotation(gps.heading);
    }

    if (followCar) {
      map.easeTo({
        center: [gps.lng, gps.lat],
        bearing: typeof gps.heading === 'number' && !Number.isNaN(gps.heading) ? gps.heading : map.getBearing(),
        pitch: 50,
        zoom: Math.max(map.getZoom(), 15.8),
        padding: {
          left: leftCardOpen ? 290 : 20,
          right: rightCardOpen ? 310 : 20,
          top: 90,
          bottom: 24,
        },
        duration: 750,
      });
    }
  }, [gps, followCar, leftCardOpen, rightCardOpen]);

  // Sync active route GeoJSON & destination pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyRoute = () => {
      const src = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      if (!route) {
        src.setData({ type: 'FeatureCollection', features: [] });
      } else {
        src.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: route.geometry,
            },
          ],
        });
      }
    };

    if (styleLoadedRef.current) {
      applyRoute();
    } else {
      map.once('style.load', applyRoute);
    }

    if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }

    if (route) {
      const destEl = document.createElement('div');
      destEl.innerHTML = `<div style="width:28px;height:28px;border-radius:9999px;background:#ef4444;border:3px solid #fff;box-shadow:0 4px 12px rgba(239,68,68,0.6);"></div>`;
      destMarkerRef.current = new maplibregl.Marker({ element: destEl })
        .setLngLat([route.destination.lng, route.destination.lat])
        .addTo(map);
    }
  }, [route, isDark]);

  // Sync parking pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (parkingMarkerRef.current) {
      parkingMarkerRef.current.remove();
      parkingMarkerRef.current = null;
    }

    if (parkingSpot) {
      const pEl = document.createElement('div');
      pEl.innerHTML = `<div style="width:30px;height:30px;border-radius:8px;background:#f59e0b;color:#0f172a;font-weight:800;font-size:16px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.4);">P</div>`;
      parkingMarkerRef.current = new maplibregl.Marker({ element: pEl })
        .setLngLat([parkingSpot.lng, parkingSpot.lat])
        .addTo(map);
    }
  }, [parkingSpot]);

  // Sync nearby POI markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of poiMarkersRef.current) m.remove();
    poiMarkersRef.current = [];

    for (const poi of pois) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = poi.name;
      btn.style.cssText =
        'padding:4px 8px;border-radius:9999px;background:#10b981;color:#fff;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.35);cursor:pointer;white-space:nowrap;';
      btn.textContent = poi.name.slice(0, 18);
      btn.onclick = () => onSelectPoi?.(poi);

      const marker = new maplibregl.Marker({ element: btn })
        .setLngLat([poi.lng, poi.lat])
        .addTo(map);
      poiMarkersRef.current.push(marker);
    }
  }, [pois, onSelectPoi]);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-0 w-screen h-screen"
      aria-label="Fullscreen Navigation Map"
    />
  );
}
