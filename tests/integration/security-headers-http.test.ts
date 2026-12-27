import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const BASE_URL = process.env.SMOKE_BASE_URL || process.env.INTEGRATION_BASE_URL || 'http://127.0.0.1:3000';

// Expectations mirror next.config.ts headers() exactly (audit P1,
// 2026-12-27: the repo3 version expected frame-ancestors 'self' and
// unconditional HSTS, contradicting the shipped config). No route
// frames this app, so frame-ancestors is 'none' with X-Frame-Options
// DENY; HSTS is opt-in on the real HTTPS production host only
// (CLPA_HTTPS_PRODUCTION=true), so it is required only when the test
// environment declares that same opt-in, and must be well-formed
// whenever present.
describe('security response headers', () => {
  for (const path of ['/', '/admin', '/api/practice/evaluate']) {
    it(`are sent on ${path}`, async () => {
      const { headers } = await fetch(`${BASE_URL}${path}`);
      const csp = headers.get('content-security-policy') ?? '';
      assert.match(csp, /frame-ancestors 'none'/);
      assert.match(csp, /base-uri 'self'/);
      assert.match(csp, /object-src 'none'/);
      assert.equal(headers.get('x-frame-options'), 'DENY');
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.ok(headers.get('permissions-policy'));
      const hsts = headers.get('strict-transport-security');
      if (process.env.CLPA_HTTPS_PRODUCTION === 'true') {
        assert.match(hsts ?? '', /max-age=\d+/);
      } else if (hsts !== null) {
        assert.match(hsts, /max-age=\d+/);
      }
      assert.equal(headers.get('x-powered-by'), null);
    });
  }
});
