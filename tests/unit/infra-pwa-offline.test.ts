import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const root = 'https://academy.invalid';

test('PWA manifest is installable and makes no offline legal-content claim', () => {
  const manifest = read('app/manifest.ts');
  assert.match(manifest, /MetadataRoute\.Manifest/);
  assert.match(manifest, /name:\s*'Criminal Law Practice Academy'/);
  assert.match(manifest, /short_name:\s*'CLPA'/);
  assert.match(manifest, /start_url:\s*'\/'/);
  assert.match(manifest, /scope:\s*'\/'/);
  assert.match(manifest, /display:\s*'standalone'/);
  assert.match(manifest, /legal content requires a network connection and is not cached/i);
  assert.doesNotMatch(manifest, /offline (judgments|lessons|legal research|precedents)/i);
  for (const icon of ['public/icons/icon-192.png', 'public/icons/icon-512.png', 'public/icons/maskable-512.png']) {
    assert.ok(existsSync(new URL('../../' + icon, import.meta.url)), icon);
    assert.ok(manifest.includes('/' + icon.replace('public/', '')), icon);
  }
  assert.match(manifest, /purpose:\s*'maskable'/);
});

test('offline shell is standalone and warns cached legal content is unavailable', () => {
  const html = read('public/offline.html');
  assert.match(html, /You are offline/i);
  assert.match(html, /legal content is not cached/i);
  assert.match(html, /may be stale/i);
  assert.match(html, /reconnect/i);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+stylesheet/i);
  assert.doesNotMatch(html, /judgment-search|\/api\/|firestore/i);
});

test('service worker caches only exact shell assets and network-first navigations', async () => {
  const code = read('public/sw.js');
  const handlers = new Map<string, Function>();
  const cached = new Map<string, Response>();
  const puts: string[] = [];
  const deleted: string[] = [];
  let fetchMode: 'ok' | 'fail' = 'ok';
  const cache = {
    match: async (request: string) => cached.get(request)?.clone(),
    put: async (request: string, response: Response) => { puts.push(request); cached.set(request, response); },
  };
  vm.runInNewContext(code, {
    self: {
      location: { origin: root },
      addEventListener: (name: string, cb: Function) => handlers.set(name, cb),
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
    },
    URL, Request, Response,
    caches: {
      open: async () => cache,
      keys: async () => ['clpa-shell-v0', 'clpa-shell-v1', 'clpa-public-offline-study-v1', 'other'],
      delete: async (name: string) => { deleted.push(name); return true; },
    },
    fetch: async (request: Request | string) => {
      if (fetchMode === 'fail') throw new Error('offline');
      const url = typeof request === 'string' ? request : request.url;
      return new Response('network:' + url, { status: 200 });
    },
  });

  let installDone: Promise<unknown> | undefined;
  handlers.get('install')!({ waitUntil: (p: Promise<unknown>) => { installDone = p; } });
  await installDone;
  assert.deepEqual(puts.sort(), [
    root + '/icons/icon-192.png',
    root + '/icons/icon-512.png',
    root + '/manifest.webmanifest',
    root + '/offline.html',
  ].sort());

  let activateDone: Promise<unknown> | undefined;
  handlers.get('activate')!({ waitUntil: (p: Promise<unknown>) => { activateDone = p; } });
  await activateDone;
  assert.deepEqual(deleted, ['clpa-shell-v0'], 'only old shell caches are deleted');

  const handle = handlers.get('fetch')!;
  const dispatch = async (url: string, init: Record<string, unknown> = {}) => {
    let responsePromise: Promise<Response> | undefined;
    handle({
      request: { url, method: 'GET', mode: 'cors', destination: '', ...init },
      respondWith: (p: Promise<Response>) => { responsePromise = p; },
    });
    return responsePromise;
  };

  // Exact shell asset is served from cache.
  const shell = await dispatch(root + '/offline.html');
  assert.ok(shell);
  assert.match(await (await shell).text(), /network:/);

  // Legal/API/RSC/auth/admin/query/cross-origin/non-GET traffic is never intercepted.
  for (const [url, init] of [
    [root + '/judgments', { mode: 'cors' }],
    [root + '/api/health', { mode: 'cors' }],
    [root + '/courses?_rsc=abc', { mode: 'cors' }],
    [root + '/admin', { mode: 'cors' }],
    [root + '/offline.html?token=secret', { mode: 'cors' }],
    ['https://untrusted.invalid/offline.html', { mode: 'cors' }],
    [root + '/offline.html', { method: 'POST', mode: 'cors' }],
  ] as const) {
    assert.equal(await dispatch(url, init), undefined, url);
  }

  // Navigations are network-first and never stored; offline fallback is the shell.
  const putsBeforeNav = puts.length;
  const onlineNav = await dispatch(root + '/judgments', { mode: 'navigate' });
  assert.ok(onlineNav);
  assert.match(await (await onlineNav).text(), /\/judgments/);
  assert.equal(puts.length, putsBeforeNav, 'navigation response must not be cached');

  fetchMode = 'fail';
  const offlineNav = await dispatch(root + '/judgments', { mode: 'navigate' });
  assert.ok(offlineNav);
  assert.match(await (await offlineNav).text(), /\/offline\.html/);
});

test('registration is production-only and worker script is never HTTP-cached', () => {
  const registrar = read('components/PwaRegistrar.tsx');
  assert.match(registrar, /'use client'/);
  assert.match(registrar, /process\.env\.NODE_ENV !== 'production'/);
  assert.match(registrar, /serviceWorker\.register\('\/sw\.js'/);
  assert.match(registrar, /scope:\s*'\/'/);
  assert.match(registrar, /updateViaCache:\s*'none'/);
  const layout = read('app/layout.tsx');
  assert.match(layout, /<PwaRegistrar \/>/);
  assert.match(layout, /appleWebApp/);
  const config = read('next.config.ts');
  assert.match(config, /source:\s*'\/sw\.js'/);
  assert.match(config, /Cache-Control', value: 'no-cache, no-store, must-revalidate'/);
  assert.match(config, /Service-Worker-Allowed', value: '\/'/);
});
