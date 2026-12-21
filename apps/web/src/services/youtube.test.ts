import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchYouTubePlaylistViaApiOrMirrors } from './youtube';

describe('fetchYouTubePlaylistViaApiOrMirrors', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    vi.restoreAllMocks();
  });

  it('resolves tracks via YouTube Data API v3, skips private/deleted videos, and prioritizes startVideoId', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          {
            snippet: {
              title: 'Private video',
              resourceId: { videoId: 'priv1234567' },
            },
          },
          {
            snippet: {
              title: 'Song A',
              videoOwnerChannelTitle: 'Artist A',
              resourceId: { videoId: 'vidA1234567' },
            },
          },
          {
            snippet: {
              title: 'Song B',
              videoOwnerChannelTitle: 'Artist B',
              resourceId: { videoId: 'vidB1234567' },
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchYouTubePlaylistViaApiOrMirrors(
      'PLtest1234567890',
      'AIzaValidApiKey123456',
      'vidB1234567'
    );
    expect(res.error).toBeNull();
    expect(res.tracks).toHaveLength(2);
    expect(res.tracks[0].videoId).toBe('vidB1234567');
    expect(res.tracks[1].videoId).toBe('vidA1234567');
  });

  it('falls back to Piped/Invidious mirrors when no YouTube API key is provided', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          name: 'Chill Mix',
          relatedStreams: [
            {
              url: '/watch?v=M7lc1UVf-VE',
              title: 'Track One',
              uploaderName: 'Channel 1',
              duration: 210,
            },
            {
              url: '/watch?v=dQw4w9WgXcQ',
              title: 'Track Two',
              uploaderName: 'Channel 2',
              duration: 180,
            },
          ],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchYouTubePlaylistViaApiOrMirrors('PLchillMix1234');
    expect(res.error).toBeNull();
    expect(res.title).toBe('Chill Mix');
    expect(res.tracks.map((t) => t.videoId)).toEqual(['M7lc1UVf-VE', 'dQw4w9WgXcQ']);
  });

  it('resolves official YouTube playlist RSS feeds via rss2json and decodes entities', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        feed: { title: 'Pop &amp; Hits' },
        items: [
          {
            title: 'ROSÉ &amp; Bruno Mars - APT.',
            link: 'https://www.youtube.com/watch?v=ekr2nIex040',
            guid: 'yt:video:ekr2nIex040',
            author: 'ROSÉ &amp; Co',
          },
          {
            title: 'Save Your Tears',
            link: 'https://www.youtube.com/watch?v=XXYlFuWEuKI',
            guid: 'yt:video:XXYlFuWEuKI',
            author: 'TheWeekndVEVO',
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchYouTubePlaylistViaApiOrMirrors('PLpop123456', undefined, 'XXYlFuWEuKI');
    expect(res.error).toBeNull();
    expect(res.title).toBe('Pop & Hits');
    expect(res.tracks[0].videoId).toBe('XXYlFuWEuKI');
    expect(res.tracks[1].title).toBe('ROSÉ & Bruno Mars - APT.');
    expect(res.tracks[1].artist).toBe('ROSÉ & Co');
  });
});
