import { extractYouTubeVideoId } from '@car-dash/shared';

export interface YouTubeTrackCandidate {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSec?: number;
  durationText?: string;
}

export type YouTubeSearchError = 'invalid_key' | 'network' | null;

export interface YouTubeSearchResponse {
  results: YouTubeTrackCandidate[];
  error: YouTubeSearchError;
}

/**
 * Resolves any YouTube / YouTube Music / youtu.be link directly in the browser via CORS-friendly noembed.com.
 */
export async function resolveYouTubeTrack(input: string): Promise<YouTubeTrackCandidate | null> {
  const videoId = extractYouTubeVideoId(input);
  if (!videoId) return null;

  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 5000);
  try {
    const resp = await fetch(
      `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`,
      { signal: ctrl.signal }
    );
    if (resp.ok) {
      const json = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      if (json.title) {
        return {
          videoId,
          title: json.title,
          artist: json.author_name || 'YouTube Music',
          thumbnail: json.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        };
      }
    }
  } catch {
    // Fallback below
  } finally {
    clearTimeout(timer);
  }

  return {
    videoId,
    title: `YouTube Track (${videoId})`,
    artist: 'YouTube Music',
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

function matchesQueryRelevance(query: string, items: YouTubeTrackCandidate[]): boolean {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) return items.length > 0;
  return items.some((item) => {
    const hay = `${item.title} ${item.artist}`.toLowerCase();
    return tokens.some((tok) => hay.includes(tok));
  });
}

/**
 * Searches YouTube directly from the browser (no backend needed):
 * 1) If input is a URL/ID -> resolves immediately via noembed.
 * 2) If user provided an optional free YouTube Data API v3 key -> searches official YouTube API.
 * 3) Otherwise tries CORS-enabled public Piped API mirrors before returning structured error/empty state.
 */
export async function searchYouTubeTracks(
  query: string,
  ytApiKey?: string
): Promise<YouTubeSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) return { results: [], error: null };

  const direct = await resolveYouTubeTrack(trimmed);
  if (direct) return { results: [direct], error: null };

  if (ytApiKey && ytApiKey.trim().length > 0) {
    const trimmedKey = ytApiKey.trim();
    if (trimmedKey.length <= 10) {
      return { results: [], error: 'invalid_key' };
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 7000);
    try {
      const url =
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=10` +
        `&q=${encodeURIComponent(trimmed)}&key=${encodeURIComponent(trimmedKey)}`;
      const resp = await fetch(url, { signal: ctrl.signal });
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        return { results: [], error: 'invalid_key' };
      }
      if (!resp.ok) {
        return { results: [], error: 'network' };
      }
      const json = (await resp.json()) as {
        items?: Array<{
          id?: { videoId?: string };
          snippet?: { title?: string; channelTitle?: string };
        }>;
      };
      const results = (json.items ?? [])
        .filter((item) => Boolean(item.id?.videoId))
        .map((item) => {
          const id = item.id!.videoId!;
          return {
            videoId: id,
            title: item.snippet?.title || 'YouTube Track',
            artist: item.snippet?.channelTitle || 'YouTube',
            thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          };
        });
      return { results, error: null };
    } catch {
      return { results: [], error: 'network' };
    } finally {
      clearTimeout(timer);
    }
  }

  // Fallback: public Piped API instances (CORS-enabled)
  const pipedMirrors = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.tokhmi.xyz',
    'https://api.piped.private.coffee',
  ];

  let anyValidResponse = false;

  for (const base of pipedMirrors) {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3500);
    try {
      const resp = await fetch(
        `${base}/search?q=${encodeURIComponent(trimmed)}&filter=music_songs`,
        { signal: ctrl.signal }
      );
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        items?: Array<{
          url?: string;
          title?: string;
          uploaderName?: string;
          thumbnail?: string;
          duration?: number;
        }>;
      };
      if (!Array.isArray(data.items)) continue;
      anyValidResponse = true;
      const items = data.items
        .map((item) => {
          const id = item.url ? extractYouTubeVideoId(`https://youtube.com${item.url}`) : null;
          if (!id) return null;
          return {
            videoId: id,
            title: item.title || 'YouTube Music',
            artist: item.uploaderName || 'YouTube',
            thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
            durationSec: item.duration,
          } satisfies YouTubeTrackCandidate;
        })
        .filter(Boolean) as YouTubeTrackCandidate[];
      if (items.length > 0 && matchesQueryRelevance(trimmed, items)) {
        return { results: items.slice(0, 10), error: null };
      }
    } catch {
      // Try next mirror
    } finally {
      clearTimeout(timer);
    }
  }

  return { results: [], error: anyValidResponse ? null : 'network' };
}
