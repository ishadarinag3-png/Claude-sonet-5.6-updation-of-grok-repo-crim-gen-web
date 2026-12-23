'use strict';
const status = document.getElementById('status');
const enable = document.getElementById('enable');
const remove = document.getElementById('remove');
const cacheName = 'clpa-public-offline-study-v1';
const scope = new URL('/offline-study/', location.origin).href;
const hasSupport = 'serviceWorker' in navigator && 'caches' in window;
const exactRegistration = async () => {
  const registration = await navigator.serviceWorker.getRegistration(scope);
  return registration?.scope === scope ? registration : null;
};
enable.addEventListener('click', async () => {
  if (!hasSupport) {status.textContent='Offline storage unavailable in this browser.';return;}
  enable.disabled=true;
  try {
    await navigator.serviceWorker.register('/offline-study/sw.js', {scope: '/offline-study/'});
    status.textContent='Pack installation requested. Wait until the offline pack is ready, then reopen this page.';
    await navigator.serviceWorker.ready;
    const registration = await exactRegistration();
    const cacheReady = await caches.has(cacheName);
    status.textContent=registration && cacheReady?'Offline pack ready on this device. Reopen this page when offline.':'Installation not yet confirmed. Reopen when online.';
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
  try {status.textContent=(await exactRegistration()) && await caches.has(cacheName)?'Offline pack installed.':'Not installed on this device.';}
  catch{status.textContent='Unable to check offline storage.';}
})();
