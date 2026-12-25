import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOpsHealth } from '../../lib/ops-health.server';
import { GET } from '../../app/api/health/route';

const NOW = new Date('2026-12-25T10:30:00.000Z');

describe('ops health/readiness', () => {
  it('preview defaults: serving ready, commercial not ready, gates honest', () => {
    const h = evaluateOpsHealth({ NODE_ENV: 'production' }, NOW);
    assert.equal(h.ok, true);
    assert.equal(h.servingReady, true);
    assert.equal(h.commercialReady, false);
    assert.equal(h.checkedAt, NOW.toISOString());
    assert.deepEqual(h.gates, {
      payments: 'off',
      externalAi: 'off',
      firestoreRules: 'undeployed',
      gate0SourceLegality: 'open',
      levelAVerifiedJudgments: 0,
    });
  });

  it('fails closed when production requests live payments or external AI without durable adapter', () => {
    for (const env of [
      {
        NODE_ENV: 'production',
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
      {
        NODE_ENV: 'production',
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
    ]) {
      const h = evaluateOpsHealth(env, NOW);
      assert.equal(h.ok, false);
      assert.equal(h.servingReady, false);
      assert.equal(h.commercialReady, false);
      assert.ok(h.reasons.length > 0);
    }
    // External AI flag without owner live approval resolves off, not requested.
    const unapproved = evaluateOpsHealth(
      { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'true' },
      NOW,
    );
    assert.equal(unapproved.gates.externalAi, 'off');
    assert.equal(unapproved.servingReady, true);
  });

  it('never echoes secret values or public-env secret names', () => {
    const h = evaluateOpsHealth(
      {
        NODE_ENV: 'production',
        GEMINI_API_KEY: 'super-secret-value-123',
        NEXT_PUBLIC_API_KEY: 'also-secret-456',
      },
      NOW
    );
    const text = JSON.stringify(h);
    assert.equal(h.servingReady, false);
    assert.ok(!text.includes('super-secret-value-123'));
    assert.ok(!text.includes('also-secret-456'));
    assert.ok(!text.includes('NEXT_PUBLIC_API_KEY'));
  });

  it('health route is no-store JSON with gate summary', async () => {
    const res = await GET(new Request('http://localhost/api/health'));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    const body = await res.json();
    assert.equal(body.gates.levelAVerifiedJudgments, 0);
    assert.equal(body.gates.gate0SourceLegality, 'open');
    assert.equal(body.commercialReady, false);
  });
});
