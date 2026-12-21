import { describe, expect, it } from 'vitest';
import { applyMusicMessage, createEmptyRoomData } from './room-state';
import { parseDurationToSec, parseYouTubeSearchHtml } from './yt-search';

describe('CarRoomDO music state reducer', () => {
  it('auto-plays first added track and queues subsequent tracks without duplicates', () => {
    let data = createEmptyRoomData('ROOM1');

    const res1 = applyMusicMessage(
      data,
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
    expect(res1.changed).toBe(true);
    expect(res1.data.playback.currentTrack?.videoId).toBe('vid00000001');
    expect(res1.data.playback.isPlaying).toBe(true);
    data = res1.data;

    // Duplicate should be ignored
    const dup = applyMusicMessage(
      data,
      {
        type: 'music:add',
        track: {
          videoId: 'vid00000001',
          title: 'Song One',
          artist: 'Artist A',
          thumbnail: '',
          addedBy: 'Guest',
        },
      },
      1500
    );
    expect(dup.changed).toBe(false);

    // Second track goes to queue
    const res2 = applyMusicMessage(
      data,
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
    expect(res2.data.queue).toHaveLength(1);
    expect(res2.data.queue[0].videoId).toBe('vid00000002');
  });

  it('re-orders queue by votes and advances on next/prev', () => {
    let data = createEmptyRoomData('ROOM2');
    data = applyMusicMessage(
      data,
      {
        type: 'music:add',
        track: { videoId: 'v1111111111', title: 'Now', artist: 'A', thumbnail: '', addedBy: 'H' },
      },
      100
    ).data;
    data = applyMusicMessage(
      data,
      {
        type: 'music:add',
        track: { videoId: 'v2222222222', title: 'Q1', artist: 'B', thumbnail: '', addedBy: 'G1' },
      },
      200
    ).data;
    data = applyMusicMessage(
      data,
      {
        type: 'music:add',
        track: { videoId: 'v3333333333', title: 'Q2', artist: 'C', thumbnail: '', addedBy: 'G2' },
      },
      300
    ).data;

    const q2Id = data.queue[1].id;
    data = applyMusicMessage(data, { type: 'music:vote', trackId: q2Id, clientId: 'u1' }).data;
    expect(data.queue[0].videoId).toBe('v3333333333');

    data = applyMusicMessage(data, { type: 'music:control', action: 'next' }).data;
    expect(data.playback.currentTrack?.videoId).toBe('v3333333333');
    expect(data.history).toHaveLength(1);

    data = applyMusicMessage(data, { type: 'music:control', action: 'prev' }).data;
    expect(data.playback.currentTrack?.videoId).toBe('v1111111111');
  });
});

describe('YouTube search HTML parser', () => {
  it('parses ytInitialData videoRenderer entries and durations', () => {
    expect(parseDurationToSec('3:45')).toBe(225);
    expect(parseDurationToSec('1:02:03')).toBe(3723);

    const mockHtml = `<html><script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"videoRenderer":{"videoId":"abc123def45","title":{"runs":[{"text":"Midnight Drive"}]},"ownerText":{"runs":[{"text":"City Pop"}]},"lengthText":{"simpleText":"4:10"}}}]}}]}}}}};</script></html>`;
    const parsed = parseYouTubeSearchHtml(mockHtml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      videoId: 'abc123def45',
      title: 'Midnight Drive',
      artist: 'City Pop',
      durationSec: 250,
    });
  });
});
