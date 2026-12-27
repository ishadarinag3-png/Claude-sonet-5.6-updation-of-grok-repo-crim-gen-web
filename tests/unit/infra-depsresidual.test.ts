import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const root = new URL('../../', import.meta.url).pathname;

test('package.json declares no deploy/publish/spend script and stays private', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.private, true, 'package must stay private (no accidental publish)');
  for (const [name, cmd] of Object.entries<string>(pkg.scripts ?? {})) {
    assert.ok(
      !/\b(deploy|publish|vercel|netlify|wrangler|gcloud|aws|az)\b/.test(cmd),
      `script ${name} must not deploy/publish/spend: ${cmd}`,
    );
  }
  // No unreviewed supply-chain escape hatches.
  for (const key of ['overrides', 'resolutions', 'trustedDependencies', 'patchedDependencies']) {
    assert.ok(!(key in pkg), `${key} needs explicit owner review before use`);
  }
});

test('every declared range is bounded registry semver (no wildcard/latest/URL/git/file)', () => {
  const pkg = JSON.parse(read('package.json'));
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.equal(Object.keys(declared).length, 25, 'direct dependency count changed: re-audit before updating');
  for (const [name, range] of Object.entries<string>(declared)) {
    assert.match(range, /^(\^|~)?\d+\.\d+\.\d+$|^(\^|~)?\d+$/, `${name} range must be bounded semver, got ${range}`);
  }
});

test('checker fail-closed guards: private, dangerous scripts, unbounded ranges, escape hatches', () => {
  const script = read('scripts/check-dependencies.mjs');
  assert.match(script, /private !== true/, 'checker must fail if package.json is not private');
  assert.match(script, /deploy\|publish/, 'checker must fail on deploy/publish scripts');
  assert.match(script, /trustedDependencies/, 'checker must fail on unreviewed trustedDependencies');
  assert.match(script, /satisfiesDeclaredRange/, 'checker must verify locked version satisfies declared range');
  assert.match(script, /stale licence exception/, 'checker must warn on stale licence-exception entries');
  assert.match(script, /multiple versions in tree/, 'checker must warn when a direct dependency resolves to multiple versions');
});

test('dompurify dual licence (MPL-2.0 OR Apache-2.0) is registered with Apache-2.0 disposition', () => {
  const script = read('scripts/check-dependencies.mjs');
  assert.match(script, /name: 'dompurify'/);
  assert.match(script, /Apache-2\.0 elected/);
});

test('checker runs green offline and surfaces residual warnings with counts', () => {
  const out = execFileSync('node', ['scripts/check-dependencies.mjs'], { cwd: root, encoding: 'utf8' });
  assert.match(out, /Dependency check: lockfiles integrity-hashed/);
  assert.match(out, /WARN direct dependency postcss resolves to multiple versions in tree: 8\.4\.31, 8\.5\.35/);
  assert.match(out, /caret ranges: 20 of 25 direct dependencies/);
  assert.match(out, /Licence exceptions registered: 6/);
});

test('removed unused dependencies stay removed (zero-import proof 2026-12-27)', () => {
  const pkg = JSON.parse(read('package.json'));
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of ['motion', '@hookform/resolvers', 'class-variance-authority', '@tailwindcss/typography']) {
    assert.ok(!(name in declared), `${name} was removed as unused; re-adding needs an actual import`);
  }
  assert.ok(!read('next.config.ts').includes('transpilePackages'), 'no stale transpilePackages for removed motion');
  assert.match(read('scripts/check-dependencies.mjs'), /const UNUSED_CANDIDATES = \[\];/);
});
