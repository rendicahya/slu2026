// Service worker template. scripts/sw-plugin.js fills in the version and the precache list at build
// time and writes the result to dist/sw.js. Everything the app needs (code, fonts, race data,
// routes) is cached on install, so the site opens without a signal. Map tiles are not cached.

const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `lawu-${VERSION}`;
const RUNTIME = 'lawu-runtime';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lawu-') && k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Pages: the network first, so a new deploy shows up at once; the cached shell when offline
  // or when a weak signal takes more than a few seconds.
  if (req.mode === 'navigate') {
    const cached = () => caches.match('./', { cacheName: CACHE, ignoreVary: true });
    const net = fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./', copy));
      }
      return res;
    });
    const slow = new Promise((ok) => setTimeout(ok, 4000)).then(cached);
    event.respondWith(
      Promise.race([net.catch(cached), slow]).then((r) => r || net.catch(cached)).then((r) => r || Response.error()),
    );
    return;
  }

  // Everything else: from the cache, else the network (kept for next time). ignoreVary: module
  // scripts send an Origin header the precache requests did not, and some servers vary on it.
  event.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(RUNTIME).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
