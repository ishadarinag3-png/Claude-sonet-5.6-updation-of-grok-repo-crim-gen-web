import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

function expect(actual: unknown) {
  return {
    toBe(expected: unknown) { assert.equal(actual, expected); },
    toEqual(expected: unknown) { assert.deepEqual(actual, expected); },
    toThrow() { assert.throws(actual as () => unknown); },
    toContain(part: string) { assert.ok(typeof actual === 'string' && actual.includes(part)); },
  };
}
import {
  assertExternalAiEnabled,
  formatGeminiError,
  requireAiProviderText,
} from '@/lib/gemini';
import { CorpusEmbeddingsTimeoutError } from '@/lib/corpus-embeddings.server';
import {
  EDITORIAL_STAGES,
  OFFICIAL_LEGAL_DOMAINS,
  PRECEDENT_TREATMENT_STATUSES,
  canPersistToUnencryptedLocalStorage,
  canTransitionEditorialStage,
  evaluateBriefExportReadiness,
  isOfficialLegalDomainUrl,
  validateFourPartVerification,
  validatePrecedentRelationship,
  validatePrecedentTreatment,
  validateStatutoryCorrespondence,
} from '@/lib/legal-verification';
import {
  PRECEDENT_INTELLIGENCE_DISCLAIMER,
  PRECEDENT_RELATIONSHIP_GRAPH,
  PRECEDENT_RELATIONSHIP_TYPES,
  derivePrecedentStatusFromEvidence,
  formatPrecedentLocalizedText,
  queryPrecedentIntelligence,
  validatePrecedentRelationshipSubmission,
} from '@/lib/precedent-intelligence';
import {
  AUDIT_MODULE_KEYS,
  AUDIT_MODULE_LABELS,
  VERIFICATION_AUDIT_DISCLAIMER,
  compilePrintableAuditReport,
  evaluateEditorialReviewDecision,
  formatAuditText,
} from '@/lib/verification-audit-queue';

const goodFourPart = {
  officialSourceUrl: 'https://sci.gov.in/judgment/1',
  documentVerified: true,
  caseIdentityVerified: true,
  relevantParagraphsVerified: true,
  subsequentTreatmentChecked: true,
  verifiedParagraphRefs: ['para 4'],
  reviewerId: 'owner',
  reviewedAt: '2026-12-20T00:00:00.000Z',
};
const goodRel = {
  citingCaseId: 'case-a',
  targetCaseId: 'case-b',
  relationshipType: 'distinguished' as const,
  sourceReference: 'official copy',
  paragraphOrExcerptRef: 'para 9',
  verificationRecordId: 'ver-1',
  reviewerId: 'owner',
  reviewedAt: '2026-12-20T00:00:00.000Z',
};
function flipping<T>(first: T, later: T) {
  let reads = 0;
  return {
    get value() { reads += 1; return reads === 1 ? first : later; },
    reads: () => reads,
  };
}
const ENV_KEYS = ['CLPA_EXTERNAL_AI_ENABLED', 'CLPA_OWNER_LIVE_APPROVAL', 'CLPA_KILL_EXTERNAL_AI'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe('gemini guard fail-closed', () => {
  test('bogus/truthy env cannot widen external AI OFF', () => {
    for (const [enabled, approval, kill] of [
      ['yes', 'true', undefined], ['1', 'true', undefined], ['on', 'true', undefined],
      ['true', 'yes', undefined], ['true', '1', undefined],
      ['true', 'true', 'bogus'], ['true', 'true', '1'], ['true', undefined, undefined],
      [undefined, 'true', undefined],
    ] as const) {
      if (enabled === undefined) delete process.env.CLPA_EXTERNAL_AI_ENABLED;
      else process.env.CLPA_EXTERNAL_AI_ENABLED = enabled;
      if (approval === undefined) delete process.env.CLPA_OWNER_LIVE_APPROVAL;
      else process.env.CLPA_OWNER_LIVE_APPROVAL = approval;
      if (kill === undefined) delete process.env.CLPA_KILL_EXTERNAL_AI;
      else process.env.CLPA_KILL_EXTERNAL_AI = kill;
      expect(() => assertExternalAiEnabled()).toThrow();
    }
  });
  test('provider text snapshot read once; throwing getter is 502 not throw', async () => {
    const flip = flipping('real answer', '');
    const input = { operation: 'op', method: 'POST', pathname: '/x', error: 'e' } as Record<string, unknown>;
    Object.defineProperty(input, 'text', { get: () => flip.value });
    const res = await requireAiProviderText(input as never);
    expect(res).toEqual({ ok: true, text: 'real answer' });
    expect(flip.reads()).toBe(1);

    const hostile = { operation: 'op', method: 'POST', pathname: '/x', error: 'e' } as Record<string, unknown>;
    Object.defineProperty(hostile, 'text', { get() { throw new Error('boom'); } });
    const res2 = await requireAiProviderText(hostile as never);
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.status).toBe(502);
  });
  test('error message and timeoutMs snapshot read once', () => {
    const flip = flipping('403 PERMISSION_DENIED', '');
    const err = new Error('x');
    Object.defineProperty(err, 'message', { get: () => flip.value });
    expect(formatGeminiError(err).status).toBe(403);
    expect(flip.reads()).toBe(1);

    const timeout = new CorpusEmbeddingsTimeoutError(5000);
    const tflip = flipping(5000, Number.NaN);
    Object.defineProperty(timeout, 'timeoutMs', { get: () => tflip.value });
    expect(formatGeminiError(timeout).message).toContain('(5s)');
    expect(tflip.reads()).toBe(1);
  });
});

describe('legal-verification fail-closed', () => {
  test('shared constants frozen; cannot inject good_law or evil domain', () => {
    for (const c of [EDITORIAL_STAGES, PRECEDENT_TREATMENT_STATUSES, OFFICIAL_LEGAL_DOMAINS]) {
      expect(Object.isFrozen(c)).toBe(true);
    }
    try { (OFFICIAL_LEGAL_DOMAINS as unknown as string[]).push('evil.example'); } catch { /* frozen */ }
    try { (PRECEDENT_TREATMENT_STATUSES as unknown as string[]).push('good_law'); } catch { /* frozen */ }
    expect(isOfficialLegalDomainUrl('https://evil.example/x')).toBe(false);
    expect(validatePrecedentTreatment({ status: 'good_law', evidenceCount: 9, verification: goodFourPart }).ok).toBe(false);
  });
  test('malformed evidence counts never verify', () => {
    for (const evidenceCount of [Number.NaN, Number.POSITIVE_INFINITY, 0.5, -1, '1', null]) {
      const r = validatePrecedentTreatment({
        status: 'positively_verified_with_evidence',
        evidenceCount: evidenceCount as never,
        verification: goodFourPart,
      });
      expect(r.ok).toBe(false);
      expect(r.isPositivelyVerified).toBe(false);
    }
    expect(validatePrecedentTreatment({ status: 'unverified', evidenceCount: Number.NaN }).ok).toBe(false);
    expect(validatePrecedentTreatment(null as never).ok).toBe(false);
  });
  test('malformed/future timestamps and bogus Level A declarations rejected', () => {
    for (const reviewedAt of ['not-a-date', '2026-02-30T00:00:00Z', '2999-01-01T00:00:00Z', '20/12/2026', '']) {
      expect(validateFourPartVerification({ ...goodFourPart, reviewedAt }).ok).toBe(false);
      expect(validatePrecedentRelationship({ ...goodRel, reviewedAt }).ok).toBe(false);
    }
    expect(validateFourPartVerification({ ...goodFourPart, level: 'A' } as never).ok).toBe(false);
    expect(validateFourPartVerification({ ...goodFourPart, officialVerified: true } as never).ok).toBe(false);
    expect(validateFourPartVerification({ ...goodFourPart, documentVerified: false, verified: true } as never).ok).toBe(false);
  });
  test('flipping/throwing getters read once, never throw', () => {
    const flip = flipping(true, false);
    const record = { ...goodFourPart } as Record<string, unknown>;
    Object.defineProperty(record, 'documentVerified', { get: () => flip.value });
    expect(validateFourPartVerification(record as never).ok).toBe(true);
    expect(flip.reads()).toBe(1);

    const hostile = { ...goodFourPart } as Record<string, unknown>;
    Object.defineProperty(hostile, 'reviewerId', { get() { throw new Error('boom'); } });
    expect(validateFourPartVerification(hostile as never).ok).toBe(false);

    const relFlip = flipping('case-a', 'case-b');
    const rel = { ...goodRel } as Record<string, unknown>;
    Object.defineProperty(rel, 'citingCaseId', { get: () => relFlip.value });
    expect(validatePrecedentRelationship(rel as never).ok).toBe(true);
    expect(relFlip.reads()).toBe(1);
    expect(validatePrecedentRelationship(null as never).ok).toBe(false);
  });
  test('storage, correspondence, transition, brief gates fail closed on bogus input', () => {
    expect(canPersistToUnencryptedLocalStorage({
      recordType: 'public_bookmark', containsConfidentialClientData: true, isEncrypted: 'yes' as never,
    }).allowed).toBe(false);
    expect(canPersistToUnencryptedLocalStorage({
      recordType: 'bogus' as never, containsConfidentialClientData: false, isEncrypted: false,
    }).allowed).toBe(false);
    expect(canPersistToUnencryptedLocalStorage(null as never).allowed).toBe(false);

    const hostile = { toString() { throw new Error('boom'); } };
    expect(validateStatutoryCorrespondence(hostile as never).ok).toBe(false);
    expect(validateStatutoryCorrespondence(' equivalent').ok).toBe(false);

    const flip = flipping('legal_review', 'verified');
    const input = { from: 'draft', actorIsSoleOwner: false } as Record<string, unknown>;
    Object.defineProperty(input, 'to', { get: () => flip.value });
    expect(canTransitionEditorialStage(input as never).allowed).toBe(true);
    expect(flip.reads()).toBe(1);
    expect(canTransitionEditorialStage(null as never).allowed).toBe(false);
    expect(canTransitionEditorialStage({
      from: 'legal_review', to: 'verified', actorIsSoleOwner: 'true' as never, verification: goodFourPart,
    }).allowed).toBe(false);

    expect(evaluateBriefExportReadiness(null as never).includedItemIds).toEqual([]);
    const blank = evaluateBriefExportReadiness([
      { id: '  ', title: 't', editorialStage: 'verified', verification: goodFourPart },
    ]);
    expect(blank.includedItemIds).toEqual([]);
    expect(blank.filingReady).toBe(false);
  });
});

describe('precedent-intelligence fail-closed', () => {
  test('shared constants and graph frozen', () => {
    expect(Object.isFrozen(PRECEDENT_RELATIONSHIP_TYPES)).toBe(true);
    expect(Object.isFrozen(PRECEDENT_INTELLIGENCE_DISCLAIMER)).toBe(true);
    expect(Object.isFrozen(PRECEDENT_RELATIONSHIP_GRAPH)).toBe(true);
    expect(Object.isFrozen(PRECEDENT_RELATIONSHIP_GRAPH[0])).toBe(true);
    expect(Object.isFrozen(PRECEDENT_RELATIONSHIP_GRAPH[0].fourPartVerification)).toBe(true);
    const before = PRECEDENT_RELATIONSHIP_GRAPH.length;
    try { (PRECEDENT_RELATIONSHIP_GRAPH as unknown[]).push({ id: 'fake' }); } catch { /* frozen */ }
    expect(PRECEDENT_RELATIONSHIP_GRAPH.length).toBe(before);
  });
  test('derive rejects malformed links/timestamps and snapshots getters', () => {
    expect(derivePrecedentStatusFromEvidence('case-b', null as never).derivedStatus).toBe('unverified');
    const badTime = {
      ...goodRel, id: 'x', editorialStage: 'verified', fourPartVerification: goodFourPart,
      syntheticDemoRelationship: false, summaryNote: { en: '', pa: '', hi: '' },
      reviewedAt: 'garbage-date!',
    };
    const r = derivePrecedentStatusFromEvidence('case-b', [badTime] as never, goodFourPart);
    expect(r.validEvidenceCount).toBe(0);
    expect(r.rejectedEvidenceFreeCount).toBe(1);

    const flip = flipping('distinguished', 'overruled');
    const link = { ...badTime, reviewedAt: goodRel.reviewedAt } as Record<string, unknown>;
    Object.defineProperty(link, 'relationshipType', { get: () => flip.value });
    const r2 = derivePrecedentStatusFromEvidence('case-b', [link] as never, goodFourPart);
    expect(r2.derivedStatus).toBe('distinguished');
    expect(flip.reads()).toBe(1);
  });
  test('submission/query/format fail closed on bogus and flipping input', () => {
    expect(validatePrecedentRelationshipSubmission(null as never).ok).toBe(false);
    const valid = { ...goodRel, relationshipType: 'positively_verified_with_evidence', fourPartVerification: goodFourPart };
    expect(validatePrecedentRelationshipSubmission({ ...valid, level: 'A' } as never).ok).toBe(false);
    expect(validatePrecedentRelationshipSubmission({ ...valid, verified: true } as never).ok).toBe(false);
    const flip = flipping('good_law', 'positively_verified_with_evidence');
    const payload = { ...valid } as Record<string, unknown>;
    Object.defineProperty(payload, 'relationshipType', { get: () => flip.value });
    expect(validatePrecedentRelationshipSubmission(payload as never).ok).toBe(false);
    expect(flip.reads()).toBe(1);

    expect(queryPrecedentIntelligence(null as never).ok).toBe(false);
    const qflip = flipping('good_law', 'all');
    const query = {} as Record<string, unknown>;
    Object.defineProperty(query, 'derivedStatus', { get: () => qflip.value });
    expect(queryPrecedentIntelligence(query as never).ok).toBe(false);
    expect(qflip.reads()).toBe(1);

    expect(formatPrecedentLocalizedText(null as never, 'en')).toBe('');
    expect(formatPrecedentLocalizedText({ en: 'E', pa: 'P', hi: 'H' }, 'bogus' as never)).toBe('E');
  });
});

describe('verification-audit-queue fail-closed', () => {
  const base = {
    recordId: 'rec-1', moduleKey: 'judgment', targetStatus: 'no_negative_treatment_found',
    officialSourceUrl: 'https://sci.gov.in/x', documentVerified: true, caseIdentityVerified: true,
    relevantParagraphsVerified: true, subsequentTreatmentChecked: true,
    reviewerId: 'owner', sourceReference: 'official copy',
  };
  test('constants frozen', () => {
    expect(Object.isFrozen(AUDIT_MODULE_KEYS)).toBe(true);
    expect(Object.isFrozen(VERIFICATION_AUDIT_DISCLAIMER)).toBe(true);
    expect(Object.isFrozen(AUDIT_MODULE_LABELS)).toBe(true);
    expect(Object.isFrozen(AUDIT_MODULE_LABELS.judgment)).toBe(true);
  });
  test('truthy bogus flags cannot widen locks', () => {
    for (const extra of [
      { filingReady: 'true' }, { filingReady: 1 }, { paidAiEnabled: 'yes' },
      { paymentProcessingEnabled: 1 }, { officialUrlOnly: 1 }, { level: 'A' }, { verified: true },
    ]) {
      expect(evaluateEditorialReviewDecision({ ...base, ...extra } as never).ok).toBe(false);
    }
    expect(evaluateEditorialReviewDecision({ ...base, containsConfidentialClientData: 'yes' } as never).ok).toBe(false);
    expect(evaluateEditorialReviewDecision({ ...base, recordType: 'public_bookmark', containsConfidentialClientData: false }).ok).toBe(true);
    expect(compilePrintableAuditReport({ filingReady: 'true' } as never).ok).toBe(false);
    expect(compilePrintableAuditReport({ paidAiEnabled: 1 } as never).ok).toBe(false);
    expect(compilePrintableAuditReport({ containsConfidentialClientData: 'yes' } as never).ok).toBe(false);
    expect(compilePrintableAuditReport(null as never).ok).toBe(false);
  });
  test('no-negative requires treatment check; malformed reviewedAt rejected; getters once', () => {
    expect(evaluateEditorialReviewDecision({ ...base, subsequentTreatmentChecked: false }).ok).toBe(false);
    expect(evaluateEditorialReviewDecision({ ...base, reviewedAt: 'garbage-date!' }).ok).toBe(false);
    expect(evaluateEditorialReviewDecision({ ...base, reviewedAt: '2999-01-01T00:00:00Z' }).ok).toBe(false);
    expect(evaluateEditorialReviewDecision(null as never).ok).toBe(false);

    const flip = flipping('good_law', 'no_negative_treatment_found');
    const input = { ...base } as Record<string, unknown>;
    Object.defineProperty(input, 'targetStatus', { get: () => flip.value });
    expect(evaluateEditorialReviewDecision(input as never).ok).toBe(false);
    expect(flip.reads()).toBe(1);

    expect(formatAuditText(null as never, 'en')).toBe('');
    expect(formatAuditText({ en: 'E', pa: 'P', hi: 'H' }, 'bogus' as never)).toBe('E');
  });
});
