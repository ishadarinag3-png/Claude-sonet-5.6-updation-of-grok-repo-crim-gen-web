import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// ops6: fail-open proof gaps in CI/emulator wiring. Shape locks only —
// no green CI or emulator proof is claimed; that needs a green run at the
// exact head. Rules stay UNDEPLOYED, payments/external AI stay OFF.
const root = process.cwd();
const ci = readFileSync(join(root, '.github/workflows/clpav4-quality.yml'), 'utf8');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const firebase: Record<string, unknown> = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8'));

function step(name: string): string {
  const marker = `- name: ${name}`;
  const start = ci.indexOf(marker);
  assert.ok(start >= 0, `missing step: ${name}`);
  const rest = ci.slice(start + marker.length);
  const next = rest.search(/\n {6}- (?:name|uses):/);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('ops6 CI/emulator fail-closed proof', () => {
  it('all required proof steps exist, in order, none conditionally skipped', () => {
    const required = [
      'Offline dependency policy check (lockfile integrity, registry-only, licence register)',
      'Frozen dependency install',
      'Phase 01 Firestore synthetic backup and restore',
      'Delegated-admin Firestore rules behavioural tests (emulator, demo project)',
      'Deny-all Storage rules behavioural tests (emulator, demo project)',
      'Phase 01 synthetic Authentication recovery',
      'Generate Next.js types',
      'Type checking',
      'Lint',
      'Firestore rules lint',
      'Unit tests',
      'Server security boundary checks',
      'Production compilation (no deploy)',
      'Guest-route bundle budgets (gzip First Load JS)',
      'Install isolated browser test runtime',
      'Local standalone HTTP and private browser integration tests',
    ];
    let last = -1;
    for (const name of required) {
      const at = ci.indexOf(`- name: ${name}`);
      assert.ok(at > last, `step missing or out of order: ${name}`);
      last = at;
    }
    // No path filters that could skip proof, no job/step condition except
    // the always() limitations summary, no matrix fail-fast masking.
    assert.doesNotMatch(ci, /paths(-ignore)?:/);
    assert.doesNotMatch(ci, /^\s*strategy:/m);
    assert.equal(ci.match(/^\s*if:/gm)?.length, 1);
    assert.match(ci, /if: always\(\)/);
  });

  it('package scripts behind proof steps cannot be gutted to a no-op', () => {
    assert.equal(pkg.scripts.test, 'bun test tests/unit');
    assert.equal(pkg.scripts['test:security'], 'bun test tests/security');
    assert.equal(pkg.scripts['test:smoke'], 'bun test tests/integration');
    assert.equal(pkg.scripts.typecheck, 'tsc --noEmit');
    assert.equal(pkg.scripts.lint, 'eslint .');
    assert.equal(pkg.scripts.build, 'next build');
    assert.match(step('Type checking'), /bun run typecheck/);
    assert.match(step('Production compilation (no deploy)'), /bun run build/);
  });

  it('unit, security and smoke suites fail closed on empty/gutted runs', () => {
    // Bun exits 0 on an empty suite, so exit code alone is not proof:
    // each step must parse the summary with pipefail and require a floor.
    const unit = step('Unit tests');
    assert.match(unit, /set -euo pipefail/);
    assert.match(unit, /bun run test 2>&1 \| tee/);
    assert.match(unit, /unit_pass.*-ge 1000/);
    assert.match(unit, /test "\$unit_fail" = 0/);
    const security = step('Server security boundary checks');
    assert.match(security, /set -euo pipefail/);
    assert.match(security, /bun run test:security 2>&1 \| tee/);
    assert.match(security, /security_pass.*-ge 7/);
    assert.match(security, /test "\$security_fail" = 0/);
    const smoke = step('Local standalone HTTP and private browser integration tests');
    assert.match(smoke, /set -euo pipefail/);
    assert.match(smoke, /bun run test:smoke 2>&1 \| tee/);
    assert.match(smoke, /smoke_pass.*-gt 0/);
    assert.match(smoke, /test "\$smoke_fail" = 0/);
  });

  it('every piped step runs under pipefail so tee cannot mask failure', () => {
    const steps = ci.split(/\n(?= {6}- (?:name|uses):)/).slice(1);
    for (const s of steps) {
      if (s.includes('| tee')) {
        assert.ok(s.includes('set -euo pipefail'), `piped step without pipefail: ${s.split('\n')[0].trim()}`);
      }
    }
    // Failure-swallowing only for the two reviewed cleanup/log lines.
    const swallow = ci.split('\n').filter((l) => l.includes('|| true'));
    assert.equal(swallow.length, 2, swallow.join(' | '));
    assert.doesNotMatch(ci, /set \+e|\|\| echo|\|\| exit 0/);
  });

  it('toolchain versions are asserted, not assumed from the runner image', () => {
    const toolchain = step('Assert toolchain versions (fail closed)');
    assert.match(toolchain, /test "\$\(bun --version\)" = '1\.4\.0'/);
    // Node is runner-default (no setup-node): require a supported major.
    assert.match(toolchain, /node_major/);
    assert.match(toolchain, /-ge 20/);
    assert.match(toolchain, /JAVA_HOME_21_X64/);
    assert.match(toolchain, /version "21/);
    // Browser runtime is an exact pin and must prove it after install.
    const browser = step('Install isolated browser test runtime');
    assert.match(browser, /playwright@1\.56\.1/);
    assert.match(browser, /--ignore-scripts/);
    assert.match(browser, /playwright" --version.*1\.56\.1|Version 1\.56\.1/);
  });

  it('no cache poisoning surface and actions stay at reviewed tags', () => {
    assert.doesNotMatch(ci, /actions\/cache|cache:/);
    const uses = [...ci.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
    // Major-tag pins are NOT SHA pins: flagged for owner decision in the
    // workflow header; this lock stops silent drift to other refs.
    assert.deepEqual(uses, ['actions/checkout@v4', 'oven-sh/setup-bun@v2']);
    assert.match(ci, /OWNER DECISION[\s\S]*SHA-pin/);
  });

  it('firebase.json keeps emulators loopback-only and rules paths exact', () => {
    assert.deepEqual(firebase, {
      emulators: {
        firestore: { host: '127.0.0.1', port: 18080 },
        storage: { host: '127.0.0.1', port: 19199 },
        ui: { enabled: false },
      },
      firestore: { rules: 'firestore.rules' },
      storage: { rules: 'storage.rules' },
    });
    // No hosting/functions config that a stray deploy could publish
    // (exact-shape deepEqual above already excludes extra top-level keys).
  });
});
