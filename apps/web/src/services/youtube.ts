import { extractYouTubeVideoId } from '@car-dash/shared';

export interface YouTubeTrackCandidate {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSec?: number;
  durationText?: string;
}

/**
 * Resolves any YouTube / YouTube Music / youtu.be link directly in the browser via CORS-friendly noembed.com.
 */
export async function resolveYouTubeTrack(input: string): Promise<YouTubeTrackCandidate | null> {
  const videoId = extractYouTubeVideoId(input);
  if (!videoId) return null;

  try {
    const resp = await fetch(
      `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`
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
  }

  return {
    videoId,
    title: `YouTube Track (${videoId})`,
    artist: 'YouTube Music',
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

/**
 * Searches YouTube directly from the browser (no backend needed):
 * 1) If input is a URL/ID -> resolves immediately via noembed.
 * 2) If user provided an optional free YouTube Data API v3 key -> searches official YouTube API.
 * 3) Otherwise tries CORS-enabled public Piped API mirrors before asking user to paste YT Music link.
 */
export async function searchYouTubeTracks(
  query: string,
  ytApiKey?: string
): Promise<YouTubeTrackCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const direct = await resolveYouTubeTrack(trimmed);
  if (direct) return [direct];

  if (ytApiKey && ytApiKey.trim().length > 10) {
    const url =
      `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=10` +
      `&q=${encodeURIComponent(trimmed)}&key=${encodeURIComponent(ytApiKey.trim())}`;
    const resp = await fetch(url);
    if (resp.ok) {
      const json = (await resp.json()) as {
        items?: Array<{
          id?: { videoId?: string };
          snippet?: { title?: string; channelTitle?: string };
        }>;
      };
      return (json.items ?? [])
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
    }
  }

  // Fallback: public Piped API instances (CORS-enabled)
  const pipedMirrors = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.tokhmi.xyz',
    'https://api.piped.private.coffee',
  ];

  for (const base of pipedMirrors) {
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 3500);
      const resp = await fetch(
        `${base}/search?q=${encodeURIComponent(trimmed)}&filter=music_songs`,
        { signal: ctrl.signal }
      );
      clearTimeout(timer);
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
      const items = (data.items ?? [])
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
      if (items.length > 0) return items.slice(0, 10);
    } catch {
      // Try next mirror
    }
  }

  return [];
}
