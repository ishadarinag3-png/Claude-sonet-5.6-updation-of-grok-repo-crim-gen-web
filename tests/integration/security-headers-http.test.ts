import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const BASE_URL = process.env.SMOKE_BASE_URL || process.env.INTEGRATION_BASE_URL || 'http://127.0.0.1:3000';

describe('security response headers', () => {
  for (const path of ['/', '/admin', '/api/practice/evaluate']) {
    it(`are sent on ${path}`, async () => {
      const { headers } = await fetch(`${BASE_URL}${path}`);
      assert.match(headers.get('content-security-policy') ?? '', /frame-ancestors 'self'/);
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.ok(headers.get('referrer-policy'));
      assert.ok(headers.get('permissions-policy'));
      assert.ok(headers.get('strict-transport-security'));
      assert.equal(headers.get('x-powered-by'), null);
    });
  }
});
