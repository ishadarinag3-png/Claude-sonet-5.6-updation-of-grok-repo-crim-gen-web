/* Intentionally scoped to /offline-study/. Never cache application routes,
 * legal records or user data: only the exact public fictional study pack
 * below is cached. Assets are network-first with a validated cache refresh
 * so an updated pack (including its honesty wording) is picked up online
 * instead of being served stale until a manual cache version bump; the
 * cache only answers when the network fails or returns something that
 * must not be cached. */
const CACHE = 'clpa-public-offline-study-v1';
const PATHS = ['/offline-study/index.html','/offline-study/style.css','/offline-study/app.js','/offline-study/manifest.webmanifest'];
const allowed = new Set(PATHS.map(path => new URL(path, self.location.origin).href));

// A response may enter the pack cache only if it is the exact asset asked
// for: successful, unredirected, same-origin (not opaque) and not an HTML
// fallback/login page masquerading as css/js/manifest.
function isCacheablePackResponse(url, response) {
  if (!response.ok || response.redirected || response.type === 'opaque') return false;
  if (response.url && response.url !== url) return false;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!url.endsWith('.html') && contentType.includes('text/html')) return false;
  return true;
}

async function fetchPackAsset(url) {
  return fetch(new Request(url, { credentials: 'omit', cache: 'no-store', redirect: 'error' }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Fetch and validate every asset before writing any cache entry, so a
    // failed update never partially overwrites the live pack.
    const fetched = [];
    for (const url of allowed) {
      const response = await fetchPackAsset(url);
      if (!isCacheablePackResponse(url, response)) throw new Error('Public offline asset unavailable');
      fetched.push([url, response]);
    }
    const cache = await caches.open(CACHE);
    try {
      for (const [url, response] of fetched) {
        await cache.put(url, response);
      }
    } catch (error) {
      // Fail closed, but never delete the possibly-live pack cache during
      // an update; an orphaned partial cache is retired on next activation.
      if (!self.registration?.active) await caches.delete(CACHE);
      throw error;
    }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('clpa-public-offline-study-') && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !allowed.has(event.request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetchPackAsset(event.request.url);
      if (isCacheablePackResponse(event.request.url, response)) {
        try {
          await cache.put(event.request.url, response.clone());
        } catch {
          // Cache refresh is best-effort; the fresh response still serves.
        }
        return response;
      }
      return await cache.match(event.request.url) || response;
    } catch {
      return await cache.match(event.request.url) || Response.error();
    }
  })());
});
