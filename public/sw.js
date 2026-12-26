/* CLPA PWA shell worker.
 *
 * Cache policy (deliberately minimal): only the exact standalone offline
 * notice, the web app manifest and the two install icons are cached.
 * Application routes, judgments, lessons, API/RSC responses, auth and
 * user data are NEVER cached or served from cache, so offline use can
 * never present stale legal content as current law.
 *
 * Navigations are network-first; only when the network fails does the
 * cached offline notice answer. Shell assets are also network-first with
 * a validated cache refresh, so a changed offline notice/manifest/icon is
 * picked up online instead of being served stale until a manual cache
 * version bump; the cache only answers when the network fails or returns
 * something that must not be cached. Everything else is left to the browser.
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

// A response may enter the shell cache only if it is the exact asset asked
// for: successful, unredirected, same-origin (not opaque) and not an HTML
// fallback/login page masquerading as the manifest or an icon.
function isCacheableShellResponse(url, response) {
  if (!response.ok || response.redirected || response.type === 'opaque') return false;
  if (response.url && response.url !== url) return false;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!url.endsWith('.html') && contentType.includes('text/html')) return false;
  return true;
}

async function fetchShellAsset(url) {
  return fetch(
    new Request(url, { credentials: 'omit', cache: 'no-store', redirect: 'error' }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // Fetch and validate every asset before writing any cache entry, so a
    // failed update never partially overwrites the live shell.
    const fetched = [];
    for (const url of shellUrls) {
      const response = await fetchShellAsset(url);
      if (!isCacheableShellResponse(url, response)) {
        throw new Error('PWA shell asset unavailable');
      }
      fetched.push([url, response]);
    }
    const cache = await caches.open(CACHE);
    try {
      for (const [url, response] of fetched) {
        await cache.put(url, response);
      }
    } catch (error) {
      // Fail closed: a partial shell must never activate. Only delete the
      // cache when no worker is active yet; during an update this cache
      // name may be the live shell, and an orphaned partial cache is
      // retired by the next successful activation instead.
      if (!self.registration?.active) {
        await caches.delete(CACHE);
      }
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
    try {
      // Network-first, credential-free: fresh shell online, cache offline.
      const response = await fetchShellAsset(request.url);
      if (isCacheableShellResponse(request.url, response)) {
        try {
          await cache.put(request.url, response.clone());
        } catch {
          // Cache refresh is best-effort; the fresh response still serves.
        }
        return response;
      }
      const cached = await cache.match(request.url);
      return cached || response;
    } catch {
      const cached = await cache.match(request.url);
      return cached || Response.error();
    }
  })());
});
