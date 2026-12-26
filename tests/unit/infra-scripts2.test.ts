import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertNoArgs,
  parseIntegrationArgs,
  redactForLog,
  resolveWithinRoot,
  sanitizeChildEnv,
  validateBindHost,
  validatePort,
} from '../../scripts/script-guards.mjs';
import { assertLocalTarget, parseArgs } from '../../scripts/load-harness.mjs';
import {
  COURSE_METADATA_FREEZE_BLOCK,
  writeGeneratedOutput as writeCourseOutput,
} from '../../scripts/generate-course-metadata';

/**
 * Infra scripts fail-closed audit (infra-scripts2).
 *
 * Gaps covered: the production-integration harness spread the whole parent
 * environment into the local production server and test processes, so an
 * operator shell carrying CLPA_PAYMENTS_ENABLED / CLPA_EXTERNAL_AI_ENABLED /
 * CLPA_OWNER_LIVE_APPROVAL / secrets would silently arm payments/AI in a
 * harness whose contract is payments/AI OFF and no secrets. Several scripts
 * also ignored unknown/malformed arguments (a typo ran the default action),
 * load-harness echoed an unparseable target URL (which can carry a
 * password) into its error, start.mjs copied relative to the caller's cwd
 * with an unvalidated CLPA_HOST, route-budget chunk paths from the build
 * manifest were joined without a traversal bound, and generator temp writes
 * followed a pre-planted symlink at the predictable temp path.
 */

const repoRoot = join(import.meta.dirname, '..', '..');

function runScript(rel: string, args: string[]) {
  return spawnSync(process.execPath, [join(repoRoot, rel), ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

describe('sanitizeChildEnv: payments/AI/secrets never inherit into harness children', () => {
  it('strips secret-shaped keys and forces commercial flags off', () => {
    const env = sanitizeChildEnv({
      PATH: '/usr/bin',
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
      CLPA_OWNER_LIVE_APPROVAL: 'true',
      CLPA_COMMERCIAL_MODE: 'live',
      CLPA_PAYMENT_PROVIDER: 'razorpay',
      GEMINI_API_KEY: 'should-not-pass',
      STRIPE_SECRET_KEY: 'should-not-pass',
      RESEARCH_TOKEN_SECRET: 'should-not-pass',
      DATABASE_PASSWORD: 'should-not-pass',
      FIREBASE_PRIVATE_KEY: 'should-not-pass',
      SOME_CREDENTIAL: 'should-not-pass',
      CLPAV4_BASE_URL: 'https://live.example',
    });
    assert.equal(env.PATH, '/usr/bin');
    assert.equal(env.CLPA_PAYMENTS_ENABLED, 'false');
    assert.equal(env.CLPA_EXTERNAL_AI_ENABLED, 'false');
    assert.equal(env.CLPA_OWNER_LIVE_APPROVAL, 'false');
    assert.equal(env.CLPA_COMMERCIAL_MODE, 'off');
    assert.equal(env.CLPA_KILL_PAYMENTS, 'true');
    for (const key of [
      'CLPA_PAYMENT_PROVIDER',
      'GEMINI_API_KEY',
      'STRIPE_SECRET_KEY',
      'RESEARCH_TOKEN_SECRET',
      'DATABASE_PASSWORD',
      'FIREBASE_PRIVATE_KEY',
      'SOME_CREDENTIAL',
      'CLPAV4_BASE_URL',
    ]) {
      assert.equal(env[key], undefined, key);
    }
  });

  it('explicit overrides win over both parent env and forced-off flags', () => {
    const env = sanitizeChildEnv(
      { CLPA_TRUST_PROXY_HEADERS: 'false', PORT: '9999' },
      { CLPA_TRUST_PROXY_HEADERS: 'true', PORT: '3101' },
    );
    assert.equal(env.CLPA_TRUST_PROXY_HEADERS, 'true');
    assert.equal(env.PORT, '3101');
  });
});

describe('strict argument parsing (malformed args fail closed)', () => {
  it('assertNoArgs refuses any argument', () => {
    assert.doesNotThrow(() => assertNoArgs([], 'usage'));
    assert.throws(() => assertNoArgs(['--fix'], 'usage'), /unknown argument/);
    assert.throws(() => assertNoArgs(['extra'], 'usage'), /unknown argument/);
  });

  it('parseIntegrationArgs accepts only --serve / --port <n>, once each', () => {
    assert.deepEqual(parseIntegrationArgs([]), { serveOnly: false, proxyPort: 3100 });
    assert.deepEqual(parseIntegrationArgs(['--serve', '--port', '3200']), {
      serveOnly: true,
      proxyPort: 3200,
    });
    for (const bad of [
      ['--prod'],
      ['--port=3200'],
      ['--port'],
      ['--port', 'abc'],
      ['--port', '80'],
      ['--port', '65535'],
      ['--port', '3200', '--port', '3201'],
      ['--serve', '--serve'],
      ['3200'],
    ]) {
      assert.throws(() => parseIntegrationArgs(bad), Error, bad.join(' '));
    }
  });

  it('load-harness parseArgs refuses duplicate flags', () => {
    assert.throws(
      () => parseArgs(['--url', 'http://127.0.0.1:3000', '--url', 'http://127.0.0.1:3001']),
      /duplicate/,
    );
    assert.throws(
      () => parseArgs(['--url', 'http://127.0.0.1:3000', '--requests', '5', '--requests', '6']),
      /duplicate/,
    );
  });

  it('no-arg scripts exit 2 on unknown arguments instead of running', () => {
    for (const rel of [
      'scripts/check-dependencies.mjs',
      'scripts/check-route-budgets.mjs',
      'scripts/backup-drill.mjs',
      'scripts/build-safe-demo.cjs',
    ]) {
      const res = runScript(rel, ['--bogus-flag']);
      assert.equal(res.status, 2, `${rel}: ${res.stdout} ${res.stderr}`);
      assert.match(res.stderr, /unknown argument/, rel);
    }
  });

  it('run-production-integration exits 2 on unknown arguments before spawning', () => {
    const res = runScript('scripts/run-production-integration.mjs', ['--prod']);
    assert.equal(res.status, 2, `${res.stdout} ${res.stderr}`);
    assert.match(res.stderr, /unknown argument/);
  });

  it('generators refuse unknown arguments in main', () => {
    for (const rel of [
      'scripts/generate-academic-lesson-links.ts',
      'scripts/generate-course-metadata.ts',
      'scripts/generate-global-search-index.ts',
    ]) {
      const src = readFileSync(join(repoRoot, rel), 'utf8');
      assert.match(src, /assertNoGeneratorArgs|process\.argv\.slice\(2\)/, rel);
    }
  });
});

describe('secret values are never echoed', () => {
  it('load-harness does not echo an unparseable credential-bearing target', () => {
    assert.throws(
      () => assertLocalTarget('http://user:hunter2secret@'),
      (err: Error) => !err.message.includes('hunter2secret'),
    );
  });

  it('redactForLog strips URL credentials and token-shaped values', () => {
    const out = redactForLog('https://user:hunter2secret@registry.example/pkg?token=abc123secret');
    assert.ok(!out.includes('hunter2secret'), out);
    assert.ok(!out.includes('abc123secret'), out);
  });

  it('check-dependencies redacts registry/spec values in failure messages', () => {
    const src = readFileSync(join(repoRoot, 'scripts/check-dependencies.mjs'), 'utf8');
    assert.match(src, /redactForLog/);
  });
});

describe('bounded paths and bind validation', () => {
  it('resolveWithinRoot refuses traversal and absolute escapes', () => {
    assert.equal(resolveWithinRoot('/repo/.next', 'static/chunk.js'), '/repo/.next/static/chunk.js');
    for (const bad of ['../secret.js', 'static/../../secret.js', '/etc/passwd', '']) {
      assert.throws(() => resolveWithinRoot('/repo/.next', bad), Error, bad);
    }
  });

  it('validateBindHost accepts loopback/wildcard/hostnames, refuses junk', () => {
    for (const ok of ['127.0.0.1', 'localhost', '::1', '0.0.0.0', '::', 'my-host.local']) {
      assert.equal(validateBindHost(ok), ok);
    }
    for (const bad of ['', ' http://evil.example', '127.0.0.1:3000', 'a b', '-bad', 'a;rm', 'a/b']) {
      assert.throws(() => validateBindHost(bad), Error, JSON.stringify(bad));
    }
  });

  it('validatePort refuses non-integer and out-of-range values', () => {
    assert.equal(validatePort('3000'), 3000);
    for (const bad of ['', 'abc', '0', '65536', '3.5', '-1', ' 3000']) {
      assert.throws(() => validatePort(bad), Error, JSON.stringify(bad));
    }
  });

  it('start.mjs is repo-anchored, validates host/port and guards its main', () => {
    const src = readFileSync(join(repoRoot, 'scripts/start.mjs'), 'utf8');
    assert.match(src, /validateBindHost/);
    assert.match(src, /import\.meta\.url/);
    assert.doesNotMatch(src, /cpSync\('public'/);
  });

  it('run-production-integration never spreads the raw parent env', () => {
    const src = readFileSync(join(repoRoot, 'scripts/run-production-integration.mjs'), 'utf8');
    assert.doesNotMatch(src, /\.\.\.process\.env/);
    assert.match(src, /sanitizeChildEnv/);
  });
});

describe('generator atomic write does not follow a planted temp symlink', () => {
  it('writeGeneratedOutput refuses when the temp path is a symlink', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-scripts2-'));
    try {
      const outside = join(dir, 'outside.txt');
      writeFileSync(outside, 'original');
      const out = join(dir, 'course-metadata.ts');
      const tmp = join(dir, `.course-metadata.ts.tmp-${process.pid}`);
      symlinkSync(outside, tmp);
      assert.throws(
        () => writeCourseOutput(out, `export const X = [];${COURSE_METADATA_FREEZE_BLOCK}`),
        Error,
      );
      assert.equal(readFileSync(outside, 'utf8'), 'original');
      assert.equal(existsSync(out), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
