import type { PlaybackState, QueueTrack } from './protocol.js';

export interface MusicState {
  queue: QueueTrack[];
  playback: PlaybackState;
  history: QueueTrack[];
}

export type MusicAction =
  | { type: 'music:add'; track: Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'> }
  | {
      type: 'music:add_batch';
      tracks: Array<Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'>>;
    }
  | { type: 'music:remove'; trackId: string }
  | { type: 'music:vote'; trackId: string; clientId: string }
  | { type: 'music:play_now'; trackId: string }
  | { type: 'music:control'; action: 'play' | 'pause' | 'next' | 'prev' | 'sync_state'; isPlaying?: boolean };

export function createInitialMusicState(now = Date.now()): MusicState {
  return {
    queue: [],
    playback: {
      currentTrack: null,
      isPlaying: false,
      updatedAt: now,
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

export function applyMusicAction(
  state: MusicState,
  action: MusicAction,
  now = Date.now()
): MusicState {
  switch (action.type) {
    case 'music:add': {
      const alreadyQueued = state.queue.some((t) => t.videoId === action.track.videoId);
      const isCurrent = state.playback.currentTrack?.videoId === action.track.videoId;
      if (alreadyQueued || isCurrent) return state;

      const newTrack: QueueTrack = {
        ...action.track,
        id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
        votes: 1,
        votedBy: [],
        addedAt: now,
      };

      if (!state.playback.currentTrack) {
        return {
          ...state,
          playback: { currentTrack: newTrack, isPlaying: true, updatedAt: now },
        };
      }

      return {
        ...state,
        queue: sortQueue([...state.queue, newTrack]),
      };
    }

    case 'music:add_batch': {
      if (!action.tracks.length) return state;
      const seen = new Set<string>(state.queue.map((t) => t.videoId));
      if (state.playback.currentTrack) seen.add(state.playback.currentTrack.videoId);

      const newTracks: QueueTrack[] = [];
      action.tracks.forEach((track, idx) => {
        if (!track.videoId || seen.has(track.videoId)) return;
        seen.add(track.videoId);
        newTracks.push({
          ...track,
          id: `${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
          votes: 1,
          votedBy: [],
          addedAt: now + idx,
        });
      });

      if (newTracks.length === 0) return state;

      if (!state.playback.currentTrack) {
        const [first, ...rest] = newTracks;
        return {
          ...state,
          queue: sortQueue([...state.queue, ...rest]),
          playback: { currentTrack: first, isPlaying: true, updatedAt: now },
        };
      }

      return {
        ...state,
        queue: sortQueue([...state.queue, ...newTracks]),
      };
    }

    case 'music:remove': {
      return {
        ...state,
        queue: state.queue.filter((t) => t.id !== action.trackId),
      };
    }

    case 'music:vote': {
      const nextQueue = state.queue.map((t) => {
        if (t.id !== action.trackId) return t;
        const hasVoted = t.votedBy.includes(action.clientId);
        const votedBy = hasVoted
          ? t.votedBy.filter((id) => id !== action.clientId)
          : [...t.votedBy, action.clientId];
        const votes = Math.max(0, t.votes + (hasVoted ? -1 : 1));
        return { ...t, votes, votedBy };
      });
      return {
        ...state,
        queue: sortQueue(nextQueue),
      };
    }

    case 'music:play_now': {
      const target = state.queue.find((t) => t.id === action.trackId);
      if (!target) return state;
      const filteredQueue = state.queue.filter((t) => t.id !== action.trackId);
      const cycledCurrent = state.playback.currentTrack
        ? {
            ...dataSafeClone(state.playback.currentTrack),
            votes: 1,
            votedBy: [],
            addedAt: now,
          }
        : null;
      const nextQueue = cycledCurrent ? [...filteredQueue, cycledCurrent] : filteredQueue;
      const nextHistory = state.playback.currentTrack
        ? [...state.history.slice(-19), dataSafeClone(state.playback.currentTrack)]
        : state.history;

      return {
        ...state,
        queue: nextQueue,
        history: nextHistory,
        playback: {
          currentTrack: dataSafeClone(target),
          isPlaying: true,
          updatedAt: now,
        },
      };
    }

    case 'music:control': {
      if (action.action === 'play') {
        if (!state.playback.currentTrack && state.queue.length > 0) {
          const [first, ...rest] = state.queue;
          return {
            ...state,
            queue: rest,
            playback: { currentTrack: first, isPlaying: true, updatedAt: now },
          };
        }
        // Do not flip isPlaying to true if there is no track to play
        if (!state.playback.currentTrack) return state;
        return {
          ...state,
          playback: { ...state.playback, isPlaying: true, updatedAt: now },
        };
      }
      if (action.action === 'pause') {
        return {
          ...state,
          playback: { ...state.playback, isPlaying: false, updatedAt: now },
        };
      }
      if (action.action === 'sync_state' && typeof action.isPlaying === 'boolean') {
        if (!state.playback.currentTrack && action.isPlaying) return state;
        if (state.playback.isPlaying === action.isPlaying) return state;
        return {
          ...state,
          playback: { ...state.playback, isPlaying: action.isPlaying, updatedAt: now },
        };
      }
      if (action.action === 'next') {
        if (state.queue.length === 0) {
          if (!state.playback.currentTrack) return state;
          return {
            ...state,
            playback: { ...state.playback, isPlaying: false, updatedAt: now },
          };
        }
        const nextHistory = state.playback.currentTrack
          ? [...state.history.slice(-19), dataSafeClone(state.playback.currentTrack)]
          : state.history;
        const [nextTrack, ...rest] = state.queue;
        const cycledCurrent = state.playback.currentTrack
          ? {
              ...dataSafeClone(state.playback.currentTrack),
              votes: 1,
              votedBy: [],
              addedAt: now,
            }
          : null;
        return {
          ...state,
          queue: cycledCurrent ? [...rest, cycledCurrent] : rest,
          history: nextHistory,
          playback: {
            currentTrack: nextTrack ? dataSafeClone(nextTrack) : null,
            isPlaying: Boolean(nextTrack),
            updatedAt: now,
          },
        };
      }
      if (action.action === 'prev') {
        const prevTrack = state.history[state.history.length - 1];
        if (!prevTrack) return state;
        const nextHistory = state.history.slice(0, -1);
        const withoutPrev = state.queue.filter((t) => t.videoId !== prevTrack.videoId);
        const nextQueue = state.playback.currentTrack
          ? [dataSafeClone(state.playback.currentTrack), ...withoutPrev]
          : withoutPrev;
        return {
          ...state,
          queue: nextQueue,
          history: nextHistory,
          playback: {
            currentTrack: dataSafeClone(prevTrack),
            isPlaying: true,
            updatedAt: now,
          },
        };
      }
      return state;
    }
  }
}

function dataSafeClone(track: QueueTrack): QueueTrack {
  return { ...track, votedBy: [...track.votedBy] };
}
