const CACHE_VERSION = 'v3';
const CACHE_NAME = `flange-guide-${CACHE_VERSION}`;
const PRECACHE_URLS = [
  './Wrench.html',
  './icon.svg',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './manifest.json'
];

async function precacheAssets(forceNetwork = false) {
  const cache = await caches.open(CACHE_NAME);
  const results = await Promise.allSettled(
    PRECACHE_URLS.map(async (url) => {
      const request = forceNetwork
        ? new Request(url, { cache: 'reload' })
        : new Request(url);
      const response = await fetch(request);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${url}`);
      }
      await cache.put(url, response.clone());
      return url;
    })
  );

  const cached = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.filter((r) => r.status === 'rejected').length;
  return {
    version: CACHE_VERSION,
    cacheName: CACHE_NAME,
    cached,
    failed,
    updatedAt: Date.now()
  };
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheAssets(false));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('flange-guide-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache the service worker itself or large APK downloads
  if (url.pathname.endsWith('/sw.js') || url.pathname.toLowerCase().endsWith('.apk')) {
    return;
  }

  // Stale-while-revalidate: serve instantly from cache when available, update in background
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(request, { ignoreSearch: true });
      const networkPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(() => null);

      if (cachedResponse) {
        event.waitUntil(networkPromise);
        return cachedResponse;
      }

      const networkResponse = await networkPromise;
      if (networkResponse) return networkResponse;

      if (request.mode === 'navigate') {
        const fallback = await cache.match('./Wrench.html');
        if (fallback) return fallback;
      }

      return new Response('Offline — resource not cached yet.', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    })
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'REFRESH_CACHE') {
    event.waitUntil(
      precacheAssets(true).then((info) => {
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ type: 'CACHE_UPDATED', ...info });
        }
      })
    );
    return;
  }

  if (data.type === 'CACHE_STATUS') {
    event.waitUntil(
      caches.open(CACHE_NAME)
        .then((cache) => cache.keys())
        .then((keys) => {
          if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({
              type: 'CACHE_STATUS',
              version: CACHE_VERSION,
              cacheName: CACHE_NAME,
              cached: keys.length
            });
          }
        })
    );
  }
});
