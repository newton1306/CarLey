import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import { computeBearing, haversineDistanceMeters, type GpsPayload } from '@car-dash/shared';
import { DEFAULT_CENTER, MAP_STYLES } from '../config';
import type { ActiveRoute } from '../services/navigation';
import type { PoiResult } from '../services/poi';
import type { ParkingSpot } from '../services/storage';

export const DEFAULT_MAP_ZOOM = 15.5;

interface FullscreenMapProps {
  isDark: boolean;
  gps: GpsPayload | null;
  followCar: boolean;
  recenterTrigger?: number;
  onUserDrag: () => void;
  route: ActiveRoute | null;
  pois: PoiResult[];
  parkingSpot: ParkingSpot | null;
  leftCardOpen: boolean;
  rightCardOpen: boolean;
  onSelectPoi?: (poi: PoiResult) => void;
}

function shortestAngleDiff(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

function smoothAngle(prevDeg: number, targetDeg: number, alpha = 0.35): number {
  const diff = shortestAngleDiff(prevDeg, targetDeg);
  return (prevDeg + diff * alpha + 360) % 360;
}

export function FullscreenMap({
  isDark,
  gps,
  followCar,
  recenterTrigger = 0,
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

  const latestRouteRef = useRef<ActiveRoute | null>(route);
  latestRouteRef.current = route;
  const onUserDragRef = useRef(onUserDrag);
  onUserDragRef.current = onUserDrag;
  const onSelectPoiRef = useRef(onSelectPoi);
  onSelectPoiRef.current = onSelectPoi;

  // Heading & camera stability refs (prevents map spinning while parked or on noisy GPS)
  const stableBearingRef = useRef<number>(0);
  const hasInitialHeadingRef = useRef<boolean>(false);
  const lastHeadingPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastCameraPosRef = useRef<{ lat: number; lng: number; bearing: number } | null>(null);
  const prevFollowRef = useRef<boolean>(followCar);
  const prevRecenterTriggerRef = useRef<number>(recenterTrigger);
  const prevPanelLayoutRef = useRef<{ left: boolean; right: boolean }>({
    left: leftCardOpen,
    right: rightCardOpen,
  });

  const syncRouteToMap = (map: maplibregl.Map, activeRoute: ActiveRoute | null) => {
    try {
      if (!map.getSource('active-route')) {
        map.addSource('active-route', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'active-route-casing',
          type: 'line',
          source: 'active-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#1E3A8A', 'line-width': 10, 'line-opacity': 0.85 },
        });
        map.addLayer({
          id: 'active-route-line',
          type: 'line',
          source: 'active-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#3E6AE1', 'line-width': 5.5, 'line-opacity': 0.98 },
        });
      }

      const src = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      if (!activeRoute) {
        src.setData({ type: 'FeatureCollection', features: [] });
      } else {
        src.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: {}, geometry: activeRoute.geometry }],
        });
      }
    } catch (err) {
      console.warn('Route layer sync deferred until style ready:', err);
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialStyle = isDark ? MAP_STYLES.night : MAP_STYLES.day;
    currentStyleRef.current = isDark ? 'night' : 'day';

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: initialStyle,
      center: [gps?.lng ?? DEFAULT_CENTER.lng, gps?.lat ?? DEFAULT_CENTER.lat],
      zoom: DEFAULT_MAP_ZOOM,
      pitch: 45,
      bearing: 0,
      attributionControl: false,
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const handleDragStart = () => onUserDragRef.current();
    map.on('dragstart', handleDragStart);
    map.on('wheel', handleDragStart);
    map.on('zoomstart', (ev) => {
      if (ev.originalEvent) onUserDragRef.current();
    });
    map.on('error', (ev) => {
      console.warn('MapLibre warning:', ev.error?.message ?? ev);
    });

    map.on('style.load', () => {
      styleLoadedRef.current = true;
      syncRouteToMap(map, latestRouteRef.current);
    });

    const el = document.createElement('div');
    el.className = 'relative flex items-center justify-center w-11 h-11';
    el.innerHTML = `
      <div style="width:34px;height:34px;border-radius:9999px;background:#3E6AE1;border:2.5px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="#ffffff">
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
      styleLoadedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const nextKey = isDark ? 'night' : 'day';
    if (currentStyleRef.current === nextKey) return;
    currentStyleRef.current = nextKey;
    styleLoadedRef.current = false;
    map.setStyle(MAP_STYLES[nextKey]);
  }, [isDark]);

  // Stabilized GPS marker & camera follow
  useEffect(() => {
    const map = mapRef.current;
    const marker = carMarkerRef.current;
    if (!map || !marker || !gps) return;

    const currentPt = { lat: gps.lat, lng: gps.lng };
    marker.setLngLat([gps.lng, gps.lat]);

    // Only update bearing when vehicle is genuinely moving (>= 5 km/h AND >= 6m displacement)
    const speedKmh = gps.speedKmh ?? 0;
    const lastHeadingPt = lastHeadingPosRef.current;
    const movedForHeading = lastHeadingPt ? haversineDistanceMeters(lastHeadingPt, currentPt) : 0;
    const validRawHeading =
      typeof gps.heading === 'number' &&
      Number.isFinite(gps.heading) &&
      gps.heading >= 0 &&
      gps.heading <= 360
        ? gps.heading
        : null;

    if (speedKmh >= 5 && movedForHeading >= 6) {
      const candidateBearing =
        validRawHeading !== null
          ? validRawHeading
          : computeBearing(lastHeadingPt!, currentPt);
      if (!hasInitialHeadingRef.current) {
        stableBearingRef.current = candidateBearing;
        hasInitialHeadingRef.current = true;
      } else {
        stableBearingRef.current = smoothAngle(stableBearingRef.current, candidateBearing, 0.45);
      }
      lastHeadingPosRef.current = currentPt;
    } else if (!lastHeadingPt) {
      if (validRawHeading !== null && !hasInitialHeadingRef.current) {
        stableBearingRef.current = validRawHeading;
        hasInitialHeadingRef.current = true;
      }
      lastHeadingPosRef.current = currentPt;
    }

    marker.setRotation(stableBearingRef.current);

    const justReEnabledFollow = followCar && !prevFollowRef.current;
    prevFollowRef.current = followCar;

    const recenterRequested = recenterTrigger !== prevRecenterTriggerRef.current;
    prevRecenterTriggerRef.current = recenterTrigger;

    const panelChanged =
      prevPanelLayoutRef.current.left !== leftCardOpen ||
      prevPanelLayoutRef.current.right !== rightCardOpen;
    prevPanelLayoutRef.current = { left: leftCardOpen, right: rightCardOpen };

    if (!followCar) return;

    const prevCam = lastCameraPosRef.current;
    const movedCam = prevCam ? haversineDistanceMeters(prevCam, currentPt) : Infinity;
    const bearingDelta = prevCam
      ? Math.abs(shortestAngleDiff(prevCam.bearing, stableBearingRef.current))
      : Infinity;

    if (
      justReEnabledFollow ||
      recenterRequested ||
      panelChanged ||
      movedCam >= 2 ||
      bearingDelta >= 3
    ) {
      lastCameraPosRef.current = {
        lat: gps.lat,
        lng: gps.lng,
        bearing: stableBearingRef.current,
      };
      map.easeTo({
        center: [gps.lng, gps.lat],
        bearing: stableBearingRef.current,
        pitch: 48,
        zoom:
          justReEnabledFollow || recenterRequested
            ? DEFAULT_MAP_ZOOM
            : Math.max(map.getZoom(), DEFAULT_MAP_ZOOM),
        padding: {
          left: leftCardOpen ? 330 : 20,
          right: rightCardOpen ? 340 : 20,
          top: 64,
          bottom: 20,
        },
        duration: 700,
      });
    }
  }, [gps, followCar, recenterTrigger, leftCardOpen, rightCardOpen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (styleLoadedRef.current || map.isStyleLoaded()) {
      styleLoadedRef.current = true;
      syncRouteToMap(map, route);
    }

    if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }

    if (route) {
      const destEl = document.createElement('div');
      destEl.innerHTML = `<div style="width:24px;height:24px;border-radius:9999px;background:#ef4444;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.45);"></div>`;
      destMarkerRef.current = new maplibregl.Marker({ element: destEl })
        .setLngLat([route.destination.lng, route.destination.lat])
        .addTo(map);
    }
  }, [route]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (parkingMarkerRef.current) {
      parkingMarkerRef.current.remove();
      parkingMarkerRef.current = null;
    }

    if (parkingSpot) {
      const pEl = document.createElement('div');
      pEl.innerHTML = `<div style="width:28px;height:28px;border-radius:8px;background:#f59e0b;color:#111317;font-weight:800;font-size:15px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.4);">P</div>`;
      parkingMarkerRef.current = new maplibregl.Marker({ element: pEl })
        .setLngLat([parkingSpot.lng, parkingSpot.lat])
        .addTo(map);
    }
  }, [parkingSpot]);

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
      btn.onclick = () => onSelectPoiRef.current?.(poi);

      const marker = new maplibregl.Marker({ element: btn })
        .setLngLat([poi.lng, poi.lat])
        .addTo(map);
      poiMarkersRef.current.push(marker);
    }
  }, [pois]);

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-0 w-screen h-[100dvh] ${isDark ? 'bg-[#14161A]' : 'bg-[#E9ECEF]'}`}
      aria-label="Fullscreen Navigation Map"
    />
  );
}
