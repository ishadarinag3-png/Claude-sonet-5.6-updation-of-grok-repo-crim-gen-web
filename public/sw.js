/* CLPA PWA shell worker.
 *
 * Cache policy (deliberately minimal): only the exact standalone offline
 * notice, the web app manifest and the two install icons are cached.
 * Application routes, judgments, lessons, API/RSC responses, auth and
 * user data are NEVER cached or served from cache, so offline use can
 * never present stale legal content as current law.
 *
 * Navigations are network-first; only when the network fails does the
 * cached offline notice answer. Everything else is left to the browser.
 */
const CACHE = 'clpa-shell-v1';
const SHELL_PATHS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];
const shellUrls = new Set(
  SHELL_PATHS.map((path) => new URL(path, self.location.origin).href),
);
const offlineUrl = new URL('/offline.html', self.location.origin).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      for (const url of shellUrls) {
        const response = await fetch(
          new Request(url, { credentials: 'omit', cache: 'no-store', redirect: 'error' }),
        );
        if (!response.ok || response.redirected || response.type === 'opaque') {
          throw new Error('PWA shell asset unavailable');
        }
        await cache.put(url, response);
      }
    } catch (error) {
      // Fail closed: a partial shell must never activate.
      await caches.delete(CACHE);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      // Only retire our own previous shell caches; the scoped
      // /offline-study/ worker and any other caches are untouched.
      if (name.startsWith('clpa-shell-') && name !== CACHE) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    // Network-first, response never stored. Offline => offline notice.
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        const cache = await caches.open(CACHE);
        const offline = await cache.match(offlineUrl);
        return offline || Response.error();
      }
    })());
    return;
  }

  // Exact shell assets only (query strings and cross-origin excluded by
  // exact URL match). All other requests go straight to the network.
  if (!shellUrls.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request.url);
    if (cached) return cached;
    return fetch(request);
  })());
});
