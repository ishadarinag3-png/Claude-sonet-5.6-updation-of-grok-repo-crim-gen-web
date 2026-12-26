import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Test-suite infrastructure residual audit (branch monkey/infra-testsresidual,
// base e91a1a8). Findings fixed in this slice:
// - 19 AC* files silently skipped the source-line preservation check via a
//   catch-all return when the out-of-repo monograph dir was absent; now only
//   ENOENT in the default location skips, CLPA_AC_SOURCE_DIR makes it strict,
//   and every other read error fails loudly.
// - bob-p0-rescue restored process.env with Object.assign only, leaking
//   CLPA_EXTERNAL_AI_ENABLED=true into later files in the same process.
// - Six mock.module files shared mutable flags with no per-test reset.
// - One ai-usage test had no assertions; one conditional assert was not
//   exhaustive; the python3-missing path passed silently instead of skipping.
// Audited clean at base: no skip/todo/only, no tautological asserts, no
// fetch/Math.random in unit tests, no real-looking secret fixtures (all
// synthetic markers), integration fetch targets localhost/SMOKE_BASE_URL.
// This guard pins those properties so residuals cannot creep back.
// The guard excludes itself: its regex literals mention the banned patterns.

const root = process.cwd();
const SELF = 'infra-testsresidual.test.ts';

function testFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...testFiles(rel));
    else if (/\.(ts|mjs)$/.test(entry.name) && entry.name !== SELF) out.push(rel);
  }
  return out;
}

const unitFiles = testFiles('tests/unit');
const allFiles = [
  ...unitFiles,
  ...testFiles('tests/integration'),
  ...testFiles('tests/security'),
];
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const offenders = (files: string[], re: RegExp) =>
  files.filter((f) => re.test(read(f)));

describe('infra testsresidual guard', () => {
  it('scans a non-trivial suite (guard cannot pass vacuously)', () => {
    assert.ok(unitFiles.length >= 370, `unit files: ${unitFiles.length}`);
    assert.ok(allFiles.length >= 400, `all test files: ${allFiles.length}`);
  });

  it('no skipped, todo, focused or x-prefixed tests hide coverage', () => {
    assert.deepEqual(
      offenders(allFiles, /\b(?:it|test|describe)\.(?:skip|todo|only)\s*\(|\bx(?:it|test|describe)\s*\(/),
      []
    );
  });

  it('no tautological assertions', () => {
    assert.deepEqual(
      offenders(allFiles, /assert\.ok\(\s*true\s*\)|assert\.equal\(\s*1\s*,\s*1\s*\)|assert\(\s*true\s*\)/),
      []
    );
  });

  it('every unit test file asserts something', () => {
    assert.deepEqual(
      unitFiles.filter((f) => !/\bassert\s*[.(]|\bexpect\s*\(/.test(read(f))),
      []
    );
  });

  it('unit tests use no real network or unseeded randomness', () => {
    assert.deepEqual(offenders(unitFiles, /\bfetch\s*\(/), []);
    assert.deepEqual(offenders(unitFiles, /Math\.random/), []);
  });

  it('no real-looking secret fixtures', () => {
    const patterns = [
      /AKIA[0-9A-Z]{16}/,
      /ghp_[A-Za-z0-9]{20,}/,
      /xox[bap]-[0-9A-Za-z-]{10,}/,
      /sk-[A-Za-z0-9]{32,}/,
      /-----BEGIN [A-Z ]+-----[A-Za-z0-9+/=\s]{40,}-----END/,
    ];
    for (const re of patterns) {
      assert.deepEqual(offenders(allFiles, re), [], String(re));
    }
  });

  it('AC source-line checks are strict-opt-in, never catch-all silent', () => {
    const ac = unitFiles.filter((f) => read(f).includes('assertSourceLinesPreserved'));
    assert.equal(ac.length, 19, ac.join(','));
    for (const f of ac) {
      const src = read(f);
      assert.ok(src.includes('CLPA_AC_SOURCE_DIR'), f);
      assert.ok(src.includes("code === 'ENOENT'"), f);
      assert.ok(!src.includes('other checks still apply'), f);
    }
  });

  it('env restore never uses Object.assign alone (leaks added keys)', () => {
    const hits = offenders(allFiles, /Object\.assign\(process\.env/).filter(
      (f) => !read(f).includes('if (!(key in prev)) delete process.env[key]')
    );
    assert.deepEqual(hits, []);
  });

  it('mock.module flag files reset shared flags before each test', () => {
    for (const name of [
      'infra-apiroutes3',
      'infra-apiroutes4',
      'infra-apiroutes5',
      'infra-billingroutes2',
      'infra-ownerroutes2',
      'infra-legaldata2',
    ]) {
      const src = read(join('tests/unit', `${name}.test.ts`));
      assert.match(src, /beforeEach\(\(\) => \{/, name);
    }
  });
});
