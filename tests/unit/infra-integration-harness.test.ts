import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SharedQuotaLimitError,
  SharedQuotaStoreUnavailableError,
  resolveSharedQuotaStore,
} from '../../lib/commercial/shared-quota-store.server';
import { FileSharedQuotaStore } from '../../lib/commercial/file-shared-quota-store.server';

// Production integration harness: the fail-closed API rate-limit guard needs
// (a) a trusted-proxy client identity and (b) a durable shared quota store.
// The harness supplies both locally (loopback proxy overwriting forwarded
// headers + a file-backed durable store in a temp dir) WITHOUT weakening the
// guard: every opt-in must be present, and naming a backend alone still 503s.
const cfg = {
  routeKey: 'api_read_test',
  uid: 'ip_harness',
  ip: '127.0.0.1',
  maxRequestsPerWindow: 2,
  windowMs: 60_000,
  maxConcurrentPerUser: 5,
};

function harnessEnv(file: string): Record<string, string> {
  return {
    NODE_ENV: 'production',
    CLPA_SHARED_QUOTA_STORE: 'file',
    CLPA_SHARED_QUOTA_STORE_FILE: file,
    CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION: 'true',
    HOSTNAME: '127.0.0.1',
  };
}

describe('file-backed durable shared quota store (integration harness)', () => {
  it('persists quota across store instances on the same file (durable, shared)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-quota-'));
    try {
      const file = join(dir, 'quota.json');
      const a = new FileSharedQuotaStore(file);
      assert.equal(a.kind, 'durable');
      assert.equal(a.durable, true);
      const l1 = await a.acquire(cfg);
      await l1.release();
      const l2 = await a.acquire(cfg);
      await l2.release();
      // A second instance (e.g. restarted server) sees the same window.
      const b = new FileSharedQuotaStore(file);
      await assert.rejects(
        () => b.acquire(cfg),
        (e: unknown) => e instanceof SharedQuotaLimitError && e.status === 429
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lease release is identity-scoped and persisted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-quota-'));
    try {
      const file = join(dir, 'quota.json');
      const a = new FileSharedQuotaStore(file);
      const one = { ...cfg, maxRequestsPerWindow: 10, maxConcurrentPerUser: 1 };
      const lease = await a.acquire(one);
      const b = new FileSharedQuotaStore(file);
      await assert.rejects(() => b.acquire(one), SharedQuotaLimitError);
      await b.release('unknown-lease-id'); // no-op, must not free the slot
      await assert.rejects(() => b.acquire(one), SharedQuotaLimitError);
      await lease.release();
      const lease2 = await b.acquire(one);
      await lease2.release();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('corrupt state file fails closed 503, never resets quota', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-quota-'));
    try {
      const file = join(dir, 'quota.json');
      const { writeFileSync } = await import('node:fs');
      writeFileSync(file, '{not json');
      const store = new FileSharedQuotaStore(file);
      await assert.rejects(
        () => store.acquire(cfg),
        (e: unknown) => e instanceof SharedQuotaStoreUnavailableError && e.status === 503
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('production resolution of the file store stays fail-closed', () => {
  it('resolves only with every integration opt-in present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-quota-'));
    try {
      const file = join(dir, 'quota.json');
      const store = resolveSharedQuotaStore({ env: harnessEnv(file) });
      assert.equal(store.durable, true);
      assert.equal(store.kind, 'durable');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('any missing opt-in still throws 503 in production', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-quota-'));
    try {
      const file = join(dir, 'quota.json');
      const full = harnessEnv(file);
      const variants: Array<Record<string, string | undefined>> = [
        { ...full, CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION: undefined },
        { ...full, CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION: 'false' },
        { ...full, CLPA_SHARED_QUOTA_STORE_FILE: undefined },
        { ...full, CLPA_SHARED_QUOTA_STORE_FILE: 'relative/quota.json' },
        { ...full, CLPA_SHARED_QUOTA_STORE_FILE: '/etc/clpa-quota.json' },
        { ...full, HOSTNAME: undefined },
        { ...full, HOSTNAME: '0.0.0.0' },
        { ...full, HOSTNAME: 'example.com' },
        { ...full, CLPA_SHARED_QUOTA_STORE: 'redis' },
        { ...full, CLPA_SHARED_QUOTA_STORE: 'memory' },
      ];
      for (const env of variants) {
        assert.throws(
          () => resolveSharedQuotaStore({ env }),
          (e: unknown) => e instanceof SharedQuotaStoreUnavailableError,
          `expected 503 for ${JSON.stringify(env)}`
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('production integration harness script', () => {
  it('runs a loopback trusted proxy that overwrites forwarded headers', () => {
    const src = readFileSync('scripts/run-production-integration.mjs', 'utf8');
    assert.ok(src.includes("headers['x-forwarded-for'] = '127.0.0.1'"), 'proxy must overwrite XFF');
    assert.ok(src.includes("delete headers['x-forwarded-for']"), 'proxy must strip client XFF');
    assert.ok(src.includes('CLPA_TRUST_PROXY_HEADERS'), 'server must trust only this proxy');
    assert.ok(src.includes('CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION'));
    assert.ok(src.includes('SMOKE_BASE_URL'));
    assert.ok(src.includes('tests/integration'));
    assert.ok(!src.includes('0.0.0.0'), 'harness must bind loopback only');
  });

  it('CI uses the harness instead of an unguarded direct server', () => {
    const ci = readFileSync('.github/workflows/clpav4-quality.yml', 'utf8');
    assert.ok(ci.includes('run-production-integration.mjs'), 'CI must use the harness');
  });
});
