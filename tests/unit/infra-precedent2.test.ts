import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareIssue, type ComparisonRecord } from '../../lib/precedent/comparison';
import { assessDecisionIdentity, type DecisionIdentity } from '../../lib/precedent/decision-identity';
import { appendDocumentRevision, type DocumentRevision } from '../../lib/precedent/document-revisions';
import {
  assessPrimaryReference,
  recordSourceHealthCheck,
  type EvidenceReference,
  type SourceRecord,
} from '../../lib/precedent/source-registry';
import {
  ALL_PRECEDENT_LIBRARY_RECORDS,
  INITIAL_SOURCE_REGISTRY,
  SAMPLE_PRECEDENT_RECORDS,
  SAMPLE_STUDY_CHANGE_NOTICES,
  SPEAKER_ROLE_LABELS,
  comparePrecedents,
  exportResearchCardsRestricted,
  filterApprovedStudyNotices,
  filterPublicPrecedents,
  inspectSentencePinpoint,
  propagateCorrectionOrWithdrawal,
  validatePrimaryCitationSource,
  type PrecedentRecord,
  type PrivateResearchCard,
} from '../../lib/phase07/precedent-data';
import {
  DOCUMENT_CLASS_LABELS,
  OFFICIAL_COURT_ADAPTERS,
  OFFICIAL_COURT_DESK_TABS,
  derivePublicAdapterStatus,
  filterConfiguredCourtTabs,
} from '../../lib/phase08/court-adapter-constants';
import {
  APPROVED_OFFICIAL_DESTINATION_HOSTS,
  SYNTHETIC_PHASE08_FIXTURES,
  acquireAdapterLock,
  buildCanonicalIdentityKey,
  canAutomateSourceAdapter,
  compactOptionalFields,
  computeBackoffDelaySeconds,
  computeCanonicalSha256Hex,
  computeIstLookbackWindow,
  deduplicateOrQueueIntakeRevision,
  evaluateAdapterHealthAlert,
  evaluateReaderAlertEligibility,
  flagAffectedLessonsForReview,
  intakeItemToJudgmentPayload,
  isHostAllowlisted,
  isPrivateOrLoopbackHostname,
  normalizeIntakeEntrySync,
  verifyOfficialDestination,
  type AdapterExecutionLock,
  type NormalizedIntakePayload,
  type RawIntakeEntryInput,
} from '../../lib/phase08/daily-judgments-adapters';

const as = <T,>(v: unknown): T => v as T;
function flipping<T>(first: T, rest: T) {
  let calls = 0;
  return { get: () => (++calls === 1 ? first : rest), calls: () => calls };
}

const cmpRecord = (id: string): ComparisonRecord => ({
  decisionId: id, documentRevision: 'd1', editorialRevision: 'e1', issueId: 'issue-1',
  reviewState: 'reviewed', access: 'permitted', publication: 'published',
  fields: { facts: 'f', statutoryVersion: null, arguments: null, reasons: 'r', result: null, pinpoint: null, distinguishingFacts: null },
});
const ref = (id: string) => ({ decisionId: id, documentRevision: 'd1', editorialRevision: 'e1' });

describe('precedent/comparison fail-closed', () => {
  it('valid comparison still ready; malformed inputs unavailable without throwing', () => {
    assert.equal(compareIssue('issue-1', ref('a'), ref('b'), [cmpRecord('a'), cmpRecord('b')]).status, 'ready');
    assert.equal(compareIssue(as(null), as(null), as(undefined), as(null)).status, 'unavailable');
    assert.equal(compareIssue('issue-1', ref('a'), ref('b'), as([null, 42, cmpRecord('a')])).status, 'unavailable');
    const huge = { ...cmpRecord('a'), fields: { ...cmpRecord('a').fields, facts: 'x'.repeat(20001) } };
    assert.equal(compareIssue('issue-1', ref('a'), ref('b'), [huge, cmpRecord('b')]).status, 'unavailable');
    const many = Array.from({ length: 1001 }, (_, i) => cmpRecord(`d${i}`));
    assert.equal(compareIssue('issue-1', ref('d0'), ref('d1'), many).status, 'unavailable');
  });
  it('snapshots flipping getters exactly once', () => {
    const state = flipping('reviewed', 'pending');
    const facts = flipping<unknown>('real facts', { evil: true });
    const left = { ...cmpRecord('a') };
    Object.defineProperty(left, 'reviewState', { get: state.get });
    Object.defineProperty(left.fields, 'facts', { get: facts.get });
    const out = compareIssue('issue-1', ref('a'), ref('b'), [left, cmpRecord('b')]);
    assert.equal(out.status, 'ready');
    if (out.status === 'ready') assert.equal(out.rows[0].left, 'real facts');
    assert.equal(state.calls(), 1);
    assert.equal(facts.calls(), 1);
  });
});

const identity = (over: Partial<DecisionIdentity> = {}): DecisionIdentity => ({
  decisionId: 'dec-1', courtId: 'sci', matterIds: ['m1'], neutralCitation: '2026 INSC 1',
  reportedCitations: ['(2026) 1 SCC 1'], documentRevision: 'r1', ...over,
});

describe('precedent/decision-identity fail-closed', () => {
  it('malformed types and unbounded inputs throw RangeError, not TypeError/coercion', () => {
    assert.throws(() => assessDecisionIdentity(identity({ decisionId: as(7) }), []), RangeError);
    assert.throws(() => assessDecisionIdentity(identity({ neutralCitation: as(7) }), []), RangeError);
    assert.throws(() => assessDecisionIdentity(identity({ reportedCitations: as('x') }), []), RangeError);
    assert.throws(() => assessDecisionIdentity(identity({ reportedCitations: as([7]) }), []), RangeError);
    assert.throws(() => assessDecisionIdentity(identity({ matterIds: as([null]) }), []), RangeError);
    assert.throws(() => assessDecisionIdentity(identity(), Array.from({ length: 1001 }, () => identity())), RangeError);
    assert.throws(() => assessDecisionIdentity(identity({ neutralCitation: 'x'.repeat(513) }), []), RangeError);
  });
  it('same decision id with a different neutral citation is a conflict', () => {
    const out = assessDecisionIdentity(identity(), [identity({ neutralCitation: '2026 INSC 2' })]);
    assert.equal(out.status, 'conflict');
    assert.equal(assessDecisionIdentity(identity(), [identity()]).status, 'existing');
  });
  it('snapshots flipping decisionId once per record', () => {
    const flip = flipping('dec-2', 'dec-1');
    const existing = { ...identity() };
    Object.defineProperty(existing, 'decisionId', { get: flip.get });
    const out = assessDecisionIdentity(identity(), [existing]);
    assert.equal(out.status, 'conflict'); // same neutral citation under dec-2
    assert.deepEqual(out.conflictingDecisionIds, ['dec-2']);
    assert.equal(flip.calls(), 1);
  });
});

describe('precedent/document-revisions fail-closed', () => {
  const rev = (over: Partial<DocumentRevision> = {}): DocumentRevision => ({
    decisionId: 'dec-1', revisionId: 'r1', previousRevisionId: null,
    sourceId: 'src-1', sourceRevision: 's1', ...over,
  });
  it('rejects non-string predecessor, oversized ids and unbounded history', () => {
    assert.throws(() => appendDocumentRevision([], rev({ previousRevisionId: as(0) })), RangeError);
    assert.throws(() => appendDocumentRevision([], rev({ revisionId: 'x'.repeat(257) })), RangeError);
    assert.throws(() => appendDocumentRevision(as([null]), rev()), RangeError);
    const history = Array.from({ length: 1001 }, (_, i) =>
      rev({ revisionId: `r${i}`, previousRevisionId: i === 0 ? null : `r${i - 1}` }));
    assert.throws(
      () => appendDocumentRevision(history, rev({ revisionId: 'r1001', previousRevisionId: 'r1000' })),
      RangeError,
    );
  });
  it('returns plain copies; flipping getters read once and cannot mutate the chain', () => {
    const flip = flipping('r2', 'evil');
    const next = rev({ previousRevisionId: 'r1' });
    Object.defineProperty(next, 'revisionId', { get: flip.get });
    const out = appendDocumentRevision([rev()], next);
    assert.equal(out[1].revisionId, 'r2');
    assert.equal(flip.calls(), 1);
    (out[0] as DocumentRevision).revisionId = 'mutated';
    assert.equal(rev().revisionId, 'r1');
  });
});

const source = (over: Partial<SourceRecord> = {}): SourceRecord => ({
  id: 'src-1', issuer: 'Court', jurisdiction: 'India', sourceClass: 'primary',
  officialUrl: 'https://authority.invalid/', revision: 'v1', status: 'active',
  reviewState: 'reviewed', reviewedAt: '2026-12-01', reviewerId: 'rev-1',
  health: 'reachable', lastAttemptedCheck: '2026-12-02', lastSuccessfulCheck: '2026-12-02',
  permissions: { read: true, store: false, quote: false, export: false },
  replacementHistory: [], ...over,
});
const evidence = (over: Partial<EvidenceReference> = {}): EvidenceReference => ({
  sourceId: 'src-1', sourceRevision: 'v1',
  documentUrl: 'https://authority.invalid/documents/fixture',
  documentRevision: 'd1', pinpoint: 'para 1', ...over,
});

describe('precedent/source-registry fail-closed', () => {
  it('malformed source/reference/permissions block instead of throwing', () => {
    assert.equal(assessPrimaryReference(source(), evidence()).status, 'ready-for-review');
    assert.equal(assessPrimaryReference(as(null), as(null)).status, 'blocked');
    assert.equal(assessPrimaryReference(source({ permissions: as(null) }), evidence()).status, 'blocked');
    assert.equal(assessPrimaryReference(source({ permissions: as({ read: 'true' }) }), evidence()).status, 'blocked');
  });
  it('future review/check dates and oversized URLs block', () => {
    assert.equal(assessPrimaryReference(source({ reviewedAt: '2999-01-01' }), evidence()).status, 'blocked');
    assert.equal(
      assessPrimaryReference(source({ lastAttemptedCheck: '2999-01-01', lastSuccessfulCheck: '2999-01-01' }), evidence()).status,
      'blocked',
    );
    assert.equal(
      assessPrimaryReference(source(), evidence({ documentUrl: `https://authority.invalid/${'x'.repeat(700)}` })).status,
      'blocked',
    );
  });
  it('health recording rejects bogus health/future dates and deep-copies nested state', () => {
    assert.throws(() => recordSourceHealthCheck(source(), '2026-12-03', as('bogus')), RangeError);
    assert.throws(() => recordSourceHealthCheck(source(), '2999-01-01', 'reachable'), RangeError);
    const original = source({
      replacementHistory: [{
        previousUrl: 'https://authority.invalid/old', previousRevision: 'v0',
        changedAt: '2026-11-01', reason: 'moved', changeKind: 'relocation',
      }],
    });
    const out = recordSourceHealthCheck(original, '2026-12-03', 'failed');
    out.permissions.read = false;
    out.replacementHistory[0].reason = 'mutated';
    assert.equal(original.permissions.read, true);
    assert.equal(original.replacementHistory[0].reason, 'moved');
  });
});

describe('phase07 precedent-data fail-closed', () => {
  it('shared constants are deep-frozen', () => {
    for (const c of [SPEAKER_ROLE_LABELS, INITIAL_SOURCE_REGISTRY, INITIAL_SOURCE_REGISTRY[0],
      SAMPLE_PRECEDENT_RECORDS, SAMPLE_PRECEDENT_RECORDS[0], SAMPLE_PRECEDENT_RECORDS[0].pinpoints,
      SAMPLE_PRECEDENT_RECORDS[0].pinpoints[0], ALL_PRECEDENT_LIBRARY_RECORDS,
      SAMPLE_STUDY_CHANGE_NOTICES, SAMPLE_STUDY_CHANGE_NOTICES[0]]) {
      assert.equal(Object.isFrozen(c), true);
    }
  });
  it('public filter excludes bogus states, truthy flags, duplicates and malformed rows', () => {
    const approved = SAMPLE_PRECEDENT_RECORDS[0];
    const bogus = { ...approved, precedentId: 'bogus-state', reviewState: as('published') };
    const withdrawn: PrecedentRecord = { ...approved, precedentId: 'wd', reviewState: 'withdrawn' };
    const out = filterPublicPrecedents(as([approved, bogus, withdrawn, null, approved]),
      as({ includeWithdrawn: 'yes' }));
    assert.deepEqual(out.map((r) => r.precedentId), []);
    assert.deepEqual(
      filterPublicPrecedents([approved, withdrawn], { includeWithdrawn: true }).map((r) => r.precedentId),
      [approved.precedentId, 'wd'],
    );
  });
  it('approved notices exclude malformed/duplicate rows and return copies', () => {
    const notice = SAMPLE_STUDY_CHANGE_NOTICES[0];
    const out = filterApprovedStudyNotices(as([notice, notice, null, { editorialStatus: 'approved' }]));
    assert.equal(out.length, 0); // duplicate noticeId is ambiguous
    const single = filterApprovedStudyNotices([notice]);
    assert.equal(single.length, 1);
    single[0].summary = 'mutated';
    assert.notEqual(notice.summary, 'mutated');
  });
  it('primary-source validation requires active, healthy, exact official host, sane date, unique id', () => {
    const sci = INITIAL_SOURCE_REGISTRY.find((s) => s.sourceId === 'src-sci-official')!;
    assert.equal(validatePrimaryCitationSource('src-sci-official').allowedAsPrimary, true);
    for (const bad of [
      { ...sci, status: as('draft') },
      { ...sci, status: as('bogus') },
      { ...sci, officialUrl: 'https://evil.example.com/' },
      { ...sci, officialUrl: 'https://www.sci.gov.in.evil.example.com/' },
      { ...sci, officialUrl: 'https://attacker.sci.gov.in/' },
      { ...sci, officialUrl: 'javascript:alert(1)' },
      { ...sci, healthStatus: as('offline') },
      { ...sci, verificationDate: '2999-01-01' },
      { ...sci, verificationDate: '2026-02-30' },
    ]) {
      assert.equal(validatePrimaryCitationSource(sci.sourceId, as([bad])).allowedAsPrimary, false, JSON.stringify(bad));
    }
    assert.equal(validatePrimaryCitationSource(sci.sourceId, [sci, sci]).allowedAsPrimary, false);
    assert.equal(validatePrimaryCitationSource(as(null), as(null)).allowedAsPrimary, false);
  });
  it('comparison/inspector tolerate malformed data without undefined labels or bogus official URL', () => {
    const left = { ...SAMPLE_PRECEDENT_RECORDS[0], applicableLaw: as(['BNSS', 'BNSS', 7, null]) };
    const cmp = comparePrecedents(as(left), as({ ...SAMPLE_PRECEDENT_RECORDS[2], collectionTag: 'bogus' }));
    assert.deepEqual(cmp.sharedStatutes.filter((s) => s === 'BNSS').length <= 1, true);
    assert.equal(cmp.distinguishingPoints.some((p) => p.includes('undefined')), false);

    const missingPin = inspectSentencePinpoint(SAMPLE_PRECEDENT_RECORDS[0], 'no-such-pinpoint');
    assert.equal(missingPin.warnings.some((w) => /not found/i.test(w)), true);
    const bogusUrl = inspectSentencePinpoint(
      as({ ...SAMPLE_PRECEDENT_RECORDS[0], officialUrl: 'https://evil.example.com/x' }), 'pin-bail-1');
    assert.equal(bogusUrl.officialUrl, '');
    const noUrl = inspectSentencePinpoint(
      as({ ...SAMPLE_PRECEDENT_RECORDS[0], officialUrl: undefined }), 'pin-bail-1');
    assert.equal(noUrl.officialUrl, '');
    assert.throws(
      () => inspectSentencePinpoint(as({ ...SAMPLE_PRECEDENT_RECORDS[0], pinpoints: [] })),
      RangeError,
    );
  });
  const card = (over: Partial<PrivateResearchCard> = {}): PrivateResearchCard => ({
    id: 'card-1', ownerId: 'learner-1', precedentId: SAMPLE_PRECEDENT_RECORDS[0].precedentId,
    precedentTitle: SAMPLE_PRECEDENT_RECORDS[0].title, proposition: 'A proposition.',
    passageLocator: 'Para 14', sourceVersion: SAMPLE_PRECEDENT_RECORDS[0].revisionLabel,
    sourceRevisionStatus: 'active', accessDate: '2026-12-10',
    officialSourceUrl: 'https://www.sci.gov.in/', contentClassification: 'paraphrase',
    learnerComment: '', redactedOrConfidential: false, ...over,
  });
  it('propagation blocks duplicate-precedent ambiguity, unknown precedents and bogus card status', () => {
    const approved = SAMPLE_PRECEDENT_RECORDS[0];
    const withdrawnCopy: PrecedentRecord = { ...approved, reviewState: 'withdrawn' };
    const dup = propagateCorrectionOrWithdrawal([card()], [withdrawnCopy, approved], []);
    assert.equal(dup[0].exportAllowed, false);
    const unknown = propagateCorrectionOrWithdrawal([card({ precedentId: 'missing' })], [approved], []);
    assert.equal(unknown[0].exportAllowed, false);
    assert.equal(/verified source revision/i.test(unknown[0].statusNote), false);
    const bogus = propagateCorrectionOrWithdrawal(
      [card({ sourceRevisionStatus: as('bogus') })], [approved], []);
    assert.equal(bogus[0].exportAllowed, false);
  });
  it('export never echoes bogus official URLs, bounds text and counts duplicates once', () => {
    const evil = card({ officialSourceUrl: 'https://evil.example.com/steal', proposition: 'x'.repeat(100000) });
    const out = exportResearchCardsRestricted([evil, evil], [SAMPLE_PRECEDENT_RECORDS[0]], [], 'markdown');
    assert.equal(out.exportedText.includes('evil.example.com'), false);
    assert.equal(out.exportedText.length < 30000, true);
    assert.equal(out.includedCount, 1);
  });
});

describe('phase08 court-adapter constants fail-closed', () => {
  it('shared constants are deep-frozen and tab filtering returns copies', () => {
    for (const c of [OFFICIAL_COURT_DESK_TABS, OFFICIAL_COURT_DESK_TABS[0], DOCUMENT_CLASS_LABELS,
      OFFICIAL_COURT_ADAPTERS, OFFICIAL_COURT_ADAPTERS[0], OFFICIAL_COURT_ADAPTERS[0].documentClasses]) {
      assert.equal(Object.isFrozen(c), true);
    }
    const tabs = filterConfiguredCourtTabs(as([{ tabKey: 'sci' }, { tabKey: 'bogus' }, null]));
    assert.deepEqual(tabs.map((t) => t.id), ['all', 'sci']);
    assert.notEqual(tabs[0], OFFICIAL_COURT_DESK_TABS[0]);
  });
  it('public status sanitizes counts, truthy enabled and unverified success claims', () => {
    const status = derivePublicAdapterStatus(
      as({ ...OFFICIAL_COURT_ADAPTERS[0], enabled: 'yes' }),
      { reviewedPublishedCount: Number.NaN, pendingReviewCount: 2.9 },
    );
    assert.equal(status.enabled, false);
    assert.equal(status.reviewedPublishedCount, 0);
    assert.equal(status.pendingReviewCount, 2);
    assert.equal(/verified/i.test(status.lastSuccessAt), false);
    assert.throws(
      () => derivePublicAdapterStatus(
        as({ ...OFFICIAL_COURT_ADAPTERS[0], baseUrl: 'https://evil.example.com/' }),
        { reviewedPublishedCount: 0, pendingReviewCount: 0 }),
      RangeError,
    );
    assert.throws(
      () => derivePublicAdapterStatus(
        as({ ...OFFICIAL_COURT_ADAPTERS[0], mode: 'bogus' }),
        { reviewedPublishedCount: 0, pendingReviewCount: 0 }),
      RangeError,
    );
  });
});

const rawIntake = (over: Partial<RawIntakeEntryInput> = {}): RawIntakeEntryInput => ({
  adapterId: 'sci-daily-judgments', documentClass: 'judgment',
  caseTitle: 'Example v. State', citation: '2026 INSC 1', caseNumbers: ['Crl. A. 1/2026'],
  bench: 'Bench', decisionDate: '2026-12-01', statutes: ['Sec. 47 BNSS 2023'],
  headnote: 'A sufficiently long headnote.', fullSummary: 'A sufficiently long summary.',
  officialSourceUrl: 'https://www.sci.gov.in/judgment/1', isSample: false, ...over,
});

describe('phase08 daily-judgment adapters fail-closed', () => {
  it('exact official host checks only (no arbitrary subdomains)', () => {
    assert.equal(Object.isFrozen(APPROVED_OFFICIAL_DESTINATION_HOSTS), true);
    assert.equal(Object.isFrozen(SYNTHETIC_PHASE08_FIXTURES), true);
    assert.equal(Object.isFrozen(SYNTHETIC_PHASE08_FIXTURES[0]), true);
    for (const ok of ['https://www.sci.gov.in/x', 'https://api.sci.gov.in/x',
      'https://main.sci.gov.in/x', 'https://sangrur.dcourts.gov.in/x', 'https://www.sci.gov.in./x']) {
      assert.equal(verifyOfficialDestination(ok).ok, true, ok);
    }
    for (const bad of ['https://attacker.sci.gov.in/x', 'https://other.dcourts.gov.in/x',
      'https://sci.gov.in.evil.example.com/x', 'https://evil-sci.gov.in/x',
      'https://sub.highcourtchd.gov.in/x']) {
      assert.equal(verifyOfficialDestination(bad).ok, false, bad);
    }
    assert.equal(isHostAllowlisted(as(null)), false);
    assert.equal(verifyOfficialDestination(as(null)).ok, false);
  });
  it('private/loopback detection covers encoded and mapped forms', () => {
    for (const host of ['0x7f000001', '2130706433', '0177.0.0.1', '::ffff:7f00:1', '0.0.0.0']) {
      assert.equal(isPrivateOrLoopbackHostname(host), true, host);
    }
    assert.equal(isPrivateOrLoopbackHostname(as(null)), true);
  });
  it('automation requires known mode/circuit and an exact official base URL', () => {
    const base = { ...OFFICIAL_COURT_ADAPTERS[0], enabled: true, allowAutomation: true, mode: as('official_feed') };
    assert.equal(canAutomateSourceAdapter(as(base)), true);
    assert.equal(canAutomateSourceAdapter(as({ ...base, mode: 'bogus' })), false);
    assert.equal(canAutomateSourceAdapter(as({ ...base, circuitState: 'bogus' })), false);
    assert.equal(canAutomateSourceAdapter(as({ ...base, baseUrl: 'https://evil.example.com/' })), false);
    assert.equal(canAutomateSourceAdapter(as({ ...base, enabled: 'yes' })), false);
    assert.equal(canAutomateSourceAdapter(as(null)), false);
  });
  it('windows, backoff, locks and health alerts reject malformed numbers', () => {
    assert.throws(() => computeIstLookbackWindow(new Date('bogus'), 2), RangeError);
    assert.throws(() => computeIstLookbackWindow(new Date(), Number.NaN), RangeError);
    assert.equal(computeBackoffDelaySeconds(Number.NaN), 0);
    const locks = new Map<string, AdapterExecutionLock>();
    assert.equal(acquireAdapterLock(locks, '', 'worker', 1000, 60000).acquired, false);
    assert.equal(acquireAdapterLock(locks, 'a', 'worker', 1000, Number.NaN).acquired, false);
    assert.equal(acquireAdapterLock(locks, 'a', 'worker', 1000, -5).acquired, false);
    locks.set('a', { adapterId: 'a', holderId: 'other', acquiredAtMs: 0, expiresAtMs: Number.NaN });
    assert.equal(acquireAdapterLock(locks, 'a', 'worker', 1000, 60000).acquired, false);
    const healthy = evaluateAdapterHealthAlert(as({
      ...OFFICIAL_COURT_ADAPTERS[0], consecutiveFailures: 0, maxRetries: 0,
    }));
    assert.equal(healthy.alertLevel, 'ok');
    const bogus = evaluateAdapterHealthAlert(as({
      ...OFFICIAL_COURT_ADAPTERS[0], healthStatus: 'bogus', consecutiveFailures: Number.NaN,
    }));
    assert.notEqual(bogus.alertLevel, 'ok');
  });
  it('hash/identity/lesson helpers bound and validate inputs', () => {
    assert.throws(() => computeCanonicalSha256Hex('x'.repeat(1000001)), RangeError);
    assert.throws(() => buildCanonicalIdentityKey({
      courtCode: 'SCI', documentClass: as('bogus'), citation: '2026 INSC 1', decisionDate: '2026-12-01',
    }), RangeError);
    assert.throws(() => buildCanonicalIdentityKey({
      courtCode: 'SCI', documentClass: 'judgment', citation: ' ', caseNumbers: [' '], decisionDate: '2026-12-01',
    }), RangeError);
    assert.throws(() => buildCanonicalIdentityKey({
      courtCode: 'SCI', documentClass: 'judgment', citation: '2026 INSC 1', decisionDate: '2026-02-30',
    }), RangeError);
    assert.deepEqual(flagAffectedLessonsForReview(as({ statutes: 'x', caseTitle: 1, headnote: null })), []);
  });
  it('intake normalization binds class and hosts to the adapter and validates revisions', () => {
    assert.equal(normalizeIntakeEntrySync(rawIntake()).ok, true);
    assert.equal(normalizeIntakeEntrySync(rawIntake({ documentClass: as('bogus') })).ok, false);
    assert.equal(normalizeIntakeEntrySync(rawIntake({ documentClass: 'statutory_amendment' })).ok, false);
    assert.equal(normalizeIntakeEntrySync(rawIntake({ officialSourceUrl: 'https://egazette.gov.in/x' })).ok, false);
    assert.equal(normalizeIntakeEntrySync(rawIntake({ pdfUrl: 'https://egazette.gov.in/x.pdf' })).ok, false);
    for (const revisionNumber of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, 0, -1]) {
      assert.equal(normalizeIntakeEntrySync(rawIntake({ revisionNumber })).ok, false, String(revisionNumber));
    }
    const deduped = normalizeIntakeEntrySync(rawIntake({
      statutes: ['Sec. 47 BNSS 2023', 'Sec. 47 BNSS 2023'],
      pdfUrl: '  https://api.sci.gov.in/x.pdf  ',
    }));
    assert.equal(deduped.ok, true);
    if (deduped.ok) {
      assert.deepEqual(deduped.item.statutes, ['Sec. 47 BNSS 2023']);
      assert.equal(deduped.item.pdfUrl, 'https://api.sci.gov.in/x.pdf');
    }
    const unknown = normalizeIntakeEntrySync(rawIntake({ adapterId: 'x'.repeat(5000) }));
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.error.length < 200, true);
  });
  it('intake snapshots flipping isSample consistently with its content hash', () => {
    const flip = flipping(true, false);
    const raw = rawIntake();
    Object.defineProperty(raw, 'isSample', { get: flip.get });
    const out = normalizeIntakeEntrySync(raw);
    assert.equal(out.ok, true);
    if (out.ok) assert.equal(out.item.isSample, true);
    assert.equal(flip.calls(), 1);
  });
  it('dedupe rejects blank identity/hash and malformed revisions', () => {
    const normalized = normalizeIntakeEntrySync(rawIntake());
    assert.equal(normalized.ok, true);
    if (!normalized.ok) return;
    const item: NormalizedIntakePayload = normalized.item;
    assert.throws(() => deduplicateOrQueueIntakeRevision(
      [{ ...item, contentHash: '' }], { ...item, contentHash: '' }), RangeError);
    assert.throws(() => deduplicateOrQueueIntakeRevision(
      [{ ...item, revisionNumber: Number.NaN }], item), RangeError);
  });
  it('reader alerts, compaction and payload publishing fail closed on truthy flags', () => {
    const subscription = {
      ownerId: 'u1', optedIn: true, courtTabs: [], topics: as(null),
      includeStatutes: as('false'), frequency: as('daily_digest'),
    };
    const item = {
      tabKey: as('statutes'), documentClass: as('statutory_amendment'),
      caseTitle: 'Amendment', headnote: 'Text', statutes: [],
    };
    assert.equal(evaluateReaderAlertEligibility(as(subscription), as(item)).eligible, false);

    const compacted = compactOptionalFields(as<Record<string, unknown>>(JSON.parse('{"__proto__":{"polluted":true},"keep":"yes"}')));
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(compacted, '__proto__'), true);
    assert.equal(compacted.keep, 'yes');

    const normalized = normalizeIntakeEntrySync(rawIntake());
    assert.equal(normalized.ok, true);
    if (!normalized.ok) return;
    const payload = intakeItemToJudgmentPayload(normalized.item, 'owner-1',
      as({ publishImmediately: 'false' }));
    assert.equal(payload.status, 'draft');
    assert.throws(() => intakeItemToJudgmentPayload(normalized.item, '  '), RangeError);
    assert.throws(() => intakeItemToJudgmentPayload(normalized.item, 'owner-1',
      { academyPublicationDate: '2026-02-30' }), RangeError);
    assert.throws(() => intakeItemToJudgmentPayload(
      { ...normalized.item, officialSourceUrl: 'https://evil.example.com/x' }, 'owner-1'), RangeError);
  });
});
