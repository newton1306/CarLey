import type {
  ClientMessage,
  ClientRole,
  GpsPayload,
  RoomState,
  ServerMessage,
} from '@car-dash/shared';
import { getWorkerHttpBase, getWorkerWsBase } from '../config';

export interface YouTubeTrackCandidate {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSec?: number;
  durationText?: string;
}

export async function searchYouTubeTracks(query: string): Promise<YouTubeTrackCandidate[]> {
  const base = getWorkerHttpBase();
  const resp = await fetch(`${base}/api/yt/search?q=${encodeURIComponent(query)}`);
  if (!resp.ok) throw new Error(`Search failed (${resp.status})`);
  const data = (await resp.json()) as { results?: YouTubeTrackCandidate[] };
  return data.results ?? [];
}

export async function resolveYouTubeTrack(url: string): Promise<YouTubeTrackCandidate | null> {
  const base = getWorkerHttpBase();
  const resp = await fetch(`${base}/api/yt/resolve?url=${encodeURIComponent(url)}`);
  if (!resp.ok) return null;
  const data = (await resp.json()) as { track?: YouTubeTrackCandidate };
  return data.track ?? null;
}

export interface RoomClientCallbacks {
  onState: (state: RoomState) => void;
  onGps: (gps: GpsPayload) => void;
  onConnectionChange: (connected: boolean) => void;
}

export class RoomClient {
  private ws: WebSocket | null = null;
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private attempt = 0;

  constructor(
    private roomId: string,
    private role: ClientRole,
    private clientId: string,
    private callbacks: RoomClientCallbacks
  ) {}

  connect(): void {
    this.closedManually = false;
    this.openSocket();
  }

  private openSocket(): void {
    if (this.closedManually) return;
    const url = `${getWorkerWsBase()}/ws/room/${encodeURIComponent(this.roomId)}?role=${this.role}&clientId=${encodeURIComponent(this.clientId)}`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.attempt = 0;
        this.callbacks.onConnectionChange(true);
        this.send({ type: 'hello', role: this.role, clientId: this.clientId });
        this.startPing();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          if (msg.type === 'room:state') {
            this.callbacks.onState(msg.state);
          } else if (msg.type === 'gps:update') {
            this.callbacks.onGps(msg.payload);
          }
        } catch {
          // Ignore invalid payloads
        }
      };

      ws.onclose = () => {
        this.stopPing();
        this.callbacks.onConnectionChange(false);
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.callbacks.onConnectionChange(false);
      this.scheduleReconnect();
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping' });
    }, 25000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually) return;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    const delay = Math.min(10000, 1000 * Math.pow(1.5, this.attempt++));
    this.reconnectTimer = window.setTimeout(() => {
      this.openSocket();
    }, delay);
  }

  send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  disconnect(): void {
    this.closedManually = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
