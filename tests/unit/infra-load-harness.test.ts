import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import {
  CAPS,
  DEFAULTS,
  assertLocalTarget,
  parseArgs,
  percentile,
  runLoad,
  summarize,
  validateOptions,
} from '../../scripts/load-harness.mjs';

describe('load harness target guard (localhost only, fail closed)', () => {
  it('accepts only 127.0.0.1, localhost and ::1', () => {
    for (const url of [
      'http://127.0.0.1:3000',
      'http://localhost:3000/',
      'http://[::1]:3000',
      'https://127.0.0.1:3443',
    ]) {
      assert.equal(assertLocalTarget(url).origin, new URL(url).origin, url);
    }
  });

  it('refuses production, LAN, lookalike and ambiguous hosts', () => {
    for (const url of [
      'https://example.com',
      'http://192.168.1.10:3000',
      'http://10.0.0.5:3000',
      'http://0.0.0.0:3000',
      'http://127.0.0.2:3000',
      'http://localhost.evil.example:3000',
      'http://evil-localhost.example:3000',
      'http://sub.localhost:3000',
      'http://127.0.0.1.evil.example:3000',
    ]) {
      assert.throws(() => assertLocalTarget(url), /localhost|refus/i, url);
    }
  });

  it('refuses credentials, non-http schemes and unparseable targets', () => {
    for (const url of [
      'http://user:pass@127.0.0.1:3000',
      'ftp://127.0.0.1:3000',
      'file:///etc/passwd',
      'not a url',
      '',
      '//127.0.0.1:3000',
    ]) {
      assert.throws(() => assertLocalTarget(url), Error, url);
    }
  });
});

describe('load harness caps', () => {
  it('defaults are inside the hard caps', () => {
    assert.ok(DEFAULTS.concurrency <= CAPS.maxConcurrency);
    assert.ok(DEFAULTS.durationMs <= CAPS.maxDurationMs);
    assert.ok(DEFAULTS.requests <= CAPS.maxRequests);
    assert.ok(DEFAULTS.timeoutMs <= CAPS.maxTimeoutMs);
    const ok = validateOptions({ url: 'http://127.0.0.1:3000' });
    assert.equal(ok.concurrency, DEFAULTS.concurrency);
    assert.deepEqual(ok.paths, ['/']);
  });

  it('refuses values above caps and non-positive / non-integer values', () => {
    const base = { url: 'http://127.0.0.1:3000' };
    assert.throws(() => validateOptions({ ...base, concurrency: CAPS.maxConcurrency + 1 }), /concurrency/i);
    assert.throws(() => validateOptions({ ...base, durationMs: CAPS.maxDurationMs + 1 }), /duration/i);
    assert.throws(() => validateOptions({ ...base, requests: CAPS.maxRequests + 1 }), /requests/i);
    assert.throws(() => validateOptions({ ...base, timeoutMs: CAPS.maxTimeoutMs + 1 }), /timeout/i);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => validateOptions({ ...base, concurrency: bad }), Error, String(bad));
      assert.throws(() => validateOptions({ ...base, requests: bad }), Error, String(bad));
    }
  });

  it('refuses unsafe paths and too many paths', () => {
    const base = { url: 'http://127.0.0.1:3000' };
    for (const paths of [['//evil.example/x'], ['https://evil.example/'], ['relative'], ['/ok', ''], []]) {
      assert.throws(() => validateOptions({ ...base, paths }), Error, JSON.stringify(paths));
    }
    assert.throws(
      () => validateOptions({ ...base, paths: Array.from({ length: CAPS.maxPaths + 1 }, (_, i) => `/p${i}`) }),
      /paths/i,
    );
    assert.deepEqual(validateOptions({ ...base, paths: ['/', '/search?q=ipc'] }).paths, ['/', '/search?q=ipc']);
  });

  it('parseArgs is strict: unknown flags and missing values refuse', () => {
    const parsed = parseArgs([
      '--url', 'http://127.0.0.1:3100',
      '--concurrency', '4',
      '--duration-ms', '5000',
      '--requests', '40',
      '--timeout-ms', '2000',
      '--paths', '/,/search',
    ]);
    assert.equal(parsed.url, 'http://127.0.0.1:3100');
    assert.equal(parsed.concurrency, 4);
    assert.deepEqual(parsed.paths, ['/', '/search']);
    assert.throws(() => parseArgs(['--url', 'http://127.0.0.1:3000', '--bogus', '1']), /unknown/i);
    assert.throws(() => parseArgs(['--url']), /value/i);
    assert.throws(() => parseArgs(['--concurrency', 'abc']), /concurrency/i);
    assert.throws(() => parseArgs([]), /--url/i);
  });
});

describe('percentile and summary math', () => {
  it('nearest-rank percentiles, empty and single samples', () => {
    const sorted = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    assert.equal(percentile(sorted, 50), 50);
    assert.equal(percentile(sorted, 95), 100);
    assert.equal(percentile(sorted, 99), 100);
    assert.equal(percentile(sorted, 100), 100);
    assert.equal(percentile([42], 50), 42);
    assert.equal(percentile([], 50), null);
    assert.throws(() => percentile(sorted, 0));
    assert.throws(() => percentile(sorted, 101));
  });

  it('summarize reports histogram, error rate and latency percentiles', () => {
    const results = [
      { status: 200, latencyMs: 10, bytes: 100 },
      { status: 200, latencyMs: 20, bytes: 100 },
      { status: 302, latencyMs: 30, bytes: 0 },
      { status: 404, latencyMs: 40, bytes: 10 },
      { status: 500, latencyMs: 50, bytes: 10 },
      { status: null, latencyMs: 60, bytes: 0, error: 'ECONNREFUSED' },
    ];
    const s = summarize(results, { durationMs: 1000 });
    assert.equal(s.total, 6);
    assert.deepEqual(s.statusHistogram, { '200': 2, '302': 1, '404': 1, '500': 1, network_error: 1 });
    // errors = transport failures + 5xx; 4xx/3xx are reported, not errors
    assert.equal(s.errors, 2);
    assert.equal(s.errorRate, 2 / 6);
    assert.equal(s.latencyMs.p50, 30);
    assert.equal(s.latencyMs.p95, 60);
    assert.equal(s.latencyMs.p99, 60);
    assert.equal(s.latencyMs.min, 10);
    assert.equal(s.latencyMs.max, 60);
    assert.equal(s.bytes, 220);
    assert.equal(s.requestsPerSecond, 6);
    const empty = summarize([], { durationMs: 0 });
    assert.equal(empty.total, 0);
    assert.equal(empty.errorRate, 0);
    assert.equal(empty.latencyMs.p50, null);
  });
});

describe('runLoad against a local in-process server (tiny)', () => {
  it('honours the request cap, counts statuses, never follows redirects off-host', async () => {
    let hits = 0;
    const server = createServer((req, res) => {
      hits += 1;
      if (req.url === '/redir') {
        res.writeHead(302, { location: 'https://example.com/should-never-be-fetched' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const report = await runLoad({
        url: `http://127.0.0.1:${address.port}`,
        concurrency: 2,
        durationMs: 5000,
        requests: 6,
        timeoutMs: 2000,
        paths: ['/', '/redir'],
      });
      assert.equal(report.total, 6);
      assert.equal(hits, 6);
      assert.equal(report.statusHistogram['200'], 3);
      assert.equal(report.statusHistogram['302'], 3);
      assert.equal(report.errors, 0);
      assert.equal(report.aborted, false);
      assert.equal(report.target, `http://127.0.0.1:${address.port}`);
    } finally {
      server.close();
    }
  });

  it('aborts gracefully: stops scheduling, returns a partial report', async () => {
    const server = createServer((_req, res) => {
      setTimeout(() => { res.writeHead(200); res.end('slow'); }, 50);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const controller = new AbortController();
      const pending = runLoad(
        {
          url: `http://127.0.0.1:${address.port}`,
          concurrency: 1,
          durationMs: 10000,
          requests: 100,
          timeoutMs: 2000,
          paths: ['/'],
        },
        { signal: controller.signal },
      );
      setTimeout(() => controller.abort(), 120);
      const report = await pending;
      assert.equal(report.aborted, true);
      assert.ok(report.total < 100, `expected partial run, got ${report.total}`);
      assert.ok(report.total >= 1);
    } finally {
      server.close();
    }
  });

  it('refuses a non-local target before any request is made', async () => {
    await assert.rejects(
      runLoad({ url: 'https://example.com', concurrency: 1, durationMs: 1000, requests: 1, timeoutMs: 500, paths: ['/'] }),
      /localhost|refus/i,
    );
  });
});

describe('load harness wiring', () => {
  it('script, runbook and npm entry exist; built-ins only, no new dependency', () => {
    const scriptUrl = new URL('../../scripts/load-harness.mjs', import.meta.url);
    assert.ok(existsSync(scriptUrl));
    const script = readFileSync(scriptUrl, 'utf8');
    for (const match of script.matchAll(/from\s+'([^']+)'/g)) {
      assert.ok(match[1].startsWith('node:'), `non-builtin import: ${match[1]}`);
    }
    assert.match(script, /redirect:\s*'manual'/);
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    assert.equal(pkg.scripts['load:local'], 'node scripts/load-harness.mjs');
    const runbook = readFileSync(new URL('../../reports/LOAD-HARNESS.md', import.meta.url), 'utf8');
    assert.match(runbook, /localhost/i);
    assert.match(runbook, /owner/i);
  });
});
