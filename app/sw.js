// SwapLite service worker: app shell cached up-front (tiny),
// heavy converter libraries cached lazily on first use. Fully offline after that.
const VERSION = 'swaplite-v1';
const SHELL = [
  '.', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/main.js', 'js/core.js', 'js/converters.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const network = fetch(e.request).then((res) => {
        if (res.ok && new URL(e.request.url).origin === location.origin) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(e.request, copy));
        }
        return res;
      }).catch(() => hit);
      // shell: cache-first for instant open; vendor libs: cache-first too
      return hit || network;
    })
  );
});
