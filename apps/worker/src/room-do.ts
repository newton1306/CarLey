import { DurableObject } from 'cloudflare:workers';
import type {
  ClientMessage,
  ClientRole,
  GpsPayload,
  RoomClientsCount,
  ServerMessage,
} from '@car-dash/shared';
import {
  applyMusicMessage,
  buildRoomState,
  createEmptyRoomData,
  type PersistedRoomData,
} from './room-state';

interface WsAttachment {
  role: ClientRole;
  clientId: string;
}

const STORAGE_KEY = 'room_data';
const TTL_MS = 12 * 60 * 60 * 1000; // 12 hours cleanup to stay within free SQLite limits

export class CarRoomDO extends DurableObject {
  private roomData: PersistedRoomData | null = null;
  private lastGps: GpsPayload | null = null;

  private async getRoomData(roomIdHint = 'ROOM'): Promise<PersistedRoomData> {
    if (this.roomData) return this.roomData;
    const stored = await this.ctx.storage.get<PersistedRoomData>(STORAGE_KEY);
    if (stored) {
      this.roomData = stored;
      return stored;
    }
    this.roomData = createEmptyRoomData(roomIdHint);
    return this.roomData;
  }

  private async saveRoomData(data: PersistedRoomData): Promise<void> {
    this.roomData = data;
    await this.ctx.storage.put(STORAGE_KEY, data);
    await this.ctx.storage.setAlarm(Date.now() + TTL_MS);
  }

  private getClientsCount(): RoomClientsCount {
    const sockets = this.ctx.getWebSockets();
    let hosts = 0;
    let gpsSenders = 0;
    let guests = 0;

    for (const ws of sockets) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (!att) continue;
      if (att.role === 'host') hosts++;
      else if (att.role === 'gps') gpsSenders++;
      else if (att.role === 'guest') guests++;
    }
    return { hosts, gpsSenders, guests };
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore closed socket
    }
  }

  private broadcast(msg: ServerMessage, roleFilter?: ClientRole): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (roleFilter) {
        const att = ws.deserializeAttachment() as WsAttachment | null;
        if (!att || att.role !== roleFilter) continue;
      }
      try {
        ws.send(raw);
      } catch {
        // Ignore broken socket
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = url.pathname.split('/').filter(Boolean).pop() ?? 'CAR01';
    const role = (url.searchParams.get('role') as ClientRole | null) ?? 'guest';
    const clientId = url.searchParams.get('clientId') ?? crypto.randomUUID();

    if (request.headers.get('Upgrade') !== 'websocket') {
      const data = await this.getRoomData(roomId);
      return Response.json(buildRoomState(data, this.lastGps, this.getClientsCount()));
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role, clientId } satisfies WsAttachment);

    const data = await this.getRoomData(roomId);
    if (data.roomId !== roomId) {
      data.roomId = roomId;
    }

    // Send initial state to new client & update client counts to everyone
    const state = buildRoomState(data, this.lastGps, this.getClientsCount());
    this.sendTo(server, { type: 'room:state', state });
    this.broadcast({ type: 'room:state', state });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(message) as ClientMessage;
    } catch {
      this.sendTo(ws, { type: 'error', message: 'Invalid JSON payload' });
      return;
    }

    if (parsed.type === 'ping') {
      this.sendTo(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    const data = await this.getRoomData();

    if (parsed.type === 'hello') {
      ws.serializeAttachment({ role: parsed.role, clientId: parsed.clientId } satisfies WsAttachment);
      const state = buildRoomState(data, this.lastGps, this.getClientsCount());
      this.broadcast({ type: 'room:state', state });
      return;
    }

    if (parsed.type === 'gps:update') {
      // Keep GPS in memory (zero SQLite writes for 1Hz telemetry) and forward directly to host
      this.lastGps = parsed.payload;
      this.broadcast({ type: 'gps:update', payload: parsed.payload }, 'host');
      return;
    }

    const result = applyMusicMessage(data, parsed);
    if (result.changed) {
      await this.saveRoomData(result.data);
      const state = buildRoomState(result.data, this.lastGps, this.getClientsCount());
      this.broadcast({ type: 'room:state', state });
    }
  }

  async webSocketClose(): Promise<void> {
    const data = await this.getRoomData();
    const state = buildRoomState(data, this.lastGps, this.getClientsCount());
    this.broadcast({ type: 'room:state', state });
  }

  async webSocketError(): Promise<void> {
    const data = await this.getRoomData();
    const state = buildRoomState(data, this.lastGps, this.getClientsCount());
    this.broadcast({ type: 'room:state', state });
  }

  async alarm(): Promise<void> {
    // Only clear stored state if nobody is currently connected
    if (this.ctx.getWebSockets().length === 0) {
      this.roomData = null;
      this.lastGps = null;
      await this.ctx.storage.deleteAll();
    } else {
      await this.ctx.storage.setAlarm(Date.now() + TTL_MS);
    }
  }
}
