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

export type DevicePlatform = 'iOS' | 'Android' | 'Web';

export interface ConnectedPhoneDevice {
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  gpsSharing: boolean;
  lastGps?: GpsPayload | null;
  connectedAt: number;
  lastSeenAt: number;
  lastCommand?: string;
}

export interface RemoteDestinationCommand {
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
  requestedBy: string;
}

export interface HubSnapshot {
  hubId: string;
  activeGpsDeviceId: string | null;
  devices: ConnectedPhoneDevice[];
  queue: QueueTrack[];
  playback: PlaybackState;
  speedKmh: number;
  destinationName: string | null;
  remainingMeters: number;
  remainingSeconds: number;
  isDark?: boolean;
  ytApiKey?: string;
}

export type PhoneToHubMessage =
  | {
      type: 'phone:hello';
      deviceId: string;
      deviceName: string;
      platform: DevicePlatform;
      gpsSharing: boolean;
    }
  | { type: 'phone:rename'; deviceId: string; deviceName: string }
  | { type: 'phone:gps_toggle'; deviceId: string; gpsSharing: boolean }
  | { type: 'phone:gps'; deviceId: string; payload: GpsPayload }
  | {
      type: 'music:add';
      track: Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'>;
      deviceName?: string;
    }
  | {
      type: 'music:add_batch';
      tracks: Array<Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'>>;
      deviceName?: string;
    }
  | {
      type: 'music:add_playlist';
      playlistId: string;
      startVideoId?: string;
      addedBy: string;
      deviceName?: string;
    }
  | { type: 'music:remove'; trackId: string; deviceName?: string }
  | { type: 'music:vote'; trackId: string; clientId: string }
  | { type: 'music:play_now'; trackId: string; deviceName?: string }
  | {
      type: 'music:control';
      action: 'play' | 'pause' | 'next' | 'prev' | 'sync_state';
      isPlaying?: boolean;
      deviceName?: string;
    }
  | { type: 'nav:set_destination'; destination: RemoteDestinationCommand }
  | { type: 'nav:cancel'; deviceName?: string }
  | { type: 'ping'; ts: number }
  | { type: 'hub:yield'; ts: number };

export type HubToPhoneMessage =
  | { type: 'hub:snapshot'; snapshot: HubSnapshot }
  | { type: 'hub:kicked'; reason: string }
  | { type: 'pong'; ts: number };
