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

export function getHubPeerId(roomId: string): string {
  return `cardash-newton1306-${roomId.trim().toUpperCase()}`;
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

/**
 * Star-topology WebRTC Hub running inside the iPad PWA.
 */
export class IpadPeerHub {
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>();
  private devices = new Map<string, ConnectedPhoneDevice>();
  private destroyed = false;
  private retryCount = 0;
  private retryTimer: number | null = null;
  private lastSnapshot: HubSnapshot | null = null;
  private staleTimer: number | null = null;

  constructor(private roomId: string, private callbacks: IpadHubCallbacks) {}

  start(): void {
    this.destroyed = false;
    this.initPeer();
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

  private initPeer(): void {
    if (this.destroyed) return;
    this.callbacks.onStatus('connecting');
    const peerId = getHubPeerId(this.roomId);

    const peer = new Peer(peerId, {
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      this.retryCount = 0;
      this.callbacks.onStatus('ready');
    });

    peer.on('connection', (conn) => {
      this.attachConnection(conn);
    });

    peer.on('disconnected', () => {
      if (this.destroyed || peer.destroyed) return;
      // Quietly reconnect signaling without tearing down open WebRTC DataChannels
      window.setTimeout(() => {
        if (!this.destroyed && !peer.destroyed && peer.disconnected) {
          try {
            peer.reconnect();
          } catch {
            // Ignore
          }
        }
      }, 1500);
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed) return;
      if (err.type === 'unavailable-id' && this.retryCount < 6) {
        this.retryCount++;
        try {
          peer.destroy();
        } catch {
          // Ignore
        }
        this.retryTimer = window.setTimeout(() => this.initPeer(), 1800);
        return;
      }
      if (this.connections.size === 0) {
        this.callbacks.onStatus('error', err.message || err.type || 'Peer error');
      }
    });
  }

  private attachConnection(conn: DataConnection): void {
    let boundDeviceId = conn.peer;

    conn.on('open', () => {
      if (this.lastSnapshot) {
        this.sendToConn(conn, { type: 'hub:snapshot', snapshot: this.lastSnapshot });
      }
    });

    conn.on('data', (raw) => {
      const msg = raw as PhoneToHubMessage;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ping') {
        this.sendToConn(conn, { type: 'pong', ts: msg.ts });
        const dev = this.devices.get(boundDeviceId);
        if (dev) dev.lastSeenAt = Date.now();
        return;
      }

      if (msg.type === 'phone:hello') {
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
    const conn = this.connections.get(deviceId);
    if (conn) {
      this.sendToConn(conn, { type: 'hub:kicked', reason: 'Disconnected by iPad Hub' });
      try {
        conn.close();
      } catch {
        // Ignore
      }
      this.connections.delete(deviceId);
    }
    if (this.devices.delete(deviceId)) {
      this.emitDevices();
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.staleTimer !== null) {
      clearInterval(this.staleTimer);
      this.staleTimer = null;
    }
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
 * Stable Mobile Companion WebRTC Client:
 * - Never tears down a healthy open DataChannel on transient signaling errors.
 * - Uses heartbeat pong timeout (18s) and visibility/online events to recover quickly.
 */
export class PhonePeerClient {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private destroyed = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private lastPongAt = 0;
  private kicked = false;
  private isConnectingChannel = false;

  constructor(
    private roomId: string,
    private deviceId: string,
    private getIdentity: () => { deviceName: string; gpsSharing: boolean },
    private callbacks: PhonePeerCallbacks
  ) {}

  private onResume = () => {
    if (this.destroyed || this.kicked) return;
    if (!this.conn || !this.conn.open) {
      this.scheduleReconnect(200);
    }
  };

  connect(): void {
    this.destroyed = false;
    this.kicked = false;
    this.callbacks.onStatus('connecting');

    document.addEventListener('visibilitychange', this.onResume);
    window.addEventListener('online', this.onResume);

    this.initPeer();
  }

  private initPeer(): void {
    if (this.destroyed || this.kicked) return;
    const peer = new Peer({
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      this.openDataChannel();
    });

    peer.on('disconnected', () => {
      if (this.destroyed || this.kicked || peer.destroyed) return;
      // Do NOT disrupt an already-open WebRTC DataChannel! Just silently reconnect signaling.
      window.setTimeout(() => {
        if (!this.destroyed && !peer.destroyed && peer.disconnected) {
          try {
            peer.reconnect();
          } catch {
            if (!this.conn?.open) this.scheduleReconnect(2000);
          }
        }
      }, 1200);
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed || this.kicked) return;
      // Ignore non-fatal signaling errors if our DataChannel is already open & healthy!
      if (this.conn?.open) return;

      this.isConnectingChannel = false;
      this.callbacks.onStatus('connecting', err.message || err.type);
      this.scheduleReconnect(2500);
    });
  }

  private openDataChannel(): void {
    if (this.destroyed || this.kicked || !this.peer || this.peer.destroyed) return;
    if (this.conn?.open || this.isConnectingChannel) return;

    this.isConnectingChannel = true;
    this.callbacks.onStatus('connecting');

    const conn = this.peer.connect(getHubPeerId(this.roomId), { reliable: true });
    this.conn = conn;

    // Timeout if WebRTC handshake hangs > 8s
    const handshakeTimeout = window.setTimeout(() => {
      if (!conn.open && this.conn === conn && !this.destroyed) {
        this.isConnectingChannel = false;
        try {
          conn.close();
        } catch {
          // Ignore
        }
        this.scheduleReconnect(2000);
      }
    }, 8000);

    conn.on('open', () => {
      clearTimeout(handshakeTimeout);
      if (this.conn !== conn) return;
      this.isConnectingChannel = false;
      this.lastPongAt = Date.now();
      this.callbacks.onStatus('connected');

      const id = this.getIdentity();
      this.send({
        type: 'phone:hello',
        deviceId: this.deviceId,
        deviceName: id.deviceName,
        platform: detectPlatform(),
        gpsSharing: id.gpsSharing,
      });
      this.startPing();
    });

    conn.on('data', (raw) => {
      const msg = raw as HubToPhoneMessage;
      if (!msg || typeof msg !== 'object') return;
      this.lastPongAt = Date.now();
      if (msg.type === 'hub:snapshot') {
        this.callbacks.onSnapshot(msg.snapshot);
      } else if (msg.type === 'hub:kicked') {
        this.kicked = true;
        this.callbacks.onStatus('kicked', msg.reason);
        this.destroy();
      }
    });

    const handleClose = () => {
      clearTimeout(handshakeTimeout);
      if (this.conn !== conn) return;
      this.isConnectingChannel = false;
      this.stopPing();
      if (!this.destroyed && !this.kicked) {
        this.callbacks.onStatus('disconnected');
        this.scheduleReconnect(2000);
      }
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (!this.conn || !this.conn.open) return;
      if (Date.now() - this.lastPongAt > 20000) {
        // Dead channel -> close and reconnect cleanly
        try {
          this.conn.close();
        } catch {
          // Ignore
        }
        return;
      }
      this.send({ type: 'ping', ts: Date.now() });
    }, 5000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(delayMs = 2500): void {
    if (this.destroyed || this.kicked) return;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      if (this.destroyed || this.kicked) return;
      if (this.conn?.open) return;
      if (this.peer && !this.peer.destroyed && this.peer.open) {
        this.openDataChannel();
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
    if (!this.conn || !this.conn.open) return false;
    try {
      this.conn.send(msg);
      return true;
    } catch {
      return false;
    }
  }

  destroy(): void {
    this.destroyed = true;
    document.removeEventListener('visibilitychange', this.onResume);
    window.removeEventListener('online', this.onResume);
    this.stopPing();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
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
