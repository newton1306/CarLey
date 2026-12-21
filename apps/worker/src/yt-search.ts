import { extractYouTubeVideoId } from '@car-dash/shared';

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSec?: number;
  durationText?: string;
}

export function parseDurationToSec(text?: string): number | undefined {
  if (!text) return undefined;
  const parts = text.split(':').map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

/**
 * Extracts `ytInitialData` JSON object from YouTube HTML search page.
 */
export function parseYouTubeSearchHtml(html: string, limit = 12): YouTubeSearchResult[] {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  let startIdx = -1;
  for (const m of markers) {
    const idx = html.indexOf(m);
    if (idx !== -1) {
      startIdx = idx + m.length;
      break;
    }
  }
  if (startIdx === -1) return [];

  const endIdx = html.indexOf(';</script>', startIdx);
  if (endIdx === -1) return [];

  let data: unknown;
  try {
    data = JSON.parse(html.slice(startIdx, endIdx));
  } catch {
    return [];
  }

  const results: YouTubeSearchResult[] = [];
  const seen = new Set<string>();

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object' || results.length >= limit) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      const v = obj.videoRenderer as Record<string, unknown>;
      const videoId = typeof v.videoId === 'string' ? v.videoId : '';
      if (videoId && !seen.has(videoId)) {
        seen.add(videoId);
        const titleRuns = (v.title as { runs?: Array<{ text?: string }> } | undefined)?.runs;
        const title = titleRuns?.map((r) => r.text ?? '').join('') || 'Untitled';
        const ownerRuns = (v.ownerText as { runs?: Array<{ text?: string }> } | undefined)?.runs;
        const artist = ownerRuns?.map((r) => r.text ?? '').join('') || 'YouTube';
        const durationText = (v.lengthText as { simpleText?: string } | undefined)?.simpleText;
        // Skip livestreams without duration if desired, or keep all playable videos
        results.push({
          videoId,
          title,
          artist,
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          durationText,
          durationSec: parseDurationToSec(durationText),
        });
      }
      return;
    }

    for (const val of Object.values(obj)) {
      walk(val);
    }
  }

  walk(data);
  return results;
}

export async function searchYouTube(query: string): Promise<YouTubeSearchResult[]> {
  // If user pasted a direct YouTube / YouTube Music link in the search bar, resolve immediately
  const directId = extractYouTubeVideoId(query);
  if (directId) {
    const resolved = await resolveYouTubeUrl(query);
    return resolved ? [resolved] : [];
  }

  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%3D%3D`;
  const resp = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'th,en-US;q=0.9,en;q=0.8',
    },
  });

  if (!resp.ok) {
    throw new Error(`YouTube search upstream returned ${resp.status}`);
  }
  const html = await resp.text();
  return parseYouTubeSearchHtml(html);
}

export async function resolveYouTubeUrl(inputUrl: string): Promise<YouTubeSearchResult | null> {
  const videoId = extractYouTubeVideoId(inputUrl);
  if (!videoId) return null;

  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`
  )}&format=json`;

  try {
    const resp = await fetch(oembedUrl);
    if (resp.ok) {
      const json = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        videoId,
        title: json.title ?? `YouTube (${videoId})`,
        artist: json.author_name ?? 'YouTube Music',
        thumbnail: json.thumbnail_url ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  } catch {
    // Fallback below
  }

  return {
    videoId,
    title: `YouTube Track (${videoId})`,
    artist: 'YouTube',
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}
