import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INTEGRATION_BASE_URL } from './_base-url';

describe('judgment detail status codes', () => {
  for (const [slug, status] of [
    ['sample-bnss-section-531-transitional-applicability', 200],
    ['no-such-judgment', 404],
    ['Not_A_Valid_Slug', 404],
  ] as const) {
    it(`/judgments/${slug} responds ${status}`, async () => {
      const res = await fetch(`${INTEGRATION_BASE_URL}/judgments/${slug}`);
      assert.equal(res.status, status);
    });
  }
});
