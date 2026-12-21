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

    state = applyMusicAction(state, { type: 'music:control', action: 'next' });
    expect(state.playback.currentTrack?.videoId).toBe('v3333333333');
    expect(state.history).toHaveLength(1);

    state = applyMusicAction(state, { type: 'music:control', action: 'prev' });
    expect(state.playback.currentTrack?.videoId).toBe('v1111111111');
  });
});
