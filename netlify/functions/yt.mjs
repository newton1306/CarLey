function extractYouTubeVideoId(input) {
  const trimmed = String(input || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'm.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseDurationToSec(text) {
  if (!text) return undefined;
  const parts = text.split(':').map(Number);
  if (parts.some(Number.isNaN)) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

function parseYouTubeSearchHtml(html, limit = 12) {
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

  let data;
  try {
    data = JSON.parse(html.slice(startIdx, endIdx));
  } catch {
    return [];
  }

  const results = [];
  const seen = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object' || results.length >= limit) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node.videoRenderer && typeof node.videoRenderer === 'object') {
      const v = node.videoRenderer;
      const videoId = typeof v.videoId === 'string' ? v.videoId : '';
      if (videoId && !seen.has(videoId)) {
        seen.add(videoId);
        const title = v.title?.runs?.map((r) => r.text ?? '').join('') || 'Untitled';
        const artist = v.ownerText?.runs?.map((r) => r.text ?? '').join('') || 'YouTube';
        const durationText = v.lengthText?.simpleText;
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
    for (const val of Object.values(node)) walk(val);
  }
  walk(data);
  return results;
}

async function resolveTrack(inputUrl) {
  const videoId = extractYouTubeVideoId(inputUrl);
  if (!videoId) return null;
  try {
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`
    );
    if (resp.ok) {
      const json = await resp.json();
      return {
        videoId,
        title: json.title || `YouTube (${videoId})`,
        artist: json.author_name || 'YouTube Music',
        thumbnail: json.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  } catch {}
  return {
    videoId,
    title: `YouTube Track (${videoId})`,
    artist: 'YouTube',
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

export async function handler(event) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  };

  const path = event.path || '';
  const qs = event.queryStringParameters || {};

  if (path.endsWith('/resolve')) {
    const track = await resolveTrack(qs.url || '');
    if (!track) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid YouTube URL' }) };
    }
    return { statusCode: 200, headers, body: JSON.stringify({ track }) };
  }

  const q = (qs.q || '').trim();
  if (!q) {
    return { statusCode: 200, headers, body: JSON.stringify({ results: [] }) };
  }

  const directId = extractYouTubeVideoId(q);
  if (directId) {
    const track = await resolveTrack(q);
    return { statusCode: 200, headers, body: JSON.stringify({ results: track ? [track] : [] }) };
  }

  try {
    const resp = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%3D%3D`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'th,en-US;q=0.9,en;q=0.8',
        },
      }
    );
    const html = await resp.text();
    const results = parseYouTubeSearchHtml(html);
    return {
      statusCode: 200,
      headers: { ...headers, 'Cache-Control': 'public, max-age=600' },
      body: JSON.stringify({ results }),
    };
  } catch (err) {
    return {
      statusCode: 502,
      headers,
      body: JSON.stringify({ error: err?.message || 'Search failed', results: [] }),
    };
  }
}
