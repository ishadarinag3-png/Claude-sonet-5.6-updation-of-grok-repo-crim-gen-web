'use strict';
const status = document.getElementById('status');
const enable = document.getElementById('enable');
const remove = document.getElementById('remove');
const cacheName = 'clpa-public-offline-study-v1';
const packPaths = ['/offline-study/index.html','/offline-study/style.css','/offline-study/app.js','/offline-study/manifest.webmanifest'];
const scope = new URL('/offline-study/', location.origin).href;
const hasSupport = 'serviceWorker' in navigator && 'caches' in window;
const exactRegistration = async () => {
  const registration = await navigator.serviceWorker.getRegistration(scope);
  return registration?.scope === scope ? registration : null;
};
// Ready/installed may only be claimed when this scope's worker is active
// AND every pack asset is actually in the cache. A registration that is
// still installing, or a cache that merely exists (opened during install),
// proves neither. serviceWorker.ready is not used: it can resolve for the
// root-scope worker, which says nothing about this pack.
const packReady = async () => {
  const registration = await exactRegistration();
  if (!registration?.active) return false;
  if (!await caches.has(cacheName)) return false;
  const cache = await caches.open(cacheName);
  const cachedUrls = new Set((await cache.keys()).map(request => request.url));
  return packPaths.every(path => cachedUrls.has(new URL(path, location.origin).href));
};
const waitForActivation = async (registration) => {
  const worker = registration.installing || registration.waiting;
  if (!worker || worker.state === 'activated') return;
  await Promise.race([
    new Promise(resolve => {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated' || worker.state === 'redundant') resolve();
      });
    }),
    new Promise(resolve => setTimeout(resolve, 15000)),
  ]);
};
enable.addEventListener('click', async () => {
  if (!hasSupport) {status.textContent='Offline storage unavailable in this browser.';return;}
  enable.disabled=true;
  try {
    const registration = await navigator.serviceWorker.register('/offline-study/sw.js', {scope: '/offline-study/'});
    status.textContent='Pack installation requested. Wait until the offline pack is ready, then reopen this page.';
    await waitForActivation(registration);
    status.textContent=await packReady()?'Offline pack ready on this device. Reopen this page when offline.':'Installation not yet confirmed. Reopen when online.';
  } catch {
    status.textContent='Offline setup failed. Make sure you are online on a secure connection.';
  } finally {enable.disabled=false;}
});
remove.addEventListener('click', async () => {
  if (!hasSupport) {status.textContent='Offline storage unavailable.';return;}
  try {
    const registration=await exactRegistration();
    if (registration) await registration.unregister();
    for (const name of await caches.keys()) if (name.startsWith('clpa-public-offline-study-')) await caches.delete(name);
    status.textContent='Offline pack removed. Reload this page to finish disabling it.';
  } catch {status.textContent='Could not clear the offline pack. Try again or use browser site settings.';}
});
(async()=> {
  if(!hasSupport){status.textContent='Offline storage unavailable in this browser.';return;}
  try {status.textContent=await packReady()?'Offline pack installed.':'Not installed on this device.';}
  catch{status.textContent='Unable to check offline storage.';}
})();
