import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

// Residual PWA/service-worker + CI audit guards (branch monkey/infra-pwaci).
// Shape/behaviour locks only: green CI at the exact head and emulator proof
// remain owed; verified phases 0/65, gates 0/12, Level A 0.

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const root = 'https://academy.invalid';

function withUrl(response: Response, url: string): Response {
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

interface Harness {
  handlers: Map<string, Function>;
  puts: string[];
  deleted: string[];
  cached: Map<string, Response>;
  setFetch: (fn: (url: string) => Promise<Response>) => void;
}

function loadWorker(code: string, opts: { active?: boolean } = {}): Harness {
  const handlers = new Map<string, Function>();
  const cached = new Map<string, Response>();
  const puts: string[] = [];
  const deleted: string[] = [];
  let fetchFn: (url: string) => Promise<Response> = async (url) =>
    withUrl(new Response('fresh:' + url, { status: 200, headers: { 'content-type': 'text/html' } }), url);
  const cache = {
    match: async (request: string) => cached.get(request)?.clone(),
    put: async (request: string, response: Response) => { puts.push(request); cached.set(request, response); },
    keys: async () => [...cached.keys()].map((url) => ({ url })),
  };
  vm.runInNewContext(code, {
    self: {
      location: { origin: root },
      registration: { active: opts.active ? {} : null },
      addEventListener: (name: string, cb: Function) => handlers.set(name, cb),
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
    },
    URL, Request, Response,
    caches: {
      open: async () => cache,
      has: async () => cached.size > 0,
      keys: async () => ['clpa-shell-v1'],
      delete: async (name: string) => { deleted.push(name); return true; },
    },
    fetch: async (request: Request | string) => fetchFn(typeof request === 'string' ? request : request.url),
  });
  return { handlers, puts, deleted, cached, setFetch: (fn) => { fetchFn = fn; } };
}

async function dispatch(h: Harness, url: string, init: Record<string, unknown> = {}) {
  let responsePromise: Promise<Response> | undefined;
  h.handlers.get('fetch')!({
    request: { url, method: 'GET', mode: 'cors', destination: '', ...init },
    respondWith: (p: Promise<Response>) => { responsePromise = p; },
  });
  return responsePromise;
}

async function runInstall(h: Harness) {
  let done: Promise<unknown> | undefined;
  h.handlers.get('install')!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
  await done;
}

for (const [label, file, asset, sensitive] of [
  ['main shell worker', 'public/sw.js', '/offline.html',
    ['/api/ai/tutor', '/admin', '/login', '/billing', '/api/billing/webhook']],
  ['offline-study worker', 'public/offline-study/sw.js', '/offline-study/index.html',
    ['/api/ai/tutor', '/admin', '/offline-study/../admin', '/judgments']],
] as const) {
  test(`${label}: shell assets are network-first so a changed asset is never served stale indefinitely`, async () => {
    const h = loadWorker(read(file));
    h.cached.set(root + asset, new Response('STALE', { status: 200 }));
    const res = await dispatch(h, root + asset);
    assert.ok(res, 'shell asset intercepted');
    assert.match(await (await res).text(), /fresh:/, 'online shell fetch must prefer the network copy');
    assert.ok(h.puts.includes(root + asset), 'validated fresh copy refreshes the cache');
  });

  test(`${label}: offline shell fetch falls back to cache; sensitive routes never intercepted`, async () => {
    const h = loadWorker(read(file));
    h.cached.set(root + asset, new Response('CACHED-SHELL', { status: 200 }));
    h.setFetch(async () => { throw new Error('offline'); });
    const res = await dispatch(h, root + asset);
    assert.ok(res);
    assert.equal(await (await res).text(), 'CACHED-SHELL');
    for (const path of sensitive) {
      assert.equal(await dispatch(h, root + path), undefined, path);
      assert.equal(await dispatch(h, root + path, { method: 'POST' }), undefined, path + ' POST');
    }
  });

  test(`${label}: install fetches and validates every asset before writing any cache entry`, async () => {
    const h = loadWorker(read(file), { active: true });
    let calls = 0;
    h.setFetch(async (url) => {
      calls += 1;
      if (calls === 2) return withUrl(new Response('gone', { status: 404 }), url);
      return withUrl(new Response('ok', { status: 200, headers: { 'content-type': 'text/html' } }), url);
    });
    await assert.rejects(runInstall(h), 'partial shell must fail install');
    assert.deepEqual(h.puts, [], 'no cache entry may be written before all assets validate');
    assert.deepEqual(h.deleted, [], 'failed update must not delete the possibly-live cache');
  });

  test(`${label}: an HTML fallback page is never cached as a non-HTML shell asset`, async () => {
    const h = loadWorker(read(file));
    // Every asset answers 200 text/html (SPA/login fallback): manifest/icons/
    // css/js must be rejected, so install fails closed instead of caching HTML.
    h.setFetch(async (url) =>
      withUrl(new Response('<html>login</html>', { status: 200, headers: { 'content-type': 'text/html' } }), url));
    await assert.rejects(runInstall(h));
    assert.deepEqual(h.puts, []);
  });
}

test('offline-study worker activates promptly so updates are not stranded behind open tabs', () => {
  assert.match(read('public/offline-study/sw.js'), /skipWaiting\(\)/);
});

test('offline pages carry a restrictive CSP and make no verified/commercial claim', () => {
  const offline = read('public/offline.html');
  assert.match(offline, /http-equiv="Content-Security-Policy"[^>]*default-src 'none'/);
  assert.match(offline, /name="robots" content="noindex/);
  const index = read('public/offline-study/index.html');
  assert.match(index, /http-equiv="Content-Security-Policy"[^>]*default-src 'self'/);
  assert.match(index, /worker-src 'self'/);
  assert.doesNotMatch(index, /private practice pack/i, 'pack is public; wording must not imply private data');
  for (const html of [offline, index]) {
    assert.doesNotMatch(html, /officially verified|verified judgments|commercial|subscribe|premium/i);
    assert.doesNotMatch(html, /https?:\/\//, 'no external resources on offline pages');
  }
});

test('offline-study manifest is installable-shaped and honest', () => {
  const manifest = JSON.parse(read('public/offline-study/manifest.webmanifest'));
  assert.equal(manifest.scope, '/offline-study/');
  assert.equal(manifest.start_url, '/offline-study/index.html');
  assert.match(manifest.description, /no personal data or judgments cached/i);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'icons required for installability');
  for (const icon of manifest.icons) {
    assert.ok(existsSync(new URL('../../public' + icon.src, import.meta.url)), icon.src);
    assert.match(icon.sizes, /^(192x192|512x512)$/);
  }
});

test('offline-study app never claims ready/installed before the worker is active with a complete cache', async () => {
  const code = read('public/offline-study/app.js');
  const elements = new Map<string, any>();
  const element = (id: string) => {
    if (!elements.has(id)) {
      elements.set(id, {
        id, textContent: '', disabled: false, listeners: new Map(),
        addEventListener(name: string, cb: Function) { this.listeners.set(name, cb); },
      });
    }
    return elements.get(id);
  };
  // Registration exists but worker still installing; cache name exists but empty.
  const registration: any = { scope: root + '/offline-study/', active: null, installing: { state: 'installing', addEventListener() {} }, waiting: null };
  vm.runInNewContext(code, {
    document: { getElementById: element },
    location: { origin: root },
    URL, setTimeout, clearTimeout,
    navigator: {
      serviceWorker: {
        getRegistration: async () => registration,
        register: async () => registration,
        ready: Promise.resolve(registration),
      },
    },
    caches: {
      has: async () => true,
      open: async () => ({ keys: async () => [] }),
      keys: async () => ['clpa-public-offline-study-v1'],
      delete: async () => true,
    },
    window: { caches: {} },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(element('status').textContent, 'Not installed on this device.',
    `premature claim: ${element('status').textContent}`);
  assert.match(code, /\.active\b/, 'readiness must require an active worker');
  assert.match(code, /cache\.keys\(\)|\.keys\(\)/, 'readiness must verify complete cache contents');
});

test('CI residual: exact action refs locked, no shell interpolation, Java 21 asserted, no secret echo', () => {
  const ci = read('.github/workflows/clpav4-quality.yml');
  // Exact refs: any bump is a reviewed change. (SHA pinning still owed; it
  // needs network verification and must not be fabricated offline.)
  const uses = [...ci.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  assert.deepEqual(uses.sort(), ['actions/checkout@v4', 'oven-sh/setup-bun@v2']);
  assert.match(ci, /bun-version: '1\.4\.0'/);
  // No GitHub expression interpolation inside run blocks (shell injection);
  // the only expressions are the concurrency group.
  for (const line of ci.split('\n')) {
    if (line.includes('${{')) assert.match(line, /^\s*group:/, line);
  }
  assert.doesNotMatch(ci, /secrets\.|printenv|^\s*env\s*\|/m);
  // Only empty external-AI key may appear; no other key/secret/token env.
  for (const m of ci.matchAll(/^\s+([A-Z_]*(?:API_KEY|SECRET|TOKEN)[A-Z_]*):\s*(.*)$/gm)) {
    assert.equal(m[1], 'GEMINI_API_KEY', m[1]);
    assert.equal(m[2].trim(), "''", 'external AI key must stay empty in CI');
  }
  // Every emulator step asserts the JDK major version, not just prints it.
  assert.equal(ci.match(/grep -Eq 'version "21/g)?.length, 4, 'toolchain step + each emulator step asserts Java 21 (ops6)');
  assert.doesNotMatch(ci, /^\s+java -version\s*$/m, 'bare java -version is not an assertion');
  // Fail-closed core gates present with exact commands, nothing swallowed.
  for (const cmd of ['bun run typecheck', 'bun run lint', 'bun run test 2>&1 | tee', 'bun run test:security', 'bun run build']) {
    assert.ok(ci.includes(cmd), cmd);
  }
  assert.doesNotMatch(ci, /continue-on-error|set \+e/);
  const trueLines = ci.split('\n').filter((l) => l.includes('|| true'));
  for (const line of trueLines) assert.match(line, /trap|cat .*\.log/, line);
  // Telemetry off, no deployment/payment/publish surface.
  assert.match(ci, /^env:\n {2}NEXT_TELEMETRY_DISABLED: '1'/m);
  assert.doesNotMatch(ci, /firebase deploy|vercel|netlify|stripe|npm publish|docker push|upload-artifact/i);
});
