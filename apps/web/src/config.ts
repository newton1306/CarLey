export const DEFAULT_CENTER = {
  lat: 13.7563,
  lng: 100.5018,
};

/**
 * Worker base URL. Empty string uses same-origin (Vite dev proxy or Pages Functions).
 * When deploying frontend on GitHub Pages / Cloudflare Pages separately from Worker,
 * set VITE_WORKER_URL=https://car-dashboard-worker.<your-subdomain>.workers.dev
 */
export function getWorkerHttpBase(): string {
  const envUrl = import.meta.env.VITE_WORKER_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.replace(/\/$/, '');
  }
  return '';
}

export function getWorkerWsBase(): string {
  const httpBase = getWorkerHttpBase();
  if (httpBase) {
    return httpBase.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

export const MAP_STYLES = {
  day: 'https://tiles.openfreemap.org/styles/liberty',
  night: 'https://tiles.openfreemap.org/styles/dark',
} as const;
