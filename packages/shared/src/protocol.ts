export type ClientRole = 'host' | 'gps' | 'guest';

export interface GpsPayload {
  lat: number;
  lng: number;
  speedKmh: number | null;
  heading: number | null;
  accuracy: number;
  altitude?: number | null;
  timestamp: number;
}

export interface QueueTrack {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSec?: number;
  addedBy: string;
  votes: number;
  votedBy: string[];
  addedAt: number;
}

export interface PlaybackState {
  currentTrack: QueueTrack | null;
  isPlaying: boolean;
  updatedAt: number;
}

export interface RoomClientsCount {
  hosts: number;
  gpsSenders: number;
  guests: number;
}

export interface RoomState {
  roomId: string;
  gps: GpsPayload | null;
  queue: QueueTrack[];
  playback: PlaybackState;
  clients: RoomClientsCount;
}

export type ClientMessage =
  | { type: 'hello'; role: ClientRole; clientId: string; name?: string }
  | { type: 'gps:update'; payload: GpsPayload }
  | { type: 'music:add'; track: Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'> }
  | { type: 'music:remove'; trackId: string }
  | { type: 'music:vote'; trackId: string; clientId: string }
  | { type: 'music:play_now'; trackId: string }
  | { type: 'music:control'; action: 'play' | 'pause' | 'next' | 'prev' | 'sync_state'; isPlaying?: boolean }
  | { type: 'ping' };

export type ServerMessage =
  | { type: 'room:state'; state: RoomState }
  | { type: 'gps:update'; payload: GpsPayload }
  | { type: 'music:event'; action: string; message?: string }
  | { type: 'pong'; ts: number }
  | { type: 'error'; message: string };
