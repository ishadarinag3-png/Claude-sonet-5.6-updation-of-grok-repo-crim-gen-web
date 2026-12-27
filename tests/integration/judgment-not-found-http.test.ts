import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const BASE_URL = process.env.SMOKE_BASE_URL || process.env.INTEGRATION_BASE_URL || 'http://127.0.0.1:3000';

describe('judgment detail status codes', () => {
  for (const [slug, status] of [
    ['sample-bnss-section-531-transitional-applicability', 200],
    ['no-such-judgment', 404],
    ['Not_A_Valid_Slug', 404],
  ] as const) {
    it(`/judgments/${slug} responds ${status}`, async () => {
      const res = await fetch(`${BASE_URL}/judgments/${slug}`);
      assert.equal(res.status, status);
    });
  }
});
