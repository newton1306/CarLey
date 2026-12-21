import { resolveYouTubeUrl, searchYouTube } from './yt-search';

export { CarRoomDO } from './room-do';

export interface Env {
  CAR_ROOM: DurableObjectNamespace;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/health') {
      return jsonResponse({ ok: true, service: 'car-dashboard-worker' });
    }

    // WebSocket or room snapshot: /ws/room/:roomId
    if (pathname.startsWith('/ws/room/')) {
      const roomId = pathname.replace('/ws/room/', '').trim().toUpperCase();
      if (!roomId || !/^[A-Z0-9_-]{3,24}$/.test(roomId)) {
        return jsonResponse({ error: 'Invalid roomId' }, 400);
      }
      const id = env.CAR_ROOM.idFromName(roomId);
      const stub = env.CAR_ROOM.get(id);
      return stub.fetch(request);
    }

    // YouTube search proxy: /api/yt/search?q=...
    if (pathname === '/api/yt/search') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (!q) {
        return jsonResponse({ results: [] });
      }
      try {
        const results = await searchYouTube(q);
        return jsonResponse(
          { results },
          200,
          { 'Cache-Control': 'public, max-age=600' }
        );
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : 'Search failed', results: [] },
          502
        );
      }
    }

    // YouTube / YouTube Music link resolver: /api/yt/resolve?url=...
    if (pathname === '/api/yt/resolve') {
      const targetUrl = (url.searchParams.get('url') ?? '').trim();
      if (!targetUrl) {
        return jsonResponse({ error: 'Missing url parameter' }, 400);
      }
      const track = await resolveYouTubeUrl(targetUrl);
      if (!track) {
        return jsonResponse({ error: 'Could not extract YouTube video ID' }, 400);
      }
      return jsonResponse({ track });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },
};
