/* Intentionally scope to /offline-study/. Never cache application routes, legal records or user data. */
const CACHE = 'clpa-public-offline-study-v1';
const PATHS = ['/offline-study/index.html','/offline-study/style.css','/offline-study/app.js','/offline-study/manifest.webmanifest'];
const allowed = new Set(PATHS.map(path => new URL(path, self.location.origin).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      for (const url of allowed) {
        const response = await fetch(new Request(url,{credentials:'omit',cache:'no-store',redirect:'error'}));
        if (!response.ok || response.redirected || response.type === 'opaque') throw new Error('Public offline asset unavailable');
        await cache.put(url,response);
      }
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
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
    return await cache.match(event.request.url) || fetch(event.request);
  })());
});
