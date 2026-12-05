const SHELL_CACHE = 'frflow-shell-v2';
const DATA_CACHE = 'frflow-data-v1';
const TILE_CACHE = 'frflow-tiles-v1';
const API_CACHE = 'frflow-api-v2';

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
];

const KEEP_CACHES = new Set([SHELL_CACHE, DATA_CACHE, TILE_CACHE, API_CACHE]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => !KEEP_CACHES.has(k)).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Raster map tiles (OpenTopoMap / OpenStreetMap): Cache-first for offline canyons
  if (
    url.hostname.includes('tile.opentopomap.org') ||
    url.hostname.includes('tile.openstreetmap.org')
  ) {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request)
            .then((response) => {
              if (response.ok || response.type === 'opaque') {
                cache.put(request, response.clone()).catch(() => {});
              }
              return response;
            })
            .catch(() => cached || Response.error());
        })
      )
    );
    return;
  }

  // 2. Live USGS, Colorado DWR, and Open-Meteo APIs: Network-first with offline cache fallback
  if (
    url.hostname.includes('waterservices.usgs.gov') ||
    url.hostname.includes('dwr.state.co.us') ||
    url.hostname.includes('api.open-meteo.com')
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(API_CACHE).then((cache) => cache.put(request, copy).catch(() => {}));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // 3. Statewide GeoJSON layers (/data/*.json): Cache-first with background refresh
  if (url.origin === self.location.origin && url.pathname.startsWith('/data/')) {
    event.respondWith(
      caches.open(DATA_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((response) => {
              if (response.ok) {
                cache.put(request, response.clone()).catch(() => {});
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
    return;
  }

  // 4. Google Fonts: Cache-first
  if (
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com')
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy).catch(() => {}));
            }
            return response;
          })
      )
    );
    return;
  }

  // 5. Same-origin app shell: Stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy).catch(() => {}));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
