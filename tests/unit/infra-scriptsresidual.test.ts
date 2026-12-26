import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertNoArgs,
  isInvokedDirectly,
  parseIntegrationArgs,
  redactForLog,
  resolveWithinRoot,
  safeArgLabel,
  sanitizeChildEnv,
  validateBindHost,
  validatePort,
} from '../../scripts/script-guards.mjs';
import { CAPS, parseArgs, runLoad, validateOptions } from '../../scripts/load-harness.mjs';
import {
  COURSE_METADATA_FREEZE_BLOCK,
  writeGeneratedOutput as writeCourseOutput,
} from '../../scripts/generate-course-metadata';
import {
  GLOBAL_SEARCH_INDEX_FREEZE_BLOCK,
  writeGeneratedOutput as writeIndexOutput,
} from '../../scripts/generate-global-search-index';
import {
  LESSON_LINK_FREEZE_BLOCK,
  writeGeneratedOutput as writeLessonOutput,
} from '../../scripts/generate-academic-lesson-links';

/**
 * Ops-scripts residual audit (infra-scriptsresidual).
 *
 * Residuals pinned here, each reproduced before the fix:
 * - unknown-argument errors echoed the raw argv value (a secret pasted as a
 *   positional argument landed in logs), and redactForLog missed
 *   access_token/client_secret/fragment/Bearer/JSON credential shapes;
 * - sanitizeChildEnv inherited DATABASE_URL/REDIS_URL/*_DSN/SESSION_COOKIE/
 *   WEBHOOK_URL and let explicit overrides re-arm payments/external-AI;
 * - load-harness `--help` anywhere masked malformed arguments with exit 0,
 *   response bodies were read unbounded, and secret-bearing query paths
 *   were echoed in the JSON report;
 * - start/load-harness invoked through a symlink silently exited 0
 *   (argv[1] symlink path != import.meta.url realpath);
 * - generator/build-safe atomic writes deleted a pre-existing file at the
 *   predictable temp path when the exclusive create failed;
 * - resolveWithinRoot was lexical only, so a symlinked chunk inside .next
 *   could point the route-budget gate at files outside its root;
 * - run-production-integration used caller-cwd-relative paths, had no
 *   listen/spawn error handling (orphaned server child), no proxy timeout,
 *   and exited 0 on SIGTERM even mid-test;
 * - tools search_smoke exited 0 on a missing/corrupt DB, created an empty
 *   DB as a side effect, ignored argv, and reported ERROR as a hit;
 *   ingest_phhc swallowed fetch errors, still rewrote/deleted pilot rows
 *   and exited 0, with an unbounded download.
 */

const repoRoot = join(import.meta.dirname, '..', '..');
const SECRET = 'hunter2secret-value';

function runNode(rel: string, args: string[], cwd = repoRoot) {
  return spawnSync(process.execPath, [join(repoRoot, rel), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

describe('argv values are never echoed raw', () => {
  it('safeArgLabel keeps flag names, hides everything else', () => {
    assert.equal(safeArgLabel('--bogus-flag'), '--bogus-flag');
    for (const v of [SECRET, 'x'.repeat(500), '--token=abc', '-rf', '']) {
      assert.ok(!safeArgLabel(v).includes(SECRET));
      assert.ok(safeArgLabel(v).length <= 64, v);
    }
  });

  it('guards refuse without echoing the offending value', () => {
    for (const fn of [
      () => assertNoArgs([SECRET], 'usage'),
      () => parseIntegrationArgs([SECRET]),
      () => parseIntegrationArgs(['--port', SECRET]),
      () => validatePort(SECRET),
      () => validateBindHost(SECRET + ' !'),
      () => resolveWithinRoot('/repo/.next', `../${SECRET}.js`),
      () => parseArgs([SECRET]),
      () => parseArgs(['--url', 'http://127.0.0.1:3000', '--requests', SECRET]),
    ]) {
      assert.throws(fn, (err: Error) => !err.message.includes(SECRET));
    }
  });

  it('no-arg scripts exit 2 without echoing a secret-shaped argument', () => {
    for (const rel of [
      'scripts/backup-drill.mjs',
      'scripts/build-safe-demo.cjs',
      'scripts/check-dependencies.mjs',
      'scripts/check-route-budgets.mjs',
    ]) {
      const res = runNode(rel, [SECRET]);
      assert.equal(res.status, 2, `${rel}: ${res.stdout} ${res.stderr}`);
      assert.ok(!`${res.stdout}${res.stderr}`.includes(SECRET), rel);
    }
  });

  it('generator unknown-argument messages do not echo argv', () => {
    for (const rel of [
      'scripts/generate-academic-lesson-links.ts',
      'scripts/generate-course-metadata.ts',
      'scripts/generate-global-search-index.ts',
    ]) {
      const src = readFileSync(join(repoRoot, rel), 'utf8');
      assert.doesNotMatch(src, /JSON\.stringify\(process\.argv\[2\]\)/, rel);
    }
  });
});

describe('redactForLog covers common credential shapes', () => {
  it('redacts query, fragment, header, bearer and JSON credentials', () => {
    const cases: Array<[string, string]> = [
      ['https://x.test/?access_token=AAA111', 'AAA111'],
      ['https://x.test/?client_secret=BBB222', 'BBB222'],
      ['https://x.test/cb#token=CCC333', 'CCC333'],
      ['Authorization: Bearer DDD444', 'DDD444'],
      ['{"password":"EEE555"}', 'EEE555'],
      ['x-api-key: FFF666', 'FFF666'],
      ['https://x.test/?key=HHH888', 'HHH888'],
      ['https://user:III999@registry.example/pkg', 'III999'],
    ];
    for (const [input, secret] of cases) {
      assert.ok(!redactForLog(input).includes(secret), input);
    }
    // Non-credential specs pass through untouched.
    assert.equal(redactForLog('next@15.4.9'), 'next@15.4.9');
  });
});

describe('sanitizeChildEnv drops credential-bearing URLs and cannot be re-armed', () => {
  it('strips DSN/URI/session/webhook/database-url keys', () => {
    const env = sanitizeChildEnv({
      PATH: '/usr/bin',
      DATABASE_URL: 'postgres://u:p@h/db',
      REDIS_URL: 'redis://:p@h',
      MONGODB_URI: 'mongodb://u:p@h',
      SENTRY_DSN: 'https://k@h/1',
      SESSION_COOKIE: 'abc',
      WEBHOOK_URL: 'https://hooks.example/x/secret',
      SIGNING_SALT: 'abc',
    });
    assert.equal(env.PATH, '/usr/bin');
    for (const key of [
      'DATABASE_URL',
      'REDIS_URL',
      'MONGODB_URI',
      'SENTRY_DSN',
      'SESSION_COOKIE',
      'WEBHOOK_URL',
      'SIGNING_SALT',
    ]) {
      assert.equal(env[key], undefined, key);
    }
  });

  it('overrides cannot re-arm payments/AI or inject secrets', () => {
    const env = sanitizeChildEnv(
      {},
      {
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_KILL_PAYMENTS: 'false',
        STRIPE_SECRET_KEY: 'should-not-pass',
        PORT: '3101',
        SMOKE_BASE_URL: 'http://127.0.0.1:3100',
      },
    );
    assert.equal(env.CLPA_PAYMENTS_ENABLED, 'false');
    assert.equal(env.CLPA_EXTERNAL_AI_ENABLED, 'false');
    assert.equal(env.CLPA_OWNER_LIVE_APPROVAL, 'false');
    assert.equal(env.CLPA_COMMERCIAL_MODE, 'off');
    assert.equal(env.CLPA_KILL_PAYMENTS, 'true');
    assert.equal(env.STRIPE_SECRET_KEY, undefined);
    assert.equal(env.PORT, '3101');
    assert.equal(env.SMOKE_BASE_URL, 'http://127.0.0.1:3100');
  });
});

describe('load-harness residuals', () => {
  it('--help does not mask malformed arguments', () => {
    const bad = runNode('scripts/load-harness.mjs', ['--bogus', '--help']);
    assert.equal(bad.status, 2, `${bad.stdout} ${bad.stderr}`);
    const good = runNode('scripts/load-harness.mjs', ['--help']);
    assert.equal(good.status, 0);
    assert.match(good.stdout, /Local-only load harness/);
  });

  it('numeric flags must be plain decimal integers', () => {
    for (const v of ['0x10', '1e2', ' 5', '', '5.0', '+5']) {
      assert.throws(
        () => parseArgs(['--url', 'http://127.0.0.1:3000', '--requests', v]),
        Error,
        JSON.stringify(v),
      );
    }
  });

  it('secret-bearing or overlong paths refuse instead of being echoed', () => {
    for (const p of ['/cb?access_token=AAA111', '/x?password=BBB222', `/${'a'.repeat(3000)}`]) {
      assert.throws(
        () => validateOptions({ url: 'http://127.0.0.1:3000', paths: [p] }),
        (err: Error) => !err.message.includes('AAA111') && !err.message.includes('BBB222'),
        p.slice(0, 40),
      );
    }
    assert.doesNotThrow(() =>
      validateOptions({ url: 'http://127.0.0.1:3000', paths: ['/search?q=bail'] }),
    );
  });

  it('response bodies are read with a hard byte cap', async () => {
    assert.ok(CAPS.maxResponseBytes > 0 && CAPS.maxResponseBytes <= 64 * 1024 * 1024);
    const big = new Uint8Array(CAPS.maxResponseBytes + 1024);
    const report = await runLoad(
      { url: 'http://127.0.0.1:3000', requests: 1, concurrency: 1, durationMs: 5000 },
      {
        fetchImpl: async () =>
          new Response(big, { status: 200, headers: { 'content-type': 'text/plain' } }),
      },
    );
    assert.equal(report.total, 1);
    assert.equal(report.errors, 1, JSON.stringify(report));
    assert.ok(report.bytes <= CAPS.maxResponseBytes);
  });
});

describe('symlink invocation runs the script instead of exiting 0 silently', () => {
  it('isInvokedDirectly resolves symlinks on both sides', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-invoked-'));
    try {
      const real = join(dir, 'real.mjs');
      const link = join(dir, 'link.mjs');
      writeFileSync(real, '');
      symlinkSync(real, link);
      assert.equal(isInvokedDirectly(pathToFileURL(real).href, link), true);
      assert.equal(isInvokedDirectly(pathToFileURL(real).href, real), true);
      assert.equal(isInvokedDirectly(pathToFileURL(real).href, join(dir, 'nope.mjs')), false);
      assert.equal(isInvokedDirectly(pathToFileURL(real).href, undefined), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('load-harness and start.mjs refuse bad input when invoked via symlink', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-symlink-invoke-'));
    try {
      const lh = join(dir, 'lh.mjs');
      symlinkSync(join(repoRoot, 'scripts/load-harness.mjs'), lh);
      const res = spawnSync(process.execPath, [lh, '--bogus'], { encoding: 'utf8', timeout: 30_000 });
      assert.equal(res.status, 2, `${res.stdout} ${res.stderr}`);

      const st = join(dir, 'start.mjs');
      symlinkSync(join(repoRoot, 'scripts/start.mjs'), st);
      const res2 = spawnSync(process.execPath, [st], {
        encoding: 'utf8',
        timeout: 30_000,
        env: { ...process.env, CLPA_HOST: 'bad host!' },
      });
      assert.equal(res2.status, 2, `${res2.stdout} ${res2.stderr}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('atomic generator writes never delete files they did not create', () => {
  const writers: Array<[string, string, (out: string, contents: string) => void, string]> = [
    ['course-metadata.ts', COURSE_METADATA_FREEZE_BLOCK, writeCourseOutput, 'export const X = [];'],
    ['global-search-index.ts', GLOBAL_SEARCH_INDEX_FREEZE_BLOCK, writeIndexOutput, 'export const X = [];'],
    ['lesson-link-index.ts', LESSON_LINK_FREEZE_BLOCK, writeLessonOutput, 'export const X = {};'],
  ];
  for (const [name, freeze, write, body] of writers) {
    it(`${name}: pre-existing temp file survives a refused write`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'clpa-gen-tmp-'));
      try {
        const out = join(dir, name);
        const tmp = join(dir, `.${name}.tmp-${process.pid}`);
        writeFileSync(tmp, 'PRE-EXISTING NOT OURS');
        assert.throws(() => write(out, `${body}${freeze}`), Error);
        assert.equal(readFileSync(tmp, 'utf8'), 'PRE-EXISTING NOT OURS');
        assert.equal(existsSync(out), false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it(`${name}: symlinked output file/dir refuses`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'clpa-gen-link-'));
      try {
        const outside = join(dir, 'outside.txt');
        writeFileSync(outside, 'original');
        const out = join(dir, name);
        symlinkSync(outside, out);
        assert.throws(() => write(out, `${body}${freeze}`), Error);
        assert.equal(readFileSync(outside, 'utf8'), 'original');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  it('build-safe-demo guards its temp file the same way (static)', () => {
    const src = readFileSync(join(repoRoot, 'scripts/build-safe-demo.cjs'), 'utf8');
    assert.match(src, /created/);
    assert.doesNotMatch(src, /catch\(error\)\{fs\.rmSync\(tmp/);
  });
});

describe('resolveWithinRoot refuses symlink escapes', () => {
  it('a symlinked chunk pointing outside .next refuses', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-root-'));
    try {
      const root = join(dir, '.next');
      mkdirSync(join(root, 'static'), { recursive: true });
      const outside = join(dir, 'outside.js');
      writeFileSync(outside, 'secret');
      symlinkSync(outside, join(root, 'static', 'chunk.js'));
      assert.throws(() => resolveWithinRoot(root, 'static/chunk.js'), Error);
      writeFileSync(join(root, 'static', 'real.js'), 'ok');
      assert.equal(
        resolveWithinRoot(root, 'static/real.js'),
        join(root, 'static', 'real.js'),
      );
      // Not-yet-existing paths stay lexical (callers check existence).
      assert.equal(
        resolveWithinRoot(root, 'static/missing.js'),
        join(root, 'static', 'missing.js'),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('run-production-integration residuals (static guards)', () => {
  const src = readFileSync(join(repoRoot, 'scripts/run-production-integration.mjs'), 'utf8');
  it('paths are repo-anchored, not caller-cwd relative', () => {
    assert.match(src, /fileURLToPath\(import\.meta\.url\)/);
    assert.doesNotMatch(src, /existsSync\('\.next\/standalone\/server\.js'\)/);
    assert.doesNotMatch(src, /cpSync\('public'/);
    assert.doesNotMatch(src, /cpSync\('\.next\/static'/);
  });
  it('listen/spawn errors clean up instead of orphaning the server', () => {
    assert.match(src, /proxy\.on\('error'|proxy\.once\('error'/);
    assert.match(src, /server\.on\('error'/);
    assert.match(src, /tests\.on\('error'/);
  });
  it('proxy upstream has a timeout and SIGTERM mid-test is not exit 0', () => {
    assert.match(src, /upstream\.setTimeout|timeout:\s*\d/);
    assert.doesNotMatch(src, /SIGTERM.*process\.exit\(0\)/);
  });
});

describe('bounded reads in checker scripts (static guards)', () => {
  it('check-dependencies caps file sizes and redacts range echoes', () => {
    const src = readFileSync(join(repoRoot, 'scripts/check-dependencies.mjs'), 'utf8');
    assert.match(src, /statSync/);
    assert.doesNotMatch(src, /=\$\{range\}/);
  });
  it('check-route-budgets validates manifest shape and caps reads', () => {
    const src = readFileSync(join(repoRoot, 'scripts/check-route-budgets.mjs'), 'utf8');
    assert.match(src, /statSync/);
    assert.match(src, /Array\.isArray\(files\)|Array\.isArray\(rawFiles\)/);
  });
});

describe('tools/judicial-data-pilot fail-closed residuals', () => {
  it('search_smoke: missing DB + unknown arg exit non-zero, no DB created', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-smoke-'));
    try {
      mkdirSync(join(dir, 'tools'), { recursive: true });
      mkdirSync(join(dir, 'data', 'processed'), { recursive: true });
      cpSync(
        join(repoRoot, 'tools/judicial-data-pilot/search_smoke.py'),
        join(dir, 'tools', 'search_smoke.py'),
      );
      const res = spawnSync('python3', [join(dir, 'tools', 'search_smoke.py'), '--bogus'], {
        encoding: 'utf8',
        timeout: 30_000,
      });
      if ((res.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
        t.skip('python3 not available on this machine');
        return;
      }
      assert.notEqual(res.status, 0, `${res.stdout} ${res.stderr}`);
      assert.equal(existsSync(join(dir, 'data', 'processed', 'pilot-search.sqlite')), false);
      const res2 = spawnSync('python3', [join(dir, 'tools', 'search_smoke.py')], {
        encoding: 'utf8',
        timeout: 30_000,
      });
      assert.notEqual(res2.status, 0, `${res2.stdout} ${res2.stderr}`);
      assert.equal(existsSync(join(dir, 'data', 'processed', 'pilot-search.sqlite')), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ingest scripts refuse argv, bound downloads/members, fail on errors (static)', () => {
    const phhc = readFileSync(join(repoRoot, 'tools/judicial-data-pilot/ingest_phhc.py'), 'utf8');
    assert.match(phhc, /sys\.argv/);
    assert.match(phhc, /stream=True/);
    assert.match(phhc, /sys\.exit\(1\)|raise SystemExit\(1\)/);
    const pilot = readFileSync(join(repoRoot, 'tools/judicial-data-pilot/ingest_pilot.py'), 'utf8');
    assert.match(pilot, /sys\.argv/);
    assert.match(pilot, /m\.size/);
    assert.doesNotMatch(pilot, /145495/);
  });
});
