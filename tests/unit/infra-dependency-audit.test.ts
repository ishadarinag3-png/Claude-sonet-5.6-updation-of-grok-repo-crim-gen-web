import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('offline dependency checker exists and is wired into package scripts and CI before install', () => {
  assert.ok(existsSync(new URL('../../scripts/check-dependencies.mjs', import.meta.url)));
  const script = read('scripts/check-dependencies.mjs');
  // Offline: lockfile/package.json only, no network calls.
  assert.ok(!/\bfetch\s*\(|https?:\/\//.test(script.replace(/https\?:\\\/\\\//g, '')), 'checker must not call the network');
  assert.match(script, /bun\.lock/);
  assert.match(script, /sha512-/);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['check:deps'], 'node scripts/check-dependencies.mjs');
  const ci = read('.github/workflows/clpav4-quality.yml');
  const checkAt = ci.indexOf('check-dependencies');
  const installAt = ci.indexOf('bun install --frozen-lockfile');
  assert.ok(checkAt >= 0 && installAt > checkAt, 'dependency check runs before frozen install');
  assert.match(ci, /persist-credentials: false/);
  assert.match(ci, /contents: read/);
});

test('dependency audit report records exact lockfile denominators and licence exceptions', () => {
  const report = read('reports/DEPENDENCY-AUDIT-2026-12-25.md');
  assert.match(report, /1,211/);
  assert.match(report, /1,011/);
  assert.match(report, /85 names with multiple versions/);
  assert.match(report, /114 entries/);
  assert.match(report, /MPL-2\.0/);
  assert.match(report, /LGPL-3\.0-or-later/);
  assert.match(report, /valid-url/);
  assert.match(report, /No AGPL or GPL licence was reported/);
  assert.match(report, /no vulnerability-free or up-to-date claim/i);
  assert.match(report, /eslint-config-next@16\.0\.8/);
  assert.match(report, /actions\/checkout@v4/);
  assert.match(report, /@hookform\/resolvers/);
  assert.match(report, /class-variance-authority/);
});

test('dependabot config covers npm roots and github-actions without auto-merge', () => {
  const config = read('.github/dependabot.yml');
  assert.match(config, /package-ecosystem: npm/);
  assert.match(config, /package-ecosystem: github-actions/);
  assert.match(config, /directory: "\/tests\/firestore-rules"/);
  assert.match(config, /interval: weekly/);
  assert.ok(!/auto-?merge/i.test(config), 'no auto-merge');
});
