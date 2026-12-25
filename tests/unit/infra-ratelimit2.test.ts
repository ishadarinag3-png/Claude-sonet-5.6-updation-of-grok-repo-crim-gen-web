import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { classifyApiRateLimit } from '../../lib/api-rate-limit.server';

/**
 * Exact API route inventory for the rate-limit migration.
 * Every non-AI route except the exempt health probe must run its exported
 * handlers through withApiRateLimit (or its verified-uid wrapper for
 * authenticated routes) before any handler work. AI routes keep
 * their own entitlement/credit guard and must NOT use the general guard.
 */
function routeFiles(dir = 'app/api'): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...routeFiles(path));
    else if (entry.name === 'route.ts') out.push(path);
  }
  return out.sort();
}

const AI_ROUTES = [
  'app/api/ai/analyze-doc/route.ts',
  'app/api/ai/deep-research/route.ts',
  'app/api/ai/diagram-layers/route.ts',
  'app/api/ai/semantic-search/route.ts',
  'app/api/ai/tutor/route.ts',
];
const EXEMPT_ROUTES = ['app/api/health/route.ts'];

describe('rate-limit migration inventory (infra-ratelimit2)', () => {
  it('inventory is exact: 43 routes = 37 guarded + 5 AI + 1 exempt health', () => {
    const all = routeFiles();
    assert.equal(all.length, 43, all.join('\n'));
    const guarded = all.filter((f) => !AI_ROUTES.includes(f) && !EXEMPT_ROUTES.includes(f));
    assert.equal(guarded.length, 37);
    for (const f of [...AI_ROUTES, ...EXEMPT_ROUTES]) assert.ok(all.includes(f), f);
  });

  it('every guarded route imports and invokes a rate-limit guard per exported handler', () => {
    const all = routeFiles();
    const guarded = all.filter((f) => !AI_ROUTES.includes(f) && !EXEMPT_ROUTES.includes(f));
    for (const file of guarded) {
      const src = readFileSync(file, 'utf8');
      assert.match(
        src,
        /import \{ with(?:VerifiedUid)?ApiRateLimit \} from '@\/lib\/(?:authenticated-)?api-rate-limit\.server';/,
        `${file} must import a rate-limit guard`
      );
      const handlers = [...src.matchAll(/^export async function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/gm)].map(
        (m) => m[1]
      );
      assert.ok(handlers.length >= 1, `${file} exports no handler`);
      const invocations = (src.match(/with(?:VerifiedUid)?ApiRateLimit\(/g) ?? []).length;
      assert.equal(
        invocations,
        handlers.length,
        `${file}: ${handlers.length} exported handler(s) ${handlers.join(',')} but ${invocations} guard invocation(s)`
      );
      // Guard must wrap handler work: no renamed internal handler may be exported.
      assert.doesNotMatch(src, /^export async function handle/m, file);
    }
  });

  it('AI routes do not use the general guard; health stays exempt and unguarded', () => {
    for (const file of AI_ROUTES) {
      const src = readFileSync(file, 'utf8');
      assert.doesNotMatch(src, /api-rate-limit/, `${file} must keep the AI guard only`);
      assert.match(src, /ai-route-guard/, `${file} must use the AI route guard`);
    }
    const health = readFileSync(EXEMPT_ROUTES[0], 'utf8');
    assert.doesNotMatch(health, /api-rate-limit/);
    assert.equal(
      classifyApiRateLimit(new Request('https://clpa.example/api/health')).exempt,
      true
    );
  });

  it('classification covers migrated billing/webhook/auth/search/upload routes', () => {
    const cls = (path: string, method = 'GET') =>
      classifyApiRateLimit(new Request(`https://clpa.example${path}`, { method })).policyClass;
    assert.equal(cls('/api/billing/checkout', 'POST'), 'billing');
    assert.equal(cls('/api/billing/webhook', 'POST'), 'webhook');
    assert.equal(cls('/api/me/entitlements'), 'auth');
    assert.equal(cls('/api/owner-plan'), 'auth');
    assert.equal(cls('/api/daily-judgments/intake', 'POST'), 'auth');
    assert.equal(cls('/api/judgment-search'), 'search');
    assert.equal(cls('/api/judgment-search', 'POST'), 'search');
    assert.equal(cls('/api/practice/upload', 'POST'), 'upload');
    assert.equal(cls('/api/legal-verification', 'POST'), 'validator');
    assert.equal(cls('/api/phase11-complaint-journey'), 'read');
    assert.equal(cls('/api/phase11-complaint-journey', 'POST'), 'validator');
  });
});
