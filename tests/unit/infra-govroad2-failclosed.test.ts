import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_REVISION_TRANSITIONS, AUDIT_ACTIONS, GOVERNANCE_LIMITS,
  buildAuditEventFields, generateAuditEventId, isSafeHttpUrl, isSafeHttpsUrl,
  sanitizeFirestoreId, slugifyLegal, validateLessonInput, validateRevisionDraft,
} from '../../lib/governance';
import {
  EARLY_PHASE_STATUS, ENGINEERING_PHASE_STATUS, EXTENDED_PHASES, FOUNDATION_LINKS,
  LEARNING_BENCH_STEPS, ROADMAP_GROUPS, ROADMAP_PHASE_COUNT,
} from '../../lib/development-roadmap';
import { CRIMINAL_CASE_ROADMAP } from '../../lib/roadmap-data';
import {
  generateSyntheticBenchmarkFixture, normalizeBenchmarkCitation,
  scoreBenchmarkRun, validateBenchmarkSet,
} from '../../lib/legal-benchmark';
import {
  DEFAULT_STUDY_TRACK_SCORES, PRACTICE_TUTOR_DISCLAIMER, PRACTICE_TUTOR_DRILLS,
  TUTOR_DRILL_IDS, computeGuidedStudyAnalytics, evaluateTutorResponse,
  formatTutorText, validateTutorPolicyGuards,
} from '../../lib/practice-tutor-analytics';

const any = (v: unknown) => v as never;
const tryMutate = (fn: () => void) => { try { fn(); } catch { /* frozen */ } };
function flipping<T>(first: T, rest: T) {
  let n = 0;
  return { get value() { return n++ === 0 ? first : rest; } };
}

describe('govroad2: governance fail-closed', () => {
  it('shared constants are frozen: transitions/limits/allowlists cannot be rewritten', () => {
    tryMutate(() => { (ALLOWED_REVISION_TRANSITIONS as any).draft.push('approved'); });
    tryMutate(() => { (ALLOWED_REVISION_TRANSITIONS as any).superseded.push('approved'); });
    tryMutate(() => { (GOVERNANCE_LIMITS as any).auditSummaryMin = 0; });
    tryMutate(() => { (AUDIT_ACTIONS as any).push('verify'); });
    assert.deepEqual(ALLOWED_REVISION_TRANSITIONS.draft, ['in_review']);
    assert.deepEqual(ALLOWED_REVISION_TRANSITIONS.superseded, []);
    assert.equal(GOVERNANCE_LIMITS.auditSummaryMin, 3);
    assert.ok(!(AUDIT_ACTIONS as readonly string[]).includes('verify'));
    assert.ok(Object.isFrozen(ALLOWED_REVISION_TRANSITIONS));
    assert.ok(Object.isFrozen(GOVERNANCE_LIMITS));
  });

  it('slug/id/url helpers fail closed on malformed input', () => {
    assert.equal(slugifyLegal(any(42)), '');
    assert.equal(slugifyLegal('Hello World', any(NaN)), '');
    assert.equal(slugifyLegal('Hello World', any(-1)), '');
    assert.equal(slugifyLegal('Hello World', any(Infinity)), '');
    assert.ok(slugifyLegal('a '.repeat(200), 10000).length <= 120);
    assert.match(sanitizeFirestoreId(any(null), any('../../etc')), /^[a-zA-Z0-9_-]{1,128}$/);
    assert.match(sanitizeFirestoreId('', any('a/b c')), /^[a-zA-Z0-9_-]{1,128}$/);
    assert.equal(isSafeHttpUrl(any(42)), false);
    assert.equal(isSafeHttpsUrl(any({})), false);
    assert.equal(isSafeHttpUrl('https://user:pass@example.com/'), false);
    assert.equal(isSafeHttpsUrl('https://user:pass@example.com/'), false);
    assert.equal(isSafeHttpUrl('https://example.com/a b'), false);
  });

  it('bogus audit action/entity cannot be declared; actor must be real', () => {
    assert.throws(() => generateAuditEventId(any('gate'), any('approve')));
    assert.throws(() => generateAuditEventId('judgment', any('verified')));
    const base = { actorUid: 'owner-1', actorEmail: 'a@b.co', action: 'publish' as const, entityType: 'judgment' as const, entityId: 'j-1', summary: 'Published a judgment.' };
    assert.throws(() => buildAuditEventFields({ ...base, action: any('verified') }));
    assert.throws(() => buildAuditEventFields({ ...base, entityType: any('gate') }));
    assert.throws(() => buildAuditEventFields({ ...base, actorUid: '  ' }));
    assert.throws(() => buildAuditEventFields({ ...base, actorEmail: 'not-an-email' }));
    assert.throws(() => buildAuditEventFields({ ...base, summary: any(12345) }));
    assert.throws(() => buildAuditEventFields(any(null)));
    // flipping getter: action read once, snapshot is what is stored
    const flip = flipping('publish', 'approve');
    const fields = buildAuditEventFields({ ...base, get action() { return flip.value as never; } });
    assert.equal(fields.action, 'publish');
    // throwing getter fails closed (throws, no partial fields)
    assert.throws(() => buildAuditEventFields({ ...base, get summary(): string { throw new Error('boom'); } }));
  });

  it('revision draft cannot be created approved/verified; getters snapshot once', () => {
    const base = { targetType: 'lesson' as const, targetId: 'm05-l01', versionLabel: 'v1', title: 'A title', changeSummary: 'A sufficiently long summary.', status: 'draft' as const };
    assert.equal(validateRevisionDraft({ ...base, status: any('approved') }).ok, false);
    assert.equal(validateRevisionDraft({ ...base, status: any('verified') }).ok, false);
    assert.equal(validateRevisionDraft({ ...base, targetType: any('gate') }).ok, false);
    assert.equal(validateRevisionDraft({ ...base, targetId: 'a/b' }).ok, false);
    assert.equal(validateRevisionDraft(any(null)).ok, false);
    assert.equal(validateRevisionDraft({ ...base, title: any(42) }).ok, false);
    const flip = flipping('draft', 'approved');
    const res = validateRevisionDraft({ ...base, get status() { return flip.value as never; } });
    assert.equal(res.ok, true);
    if (res.ok) assert.equal(res.sanitized.status, 'draft');
    assert.equal(validateRevisionDraft({ ...base, get title(): string { throw new Error('x'); } }).ok, false);
  });

  it('lesson input rejects bogus status/course and non-strings', () => {
    const base = { courseId: 'course-m05', title: 'NDPS Checklist', summary: 'A sufficiently long summary.', contentEn: 'A sufficiently long content body.', status: 'draft' as const };
    assert.equal(validateLessonInput({ ...base, status: any('verified') }).ok, false);
    assert.equal(validateLessonInput({ ...base, courseId: '' }).ok, false);
    assert.equal(validateLessonInput({ ...base, courseId: 'a/b' }).ok, false);
    assert.equal(validateLessonInput({ ...base, titlePa: any(42) }).ok, false);
    assert.equal(validateLessonInput(any(undefined)).ok, false);
    const flip = flipping('NDPS Checklist', 'x');
    const res = validateLessonInput({ ...base, get title() { return flip.value; } });
    assert.equal(res.ok, true);
    if (res.ok) assert.equal(res.fields.title, 'NDPS Checklist');
  });
});

describe('govroad2: roadmap constants cannot be rewritten', () => {
  it('phase statuses/links/groups/steps frozen; no phase becomes complete', () => {
    assert.equal(ROADMAP_PHASE_COUNT, 65);
    tryMutate(() => { (EARLY_PHASE_STATUS as any)[1] = 'Verified complete'; });
    tryMutate(() => { (ENGINEERING_PHASE_STATUS as any)[35] = 'Verified complete'; });
    tryMutate(() => { (EXTENDED_PHASES as any)[0].status = 'Verified complete'; });
    tryMutate(() => { (EXTENDED_PHASES as any).push({ number: 66, status: 'Verified complete' }); });
    tryMutate(() => { (FOUNDATION_LINKS as any)[1].href = 'javascript:alert(1)'; });
    tryMutate(() => { (ROADMAP_GROUPS as any)[0].last = 65; });
    tryMutate(() => { (LEARNING_BENCH_STEPS as any)[0].href = 'https://evil.example'; });
    assert.notEqual(EARLY_PHASE_STATUS[1], 'Verified complete' as never);
    assert.equal(ENGINEERING_PHASE_STATUS[35], 'Blocked');
    assert.equal(EXTENDED_PHASES.length, 25);
    assert.ok(EXTENDED_PHASES.every((p) => p.status === 'Partially implemented' || p.status === 'Blocked'));
    assert.equal(FOUNDATION_LINKS[1]?.href, '/');
    assert.equal(ROADMAP_GROUPS[0].last, 45);
    assert.equal(LEARNING_BENCH_STEPS[0].href, '/evidence-workbench');
  });

  it('criminal roadmap content frozen (pure content-data: freeze only)', () => {
    const title = CRIMINAL_CASE_ROADMAP[0].title;
    tryMutate(() => { (CRIMINAL_CASE_ROADMAP as any)[0].title = 'Verified'; });
    tryMutate(() => { (CRIMINAL_CASE_ROADMAP as any).push({ id: 'stage-99' }); });
    assert.equal(CRIMINAL_CASE_ROADMAP[0].title, title);
    assert.equal(CRIMINAL_CASE_ROADMAP.length, 18);
  });
});

describe('govroad2: legal benchmark fail-closed', () => {
  const q = (over: Record<string, unknown> = {}) => ({
    id: 'q1', question: 'Synthetic?', category: 'civil', jurisdiction: 'synthetic',
    language: 'en', expectedBehaviour: 'answer',
    goldCitations: [{ citation: '(2020) 1 SCC 1', paragraph: 1 }], humanReviewed: true, ...over,
  });

  it('malformed sets fail closed without throwing; verified declarations ignored', () => {
    for (const bad of [null, undefined, 'x', 42, [null], [42], [q({ goldCitations: [null] })], [q({ goldCitations: 'x' })]]) {
      const v = validateBenchmarkSet(any(bad));
      assert.equal(v.ok, false, JSON.stringify(bad));
      assert.equal(v.qualified500, false);
      assert.equal(v.verified, false);
    }
    const declared = validateBenchmarkSet(any([q({ verified: true, commercialClaimAllowed: true, qualified500: true })]));
    assert.equal(declared.verified, false);
    assert.equal(declared.commercialClaimAllowed, false);
    assert.equal(declared.qualified500, false);
    // truthy humanReviewed does not count toward qualification
    const fixture = generateSyntheticBenchmarkFixture(500).map((f) => ({ ...f, humanReviewed: any('yes') }));
    assert.equal(validateBenchmarkSet(any(fixture)).qualified500, false);
    // duplicate normalized gold citations cannot inflate counts
    const dupGold = validateBenchmarkSet(any([q({ goldCitations: [{ citation: '(2020) 1 SCC 1' }, { citation: '2020 1 scc 1' }] })]));
    assert.equal(dupGold.ok, false);
    // malformed passage/paragraph
    assert.equal(validateBenchmarkSet(any([q({ goldCitations: [{ citation: 'X 1', passageId: 42 }] })])).ok, false);
    assert.equal(validateBenchmarkSet(any([q({ goldCitations: [{ citation: 'X 1', paragraph: 1.5 }] })])).ok, false);
    // flipping expectedBehaviour snapshot once
    const flip = flipping('answer', 'abstain');
    const v = validateBenchmarkSet(any([{ ...q(), get expectedBehaviour() { return flip.value; } }]));
    assert.equal(v.counts.answerExpected, 1);
    assert.equal(v.counts.abstainExpected, 0);
    // throwing getter
    assert.equal(validateBenchmarkSet(any([{ ...q(), get humanReviewed() { throw new Error('x'); } }])).ok, false);
  });

  it('scoring: empty/duplicate/invalid/truthy-abstain runs are never complete', () => {
    assert.equal(scoreBenchmarkRun([], []).complete, false);
    assert.equal(scoreBenchmarkRun(any(null), any(null)).complete, false);
    const dupQ = scoreBenchmarkRun(any([q(), q()]), [{ questionId: 'q1', abstained: false, citations: ['2020 1 SCC 1'] }]);
    assert.equal(dupQ.complete, false);
    const bogusQ = scoreBenchmarkRun(any([q({ expectedBehaviour: 'verified' })]), [{ questionId: 'q1', abstained: false, citations: [] }]);
    assert.equal(bogusQ.complete, false);
    const truthy = scoreBenchmarkRun(any([q()]), any([{ questionId: 'q1', abstained: 'false', citations: ['2020 1 SCC 1'] }]));
    assert.equal(truthy.complete, false);
    assert.equal(truthy.counts.abstained, 0);
    const badCite = scoreBenchmarkRun(any([q()]), any([{ questionId: 'q1', abstained: false, citations: [42, null] }]));
    assert.equal(badCite.complete, false);
    assert.equal(badCite.citations.correct, 0);
    const flip = flipping(false, true);
    const flipped = scoreBenchmarkRun(any([q()]), any([{ questionId: 'q1', get abstained() { return flip.value; }, citations: ['2020 1 SCC 1'] }]));
    assert.equal(flipped.counts.abstained, 0);
    assert.equal(flipped.citations.correct, 1);
    assert.equal(normalizeBenchmarkCitation(any(42)), '');
    assert.throws(() => generateSyntheticBenchmarkFixture(100000));
    assert.throws(() => generateSyntheticBenchmarkFixture(any('500')));
  });
});

describe('govroad2: practice tutor fail-closed', () => {
  it('drills/scores/disclaimer frozen: scores and stages cannot be rewritten', () => {
    tryMutate(() => { (DEFAULT_STUDY_TRACK_SCORES as any)['anticipatory-bail-viva'] = 100; });
    tryMutate(() => { (TUTOR_DRILL_IDS as any).push('verified-drill'); });
    tryMutate(() => { (PRACTICE_TUTOR_DISCLAIMER as any).en = 'Filing ready'; });
    tryMutate(() => { (PRACTICE_TUTOR_DRILLS as any)[0].editorialStage = 'verified'; });
    tryMutate(() => { (PRACTICE_TUTOR_DRILLS as any)[0].issues[0].weight = 9999; });
    tryMutate(() => { (PRACTICE_TUTOR_DRILLS as any).push({ id: 'x' }); });
    assert.equal(DEFAULT_STUDY_TRACK_SCORES['anticipatory-bail-viva'], 70);
    assert.equal(TUTOR_DRILL_IDS.length, 5);
    assert.match(PRACTICE_TUTOR_DISCLAIMER.en, /NEVER filing-ready/);
    assert.notEqual(PRACTICE_TUTOR_DRILLS[0].editorialStage, 'verified' as never);
    assert.equal(PRACTICE_TUTOR_DRILLS.length, 5);
    assert.ok(Object.isFrozen(PRACTICE_TUTOR_DRILLS[0].issues));
  });

  it('truthy policy flags and good-law variants are rejected', () => {
    for (const flag of ['paidAiEnabled', 'externalAiCallsAllowed', 'paymentProcessingEnabled', 'filingReady']) {
      for (const val of [true, 1, 'true', 'false', {}]) {
        assert.equal(validateTutorPolicyGuards(any({ [flag]: val })).ok, false, `${flag}=${String(val)}`);
      }
      assert.equal(validateTutorPolicyGuards(any({ [flag]: false })).ok, true, flag);
    }
    for (const ts of ['good_law', 'GOOD_LAW', ' good_law ', 'good-law', 'good law']) {
      assert.equal(validateTutorPolicyGuards({ treatmentStatus: ts }).ok, false, ts);
    }
    assert.equal(validateTutorPolicyGuards(any(null)).ok, false);
    assert.equal(validateTutorPolicyGuards(any({ recordType: 'verified' })).ok, false);
    // string "false" encryption claim does not protect confidential data
    assert.equal(validateTutorPolicyGuards(any({
      recordType: 'client_note', containsConfidentialClientData: true, isEncrypted: 'false',
    })).ok, false);
    assert.equal(validateTutorPolicyGuards(any({
      get paidAiEnabled() { throw new Error('x'); },
    })).ok, false);
  });

  it('evaluation rejects unknown issues, malformed selections and notes', () => {
    const drill = PRACTICE_TUTOR_DRILLS[0];
    const core = drill.issues.filter((i) => i.isCoreIssue).map((i) => i.id);
    assert.equal(evaluateTutorResponse(drill.id, [...core, 'bogus-issue']).ok, false);
    assert.equal(evaluateTutorResponse(drill.id, any('not-an-array')).ok, false);
    assert.equal(evaluateTutorResponse(drill.id, any([42])).ok, false);
    assert.equal(evaluateTutorResponse(drill.id, core, any(42)).ok, false);
    assert.equal(evaluateTutorResponse(drill.id, core, undefined, any(null)).ok, false);
    assert.equal(evaluateTutorResponse(drill.id, core, undefined, any({ language: 'verified' })).ok, false);
    assert.equal(evaluateTutorResponse(any(42), core).ok, false);
    const good = evaluateTutorResponse(drill.id, core);
    assert.equal(good.ok, true);
    if (good.ok) assert.equal(good.feedbackReport.filingReady, false);
  });

  it('analytics: malformed/out-of-range scores count as 0, never clamped up', () => {
    const res = computeGuidedStudyAnalytics(any({
      'anticipatory-bail-viva': 9999,
      'zero-fir-quashing-drill': '100',
      'ndps-recovery-safeguards': NaN,
      'electronic-evidence-bsa-63': Infinity,
      'cross-examination-contradictions': -50,
      verified: 100,
    }));
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.overallReadinessPercent, 0);
      assert.equal(res.completedTracksCount, 0);
      assert.equal(res.filingReady, false);
    }
    assert.equal(computeGuidedStudyAnalytics(any(null)).ok, false);
    assert.equal(computeGuidedStudyAnalytics({}, any({ paidAiEnabled: 'yes' })).ok, false);
    // flipping recordType cannot smuggle a client-note past the guard
    const flip = flipping('client_note', 'ui_preference');
    const smuggled = computeGuidedStudyAnalytics({}, any({
      get recordType() { return flip.value; },
      containsConfidentialClientData: true, isEncrypted: false,
    }));
    assert.equal(smuggled.ok, false);
    assert.equal(formatTutorText(any(null), 'en'), '');
    assert.equal(formatTutorText(any({ en: 42, pa: 'p', hi: 'h' }), 'en'), '');
  });
});
