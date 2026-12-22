import { extractYouTubeVideoId } from '@car-dash/shared';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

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

export interface YouTubePlaylistResponse {
  title?: string;
  tracks: YouTubeTrackCandidate[];
  error: YouTubeSearchError;
}

let ytApiPromise: Promise<void> | null = null;
export function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    const timeout = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube IFrame API load timeout'));
    }, 10000);

    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      prev?.();
      resolve();
    };

    const tag = existingScript ?? document.createElement('script');
    tag.onerror = () => {
      clearTimeout(timeout);
      ytApiPromise = null;
      reject(new Error('YouTube IFrame API failed to load'));
    };

    if (!existingScript) {
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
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

function prioritizeStartVideo(
  tracks: YouTubeTrackCandidate[],
  startVideoId?: string
): YouTubeTrackCandidate[] {
  if (!startVideoId) return tracks;
  const idx = tracks.findIndex((t) => t.videoId === startVideoId);
  if (idx <= 0) return tracks;
  const picked = tracks[idx];
  return [picked, ...tracks.slice(0, idx), ...tracks.slice(idx + 1)];
}

/**
 * Fetches tracks from a YouTube / YouTube Music playlist via official Data API v3 (if key supplied)
 * or CORS-enabled Piped / Invidious public mirrors.
 */
export async function fetchYouTubePlaylistViaApiOrMirrors(
  playlistId: string,
  ytApiKey?: string,
  startVideoId?: string
): Promise<YouTubePlaylistResponse> {
  if (ytApiKey && ytApiKey.trim().length > 0) {
    const trimmedKey = ytApiKey.trim();
    if (trimmedKey.length <= 10) {
      return { tracks: [], error: 'invalid_key' };
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const url =
        `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50` +
        `&playlistId=${encodeURIComponent(playlistId)}&key=${encodeURIComponent(trimmedKey)}`;
      const resp = await fetch(url, { signal: ctrl.signal });
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        return { tracks: [], error: 'invalid_key' };
      }
      if (!resp.ok) {
        return { tracks: [], error: 'network' };
      }
      const json = (await resp.json()) as {
        items?: Array<{
          snippet?: {
            title?: string;
            channelTitle?: string;
            videoOwnerChannelTitle?: string;
            resourceId?: { videoId?: string };
            thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
          };
        }>;
      };
      const tracks: YouTubeTrackCandidate[] = [];
      for (const item of json.items ?? []) {
        const id = item.snippet?.resourceId?.videoId;
        const title = item.snippet?.title || '';
        if (!id || title === 'Private video' || title === 'Deleted video') continue;
        tracks.push({
          videoId: id,
          title: title || 'YouTube Track',
          artist:
            item.snippet?.videoOwnerChannelTitle ||
            item.snippet?.channelTitle ||
            'YouTube Music',
          thumbnail:
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.medium?.url ||
            `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        });
      }
      return { tracks: prioritizeStartVideo(tracks, startVideoId), error: null };
    } catch {
      return { tracks: [], error: 'network' };
    } finally {
      clearTimeout(timer);
    }
  }

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

  // Fallback mirrors (official YouTube Playlist Atom RSS via CORS-enabled rss2json + Piped)
  const rssUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;
  const sources = [
    {
      kind: 'rss2json' as const,
      url: `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`,
    },
    {
      kind: 'piped' as const,
      url: `https://api.piped.private.coffee/playlists/${encodeURIComponent(playlistId)}`,
    },
  ];

  let anyValid = false;
  for (const src of sources) {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3500);
    try {
      const resp = await fetch(src.url, { signal: ctrl.signal });
      if (!resp.ok) continue;

      if (src.kind === 'rss2json') {
        const data = (await resp.json()) as {
          status?: string;
          feed?: { title?: string };
          items?: Array<{
            title?: string;
            link?: string;
            guid?: string;
            author?: string;
            thumbnail?: string;
          }>;
        };
        if (data.status !== 'ok' || !Array.isArray(data.items)) continue;
        anyValid = true;
        const tracks = data.items
          .slice(0, 25)
          .map((item) => {
            const guidId = item.guid?.startsWith('yt:video:') ? item.guid.slice(9) : null;
            const id = guidId || (item.link ? extractYouTubeVideoId(item.link) : null);
            if (!id) return null;
            return {
              videoId: id,
              title: decodeBasicEntities(item.title || 'YouTube Track'),
              artist: decodeBasicEntities(item.author || 'YouTube Music'),
              thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
            } satisfies YouTubeTrackCandidate;
          })
          .filter(Boolean) as YouTubeTrackCandidate[];
        if (tracks.length > 0) {
          return {
            title: data.feed?.title ? decodeBasicEntities(data.feed.title) : undefined,
            tracks: prioritizeStartVideo(tracks, startVideoId),
            error: null,
          };
        }
      } else {
        const data = (await resp.json()) as {
          name?: string;
          relatedStreams?: Array<{
            url?: string;
            title?: string;
            uploaderName?: string;
            thumbnail?: string;
            duration?: number;
          }>;
        };
        if (!Array.isArray(data.relatedStreams)) continue;
        anyValid = true;
        const tracks = data.relatedStreams
          .slice(0, 25)
          .map((s) => {
            const id = s.url ? extractYouTubeVideoId(`https://youtube.com${s.url}`) : null;
            if (!id) return null;
            return {
              videoId: id,
              title: s.title || 'YouTube Track',
              artist: s.uploaderName || 'YouTube Music',
              thumbnail: s.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
              durationSec: s.duration,
            } satisfies YouTubeTrackCandidate;
          })
          .filter(Boolean) as YouTubeTrackCandidate[];
        if (tracks.length > 0) {
          return {
            title: data.name,
            tracks: prioritizeStartVideo(tracks, startVideoId),
            error: null,
          };
        }
      }
    } catch {
      // Try next source
    } finally {
      clearTimeout(timer);
    }
  }

  return { tracks: [], error: anyValid ? null : 'network' };
}

/**
 * Resolves a public YouTube/YT Music playlist ID natively via a temporary muted YouTube IFrame Player
 * (zero API key, zero CORS, zero interruption to the currently playing track), then enriches titles via noembed.com.
 */
export async function resolvePlaylistViaIframe(
  playlistId: string,
  startVideoId?: string,
  excludeVideoIds?: Set<string>
): Promise<YouTubeTrackCandidate[]> {
  try {
    await loadYouTubeIframeApi();
  } catch {
    return [];
  }
  if (!window.YT?.Player || typeof document === 'undefined') return [];

  const videoIds = await new Promise<string[]>((resolve) => {
    const host = document.createElement('div');
    host.style.cssText =
      'position:fixed;right:4px;bottom:4px;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-20;overflow:hidden;';
    const target = document.createElement('div');
    host.appendChild(target);
    document.body.appendChild(host);

    let settled = false;
    let pollTimer: number | null = null;
    let maxTimer: number | null = null;
    let tempPlayer: any = null;
    let skippedFirstError = false;

    const cleanup = (ids: string[]) => {
      if (settled) return;
      settled = true;
      if (pollTimer !== null) clearInterval(pollTimer);
      if (maxTimer !== null) clearTimeout(maxTimer);
      try {
        tempPlayer?.destroy?.();
      } catch {
        // Ignore
      }
      try {
        host.remove();
      } catch {
        // Ignore
      }
      resolve(ids);
    };

    const tryRead = () => {
      try {
        const list = tempPlayer?.getPlaylist?.();
        if (Array.isArray(list) && list.length > 0) {
          cleanup(list.filter((id: unknown): id is string => typeof id === 'string'));
          return true;
        }
      } catch {
        // Ignore
      }
      return false;
    };

    maxTimer = window.setTimeout(() => cleanup([]), 7500);

    try {
      tempPlayer = new window.YT.Player(target, {
        width: 200,
        height: 120,
        playerVars: {
          autoplay: 0,
          playsinline: 1,
          listType: 'playlist',
          list: playlistId,
        },
        events: {
          onReady: (ev: { target: any }) => {
            try {
              ev.target?.mute?.();
            } catch {
              // Ignore
            }
            if (!tryRead()) {
              pollTimer = window.setInterval(tryRead, 250);
            }
          },
          onStateChange: () => {
            tryRead();
          },
          onError: (ev: { target: any }) => {
            if (tryRead()) return;
            if (!skippedFirstError) {
              skippedFirstError = true;
              try {
                ev.target?.nextVideo?.();
              } catch {
                // Ignore
              }
            }
          },
        },
      });
    } catch {
      cleanup([]);
    }
  });

  if (videoIds.length === 0) return [];

  let orderedIds = videoIds.slice(0, 50);
  if (startVideoId) {
    const idx = orderedIds.indexOf(startVideoId);
    if (idx > 0) {
      orderedIds = [startVideoId, ...orderedIds.slice(0, idx), ...orderedIds.slice(idx + 1)];
    } else if (idx === -1) {
      orderedIds = [startVideoId, ...orderedIds.slice(0, 49)];
    }
  }

  if (excludeVideoIds && excludeVideoIds.size > 0) {
    orderedIds = orderedIds.filter((id) => !excludeVideoIds.has(id));
  }
  if (orderedIds.length === 0) return [];

  // Enrich titles in parallel batches of 10 via CORS-friendly noembed.com
  const tracks: YouTubeTrackCandidate[] = [];
  for (let i = 0; i < orderedIds.length; i += 10) {
    const chunk = orderedIds.slice(i, i + 10);
    const resolved = await Promise.all(chunk.map((id) => resolveYouTubeTrack(id)));
    for (const item of resolved) {
      if (item) tracks.push(item);
    }
  }
  return tracks;
}

/**
 * Resolves playlist tracks using YouTube Data API v3 / public mirrors first (fast initial batch),
 * and expands up to 50 tracks via native YouTube IFrame `getPlaylist()` (either immediately if mirrors
 * had 0 tracks, or streaming the remaining tracks via `onMoreTracks`).
 */
export async function resolvePlaylistTracks(
  playlistId: string,
  ytApiKey?: string,
  startVideoId?: string,
  onMoreTracks?: (extraTracks: YouTubeTrackCandidate[]) => void
): Promise<YouTubePlaylistResponse> {
  const apiRes = await fetchYouTubePlaylistViaApiOrMirrors(playlistId, ytApiKey, startVideoId);
  if (apiRes.error === 'invalid_key') {
    return apiRes;
  }

  if (apiRes.tracks.length > 0) {
    // Expand beyond RSS/mirror limit (10-25 tracks) in background via native IFrame API (up to 50 tracks)
    if (onMoreTracks && !ytApiKey?.trim()) {
      const seenIds = new Set(apiRes.tracks.map((t) => t.videoId));
      void resolvePlaylistViaIframe(playlistId, startVideoId, seenIds).then((more) => {
        if (more.length > 0) onMoreTracks(more);
      });
    }
    return apiRes;
  }

  const iframeTracks = await resolvePlaylistViaIframe(playlistId, startVideoId);
  if (iframeTracks.length > 0) {
    return { title: apiRes.title, tracks: iframeTracks, error: null };
  }

  return apiRes;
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
