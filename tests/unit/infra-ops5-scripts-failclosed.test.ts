import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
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
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { validateBindHost } from '../../scripts/script-guards.mjs';
import {
  evaluateErrorThreshold,
  exitCodeForReport,
  runLoad,
  summarize,
  validateOptions,
} from '../../scripts/load-harness.mjs';
import { ensureStandaloneNodeModules } from '../../scripts/standalone-node-modules.mjs';

/**
 * Ops5 residual audit: fail-open (exit 0 on failure) sweep of scripts/
 * plus the pilot import/verify tools, following the ops4 load-harness
 * error-rate gate. Each case below was reproduced before its fix:
 * - start.mjs ignored argv entirely (a typo'd flag started the server);
 * - the three generate-*.ts CLIs compared argv[1] lexically, so symlink
 *   invocation silently exited 0 without regenerating (stale output);
 * - check-dependencies passed a lockfile with a non-concrete transitive
 *   version (`bar@latest`), a bare `sha512-` integrity stub, malformed
 *   (non-object) dependencies/scripts sections, and an empty packages
 *   map — all while printing "registry-only, in sync";
 * - check-route-budgets rounded gzip kB before comparing, so a route up
 *   to ~0.5 kB over budget passed;
 * - load-harness report-only CLI crashed: main validated, then runLoad
 *   re-validated the normalized options whose maxErrorRate is null,
 *   which the strict validator refuses (documented mode broken);
 * - load-harness validateOptions treated explicit nulls as "unset"
 *   (silently defaulting), evaluateErrorThreshold trusted a malformed
 *   threshold, exitCodeForReport passed a report with no verdict, and
 *   summarize counted a NaN status as a non-error;
 * - validateBindHost accepted all-numeric non-IPv4 hosts (999.1.1.1);
 * - standalone-node-modules probes used existsSync, so directories
 *   named like the probe files passed as a healthy traced tree;
 * - build-safe-demo wrote demo data with empty/unvalidated collections;
 * - pilot search_smoke exited 0 with zero hits on every expected query
 *   (empty DB), and the ingest scripts would overwrite/delete pilot
 *   rows on an empty manifest/tar and still exit 0.
 * Documented report-only mode preserved: load-harness with no
 * --max-error-rate still exits 0 (explicit opt-in gate, ops4).
 */

const repoRoot = join(import.meta.dirname, '..', '..');
const SECRET = 'hunter2secret-value';

function runNode(rel: string, args: string[]) {
  return spawnSync(process.execPath, [join(repoRoot, rel), ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

describe('start.mjs refuses unknown arguments instead of starting', () => {
  it('unknown flag / positional value exit 2 without echoing the value', () => {
    for (const args of [['--bogus'], [SECRET], ['--port', '4000']]) {
      const res = runNode('scripts/start.mjs', args);
      assert.equal(res.status, 2, `${args} -> ${res.stdout} ${res.stderr}`);
      assert.match(res.stderr, /unknown argument/);
      assert.ok(!res.stderr.includes(SECRET), 'argv value must not be echoed');
    }
  });
});

describe('generator CLIs run (and refuse) when invoked via symlink', () => {
  const generators = [
    'generate-academic-lesson-links.ts',
    'generate-course-metadata.ts',
    'generate-global-search-index.ts',
  ];
  for (const gen of generators) {
    it(`${gen}: symlink + unknown arg exits 2, not silent 0`, (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'clpa-gen-link-'));
      try {
        const link = join(dir, gen);
        symlinkSync(join(repoRoot, 'scripts', gen), link);
        const res = spawnSync('bun', [link, '--bogus'], { encoding: 'utf8', timeout: 30_000 });
        if ((res.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
          t.skip('bun not available on this machine');
          return;
        }
        assert.equal(res.status, 2, `${res.stdout} ${res.stderr}`);
        assert.match(res.stderr, /unknown argument/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

const VALID_INTEGRITY = `sha512-${'A'.repeat(86)}==`;

function depsFixture(mutate: (files: Record<string, string>) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'clpa-deps-'));
  const lock = (deps: Record<string, string>, packages: Record<string, unknown>) =>
    JSON.stringify({ workspaces: { '': { dependencies: deps } }, packages });
  const files: Record<string, string> = {
    'package.json': JSON.stringify({
      name: 'fixture',
      private: true,
      scripts: { test: 'bun test' },
      dependencies: { foo: '^1.0.0' },
    }),
    'bun.lock': lock(
      { foo: '^1.0.0' },
      {
        foo: ['foo@1.2.3', '', {}, VALID_INTEGRITY],
        bar: ['bar@2.0.0', '', {}, VALID_INTEGRITY],
      },
    ),
    'tests/firestore-rules/package.json': JSON.stringify({
      name: 'fixture-rules',
      private: true,
      scripts: { test: 'node --test rules.test.mjs' },
      dependencies: { foo: '^1.0.0' },
    }),
    'tests/firestore-rules/bun.lock': lock(
      { foo: '^1.0.0' },
      { foo: ['foo@1.2.3', '', {}, VALID_INTEGRITY] },
    ),
    '.github/workflows/clpav4-quality.yml': [
      'permissions:',
      '  contents: read',
      'steps:',
      `  - uses: actions/checkout@${'a'.repeat(40)}`,
      '    with:',
      '      persist-credentials: false',
      '  - run: bun install --frozen-lockfile',
      '',
    ].join('\n'),
    '.github/dependabot.yml': 'version: 2\n',
  };
  mutate(files);
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  cpSync(join(repoRoot, 'scripts/check-dependencies.mjs'), join(dir, 'scripts/check-dependencies.mjs'));
  cpSync(join(repoRoot, 'scripts/script-guards.mjs'), join(dir, 'scripts/script-guards.mjs'));
  for (const [rel, contents] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(rel)), { recursive: true });
    writeFileSync(join(dir, rel), contents);
  }
  const res = spawnSync(process.execPath, [join(dir, 'scripts/check-dependencies.mjs')], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  rmSync(dir, { recursive: true, force: true });
  return res;
}

describe('check-dependencies fails closed on malformed lock/package shapes', () => {
  it('valid fixture passes (control)', () => {
    const res = depsFixture(() => {});
    assert.equal(res.status, 0, `${res.stdout} ${res.stderr}`);
  });

  it('non-concrete transitive version (bar@latest) fails', () => {
    const res = depsFixture((files) => {
      files['bun.lock'] = files['bun.lock'].replace('bar@2.0.0', 'bar@latest');
    });
    assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
  });

  it('bare sha512- integrity stub fails', () => {
    const res = depsFixture((files) => {
      files['bun.lock'] = files['bun.lock'].replace(VALID_INTEGRITY, 'sha512-');
    });
    assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
  });

  it('non-string registry field fails', () => {
    const res = depsFixture((files) => {
      const lock = JSON.parse(files['bun.lock']);
      lock.packages.bar[1] = 123;
      files['bun.lock'] = JSON.stringify(lock);
    });
    assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
  });

  it('non-object dependencies section fails instead of checking nothing', () => {
    const res = depsFixture((files) => {
      const pkg = JSON.parse(files['package.json']);
      pkg.dependencies = 'foo';
      files['package.json'] = JSON.stringify(pkg);
      const lock = JSON.parse(files['bun.lock']);
      lock.workspaces[''].dependencies = {};
      files['bun.lock'] = JSON.stringify(lock);
    });
    assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
    assert.match(res.stderr, /FAIL .*dependencies must be an object/);
  });

  it('non-object scripts section / non-string script value fails', () => {
    const res = depsFixture((files) => {
      const pkg = JSON.parse(files['package.json']);
      pkg.scripts = ['deploy'];
      files['package.json'] = JSON.stringify(pkg);
    });
    assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
    const res2 = depsFixture((files) => {
      const pkg = JSON.parse(files['package.json']);
      pkg.scripts = { test: 42 };
      files['package.json'] = JSON.stringify(pkg);
    });
    assert.equal(res2.status, 1, `${res2.stdout} ${res2.stderr}`);
  });

  it('empty packages map fails instead of proving nothing', () => {
    const res = depsFixture((files) => {
      const pkg = JSON.parse(files['package.json']);
      pkg.dependencies = {};
      files['package.json'] = JSON.stringify(pkg);
      files['bun.lock'] = JSON.stringify({ workspaces: { '': { dependencies: {} } }, packages: {} });
    });
    assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
  });
});

describe('check-route-budgets compares bytes, not rounded kB', () => {
  it('a route ~0.3 kB over the 109 kB budget fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-budgets-'));
    try {
      mkdirSync(join(dir, 'scripts'), { recursive: true });
      cpSync(join(repoRoot, 'scripts/check-route-budgets.mjs'), join(dir, 'scripts/check-route-budgets.mjs'));
      cpSync(join(repoRoot, 'scripts/script-guards.mjs'), join(dir, 'scripts/script-guards.mjs'));
      const routes = [
        '/page', '/pricing/page', '/judgments/page', '/courses/page',
        '/judgment-search/page', '/daily-judgments/page', '/admin/page',
        '/courses/[courseSlug]/page', '/courses/[courseSlug]/[lessonSlug]/page',
        '/precedents/page', '/practice-lab/page', '/special-statutes/page',
        '/judgments/[slug]/page', '/notebook/page',
        '/advanced-practice/[phase]/[chapter]/page', '/release-readiness/page',
        '/verification-audit/page', '/practice-tutor/page', '/practice-hub/page',
      ];
      // Incompressible chunk whose gzip size sits between the 109 kB
      // budget and budget+0.5 kB: rounded-kB comparison passed it.
      const chunk = randomBytes(109 * 1024 + 300);
      const gzipBytes = gzipSync(chunk).length;
      assert.ok(gzipBytes > 109 * 1024 && gzipBytes < 109.5 * 1024, `gzip ${gzipBytes}`);
      mkdirSync(join(dir, '.next', 'static'), { recursive: true });
      writeFileSync(join(dir, '.next', 'static', 'chunk.js'), chunk);
      const pages = Object.fromEntries(routes.map((r) => [r, ['static/chunk.js']]));
      writeFileSync(join(dir, '.next', 'app-build-manifest.json'), JSON.stringify({ pages }));
      const res = spawnSync(process.execPath, [join(dir, 'scripts/check-route-budgets.mjs')], {
        encoding: 'utf8',
        timeout: 30_000,
      });
      assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
      assert.match(res.stdout, /OVER \/release-readiness\/page/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('load-harness malformed values never silently pass', () => {
  const base = { url: 'http://127.0.0.1:3000' };
  it('explicit null options refuse instead of defaulting', () => {
    for (const key of ['concurrency', 'durationMs', 'requests', 'timeoutMs', 'paths']) {
      assert.throws(
        () => validateOptions({ ...base, [key]: null } as never),
        Error,
        key,
      );
    }
  });

  it('malformed threshold fails the gate verdict', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -0.1, 1.5, '0.5']) {
      assert.equal(
        evaluateErrorThreshold({ total: 10, errorRate: 0 }, bad as never),
        false,
        String(bad),
      );
    }
    // Documented report-only mode (unset threshold) is preserved.
    assert.equal(evaluateErrorThreshold({ total: 10, errorRate: 1 }, null), null);
  });

  it('a report with no verdict is not exit 0', () => {
    assert.equal(exitCodeForReport({ aborted: false, errorRateWithinThreshold: null }), 0);
    assert.equal(exitCodeForReport({ aborted: false, errorRateWithinThreshold: true }), 0);
    assert.equal(exitCodeForReport({ aborted: false, errorRateWithinThreshold: false }), 1);
    assert.equal(exitCodeForReport({ aborted: false } as never), 1);
    assert.equal(exitCodeForReport(null as never), 1);
    assert.equal(exitCodeForReport({ aborted: true, errorRateWithinThreshold: false }), 130);
  });

  it('report-only runLoad accepts normalized options (null gate) and CLI exits 0', async () => {
    const normalized = validateOptions({
      url: 'http://127.0.0.1:1',
      requests: 1,
      durationMs: 1000,
      timeoutMs: 200,
    });
    assert.equal(normalized.maxErrorRate, null);
    const report = await runLoad(normalized);
    assert.equal(report.errorRateWithinThreshold, null);
    assert.equal(exitCodeForReport(report), 0);
    const res = runNode('scripts/load-harness.mjs', [
      '--url', 'http://127.0.0.1:1', '--requests', '1',
      '--duration-ms', '1000', '--timeout-ms', '200',
    ]);
    assert.equal(res.status, 0, `${res.stdout} ${res.stderr}`);
    const gated = runNode('scripts/load-harness.mjs', [
      '--url', 'http://127.0.0.1:1', '--requests', '1',
      '--duration-ms', '1000', '--timeout-ms', '200', '--max-error-rate', '0',
    ]);
    assert.equal(gated.status, 1, `${gated.stdout} ${gated.stderr}`);
  });

  it('summarize counts a NaN/non-finite status as an error', () => {
    const summary = summarize([
      { status: 200, latencyMs: 1, bytes: 10 },
      { status: Number.NaN, latencyMs: 1, bytes: Number.NaN },
    ] as never);
    assert.equal(summary.errors, 1);
    assert.equal(summary.errorRate, 0.5);
    assert.ok(Number.isFinite(summary.bytes));
  });
});

describe('validateBindHost refuses all-numeric non-IPv4 hosts', () => {
  it('999.1.1.1 / 127.1 / 1.2.3.4.5 refuse; real IPv4 and hostnames pass', () => {
    for (const bad of ['999.1.1.1', '256.256.256.256', '127.1', '1.2.3.4.5']) {
      assert.throws(() => validateBindHost(bad), Error, bad);
    }
    for (const ok of ['127.0.0.1', '0.0.0.0', 'localhost', 'my-host.local', '::1']) {
      assert.equal(validateBindHost(ok), ok);
    }
  });
});

describe('standalone-node-modules probes must be files, not directories', () => {
  it('probe directories do not pass as a healthy traced tree', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-standalone-'));
    try {
      const nm = join(dir, 'standalone', 'node_modules');
      mkdirSync(join(nm, 'next', 'dist', 'server', 'lib', 'cpu-profile.js'), { recursive: true });
      mkdirSync(join(nm, 'next', 'dist', 'server', 'next.js'), { recursive: true });
      assert.throws(
        () =>
          ensureStandaloneNodeModules({
            standaloneNodeModules: nm,
            repoNodeModules: join(dir, 'node_modules'),
          }),
        /missing/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('build-safe-demo refuses empty collections (static)', () => {
  it('validation covers academicPhases/teachingSections and non-emptiness', () => {
    const src = readFileSync(join(repoRoot, 'scripts/build-safe-demo.cjs'), 'utf8');
    assert.match(src, /data\.academicPhases\.length===0/);
    assert.match(src, /data\.teachingSections\.length===0/);
    assert.match(src, /data\.roadmap\.length===0/);
    assert.match(src, /Object\.keys\(data\.sources\)\.length===0/);
  });
});

describe('pilot import/verify tools fail closed on empty evidence', () => {
  it('search_smoke: empty DB (zero expected hits) exits 1, writes no report', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'clpa-smoke-empty-'));
    try {
      mkdirSync(join(dir, 'tools'), { recursive: true });
      mkdirSync(join(dir, 'data', 'processed'), { recursive: true });
      cpSync(
        join(repoRoot, 'tools/judicial-data-pilot/search_smoke.py'),
        join(dir, 'tools', 'search_smoke.py'),
      );
      const dbPath = join(dir, 'data', 'processed', 'pilot-search.sqlite');
      const mk = spawnSync(
        'python3',
        [
          '-c',
          'import sqlite3,sys; db=sqlite3.connect(sys.argv[1]); ' +
            'db.execute("create virtual table chunks using fts5(judgment_id,title,citation,court,decision_date,authentication_level,source_url,chunk_text)"); db.commit()',
          dbPath,
        ],
        { encoding: 'utf8', timeout: 30_000 },
      );
      if ((mk.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' || mk.status !== 0) {
        t.skip('python3/FTS5 not available on this machine');
        return;
      }
      const res = spawnSync('python3', [join(dir, 'tools', 'search_smoke.py')], {
        encoding: 'utf8',
        timeout: 30_000,
      });
      assert.equal(res.status, 1, `${res.stdout} ${res.stderr}`);
      assert.equal(existsSync(join(dir, 'data', 'processed', 'search-smoke.json')), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ingest scripts refuse empty input before overwriting/deleting rows (static)', () => {
    const pilot = readFileSync(join(repoRoot, 'tools/judicial-data-pilot/ingest_pilot.py'), 'utf8');
    assert.match(pilot, /stats\['pdfs'\]==0/);
    assert.match(pilot, /publishable==0/);
    assert.match(pilot, /unreadable_tar_member/);
    const phhc = readFileSync(join(repoRoot, 'tools/judicial-data-pilot/ingest_phhc.py'), 'utf8');
    assert.match(phhc, /if not rows:/);
    assert.match(phhc, /publishable==0/);
    // The empty-manifest refusal must precede the PHHC row deletion.
    assert.ok(phhc.indexOf('if not rows:') < phhc.indexOf('delete from chunks'));
    assert.ok(phhc.indexOf('publishable==0') < phhc.indexOf('delete from chunks'));
  });
});

describe('already fail-closed scripts stay that way (regression pins)', () => {
  it('unknown args exit 2 for checkers, backup drill and integration harness', () => {
    for (const rel of [
      'scripts/check-dependencies.mjs',
      'scripts/check-route-budgets.mjs',
      'scripts/backup-drill.mjs',
      'scripts/run-production-integration.mjs',
      'scripts/build-safe-demo.cjs',
    ]) {
      const res = runNode(rel, ['--bogus']);
      assert.equal(res.status, 2, `${rel} -> ${res.stdout} ${res.stderr}`);
    }
    for (const args of [['--port', 'NaN'], ['--port=3100'], ['--port'], ['--serve', '--serve']]) {
      const res = runNode('scripts/run-production-integration.mjs', args);
      assert.equal(res.status, 2, `${args} -> ${res.stdout} ${res.stderr}`);
    }
  });
});
