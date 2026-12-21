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
  return `cardash-hub-${roomId.trim().toUpperCase()}`;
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
 * Star-topology WebRTC Hub running inside the iPad PWA (zero backend required).
 */
export class IpadPeerHub {
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>();
  private devices = new Map<string, ConnectedPhoneDevice>();
  private destroyed = false;
  private retryCount = 0;
  private retryTimer: number | null = null;
  private lastSnapshot: HubSnapshot | null = null;

  constructor(private roomId: string, private callbacks: IpadHubCallbacks) {}

  start(): void {
    this.destroyed = false;
    this.initPeer();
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
      if (!this.destroyed && !peer.destroyed) {
        this.callbacks.onStatus('connecting');
        window.setTimeout(() => {
          if (!this.destroyed && !peer.destroyed && peer.disconnected) {
            try {
              peer.reconnect();
            } catch {
              // Fallback to full re-init
            }
          }
        }, 1500);
      }
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed) return;
      if (err.type === 'unavailable-id' && this.retryCount < 4) {
        // Old Safari tab may still be releasing the ID on PeerJS cloud; retry cleanly
        this.retryCount++;
        try {
          peer.destroy();
        } catch {
          // Ignore
        }
        this.retryTimer = window.setTimeout(() => this.initPeer(), 1600);
        return;
      }
      this.callbacks.onStatus('error', err.message || err.type || 'Peer error');
    });
  }

  private attachConnection(conn: DataConnection): void {
    let boundDeviceId = conn.peer;

    conn.on('open', () => {
      // Send initial snapshot if we already have one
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
        if (dev) {
          dev.lastSeenAt = Date.now();
        }
        return;
      }

      if (msg.type === 'phone:hello') {
        boundDeviceId = msg.deviceId;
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

  getDevices(): ConnectedPhoneDevice[] {
    return Array.from(this.devices.values());
  }

  destroy(): void {
    this.destroyed = true;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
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
 * Unified Mobile Companion WebRTC Client connecting directly to iPad Hub.
 */
export class PhonePeerClient {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private destroyed = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private kicked = false;

  constructor(
    private roomId: string,
    private deviceId: string,
    private getIdentity: () => { deviceName: string; gpsSharing: boolean },
    private callbacks: PhonePeerCallbacks
  ) {}

  connect(): void {
    this.destroyed = false;
    this.kicked = false;
    this.callbacks.onStatus('connecting');

    const peer = new Peer({
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      this.openDataChannel();
    });

    peer.on('disconnected', () => {
      if (!this.destroyed && !this.kicked && !peer.destroyed) {
        this.callbacks.onStatus('disconnected');
        try {
          peer.reconnect();
        } catch {
          this.scheduleReconnect();
        }
      }
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed || this.kicked) return;
      this.callbacks.onStatus('disconnected', err.message || err.type);
      this.scheduleReconnect();
    });
  }

  private openDataChannel(): void {
    if (this.destroyed || this.kicked || !this.peer || this.peer.destroyed) return;
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // Ignore
      }
    }

    this.callbacks.onStatus('connecting');
    const conn = this.peer.connect(getHubPeerId(this.roomId), { reliable: true });
    this.conn = conn;

    conn.on('open', () => {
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
      if (msg.type === 'hub:snapshot') {
        this.callbacks.onSnapshot(msg.snapshot);
      } else if (msg.type === 'hub:kicked') {
        this.kicked = true;
        this.callbacks.onStatus('kicked', msg.reason);
        this.destroy();
      }
    });

    conn.on('close', () => {
      this.stopPing();
      if (!this.destroyed && !this.kicked) {
        this.callbacks.onStatus('disconnected');
        this.scheduleReconnect();
      }
    });

    conn.on('error', () => {
      this.stopPing();
      if (!this.destroyed && !this.kicked) {
        this.callbacks.onStatus('disconnected');
        this.scheduleReconnect();
      }
    });
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now() });
    }, 15000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.kicked) return;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      if (this.peer && !this.peer.destroyed && this.peer.open) {
        this.openDataChannel();
      } else if (!this.destroyed) {
        try {
          this.peer?.destroy();
        } catch {
          // Ignore
        }
        this.connect();
      }
    }, 2800);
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
