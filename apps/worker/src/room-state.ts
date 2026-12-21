import type {
  ClientMessage,
  GpsPayload,
  PlaybackState,
  QueueTrack,
  RoomClientsCount,
  RoomState,
} from '@car-dash/shared';

export interface PersistedRoomData {
  roomId: string;
  queue: QueueTrack[];
  playback: PlaybackState;
  history: QueueTrack[];
}

export function createEmptyRoomData(roomId: string): PersistedRoomData {
  return {
    roomId,
    queue: [],
    playback: {
      currentTrack: null,
      isPlaying: false,
      updatedAt: Date.now(),
    },
    history: [],
  };
}

export function sortQueue(queue: QueueTrack[]): QueueTrack[] {
  return [...queue].sort((a, b) => {
    if (b.votes !== a.votes) return b.votes - a.votes;
    return a.addedAt - b.addedAt;
  });
}

export function buildRoomState(
  data: PersistedRoomData,
  gps: GpsPayload | null,
  clients: RoomClientsCount
): RoomState {
  return {
    roomId: data.roomId,
    gps,
    queue: data.queue,
    playback: data.playback,
    clients,
  };
}

/**
 * Pure state reducer for music queue & playback messages.
 * Returns { changed, data } so DurableObject knows whether to persist & broadcast.
 */
export function applyMusicMessage(
  data: PersistedRoomData,
  msg: ClientMessage,
  now = Date.now()
): { changed: boolean; data: PersistedRoomData } {
  switch (msg.type) {
    case 'music:add': {
      // Avoid duplicate videoId in active queue or current track
      const alreadyQueued = data.queue.some((t) => t.videoId === msg.track.videoId);
      const isCurrent = data.playback.currentTrack?.videoId === msg.track.videoId;
      if (alreadyQueued || isCurrent) {
        return { changed: false, data };
      }

      const newTrack: QueueTrack = {
        ...msg.track,
        id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
        votes: 1,
        votedBy: [],
        addedAt: now,
      };

      if (!data.playback.currentTrack) {
        return {
          changed: true,
          data: {
            ...data,
            playback: {
              currentTrack: newTrack,
              isPlaying: true,
              updatedAt: now,
            },
          },
        };
      }

      return {
        changed: true,
        data: {
          ...data,
          queue: sortQueue([...data.queue, newTrack]),
        },
      };
    }

    case 'music:remove': {
      const nextQueue = data.queue.filter((t) => t.id !== msg.trackId);
      if (nextQueue.length === data.queue.length) return { changed: false, data };
      return {
        changed: true,
        data: { ...data, queue: nextQueue },
      };
    }

    case 'music:vote': {
      let modified = false;
      const nextQueue = data.queue.map((t) => {
        if (t.id !== msg.trackId) return t;
        modified = true;
        const hasVoted = t.votedBy.includes(msg.clientId);
        const votedBy = hasVoted
          ? t.votedBy.filter((id) => id !== msg.clientId)
          : [...t.votedBy, msg.clientId];
        const votes = Math.max(0, t.votes + (hasVoted ? -1 : 1));
        return { ...t, votes, votedBy };
      });
      if (!modified) return { changed: false, data };
      return {
        changed: true,
        data: { ...data, queue: sortQueue(nextQueue) },
      };
    }

    case 'music:play_now': {
      const target = data.queue.find((t) => t.id === msg.trackId);
      if (!target) return { changed: false, data };
      const nextQueue = data.queue.filter((t) => t.id !== msg.trackId);
      const nextHistory = data.playback.currentTrack
        ? [...data.history.slice(-19), data.playback.currentTrack]
        : data.history;

      return {
        changed: true,
        data: {
          ...data,
          queue: nextQueue,
          history: nextHistory,
          playback: {
            currentTrack: target,
            isPlaying: true,
            updatedAt: now,
          },
        },
      };
    }

    case 'music:control': {
      if (msg.action === 'play') {
        if (!data.playback.currentTrack && data.queue.length > 0) {
          const [first, ...rest] = data.queue;
          return {
            changed: true,
            data: {
              ...data,
              queue: rest,
              playback: { currentTrack: first, isPlaying: true, updatedAt: now },
            },
          };
        }
        return {
          changed: true,
          data: {
            ...data,
            playback: { ...data.playback, isPlaying: true, updatedAt: now },
          },
        };
      }
      if (msg.action === 'pause') {
        return {
          changed: true,
          data: {
            ...data,
            playback: { ...data.playback, isPlaying: false, updatedAt: now },
          },
        };
      }
      if (msg.action === 'sync_state' && typeof msg.isPlaying === 'boolean') {
        if (data.playback.isPlaying === msg.isPlaying) return { changed: false, data };
        return {
          changed: true,
          data: {
            ...data,
            playback: { ...data.playback, isPlaying: msg.isPlaying, updatedAt: now },
          },
        };
      }
      if (msg.action === 'next') {
        const nextHistory = data.playback.currentTrack
          ? [...data.history.slice(-19), data.playback.currentTrack]
          : data.history;
        const [nextTrack, ...rest] = data.queue;
        return {
          changed: true,
          data: {
            ...data,
            queue: rest,
            history: nextHistory,
            playback: {
              currentTrack: nextTrack ?? null,
              isPlaying: Boolean(nextTrack),
              updatedAt: now,
            },
          },
        };
      }
      if (msg.action === 'prev') {
        const prevTrack = data.history[data.history.length - 1];
        if (!prevTrack) return { changed: false, data };
        const nextHistory = data.history.slice(0, -1);
        const nextQueue = data.playback.currentTrack
          ? [data.playback.currentTrack, ...data.queue]
          : data.queue;
        return {
          changed: true,
          data: {
            ...data,
            queue: nextQueue,
            history: nextHistory,
            playback: {
              currentTrack: prevTrack,
              isPlaying: true,
              updatedAt: now,
            },
          },
        };
      }
      return { changed: false, data };
    }

    default:
      return { changed: false, data };
  }
}
