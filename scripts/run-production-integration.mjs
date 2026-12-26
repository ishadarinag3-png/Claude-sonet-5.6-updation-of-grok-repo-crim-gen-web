#!/usr/bin/env node
/**
 * Production integration harness — trusted-proxy + durable-store test config.
 *
 * The production build's fail-closed API rate-limit guard requires, for
 * every guarded /api/* route, (a) a trusted client identity and (b) a
 * durable shared quota store; without them it correctly returns 503
 * (API_RATE_LIMIT_IDENTITY_UNAVAILABLE / API_RATE_LIMIT_STORE_UNAVAILABLE).
 * This harness supplies both LOCALLY, exactly as a real deployment would,
 * without weakening the guard:
 *
 *   tests ──> loopback trusted proxy (this script, overwrites
 *             X-Forwarded-For/X-Real-IP with 127.0.0.1, stripping any
 *             client-supplied values) ──> production standalone server
 *             (loopback only, CLPA_TRUST_PROXY_HEADERS=true, hops=1,
 *             file-backed durable quota store in a temp dir, enabled only
 *             via CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION=true)
 *
 * Nothing binds a non-loopback interface, no secret is used (child env is
 * sanitized: secret-shaped keys, stale *_BASE_URL values and armed
 * payment/AI flags are stripped/forced off), payments and external AI
 * stay OFF, and the temp quota state is deleted afterwards.
 *
 * Worktree safety: if this checkout's node_modules is a symlink, Next may
 * copy it verbatim into .next/standalone/node_modules, where the relative
 * target resolves inside .next to a partial tree and the server dies with
 * "Cannot find module ./cpu-profile". A preflight (see
 * standalone-node-modules.mjs) repoints only that broken gitignored
 * artefact symlink at the repo node_modules realpath, logging that this
 * is a symlinked-worktree artefact correction, not proof of standalone
 * tracing completeness; a real traced directory is never touched.
 * The file store is single-host integration infrastructure only; commercial
 * multi-instance production still requires a Firestore/Redis adapter.
 *
 * Usage:
 *   node scripts/run-production-integration.mjs [--port 3100]
 *       Build must already exist (.next/standalone). Runs
 *       `bun test tests/integration` against the proxy and exits with the
 *       test exit code.
 *   node scripts/run-production-integration.mjs --serve [--port 3100]
 *       Starts proxy+server and stays up (for CI browser tests); prints
 *       SMOKE_BASE_URL and stops cleanly on SIGTERM/SIGINT.
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureStandaloneNodeModules } from './standalone-node-modules.mjs';
import { parseIntegrationArgs, sanitizeChildEnv } from './script-guards.mjs';

let serveOnly;
let proxyPort;
try {
  ({ serveOnly, proxyPort } = parseIntegrationArgs(process.argv.slice(2)));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}
const serverPort = proxyPort + 1;
const base = `http://127.0.0.1:${proxyPort}`;
// Repo-anchored, never caller-cwd relative: running from elsewhere must
// not copy into, or spawn, a different tree that happens to have .next.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const standaloneDir = join(repoRoot, '.next', 'standalone');
const serverEntry = join(standaloneDir, 'server.js');

if (!existsSync(serverEntry)) {
  console.error('Missing .next/standalone/server.js — run `bun run build` first.');
  process.exit(2);
}
// Preflight before spawning: repair (or fail fast on) a broken
// .next/standalone/node_modules symlink copied from a symlinked-worktree
// checkout. Real traced directories are never touched.
try {
  ensureStandaloneNodeModules({
    standaloneNodeModules: join(standaloneDir, 'node_modules'),
    repoNodeModules: join(repoRoot, 'node_modules'),
  });
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}
// Standalone output needs public/ and static assets alongside (as in CI).
// Refuse symlinked copy destinations/parents: a planted symlink would
// write outside the repo (same guard as scripts/start.mjs).
function copyIntoStandalone(src, dest) {
  for (const target of [standaloneDir, dirname(dest), dest]) {
    if (existsSync(target) && lstatSync(target).isSymbolicLink()) {
      throw new Error(`refusing to copy through symlinked path: ${target}`);
    }
  }
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
}
try {
  const publicDir = join(repoRoot, 'public');
  if (existsSync(publicDir)) copyIntoStandalone(publicDir, join(standaloneDir, 'public'));
  const staticDir = join(repoRoot, '.next', 'static');
  if (!existsSync(staticDir)) {
    throw new Error('Missing .next/static — run `bun run build` first.');
  }
  copyIntoStandalone(staticDir, join(standaloneDir, '.next', 'static'));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}

const stateDir = mkdtempSync(join(tmpdir(), 'clpa-integration-'));
const quotaFile = join(stateDir, 'shared-quota.json');

const server = spawn(process.execPath, [serverEntry], {
  cwd: repoRoot,
  // Sanitized: parent secrets and armed payment/AI flags never inherit
  // into this local production server (payments/external AI stay OFF).
  env: sanitizeChildEnv(process.env, {
    NODE_ENV: 'production',
    HOSTNAME: '127.0.0.1',
    PORT: String(serverPort),
    NEXT_TELEMETRY_DISABLED: '1',
    // Trusted-proxy test config: only this script's loopback proxy is
    // trusted, and it overwrites forwarded headers (see below).
    CLPA_TRUST_PROXY_HEADERS: 'true',
    CLPA_TRUSTED_PROXY_HOPS: '1',
    // Durable adapter test injection: file-backed store, temp dir only,
    // loopback bind only — every opt-in the resolver demands.
    CLPA_SHARED_QUOTA_STORE: 'file',
    CLPA_SHARED_QUOTA_STORE_FILE: quotaFile,
    CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION: 'true',
  }),
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (d) => process.stderr.write(`[server] ${d}`));
server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

const proxy = http.createServer((req, res) => {
  const headers = { ...req.headers };
  // Trusted proxy behaviour: client-supplied forwarded headers are
  // discarded and replaced with the address this proxy actually saw.
  delete headers['x-forwarded-for'];
  delete headers['x-real-ip'];
  delete headers['forwarded'];
  headers['x-forwarded-for'] = '127.0.0.1';
  headers['x-real-ip'] = '127.0.0.1';
  headers.host = `127.0.0.1:${serverPort}`;
  const upstream = http.request(
    {
      host: '127.0.0.1',
      port: serverPort,
      path: req.url,
      method: req.method,
      headers,
      timeout: 60_000,
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    }
  );
  upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    if (!res.writableEnded) res.end('integration proxy: upstream unavailable');
  });
  req.on('error', () => upstream.destroy());
  res.on('error', () => upstream.destroy());
  req.pipe(upstream);
});

let cleaned = false;
let ready = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  proxy.close();
  server.kill('SIGTERM');
  setTimeout(() => server.kill('SIGKILL'), 3000).unref();
  rmSync(stateDir, { recursive: true, force: true });
}
// SIGTERM is a clean stop only for a ready --serve harness (CI teardown);
// mid-test it must not masquerade as a passing run.
process.on('SIGTERM', () => { cleanup(); process.exit(serveOnly && ready ? 0 : 143); });
process.on('SIGINT', () => { cleanup(); process.exit(130); });
server.on('error', (err) => {
  if (!cleaned) {
    console.error(`Production server failed to spawn (${err.code ?? 'spawn error'}).`);
    cleanup();
    process.exit(1);
  }
});
server.on('exit', (code) => {
  if (!cleaned) {
    console.error(`Production server exited early (${code}).`);
    cleanup();
    process.exit(1);
  }
});

try {
  await new Promise((resolveListen, rejectListen) => {
    proxy.once('error', rejectListen);
    proxy.listen(proxyPort, '127.0.0.1', resolveListen);
  });
} catch (err) {
  // e.g. EADDRINUSE: clean up the spawned server instead of orphaning it.
  console.error(`Integration proxy failed to listen (${err.code ?? 'listen error'}).`);
  cleanup();
  process.exit(2);
}

for (let attempt = 0; attempt < 60 && !ready; attempt++) {
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) });
    ready = res.ok;
    await res.body?.cancel().catch(() => {});
  } catch { /* not up yet */ }
  if (!ready) await new Promise((r) => setTimeout(r, 1000));
}
if (!ready) {
  console.error('Production server did not become ready via the trusted proxy.');
  cleanup();
  process.exit(1);
}
console.log(`SMOKE_BASE_URL=${base}`);
console.log('Trusted proxy: 127.0.0.1 overwriting X-Forwarded-For; durable quota store: temp file (integration only).');

if (serveOnly) {
  await new Promise(() => {}); // until SIGTERM/SIGINT
} else {
  const tests = spawn('bun', ['test', 'tests/integration'], {
    cwd: repoRoot,
    env: sanitizeChildEnv(process.env, { SMOKE_BASE_URL: base, INTEGRATION_BASE_URL: base, CLPAV4_BASE_URL: base, TEST_BASE_URL: base }),
    stdio: 'inherit',
  });
  const code = await new Promise((resolveExit) => {
    tests.on('error', (err) => {
      console.error(`Integration tests failed to spawn (${err.code ?? 'spawn error'}).`);
      resolveExit(1);
    });
    tests.on('exit', resolveExit);
  });
  cleanup();
  process.exit(code ?? 1);
}
