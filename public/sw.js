const CACHE_VERSION = 'posestudio-v1';
const STATIC_ASSETS_REGEX = /\/(models|textures)\/.*|\.(glb|png|bin|svg|json|woff2?)$/i;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => {
      return cache.addAll(['./', './index.html', './manifest.json', './icon.svg']).catch(() => undefined);
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-First for heavy 3D GLB models, textures, and icons
  if (STATIC_ASSETS_REGEX.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) {
          cache.put(req, fresh.clone());
        }
        return fresh;
      }),
    );
    return;
  }

  // Network-First for HTML / JS / CSS bundles with offline cache fallback
  event.respondWith(
    fetch(req)
      .then((fresh) => {
        if (fresh.ok) {
          const copy = fresh.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
        }
        return fresh;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const fallback = await caches.match('./index.html');
          if (fallback) return fallback;
        }
        throw new Error('Offline and not cached');
      }),
  );
});
