import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';

// API residual-2: in-handler method-not-allowed defence-in-depth for
// every exported handler (Next dispatch 405s unexported methods, but a
// handler reached with a mismatched method must fail closed with a
// constant-shape, no-store 405 + Allow before auth/rate-limit/body work,
// matching billing/health/entitlements/judgment-search/search), and
// bounded GET query params where routes passed them through unbounded.
// Payments/external AI stay OFF; Gate 0 open, Level A 0.

const API_DIR = join(process.cwd(), 'app/api');
function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? routeFiles(join(dir, e.name)) : e.name === 'route.ts' ? [join(dir, e.name)] : []
  );
}

describe('apiresidual2: every exported handler has an in-handler 405 guard', () => {
  it('source scan: 43 routes, each GET/POST export checks method first', () => {
    const files = routeFiles(API_DIR).sort();
    assert.equal(files.length, 43);
    let handlers = 0;
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/export async function (GET|POST)\((\w+)[^)]*\) \{/g)) {
        handlers += 1;
        const [, method, arg] = m;
        const bodyStart = src.slice(m.index + m[0].length, m.index + m[0].length + 700);
        const guard =
          method === 'GET'
            ? new RegExp(`${arg}\\.method !== 'GET' && ${arg}\\.method !== 'HEAD'`)
            : new RegExp(`${arg}\\.method !== 'POST'`);
        assert.match(bodyStart, guard, `${file} ${method} lacks in-handler method guard`);
        if (!bodyStart.includes('methodNotAllowed(')) {
          assert.match(bodyStart, /405/, `${file} ${method} guard must return 405`);
          assert.match(bodyStart, /Allow: '(GET|POST)'/, `${file} ${method} 405 must set Allow`);
          assert.match(bodyStart, /METHOD_NOT_ALLOWED/, `${file} ${method} 405 shape`);
        }
      }
    }
    assert.ok(handlers >= 70, `expected >=70 handlers, got ${handlers}`);
  });

  it('runtime: mismatched method is constant 405 no-store before auth/body', async () => {
    const cases: Array<[string, string, string]> = [
      ['../../app/api/ai/tutor/route.ts', 'POST', 'GET'],
      ['../../app/api/owner-plan/route.ts', 'GET', 'POST'],
      ['../../app/api/legal-verification/route.ts', 'POST', 'DELETE'],
      ['../../app/api/practice/upload/route.ts', 'POST', 'GET'],
      ['../../app/api/daily-judgments/intake/route.ts', 'POST', 'PUT'],
      ['../../app/api/phase11-complaint-journey/route.ts', 'GET', 'DELETE'],
      ['../../app/api/phase11-complaint-journey/route.ts', 'POST', 'GET'],
    ];
    for (const [spec, handler, method] of cases) {
      const mod = (await import(spec)) as Record<string, (r: NextRequest) => Promise<Response>>;
      const res = await mod[handler](
        new NextRequest('http://localhost/api/x', { method })
      );
      assert.equal(res.status, 405, `${spec} ${handler} with ${method}`);
      assert.equal(res.headers.get('allow'), handler, `${spec} Allow`);
      assert.match(res.headers.get('cache-control') ?? '', /no-store/, `${spec} no-store`);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.code, 'METHOD_NOT_ALLOWED', `${spec} shape`);
      assert.ok(!JSON.stringify(body).includes('stack'), `${spec} no stack leak`);
    }
  });

  it('oversized GET query param stays 422 fail-closed, never truncated into validity', async () => {
    // lib query bounds reject oversized q; route must not slice it into
    // a valid query (regression guard for this slice).
    const mod = (await import('../../app/api/punjab-legal-updates/route.ts')) as {
      GET: (r: NextRequest) => Promise<Response>;
    };
    const huge = 'Q'.repeat(5000);
    const res = await mod.GET(
      new NextRequest(`http://localhost/api/punjab-legal-updates?q=${huge}`)
    );
    assert.equal(res.status, 422);
    assert.ok(!(await res.text()).includes(huge));
  });
});
