import Peer, { type DataConnection } from 'peerjs';
import type {
  ConnectedPhoneDevice,
  DevicePlatform,
  HubSnapshot,
  HubToPhoneMessage,
  PhoneToHubMessage,
} from '@car-dash/shared';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export const HUB_SLOT_COUNT = 3;

export function getHubPeerId(roomId: string, slot = 0): string {
  const clean = roomId.trim().toUpperCase();
  return slot > 0 ? `cardash-newton1306-${clean}-S${slot}` : `cardash-newton1306-${clean}`;
}

export function getHubPeerSlots(roomId: string): string[] {
  return Array.from({ length: HUB_SLOT_COUNT }, (_, idx) => getHubPeerId(roomId, idx));
}

export function detectPlatform(): DevicePlatform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Android/i.test(ua)) return 'Android';
  return 'Web';
}

export interface IpadHubCallbacks {
  onStatus: (status: 'connecting' | 'ready' | 'error', detail?: string) => void;
  onDevicesChange: (devices: ConnectedPhoneDevice[]) => void;
  onMessage: (deviceId: string, msg: PhoneToHubMessage) => void;
}

interface HubBroadcastYield {
  type: 'hub:yield';
  ts: number;
  from: string;
}

/**
 * Self-healing Star-topology WebRTC Hub running inside the iPad PWA:
 * - Preempts stale sibling tabs via BroadcastChannel and remote `hub:yield` handshake.
 * - Automatically falls back across rotating slots (-S1, -S2) if PeerJS holds a zombie TCP socket.
 * - Auto-recovers on network switches, Safari sleep/wake, and PeerJS signaling drops.
 */
export class IpadPeerHub {
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>();
  private devices = new Map<string, ConnectedPhoneDevice>();
  private destroyed = false;
  private yieldClaimed = false;
  private slotIndex = 0;
  private retryCount = 0;
  private yieldAttemptedSlots = new Set<number>();
  private retryTimer: number | null = null;
  private reconnectSignalTimer: number | null = null;
  private reconnectVerifyTimer: number | null = null;
  private kickCloseTimers = new Set<number>();
  private recentlyKickedUntil = new Map<string, number>();
  private lastSnapshot: HubSnapshot | null = null;
  private staleTimer: number | null = null;
  private listenersBound = false;
  private bc: BroadcastChannel | null = null;
  private readonly startedAt = Date.now();
  private readonly instanceId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  constructor(private roomId: string, private callbacks: IpadHubCallbacks) {}

  private onResume = () => {
    if (this.destroyed || this.yieldClaimed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    if (!this.peer || this.peer.destroyed) {
      if (this.retryTimer !== null) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
      this.initPeer();
    } else if (this.peer.disconnected) {
      try {
        this.peer.reconnect();
      } catch {
        this.scheduleInitRetry(600);
      }
    }
  };

  private onBeforeUnload = () => {
    this.destroy();
  };

  start(): void {
    this.destroyed = false;
    this.yieldClaimed = false;
    this.slotIndex = 0;
    this.retryCount = 0;
    this.yieldAttemptedSlots.clear();

    if (typeof BroadcastChannel !== 'undefined' && !this.bc) {
      try {
        const channelName = `cardash_hub_${this.roomId.trim().toUpperCase()}`;
        this.bc = new BroadcastChannel(channelName);
        this.bc.onmessage = (ev: MessageEvent<HubBroadcastYield>) => {
          const data = ev.data;
          if (!data || data.type !== 'hub:yield' || data.from === this.instanceId) return;
          if (data.ts >= this.startedAt) {
            this.yieldClaimed = true;
            this.callbacks.onStatus('error', 'Superseded by newer tab');
            this.destroy();
          }
        };
        this.bc.postMessage({
          type: 'hub:yield',
          ts: this.startedAt,
          from: this.instanceId,
        } satisfies HubBroadcastYield);
      } catch {
        this.bc = null;
      }
    }

    if (!this.listenersBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.listenersBound = true;
      document.addEventListener('visibilitychange', this.onResume);
      window.addEventListener('online', this.onResume);
      window.addEventListener('beforeunload', this.onBeforeUnload);
    }

    this.initPeer();

    if (this.staleTimer !== null) clearInterval(this.staleTimer);
    this.staleTimer = window.setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [id, conn] of this.connections.entries()) {
        const dev = this.devices.get(id);
        if (!conn.open && dev && now - dev.lastSeenAt > 15000) {
          this.connections.delete(id);
          this.devices.delete(id);
          changed = true;
        }
      }
      if (changed) this.emitDevices();
    }, 5000);
  }

  forceReconnect(): void {
    if (this.destroyed) return;
    this.yieldClaimed = false;
    this.slotIndex = 0;
    this.retryCount = 0;
    this.yieldAttemptedSlots.clear();
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
    }
    this.initPeer();
  }

  private scheduleInitRetry(delayMs: number): void {
    if (this.destroyed || this.yieldClaimed) return;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.initPeer();
    }, delayMs);
  }

  private sendRemoteYield(targetPeerId: string): void {
    if (this.destroyed || this.yieldClaimed) return;
    let tempPeer: Peer | null = null;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        tempPeer?.destroy();
      } catch {
        // Ignore
      }
      tempPeer = null;
    };

    const maxTimer = window.setTimeout(cleanup, 800);
    try {
      tempPeer = new Peer({ debug: 0, config: { iceServers: ICE_SERVERS } });
      tempPeer.on('open', () => {
        if (!tempPeer || cleaned) return;
        const conn = tempPeer.connect(targetPeerId, { reliable: true });
        conn.on('open', () => {
          try {
            conn.send({ type: 'hub:yield', ts: this.startedAt } satisfies PhoneToHubMessage);
          } catch {
            // Ignore
          }
          window.setTimeout(() => {
            clearTimeout(maxTimer);
            cleanup();
          }, 150);
        });
        conn.on('error', () => {
          clearTimeout(maxTimer);
          cleanup();
        });
      });
      tempPeer.on('error', () => {
        clearTimeout(maxTimer);
        cleanup();
      });
    } catch {
      clearTimeout(maxTimer);
      cleanup();
    }
  }

  private initPeer(): void {
    if (this.destroyed || this.yieldClaimed) return;
    this.callbacks.onStatus('connecting');
    const peerId = getHubPeerId(this.roomId, this.slotIndex);

    const peer = new Peer(peerId, {
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer || this.destroyed || this.yieldClaimed) return;
      this.retryCount = 0;
      this.callbacks.onStatus('ready');
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer || this.destroyed || this.yieldClaimed) return;
      this.attachConnection(conn);
    });

    peer.on('disconnected', () => {
      if (this.destroyed || this.yieldClaimed || peer.destroyed || this.peer !== peer) return;
      if (this.reconnectSignalTimer !== null) clearTimeout(this.reconnectSignalTimer);
      if (this.reconnectVerifyTimer !== null) clearTimeout(this.reconnectVerifyTimer);

      // Quietly reconnect signaling without tearing down open WebRTC DataChannels
      this.reconnectSignalTimer = window.setTimeout(() => {
        this.reconnectSignalTimer = null;
        if (!this.destroyed && !this.yieldClaimed && !peer.destroyed && this.peer === peer && peer.disconnected) {
          try {
            peer.reconnect();
          } catch {
            // Ignore
          }
          // If signaling still hasn't recovered after 4s and no active phones, rebuild Hub cleanly
          this.reconnectVerifyTimer = window.setTimeout(() => {
            this.reconnectVerifyTimer = null;
            if (
              !this.destroyed &&
              !this.yieldClaimed &&
              this.peer === peer &&
              (peer.destroyed || peer.disconnected) &&
              this.connections.size === 0
            ) {
              try {
                peer.destroy();
              } catch {
                // Ignore
              }
              this.initPeer();
            }
          }, 4000);
        }
      }, 1200);
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed || this.yieldClaimed || this.peer !== peer) return;

      if (err.type === 'unavailable-id') {
        try {
          peer.destroy();
        } catch {
          // Ignore
        }
        if (this.peer === peer) this.peer = null;

        if (!this.yieldAttemptedSlots.has(this.slotIndex)) {
          this.yieldAttemptedSlots.add(this.slotIndex);
          this.sendRemoteYield(peerId);
          this.scheduleInitRetry(1050);
          return;
        }

        // Previous owner is unresponsive/dead TCP socket on broker: rotate to next slot cleanly
        this.retryCount++;
        this.slotIndex = (this.slotIndex + 1) % HUB_SLOT_COUNT;
        const backoffMs =
          this.retryCount < HUB_SLOT_COUNT
            ? 450
            : Math.min(8000, Math.round(1500 * Math.pow(1.4, Math.min(this.retryCount - HUB_SLOT_COUNT, 4))));
        this.scheduleInitRetry(backoffMs);
        return;
      }

      if (this.connections.size === 0) {
        this.callbacks.onStatus('error', err.message || err.type || 'Peer error');
      }

      if (
        peer.destroyed ||
        err.type === 'network' ||
        err.type === 'socket-error' ||
        err.type === 'socket-closed' ||
        err.type === 'server-error' ||
        err.type === 'webrtc'
      ) {
        try {
          peer.destroy();
        } catch {
          // Ignore
        }
        if (this.peer === peer) this.peer = null;
        this.retryCount++;
        const backoffMs = Math.min(10000, Math.round(2000 * Math.pow(1.4, Math.min(this.retryCount - 1, 4))));
        this.scheduleInitRetry(backoffMs);
      }
    });
  }

  private attachConnection(conn: DataConnection): void {
    let boundDeviceId = conn.peer;

    conn.on('data', (raw) => {
      const msg = raw as PhoneToHubMessage;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'hub:yield') {
        if (msg.ts >= this.startedAt) {
          this.yieldClaimed = true;
          this.callbacks.onStatus('error', 'Superseded by newer tab');
          try {
            conn.close();
          } catch {
            // Ignore
          }
          this.destroy();
        }
        return;
      }

      if (msg.type === 'ping') {
        this.sendToConn(conn, { type: 'pong', ts: msg.ts });
        const dev = this.devices.get(boundDeviceId);
        if (dev) dev.lastSeenAt = Date.now();
        return;
      }

      if (msg.type === 'phone:hello') {
        const kickUntil = this.recentlyKickedUntil.get(msg.deviceId);
        if (kickUntil && Date.now() < kickUntil) {
          this.sendToConn(conn, { type: 'hub:kicked', reason: 'Disconnected by iPad Hub' });
          const timerId = window.setTimeout(() => {
            this.kickCloseTimers.delete(timerId);
            try {
              conn.close();
            } catch {
              // Ignore
            }
          }, 200);
          this.kickCloseTimers.add(timerId);
          return;
        }
        this.recentlyKickedUntil.delete(msg.deviceId);

        boundDeviceId = msg.deviceId;
        const previousConn = this.connections.get(boundDeviceId);
        if (previousConn && previousConn !== conn) {
          try {
            previousConn.close();
          } catch {
            // Ignore
          }
        }
        this.connections.set(boundDeviceId, conn);
        this.devices.set(boundDeviceId, {
          deviceId: msg.deviceId,
          deviceName: msg.deviceName || 'Mobile Device',
          platform: msg.platform,
          gpsSharing: msg.gpsSharing,
          connectedAt: Date.now(),
          lastSeenAt: Date.now(),
          lastCommand: 'Connected',
        });
        this.emitDevices();
        // Always send pong immediately + snapshot so Phone verifies live Hub handshake right away
        this.sendToConn(conn, { type: 'pong', ts: Date.now() });
        if (this.lastSnapshot) {
          this.sendToConn(conn, { type: 'hub:snapshot', snapshot: this.lastSnapshot });
        }
      } else {
        const dev = this.devices.get(boundDeviceId);
        if (dev) {
          dev.lastSeenAt = Date.now();
          if (msg.type === 'phone:rename') {
            dev.deviceName = msg.deviceName;
            dev.lastCommand = `Renamed to ${msg.deviceName}`;
          } else if (msg.type === 'phone:gps_toggle') {
            dev.gpsSharing = msg.gpsSharing;
            dev.lastCommand = msg.gpsSharing ? 'GPS On' : 'GPS Off';
          } else if (msg.type === 'phone:gps') {
            dev.lastGps = msg.payload;
            dev.gpsSharing = true;
          } else if (msg.type === 'music:add') {
            dev.lastCommand = `Queued: ${msg.track.title.slice(0, 24)}`;
          } else if (msg.type === 'music:add_batch') {
            dev.lastCommand = `Playlist: +${msg.tracks.length}`;
          } else if (msg.type === 'music:add_playlist') {
            dev.lastCommand = 'Playlist queued';
          } else if (msg.type === 'nav:set_destination') {
            dev.lastCommand = `Nav: ${msg.destination.name.slice(0, 24)}`;
          } else if (msg.type === 'music:control') {
            dev.lastCommand = `Media: ${msg.action}`;
          }
          if (msg.type !== 'phone:gps') {
            this.emitDevices();
          }
        }
      }

      this.callbacks.onMessage(boundDeviceId, msg);
    });

    const cleanup = () => {
      // CRITICAL: Only remove if this exact connection is still the active one for boundDeviceId
      if (this.connections.get(boundDeviceId) !== conn) return;
      this.connections.delete(boundDeviceId);
      if (this.devices.delete(boundDeviceId)) {
        this.emitDevices();
      }
    };

    conn.on('close', cleanup);
    conn.on('error', cleanup);
  }

  private emitDevices(): void {
    this.callbacks.onDevicesChange(Array.from(this.devices.values()));
  }

  private sendToConn(conn: DataConnection, msg: HubToPhoneMessage): void {
    if (!conn.open) return;
    try {
      conn.send(msg);
    } catch {
      // Ignore
    }
  }

  broadcastSnapshot(snapshot: HubSnapshot): void {
    this.lastSnapshot = snapshot;
    const msg: HubToPhoneMessage = { type: 'hub:snapshot', snapshot };
    for (const conn of this.connections.values()) {
      this.sendToConn(conn, msg);
    }
  }

  kickDevice(deviceId: string): void {
    this.recentlyKickedUntil.set(deviceId, Date.now() + 3000);
    const conn = this.connections.get(deviceId);
    if (conn) {
      this.connections.delete(deviceId);
      this.sendToConn(conn, { type: 'hub:kicked', reason: 'Disconnected by iPad Hub' });
      const timerId = window.setTimeout(() => {
        this.kickCloseTimers.delete(timerId);
        try {
          conn.close();
        } catch {
          // Ignore
        }
      }, 200);
      this.kickCloseTimers.add(timerId);
    }
    if (this.devices.delete(deviceId)) {
      this.emitDevices();
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // Ignore
      }
      this.bc = null;
    }
    if (this.listenersBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.listenersBound = false;
      document.removeEventListener('visibilitychange', this.onResume);
      window.removeEventListener('online', this.onResume);
      window.removeEventListener('beforeunload', this.onBeforeUnload);
    }
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.reconnectSignalTimer !== null) {
      clearTimeout(this.reconnectSignalTimer);
      this.reconnectSignalTimer = null;
    }
    if (this.reconnectVerifyTimer !== null) {
      clearTimeout(this.reconnectVerifyTimer);
      this.reconnectVerifyTimer = null;
    }
    if (this.staleTimer !== null) {
      clearInterval(this.staleTimer);
      this.staleTimer = null;
    }
    for (const timerId of this.kickCloseTimers) {
      clearTimeout(timerId);
    }
    this.kickCloseTimers.clear();
    for (const conn of this.connections.values()) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
    this.connections.clear();
    this.devices.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
    }
  }
}

export interface PhonePeerCallbacks {
  onStatus: (status: 'connecting' | 'connected' | 'disconnected' | 'kicked', detail?: string) => void;
  onSnapshot: (snapshot: HubSnapshot) => void;
}

/**
 * Verified Multi-Slot Mobile Companion WebRTC Client:
 * - Probes primary and rotated Hub slots simultaneously so iPad restarts reconnect in ~1s.
 * - Requires actual Hub response (hub:snapshot or pong) before marking 'connected' — never shows
 *   false Connected against frozen/ghost tabs.
 * - Keeps healthy verified DataChannels open during transient signaling blips and checks heartbeat every 4s.
 */
export class PhonePeerClient {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private verified = false;
  private pendingConns = new Map<DataConnection, { verifyTimer: number | null }>();
  private destroyed = false;
  private reconnectTimer: number | null = null;
  private reconnectSignalTimer: number | null = null;
  private handshakeTimer: number | null = null;
  private pingTimer: number | null = null;
  private lastPongAt = 0;
  private kicked = false;
  private isConnectingWave = false;
  private listenersBound = false;

  constructor(
    private roomId: string,
    private deviceId: string,
    private getIdentity: () => { deviceName: string; gpsSharing: boolean },
    private callbacks: PhonePeerCallbacks
  ) {}

  private onResume = () => {
    if (this.destroyed || this.kicked) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (!this.conn || !this.conn.open || !this.verified) {
      this.scheduleReconnect(200);
    }
  };

  connect(): void {
    this.destroyed = false;
    this.kicked = false;
    this.verified = false;
    this.callbacks.onStatus('connecting');

    if (!this.listenersBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.listenersBound = true;
      document.addEventListener('visibilitychange', this.onResume);
      window.addEventListener('online', this.onResume);
    }

    this.initPeer();
  }

  manualReconnect(): void {
    this.destroy();
    this.connect();
  }

  private initPeer(): void {
    if (this.destroyed || this.kicked) return;
    const peer = new Peer({
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer || this.destroyed || this.kicked) return;
      this.openDataChannelWave();
    });

    peer.on('disconnected', () => {
      if (this.destroyed || this.kicked || peer.destroyed || this.peer !== peer) return;
      if (this.reconnectSignalTimer !== null) clearTimeout(this.reconnectSignalTimer);
      // Do NOT disrupt an already-open verified WebRTC DataChannel! Just silently reconnect signaling.
      this.reconnectSignalTimer = window.setTimeout(() => {
        this.reconnectSignalTimer = null;
        if (!this.destroyed && !this.kicked && !peer.destroyed && this.peer === peer && peer.disconnected) {
          try {
            peer.reconnect();
          } catch {
            if (!this.conn?.open || !this.verified) this.scheduleReconnect(2000);
          }
        }
      }, 1200);
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed || this.kicked || this.peer !== peer) return;
      // Ignore non-fatal signaling errors if our verified DataChannel is already open & healthy!
      if (this.conn?.open && this.verified) return;

      // Clean up matching unavailable slot probe without aborting sibling slot probes
      if (err.type === 'peer-unavailable' && this.pendingConns.size > 0) {
        const msg = err.message || '';
        for (const [c, meta] of this.pendingConns.entries()) {
          if (msg.includes(c.peer)) {
            if (meta.verifyTimer !== null) clearTimeout(meta.verifyTimer);
            this.pendingConns.delete(c);
            try {
              c.close();
            } catch {
              // Ignore
            }
          }
        }
        if (this.pendingConns.size > 0) {
          return;
        }
      }

      this.clearPendingConns();
      this.isConnectingWave = false;
      this.callbacks.onStatus('connecting', err.message || err.type);
      this.scheduleReconnect(2200);
    });
  }

  private clearPendingConns(except?: DataConnection): void {
    for (const [c, meta] of this.pendingConns.entries()) {
      if (meta.verifyTimer !== null) {
        clearTimeout(meta.verifyTimer);
      }
      if (c !== except) {
        try {
          c.close();
        } catch {
          // Ignore
        }
      }
    }
    this.pendingConns.clear();
  }

  private openDataChannelWave(): void {
    if (this.destroyed || this.kicked || !this.peer || this.peer.destroyed) return;
    if ((this.conn?.open && this.verified) || this.isConnectingWave) return;

    this.clearPendingConns();
    this.isConnectingWave = true;
    this.verified = false;
    this.callbacks.onStatus('connecting');

    if (this.handshakeTimer !== null) clearTimeout(this.handshakeTimer);
    this.handshakeTimer = window.setTimeout(() => {
      this.handshakeTimer = null;
      if (!this.verified && !this.destroyed && !this.kicked) {
        this.clearPendingConns();
        this.isConnectingWave = false;
        this.scheduleReconnect(2000);
      }
    }, 6500);

    const slots = getHubPeerSlots(this.roomId);
    for (const targetPeerId of slots) {
      let c: DataConnection;
      try {
        c = this.peer.connect(targetPeerId, { reliable: true });
      } catch {
        continue;
      }
      const meta: { verifyTimer: number | null } = { verifyTimer: null };
      this.pendingConns.set(c, meta);

      c.on('open', () => {
        if (this.destroyed || this.kicked || this.verified || !this.pendingConns.has(c)) {
          try {
            c.close();
          } catch {
            // Ignore
          }
          return;
        }

        const id = this.getIdentity();
        try {
          c.send({
            type: 'phone:hello',
            deviceId: this.deviceId,
            deviceName: id.deviceName,
            platform: detectPlatform(),
            gpsSharing: id.gpsSharing,
          } satisfies PhoneToHubMessage);
          c.send({ type: 'ping', ts: Date.now() } satisfies PhoneToHubMessage);
        } catch {
          // Ignore
        }

        // Hub must verify liveness with snapshot or pong within 4s — otherwise treat as frozen/zombie tab
        meta.verifyTimer = window.setTimeout(() => {
          meta.verifyTimer = null;
          if (!this.verified && this.pendingConns.has(c)) {
            this.pendingConns.delete(c);
            try {
              c.close();
            } catch {
              // Ignore
            }
            if (this.pendingConns.size === 0 && !this.destroyed && !this.kicked) {
              if (this.handshakeTimer !== null) {
                clearTimeout(this.handshakeTimer);
                this.handshakeTimer = null;
              }
              this.isConnectingWave = false;
              this.scheduleReconnect(1500);
            }
          }
        }, 4000);
      });

      c.on('data', (raw) => {
        const msg = raw as HubToPhoneMessage;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'hub:kicked') {
          this.kicked = true;
          this.verified = false;
          this.callbacks.onStatus('kicked', msg.reason);
          this.destroy();
          return;
        }

        const isProofOfLife = msg.type === 'hub:snapshot' || msg.type === 'pong';
        if (!this.verified) {
          if (!isProofOfLife || !this.pendingConns.has(c)) return;
          // First slot to respond with a live snapshot/pong wins!
          this.verified = true;
          this.conn = c;
          this.isConnectingWave = false;
          this.lastPongAt = Date.now();
          if (this.handshakeTimer !== null) {
            clearTimeout(this.handshakeTimer);
            this.handshakeTimer = null;
          }
          this.clearPendingConns(c);
          this.callbacks.onStatus('connected');
          this.startPing();
        } else if (this.conn !== c) {
          return;
        }

        this.lastPongAt = Date.now();
        if (msg.type === 'hub:snapshot') {
          this.callbacks.onSnapshot(msg.snapshot);
        }
      });

      const handleCandidateClose = () => {
        const entry = this.pendingConns.get(c);
        if (entry) {
          if (entry.verifyTimer !== null) clearTimeout(entry.verifyTimer);
          this.pendingConns.delete(c);
        }

        if (this.conn === c) {
          this.conn = null;
          this.verified = false;
          this.isConnectingWave = false;
          if (this.handshakeTimer !== null) {
            clearTimeout(this.handshakeTimer);
            this.handshakeTimer = null;
          }
          this.stopPing();
          if (!this.destroyed && !this.kicked) {
            this.callbacks.onStatus('disconnected');
            this.scheduleReconnect(1500);
          }
          return;
        }

        if (!this.verified && this.pendingConns.size === 0 && !this.destroyed && !this.kicked) {
          this.isConnectingWave = false;
          if (this.handshakeTimer !== null) {
            clearTimeout(this.handshakeTimer);
            this.handshakeTimer = null;
          }
          this.scheduleReconnect(2000);
        }
      };

      c.on('close', handleCandidateClose);
      c.on('error', handleCandidateClose);
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (!this.conn || !this.conn.open || !this.verified) return;
      if (Date.now() - this.lastPongAt > 12000) {
        // Dead or frozen hub -> close and reconnect cleanly
        try {
          this.conn.close();
        } catch {
          // Ignore
        }
        return;
      }
      this.send({ type: 'ping', ts: Date.now() });
    }, 4000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(delayMs = 2000): void {
    if (this.destroyed || this.kicked) return;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.destroyed || this.kicked) return;
      if (this.conn?.open && this.verified) return;
      if (this.peer && !this.peer.destroyed && this.peer.open) {
        this.openDataChannelWave();
      } else {
        try {
          this.peer?.destroy();
        } catch {
          // Ignore
        }
        this.initPeer();
      }
    }, delayMs);
  }

  send(msg: PhoneToHubMessage): boolean {
    if (!this.conn || !this.conn.open || !this.verified) return false;
    try {
      this.conn.send(msg);
      return true;
    } catch {
      return false;
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.verified = false;
    this.isConnectingWave = false;
    if (this.listenersBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.listenersBound = false;
      document.removeEventListener('visibilitychange', this.onResume);
      window.removeEventListener('online', this.onResume);
    }
    this.stopPing();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.reconnectSignalTimer !== null) {
      clearTimeout(this.reconnectSignalTimer);
      this.reconnectSignalTimer = null;
    }
    if (this.handshakeTimer !== null) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    this.clearPendingConns();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // Ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
    }
  }
}
