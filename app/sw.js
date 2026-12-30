// SwapLite service worker: app shell cached up-front (tiny),
// heavy converter libraries cached lazily on first use. Fully offline after that.
// Bump VERSION on every release so old caches are purged on activate.
//
// Strategy, to avoid version skew (new index.html running old main.js):
// - Shell (navigation, js/*, styles.css, manifest, anything else):
//   network-first with cache fallback, so online loads always get a
//   consistent set of shell files; offline loads get the last cached set.
// - vendor/ and icons/: stale-while-revalidate. They only change with a
//   release (which bumps VERSION and purges the old cache), so serving
//   the cached copy instantly is safe.
// Only same-origin 200 GETs are cached. Query strings are stripped from
// shell/icon cache keys (one entry per file, no unbounded ?v= variants);
// vendor URLs keep their query, in case a versioned vendor URL appears.
const VERSION = 'swaplite-v7';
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

async function cachePut(key, res) {
  if (res.status !== 200) return;
  try {
    const cache = await caches.open(VERSION);
    await cache.put(key, res.clone());
  } catch { /* a failed cache write must never break the response */ }
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || e.request.headers.has('range')) return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;

  const scopePath = new URL(self.registration.scope).pathname;
  const rel = url.pathname.startsWith(scopePath)
    ? url.pathname.slice(scopePath.length)
    : url.pathname.replace(/^\//, '');
  const lazy = rel.startsWith('vendor/') || rel.startsWith('icons/');
  const key = rel.startsWith('vendor/')
    ? e.request.url
    : url.origin + url.pathname; // strip query/hash: one entry per shell file
  const navigate = e.request.mode === 'navigate';

  if (!lazy || navigate) {
    // Network-first. 'no-cache' revalidates with the server (cheap 304s)
    // instead of trusting the HTTP cache, which could hand back a stale
    // main.js to pair with a fresh index.html. Navigation requests keep
    // their original fetch (the browser revalidates those itself).
    e.respondWith((async () => {
      try {
        const res = navigate
          ? await fetch(e.request)
          : await fetch(e.request, { cache: 'no-cache' });
        await cachePut(key, res);
        return res;
      } catch (err) {
        const hit = await caches.match(key);
        if (hit) return hit;
        if (navigate) {
          const index = await caches.match(new URL('index.html', self.registration.scope).href);
          if (index) return index;
        }
        throw err;
      }
    })());
    return;
  }

  // vendor/ + icons/: stale-while-revalidate, keeping the SW alive
  // until the background cache update actually lands.
  const network = fetch(e.request).then(async (res) => {
    await cachePut(key, res);
    return res;
  });
  e.waitUntil(network.catch(() => {}));
  e.respondWith(caches.match(key).then((hit) => hit || network));
});
