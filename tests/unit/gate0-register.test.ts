import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GATE0_CLEARED_STATUS,
  GATE0_PERMITTED_METHODS,
  GATE0_SOURCE_STATUSES,
  validateGate0Register,
} from '@/lib/gate0-register.server';

// Interface-only validator tests. Every fixture is synthetic with opaque
// source ids: no real source is named, no source is cleared, Gate 0
// remains open and Level A remains 0. A record that validates proves
// only internal shape/consistency, never authenticity or clearance.

const SHA = 'a'.repeat(64);

function completeEvidence(): Record<string, unknown> {
  return {
    termsCaptureRef: 'evidence/opaque-1/terms-capture',
    termsSha256: SHA,
    robotsTxtPosition: 'recorded: no disallow for the permitted method',
    capturedAt: '2026-12-26T02:40:00Z',
    capturedByRef: 'capturer-ref-1',
    simReviewRef: 'sim-review-ref-1',
    permittedMethod: 'manual',
    rateLimit: 'recorded: manual capture only, no automated rate',
    redistributionPosition: 'recorded position text',
    privacyDuties: 'recorded anonymisation duties text',
    writtenPermission: { required: true, reference: 'permission-ref-1' },
  };
}

function blockedSource(id = 'G0-SRC-001'): Record<string, unknown> {
  return { sourceId: id, status: 'Blocked pending terms/reuse review' };
}

function clearedSource(id = 'G0-SRC-001'): Record<string, unknown> {
  return {
    sourceId: id,
    status: GATE0_CLEARED_STATUS,
    evidence: completeEvidence(),
    counselSignOffRef: 'counsel-signoff-ref-1',
    ownerSignOffRef: 'owner-signoff-ref-1',
  };
}

describe('Gate 0 register validator', () => {
  it('accepts a register of blocked/deferred sources with counts only', () => {
    const verdict = validateGate0Register({
      sources: [
        blockedSource('G0-SRC-001'),
        { sourceId: 'G0-SRC-002', status: 'Deferred' },
        { sourceId: 'G0-SRC-003', status: 'Prohibited for this product' },
        { sourceId: 'G0-SRC-004', status: 'Not started' },
      ],
    });
    assert.equal(verdict.valid, true);
    assert.deepEqual(verdict.reasons, []);
    assert.equal(verdict.summary.total, 4);
    assert.equal(verdict.summary.byStatus['Blocked pending terms/reuse review'], 1);
    assert.equal(verdict.summary.byStatus.Deferred, 1);
    assert.equal(verdict.summary.byStatus[GATE0_CLEARED_STATUS], 0);
    assert.equal(verdict.summary.clearedClaimed, 0);
    assert.equal(verdict.gate0Closed, false);
    assert.equal(verdict.launchReady, false);
  });

  it('status vocabulary is exactly the register statuses plus Cleared', () => {
    assert.deepEqual([...GATE0_SOURCE_STATUSES], [
      'Blocked pending terms/reuse review',
      'Blocked — official/licensed/manual channel only',
      'Blocked pending reuse review',
      'Blocked pending terms review',
      'Deferred',
      'CC-BY-4.0 stated; underlying-rights position for counsel',
      'Prohibited for this product',
      'Rights/provenance unverified; not a primary source',
      'Proprietary editorial material; never copy',
      'Not started',
      'Cleared',
    ]);
    assert.deepEqual([...GATE0_PERMITTED_METHODS], ['API', 'bulk', 'manual', 'licence']);
  });

  it('a fully evidenced cleared claim validates shape but never closes Gate 0', () => {
    const verdict = validateGate0Register({ sources: [clearedSource(), blockedSource('G0-SRC-002')] });
    assert.equal(verdict.valid, true);
    assert.equal(verdict.summary.clearedClaimed, 1);
    assert.equal(verdict.summary.withCompleteEvidence, 1);
    assert.equal(verdict.summary.withCounselSignOff, 1);
    // The validator creates no clearance and no launch readiness, ever.
    assert.equal(verdict.gate0Closed, false);
    assert.equal(verdict.launchReady, false);
  });

  it('cleared without evidence fails closed', () => {
    const source = clearedSource();
    delete source.evidence;
    const verdict = validateGate0Register({ sources: [source] });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.reasons.includes('cleared-without-evidence:G0-SRC-001'));
    assert.equal(verdict.gate0Closed, false);
    assert.equal(verdict.launchReady, false);
  });

  it('cleared without counsel sign-off fails closed', () => {
    const source = clearedSource();
    delete source.counselSignOffRef;
    const verdict = validateGate0Register({ sources: [source] });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.reasons.includes('cleared-without-counsel-sign-off:G0-SRC-001'));
  });

  it('cleared without owner/Sim sign-off fails closed', () => {
    const source = clearedSource();
    delete source.ownerSignOffRef;
    const verdict = validateGate0Register({ sources: [source] });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.reasons.includes('cleared-without-owner-sign-off:G0-SRC-001'));
  });

  it('every evidence field is required before cleared can validate', () => {
    for (const field of Object.keys(completeEvidence())) {
      const source = clearedSource();
      delete (source.evidence as Record<string, unknown>)[field];
      const verdict = validateGate0Register({ sources: [source] });
      assert.equal(verdict.valid, false, `missing ${field} must fail`);
      assert.ok(
        verdict.reasons.some((r) => r.startsWith('evidence-')),
        `missing ${field} must give an evidence reason, got ${verdict.reasons}`,
      );
    }
  });

  it('placeholder TBD evidence never validates a cleared claim', () => {
    for (const field of [
      'termsCaptureRef', 'robotsTxtPosition', 'capturedByRef', 'simReviewRef',
      'rateLimit', 'redistributionPosition', 'privacyDuties',
    ]) {
      const source = clearedSource();
      (source.evidence as Record<string, unknown>)[field] = 'TBD';
      const verdict = validateGate0Register({ sources: [source] });
      assert.equal(verdict.valid, false, `TBD ${field} must fail`);
    }
    const source = clearedSource();
    source.counselSignOffRef = 'TBD';
    assert.equal(validateGate0Register({ sources: [source] }).valid, false);
  });

  it('written permission: reference required only when required', () => {
    const notRequired = clearedSource();
    (notRequired.evidence as Record<string, unknown>).writtenPermission = { required: false };
    assert.equal(validateGate0Register({ sources: [notRequired] }).valid, true);

    const missingRef = clearedSource();
    (missingRef.evidence as Record<string, unknown>).writtenPermission = { required: true };
    assert.equal(validateGate0Register({ sources: [missingRef] }).valid, false);

    const strayRef = clearedSource();
    (strayRef.evidence as Record<string, unknown>).writtenPermission = {
      required: false, reference: 'permission-ref-1',
    };
    assert.equal(validateGate0Register({ sources: [strayRef] }).valid, false);

    const malformed = clearedSource();
    (malformed.evidence as Record<string, unknown>).writtenPermission = { required: 'yes' };
    assert.equal(validateGate0Register({ sources: [malformed] }).valid, false);
  });

  it('rejects unknown fields at every level, echoing names only', () => {
    const top = validateGate0Register({ sources: [blockedSource()], gate0Closed: true });
    assert.equal(top.valid, false);
    assert.ok(top.reasons.includes('unknown-field:gate0Closed'));
    assert.equal(top.gate0Closed, false);

    const source = { ...blockedSource(), launchReady: true, secretNote: 'do-not-echo-me' };
    const verdict = validateGate0Register({ sources: [source] });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.reasons.includes('unknown-field:sources.launchReady'));
    assert.ok(!JSON.stringify(verdict).includes('do-not-echo-me'));

    const cleared = clearedSource();
    (cleared.evidence as Record<string, unknown>).extra = 'x';
    const ev = validateGate0Register({ sources: [cleared] });
    assert.equal(ev.valid, false);
    assert.ok(ev.reasons.includes('unknown-field:evidence.extra'));
  });

  it('rejects duplicate source ids', () => {
    const verdict = validateGate0Register({
      sources: [blockedSource('G0-SRC-001'), { sourceId: 'G0-SRC-001', status: 'Deferred' }],
    });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.reasons.includes('source-duplicate:G0-SRC-001'));
  });

  it('rejects unknown, miscased and empty statuses', () => {
    for (const status of ['cleared', 'CLEARED', 'Approved', 'Blocked', '', 42, null]) {
      const verdict = validateGate0Register({ sources: [{ sourceId: 'G0-SRC-001', status }] });
      assert.equal(verdict.valid, false, `status ${String(status)} must fail`);
      assert.ok(verdict.reasons.some((r) => r.startsWith('status-unknown')));
    }
  });

  it('rejects malformed records and source ids', () => {
    for (const record of [null, undefined, 'x', 42, [], {}, { sources: 'x' }, { sources: [] }]) {
      const verdict = validateGate0Register(record);
      assert.equal(verdict.valid, false);
      assert.equal(verdict.gate0Closed, false);
      assert.equal(verdict.launchReady, false);
    }
    for (const sourceId of ['', ' has space', '-leading', 'a'.repeat(65), 7, null]) {
      const verdict = validateGate0Register({
        sources: [{ sourceId, status: 'Deferred' }],
      });
      assert.equal(verdict.valid, false, `id ${String(sourceId)} must fail`);
    }
    const notObject = validateGate0Register({ sources: ['G0-SRC-001'] });
    assert.equal(notObject.valid, false);
    assert.ok(notObject.reasons.includes('source-malformed'));
  });

  it('partial evidence on a non-cleared source also fails closed', () => {
    const verdict = validateGate0Register({
      sources: [{ ...blockedSource(), evidence: { termsCaptureRef: 'evidence/x' } }],
    });
    assert.equal(verdict.valid, false);
    assert.equal(verdict.summary.withCompleteEvidence, 0);
  });

  it('complete evidence on a blocked source is counted, status unchanged', () => {
    const verdict = validateGate0Register({
      sources: [{ ...blockedSource(), evidence: completeEvidence() }],
    });
    assert.equal(verdict.valid, true);
    assert.equal(verdict.summary.withCompleteEvidence, 1);
    assert.equal(verdict.summary.clearedClaimed, 0);
    assert.equal(verdict.gate0Closed, false);
  });

  it('validates evidence field shapes: sha, timestamp, method', () => {
    const badSha = clearedSource();
    (badSha.evidence as Record<string, unknown>).termsSha256 = 'not-a-sha';
    assert.equal(validateGate0Register({ sources: [badSha] }).valid, false);

    const badTime = clearedSource();
    (badTime.evidence as Record<string, unknown>).capturedAt = '26 Dec 2026';
    assert.equal(validateGate0Register({ sources: [badTime] }).valid, false);

    for (const method of GATE0_PERMITTED_METHODS) {
      const ok = clearedSource();
      (ok.evidence as Record<string, unknown>).permittedMethod = method;
      assert.equal(validateGate0Register({ sources: [ok] }).valid, true, method);
    }
    const badMethod = clearedSource();
    (badMethod.evidence as Record<string, unknown>).permittedMethod = 'scraping';
    assert.equal(validateGate0Register({ sources: [badMethod] }).valid, false);
  });

  it('never echoes record values (refs, hashes, positions) in the verdict', () => {
    const source = clearedSource();
    source.counselSignOffRef = 'counsel-secret-ref-value';
    (source.evidence as Record<string, unknown>).termsSha256 = 'b'.repeat(64);
    const verdict = validateGate0Register({ sources: [source] });
    const text = JSON.stringify(verdict);
    assert.ok(!text.includes('counsel-secret-ref-value'));
    assert.ok(!text.includes('b'.repeat(64)));
    assert.ok(!text.includes('evidence/opaque-1'));
  });

  it('caps register size fail-closed', () => {
    const sources = Array.from({ length: 1001 }, (_, i) => ({
      sourceId: `G0-SRC-${i}`,
      status: 'Deferred',
    }));
    const verdict = validateGate0Register({ sources });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.reasons.includes('sources-too-many'));
  });
});
