import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.SMOKE_BASE_URL || process.env.INTEGRATION_BASE_URL || 'http://127.0.0.1:3000';

describe('Phase 55 & 65 HTTP Integration: /api/release-readiness and /release-readiness', () => {
  it('GET /api/release-readiness returns 401 anonymous (sole-owner gate) with no-store', async () => {
    const res = await fetch(`${BASE_URL}/api/release-readiness`, {
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(res.status, 401);
    assert.ok((res.headers.get('cache-control') || '').includes('no-store'));

    const data = await res.json();
  });

  it('POST /api/release-readiness compile_dossier returns 401 anonymous (sole-owner gate)', async () => {
    const res = await fetch(`${BASE_URL}/api/release-readiness`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'compile_dossier',
        language: 'en-pa',
        preparedFor: 'Sole Owner Staging Sign-Off',
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(res.status, 401);
    assert.ok((res.headers.get('cache-control') || '').includes('no-store'));

    const data = await res.json();
  });

  it('POST /api/release-readiness unsafe overrides return 401 anonymous before validation (sole-owner gate)', async () => {
    const badPayloads = [
      { action: 'validate_override', readyForProductionDeploy: true },
      { action: 'validate_override', filingReady: true },
      { action: 'validate_override', paymentProcessingEnabled: true },
      { action: 'validate_override', paidAiEnabled: true },
      { action: 'validate_override', targetStatus: 'good_law' },
      {
        action: 'validate_override',
        storageType: 'confidential_client_note',
        unencryptedLocalStorage: true,
      },
      { action: 'compile_dossier', filingReady: true, readyForProductionDeploy: true },
    ];

    for (const payload of badPayloads) {
      const res = await fetch(`${BASE_URL}/api/release-readiness`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(res.status, 401);
      assert.ok((res.headers.get('cache-control') || '').includes('no-store'));
      const data = await res.json();
    }
  });

  it('GET /release-readiness renders HTML 200 with Release Readiness Gate and noindex', async () => {
    const res = await fetch(`${BASE_URL}/release-readiness`, {
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('Release Readiness'));
    assert.ok(html.includes('noindex'));
  });
});
