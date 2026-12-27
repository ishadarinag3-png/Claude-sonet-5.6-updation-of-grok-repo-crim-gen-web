import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import config from '../../next.config';

// Residual audit locks for middleware/config/CI surface. Shape only:
// no deployment, payments, external AI or rules state is changed here.
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const nextConfigSrc = read('next.config.ts');
const middlewareSrc = read('middleware.ts');
const instrumentationSrc = read('instrumentation.ts');
const workflow = read('.github/workflows/clpav4-quality.yml');

describe('infra config residual audit', () => {
  it('does not fingerprint the framework or ship browser source maps', () => {
    assert.equal(config.poweredByHeader, false);
    assert.equal(config.productionBrowserSourceMaps, false);
  });

  it('image optimizer allows no remote hosts and no SVG (MEDIA-REGISTRY: zero picsum)', () => {
    assert.deepEqual(config.images?.remotePatterns ?? [], []);
    assert.equal(config.images?.dangerouslyAllowSVG, false);
    assert.doesNotMatch(nextConfigSrc, /picsum\.photos/);
  });

  it('api and admin responses are no-store at config level (covers routes/errors without own header)', async () => {
    const rules = await config.headers!();
    for (const source of ['/api/:path*', '/admin/:path*']) {
      const rule = rules.find((r) => r.source === source);
      assert.ok(rule, source);
      const map = new Map(rule.headers.map((h) => [h.key, h.value]));
      assert.equal(map.get('Cache-Control'), 'no-store', source);
      assert.equal(map.get('X-Frame-Options'), 'DENY', source);
    }
  });

  it('global Permissions-Policy also opts out of browsing-topics', async () => {
    const rules = await config.headers!();
    const global = rules.find((r) => r.source === '/:path*');
    const pp = global?.headers.find((h) => h.key === 'Permissions-Policy')?.value ?? '';
    assert.ok(pp.includes('browsing-topics=()'), pp);
  });

  it('no env leakage surface in next.config (no env block, no NEXT_PUBLIC_)', () => {
    assert.equal('env' in config, false);
    assert.doesNotMatch(nextConfigSrc, /NEXT_PUBLIC_/);
    assert.equal(config.typescript?.ignoreBuildErrors, false);
  });

  it('middleware matcher covers api only and reads no cookie/auth data', () => {
    assert.match(middlewareSrc, /matcher: \['\/api\/:path\*'\]/);
    assert.doesNotMatch(middlewareSrc, /\.cookies|authorization/i);
  });

  it('instrumentation validates env fail-closed on nodejs runtime only', () => {
    assert.match(instrumentationSrc, /NEXT_RUNTIME !== 'nodejs'/);
    assert.match(instrumentationSrc, /validateRuntimeEnvironment/);
    assert.match(instrumentationSrc, /throw new Error/);
  });

  it('firebase.json: loopback emulators only, UI off, no hosting/functions deploy target', () => {
    const fb = JSON.parse(read('firebase.json'));
    assert.equal('hosting' in fb, false);
    assert.equal('functions' in fb, false);
    assert.equal(fb.emulators.ui.enabled, false);
    for (const [name, emu] of Object.entries<any>(fb.emulators)) {
      if (name === 'ui') continue;
      assert.equal(emu.host, '127.0.0.1', name);
    }
  });

  it('tsconfig strict with consistent casing; eslint ignores generated dirs', () => {
    const ts = JSON.parse(read('tsconfig.json'));
    assert.equal(ts.compilerOptions.strict, true);
    assert.equal(ts.compilerOptions.forceConsistentCasingInFileNames, true);
    const eslint = read('eslint.config.mjs');
    for (const dir of ['coverage/**/*', 'out/**/*', '.firebase/**/*']) {
      assert.ok(eslint.includes(`"${dir}"`), dir);
    }
  });

  it('CI: telemetry disabled workflow-wide, quality steps present, actions tag-pinned not branch-pinned', () => {
    assert.match(workflow, /^env:\n {2}NEXT_TELEMETRY_DISABLED: '1'$/m);
    for (const step of ['bun run typecheck', 'bun run lint', 'bun run test 2>&1 | tee'  /* ops6 pipefail+tee count floor */, 'bun run test:security', 'bun run build']) {
      assert.ok(workflow.includes(step), step.trim());
    }
    for (const m of workflow.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)@([^\s]+)/g)) {
      assert.match(m[2], /^v\d+(\.\d+)*$/, `${m[1]}@${m[2]} must be a version tag, not a branch`);
    }
    assert.doesNotMatch(workflow, /continue-on-error/);
  });
});
