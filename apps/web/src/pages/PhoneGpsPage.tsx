import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Power, Radio, Wifi } from 'lucide-react';
import {
  computeBearing,
  haversineDistanceMeters,
  type GpsPayload,
} from '@car-dash/shared';
import { RoomClient } from '../services/roomClient';
import { getOrCreateClientId } from '../services/storage';
import { wakeLockController } from '../services/wakeLock';

export function PhoneGpsPage({ roomId }: { roomId: string }) {
  const clientId = useMemo(() => getOrCreateClientId(), []);
  const [wsConnected, setWsConnected] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [lastGps, setLastGps] = useState<GpsPayload | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const clientRef = useRef<RoomClient | null>(null);
  const prevPosRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);

  useEffect(() => {
    const client = new RoomClient(roomId, 'gps', clientId, {
      onState: () => {},
      onGps: () => {},
      onConnectionChange: setWsConnected,
    });
    clientRef.current = client;
    client.connect();
    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [roomId, clientId]);

  useEffect(() => {
    if (!streaming) {
      void wakeLockController.disable();
      return;
    }

    if (!('geolocation' in navigator)) {
      setErrorMsg('Browser does not support Geolocation');
      return;
    }

    void wakeLockController.enable();
    setErrorMsg(null);

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = pos.timestamp || Date.now();
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;

        let speedKmh =
          typeof pos.coords.speed === 'number' && pos.coords.speed >= 0
            ? pos.coords.speed * 3.6
            : null;
        let heading =
          typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
            ? pos.coords.heading
            : null;

        const prev = prevPosRef.current;
        if (prev && now > prev.ts) {
          const dist = haversineDistanceMeters(prev, { lat, lng });
          const dtSec = (now - prev.ts) / 1000;
          if (speedKmh === null && dtSec > 0.3 && dist < 500) {
            speedKmh = (dist / dtSec) * 3.6;
          }
          if (heading === null && dist > 3) {
            heading = computeBearing(prev, { lat, lng });
          }
        }
        prevPosRef.current = { lat, lng, ts: now };

        const payload: GpsPayload = {
          lat,
          lng,
          speedKmh: speedKmh ?? 0,
          heading,
          accuracy: pos.coords.accuracy,
          altitude: pos.coords.altitude,
          timestamp: now,
        };

        setLastGps(payload);
        if (clientRef.current?.send({ type: 'gps:update', payload })) {
          setSentCount((c) => c + 1);
        }
      },
      (err) => {
        setErrorMsg(err.message);
      },
      { enableHighAccuracy: true, maximumAge: 500, timeout: 8000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [streaming]);

  return (
    <div className="min-h-screen bg-slate-950 text-white p-5 flex flex-col justify-between max-w-md mx-auto">
      <div>
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-2xl bg-emerald-500/20 text-emerald-400">
              <Compass className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">Phone GPS Bridge</h1>
              <p className="text-xs text-slate-400 font-mono">ROOM: {roomId}</p>
            </div>
          </div>
          <span
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ${
              wsConnected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>{wsConnected ? 'Connected' : 'Reconnecting'}</span>
          </span>
        </div>

        <div className="rounded-3xl bg-slate-900 border border-white/10 p-6 text-center mb-5">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">
            Live Speed
          </div>
          <div className="text-6xl font-black tabular-nums text-emerald-400">
            {Math.round(lastGps?.speedKmh ?? 0)}
          </div>
          <div className="text-sm font-bold text-slate-400">km/h</div>

          <div className="grid grid-cols-2 gap-3 mt-6 pt-4 border-t border-white/10 text-xs">
            <div className="bg-white/5 rounded-2xl p-3">
              <div className="text-slate-400 mb-1">Accuracy</div>
              <div className="font-extrabold">
                {lastGps ? `±${Math.round(lastGps.accuracy)} m` : '—'}
              </div>
            </div>
            <div className="bg-white/5 rounded-2xl p-3">
              <div className="text-slate-400 mb-1">Packets Sent</div>
              <div className="font-extrabold tabular-nums">{sentCount}</div>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-2xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs p-3 mb-4">
            {errorMsg}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => setStreaming((s) => !s)}
          className={`w-full py-4 rounded-2xl font-extrabold text-base flex items-center justify-center gap-2.5 shadow-xl transition active:scale-95 ${
            streaming
              ? 'bg-rose-600 hover:bg-rose-500 text-white'
              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
          }`}
        >
          {streaming ? <Radio className="w-5 h-5 animate-pulse" /> : <Power className="w-5 h-5" />}
          <span>{streaming ? 'กำลังส่งพิกัดไปที่ iPad (แตะเพื่อหยุด)' : 'เริ่มส่ง GPS ไปที่ iPad'}</span>
        </button>
        <p className="text-[11px] text-center text-slate-400">
          เปิดหน้านี้ค้างไว้ขณะขับรถเพื่อให้ iPad Air 4 รุ่น Wi-Fi ได้ความเร็วและพิกัดแม่นยำ 100%
        </p>
      </div>
    </div>
  );
}
