// SwapLite service worker: app shell cached up-front (tiny),
// heavy converter libraries cached lazily on first use. Fully offline after that.
// Bump VERSION on every release so old caches are purged on activate.
const VERSION = 'swaplite-v4';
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
  if (e.request.method !== 'GET' || e.request.headers.has('range')) return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const network = fetch(e.request).then(async (res) => {
    if (res.status === 200) {
      const cache = await caches.open(VERSION);
      await cache.put(e.request, res.clone());
    }
    return res;
  });
  if (e.request.mode === 'navigate') {
    // network-first for the page itself: never serve a stale shell online
    e.respondWith(network.catch(async () =>
      (await caches.match(e.request)) || caches.match('index.html')));
    return;
  }
  // assets: stale-while-revalidate, but keep the SW alive until the
  // cache update actually lands
  e.waitUntil(network.catch(() => {}));
  e.respondWith(caches.match(e.request).then((hit) => hit || network));
});
