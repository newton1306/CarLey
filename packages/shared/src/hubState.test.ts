import { describe, expect, it } from 'vitest';
import { applyMusicAction, createInitialMusicState } from './hubState.js';

describe('hubState collaborative music reducer', () => {
  it('auto-plays first added track and queues subsequent tracks without duplicates', () => {
    let state = createInitialMusicState(1000);

    state = applyMusicAction(
      state,
      {
        type: 'music:add',
        track: {
          videoId: 'vid00000001',
          title: 'Song One',
          artist: 'Artist A',
          thumbnail: 'https://i.ytimg.com/vi/vid00000001/hqdefault.jpg',
          addedBy: 'iPad',
        },
      },
      1000
    );
    expect(state.playback.currentTrack?.videoId).toBe('vid00000001');
    expect(state.playback.isPlaying).toBe(true);

    // Duplicate ignored
    const afterDup = applyMusicAction(
      state,
      {
        type: 'music:add',
        track: {
          videoId: 'vid00000001',
          title: 'Song One',
          artist: 'Artist A',
          thumbnail: '',
          addedBy: 'iPhone',
        },
      },
      1500
    );
    expect(afterDup).toBe(state);

    // Second queued
    state = applyMusicAction(
      state,
      {
        type: 'music:add',
        track: {
          videoId: 'vid00000002',
          title: 'Song Two',
          artist: 'Artist B',
          thumbnail: '',
          addedBy: 'Friend',
        },
      },
      2000
    );
    expect(state.queue).toHaveLength(1);
    expect(state.queue[0].videoId).toBe('vid00000002');
  });

  it('sorts by votes and handles next/prev/play_now', () => {
    let state = createInitialMusicState(100);
    state = applyMusicAction(
      state,
      {
        type: 'music:add',
        track: { videoId: 'v1111111111', title: 'Now', artist: 'A', thumbnail: '', addedBy: 'H' },
      },
      100
    );
    state = applyMusicAction(
      state,
      {
        type: 'music:add',
        track: { videoId: 'v2222222222', title: 'Q1', artist: 'B', thumbnail: '', addedBy: 'P1' },
      },
      200
    );
    state = applyMusicAction(
      state,
      {
        type: 'music:add',
        track: { videoId: 'v3333333333', title: 'Q2', artist: 'C', thumbnail: '', addedBy: 'P2' },
      },
      300
    );

    const q2Id = state.queue[1].id;
    state = applyMusicAction(state, { type: 'music:vote', trackId: q2Id, clientId: 'u1' });
    expect(state.queue[0].videoId).toBe('v3333333333');

    state = applyMusicAction(state, { type: 'music:control', action: 'next' }, 400);
    expect(state.playback.currentTrack?.videoId).toBe('v3333333333');
    expect(state.history).toHaveLength(1);
    // Finished track v1111111111 is kept at bottom of queue instead of deleted
    expect(state.queue.map((t) => t.videoId)).toEqual(['v2222222222', 'v1111111111']);

    state = applyMusicAction(state, { type: 'music:control', action: 'prev' }, 500);
    expect(state.playback.currentTrack?.videoId).toBe('v1111111111');
    expect(state.queue.map((t) => t.videoId)).toEqual(['v3333333333', 'v2222222222']);
  });

  it('prevents play or sync_state from setting isPlaying=true when no track or queue exists', () => {
    const empty = createInitialMusicState(100);
    const afterPlay = applyMusicAction(empty, { type: 'music:control', action: 'play' });
    expect(afterPlay.playback.isPlaying).toBe(false);

    const afterSync = applyMusicAction(empty, {
      type: 'music:control',
      action: 'sync_state',
      isPlaying: true,
    });
    expect(afterSync.playback.isPlaying).toBe(false);
  });

  it('clones votedBy array cleanly when promoting queued track with play_now', () => {
    let state = createInitialMusicState(100);
    state = applyMusicAction(state, {
      type: 'music:add',
      track: { videoId: 'v1111111111', title: 'One', artist: 'A', thumbnail: '', addedBy: 'H' },
    });
    state = applyMusicAction(state, {
      type: 'music:add',
      track: { videoId: 'v2222222222', title: 'Two', artist: 'B', thumbnail: '', addedBy: 'P' },
    });
    const queuedRef = state.queue[0];
    state = applyMusicAction(state, { type: 'music:vote', trackId: queuedRef.id, clientId: 'u1' });
    const votedBeforePromote = state.queue[0].votedBy;

    state = applyMusicAction(state, { type: 'music:play_now', trackId: queuedRef.id });
    expect(state.playback.currentTrack?.videoId).toBe('v2222222222');
    expect(state.playback.currentTrack?.votedBy).not.toBe(votedBeforePromote);
    expect(state.playback.currentTrack?.votedBy).toEqual(['u1']);
  });

  it('appends batch playlist tracks in order, auto-playing first and deduplicating', () => {
    let state = createInitialMusicState(100);
    state = applyMusicAction(
      state,
      {
        type: 'music:add_batch',
        tracks: [
          { videoId: 'p1111111111', title: 'Track 1', artist: 'A', thumbnail: '', addedBy: 'iPad' },
          { videoId: 'p2222222222', title: 'Track 2', artist: 'A', thumbnail: '', addedBy: 'iPad' },
          { videoId: 'p1111111111', title: 'Dup', artist: 'A', thumbnail: '', addedBy: 'iPad' },
          { videoId: 'p3333333333', title: 'Track 3', artist: 'A', thumbnail: '', addedBy: 'iPad' },
        ],
      },
      1000
    );
    expect(state.playback.currentTrack?.videoId).toBe('p1111111111');
    expect(state.playback.isPlaying).toBe(true);
    expect(state.queue.map((t) => t.videoId)).toEqual(['p2222222222', 'p3333333333']);
  });
});
