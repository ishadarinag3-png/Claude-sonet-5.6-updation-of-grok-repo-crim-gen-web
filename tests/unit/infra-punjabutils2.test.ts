import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PUNJAB_CRIMINAL_LAWS,
  PUNJAB_POLICE_REGISTERS,
  PRECEDENT_INSPECTION_CHECKLIST,
  inspectIndianCitationFormat,
} from '../../lib/punjab-criminal-laws';
import {
  COURT_LABELS,
  TOPIC_LABELS,
  STAGE_LABELS,
  LEGAL_UPDATES_DISCLAIMER,
  LEGAL_UPDATES_UI_COPY,
  PUNJAB_LEGAL_UPDATES,
  formatLegalUpdateText,
  queryPunjabLegalUpdates,
  evaluateLegalUpdatePublication,
} from '../../lib/punjab-legal-updates';
import {
  BULLETIN_JURISDICTION_LABELS,
  CORRESPONDENCE_BADGE_LABELS,
  PUNJAB_PRACTICE_BULLETINS,
  formatBulletinText,
  queryPunjabPracticeBulletins,
  evaluateBulletinStageTransition,
  compilePracticeBulletinBrief,
} from '../../lib/punjab-practice-bulletin';
import {
  SUPPORTED_NARRATION_LOCALES,
  buildAccessibleNarrationPayload,
  compileBilingualAudioStudySheet,
  evaluateBilingualParityReport,
  listNarrationItems,
  validateBilingualAudioRequest,
} from '../../lib/bilingual-audio-parity';
import {
  COURT_WORKFLOWS_ALERTS_POLICY,
  COURT_WORKFLOWS_DISCLAIMER,
  DEFAULT_CITATION_ALERT_RULES,
  PUNJAB_COURT_WORKFLOWS,
  formatWorkflowText,
  evaluateCitationAlertRule,
  compileCourtWorkflowChecklist,
  getPunjabCourtWorkflow,
} from '../../lib/court-workflows-alerts';
import { cn } from '../../lib/utils';

const HUGE = 'x'.repeat(100_000);
const VALID_VERIFICATION = {
  officialSourceUrl: 'https://highcourtchd.gov.in/',
  documentVerified: true,
  caseIdentityVerified: true,
  relevantParagraphsVerified: true,
  subsequentTreatmentChecked: true,
  verifiedParagraphRefs: ['para 8'],
  reviewerId: 'sole-owner',
  reviewedAt: '2026-12-20T10:00:00.000Z',
};

function flipping<T>(first: T, rest: T) {
  let calls = 0;
  return () => (++calls === 1 ? first : rest);
}

describe('infra-punjabutils2 fail-closed residuals', () => {
  it('deep-freezes shared exported constants across all modules', () => {
    for (const v of [
      PUNJAB_CRIMINAL_LAWS, PUNJAB_CRIMINAL_LAWS[0], PUNJAB_CRIMINAL_LAWS[0].keyProvisions,
      PUNJAB_POLICE_REGISTERS, PUNJAB_POLICE_REGISTERS[0], PRECEDENT_INSPECTION_CHECKLIST,
      PRECEDENT_INSPECTION_CHECKLIST[0], COURT_LABELS, COURT_LABELS.phhc, TOPIC_LABELS,
      TOPIC_LABELS.bail, STAGE_LABELS, STAGE_LABELS.draft, LEGAL_UPDATES_DISCLAIMER,
      LEGAL_UPDATES_UI_COPY, LEGAL_UPDATES_UI_COPY.title, PUNJAB_LEGAL_UPDATES,
      PUNJAB_LEGAL_UPDATES[0], PUNJAB_LEGAL_UPDATES[0].topics, PUNJAB_LEGAL_UPDATES[0].syntheticBanner,
      PUNJAB_LEGAL_UPDATES[0].verification, BULLETIN_JURISDICTION_LABELS,
      BULLETIN_JURISDICTION_LABELS.phhc, CORRESPONDENCE_BADGE_LABELS,
      CORRESPONDENCE_BADGE_LABELS.equivalent, PUNJAB_PRACTICE_BULLETINS,
      PUNJAB_PRACTICE_BULLETINS[0], PUNJAB_PRACTICE_BULLETINS[0].entries,
      PUNJAB_PRACTICE_BULLETINS[0].entries[0], COURT_WORKFLOWS_ALERTS_POLICY,
      COURT_WORKFLOWS_DISCLAIMER, DEFAULT_CITATION_ALERT_RULES, DEFAULT_CITATION_ALERT_RULES[0],
      DEFAULT_CITATION_ALERT_RULES[0].label, PUNJAB_COURT_WORKFLOWS, PUNJAB_COURT_WORKFLOWS[0],
      PUNJAB_COURT_WORKFLOWS[0].steps, PUNJAB_COURT_WORKFLOWS[0].steps[0],
      SUPPORTED_NARRATION_LOCALES,
    ]) assert.equal(Object.isFrozen(v), true);
  });

  it('citation inspector tolerates malformed input and rejects bogus years/serials', () => {
    for (const bad of [null, undefined, 42, [], {}, true]) {
      assert.equal(inspectIndianCitationFormat(bad as never).detectedFormat, 'UNRECOGNIZED');
    }
    for (const bad of ['9999:INSC:1', '0000:INSC:1', '2024:INSC:0', '1899:INSC:5',
      `${new Date().getFullYear() + 5}:PHHC:12`, '2024 SCC', 'blah 2024 SCC blah',
      '2024 (2) RCR (Criminal)', '2099 (1) SCC 100']) {
      assert.equal(inspectIndianCitationFormat(bad).detectedFormat, 'UNRECOGNIZED', bad);
    }
    assert.equal(inspectIndianCitationFormat('2024:INSC:0001').detectedFormat, 'INSC_NEUTRAL');
    assert.equal(inspectIndianCitationFormat('2025:PHHC:000123').detectedFormat, 'PHHC_NEUTRAL');
    assert.equal(inspectIndianCitationFormat('2024 (2) RCR (Criminal) 100').detectedFormat, 'REPORTER_STANDARD');
    assert.equal(inspectIndianCitationFormat('(2024) 2 SCC 100').detectedFormat, 'REPORTER_STANDARD');
    assert.ok(inspectIndianCitationFormat(HUGE).rawInput.length <= 201);
  });

  it('format*Text helpers tolerate null/malformed text without throwing or returning non-strings', () => {
    assert.equal(formatLegalUpdateText(null as never, 'pa'), '');
    assert.equal(formatLegalUpdateText({ en: 'E', pa: 5, hi: null } as never, 'pa'), '');
    assert.equal(formatLegalUpdateText({ en: 'E', pa: 'P', hi: 'H' }, 'bilingual'), 'E · P');
    assert.equal(formatBulletinText(undefined as never, 'hi'), '');
    assert.equal(formatWorkflowText([] as never, 'en-pa'), '');
    assert.equal(formatWorkflowText({ en: 'E', pa: 'P', hi: 'H' }, 'bogus' as never), 'E');
  });

  it('queryPunjabLegalUpdates fails closed on malformed/bogus filters', () => {
    for (const bad of [null, [], 'x', { court: 123 }, { q: {} }, { court: 'bogus-court' },
      { topic: 'bogus' }, { editorialStage: 'published' }, { treatment: 'bogus' },
      { treatment: ' GOOD_LAW ' }, { treatment: 'good-law' }, { q: HUGE },
      { statutoryMappingId: HUGE }, { caseId: 7 }]) {
      const r = queryPunjabLegalUpdates(bad as never);
      assert.equal(r.ok, false, JSON.stringify(bad)?.slice(0, 60));
      assert.equal(r.items.length, 0);
      assert.ok(r.errors.join(' ').length < 1000);
    }
    const get = flipping('phhc', 'supreme-court');
    const input = {};
    Object.defineProperty(input, 'court', { get });
    const snap = queryPunjabLegalUpdates(input as never);
    assert.equal(snap.ok, true);
    assert.ok(snap.items.every((i) => i.court === 'phhc'));
    assert.equal(queryPunjabLegalUpdates({ court: 'all', treatment: 'all' }).ok, true);
    assert.equal(queryPunjabLegalUpdates().ok, true);
  });

  it('evaluateLegalUpdatePublication: strict owner flag, known id, snapshot-once, bounded stage echo', () => {
    const base = {
      updateId: 'update-demo-phhc-bail-01', fromStage: 'legal_review' as const,
      toStage: 'verified' as const, precedentTreatment: 'positively_verified_with_evidence',
      evidenceCount: 1, verification: VALID_VERIFICATION,
    };
    assert.equal(evaluateLegalUpdatePublication({ ...base, actorIsSoleOwner: true }).ok, true);
    for (const bad of [
      { ...base, actorIsSoleOwner: 'false' }, { ...base, actorIsSoleOwner: 1 },
      { ...base, actorIsSoleOwner: true, updateId: 'no-such-update' },
      { ...base, actorIsSoleOwner: true, updateId: HUGE },
      { ...base, actorIsSoleOwner: true, evidenceCount: '1' },
      { ...base, actorIsSoleOwner: true, clientNoteForLocalStorage: 'yes' },
    ]) assert.equal(evaluateLegalUpdatePublication(bad as never).ok, false);
    assert.equal(evaluateLegalUpdatePublication([] as never).ok, false);
    assert.equal(evaluateLegalUpdatePublication(null as never).ok, false);
    const bogus = evaluateLegalUpdatePublication({ ...base, actorIsSoleOwner: false, fromStage: HUGE } as never);
    assert.equal(bogus.resultingStage, 'draft');
    const get = flipping('legal_review', 'verified');
    const payload = { ...base, actorIsSoleOwner: true };
    Object.defineProperty(payload, 'toStage', { get });
    assert.equal(evaluateLegalUpdatePublication(payload as never).resultingStage, 'legal_review');
  });

  it('queryPunjabPracticeBulletins fails closed on malformed/bogus filters without raw echo', () => {
    for (const bad of [null, [], { treatment: ' GOOD_LAW ' }, { treatment: 'bogus' },
      { jurisdiction: 5 }, { jurisdiction: HUGE }, { editorialStage: HUGE }, { q: HUGE }, { q: 3 }]) {
      const r = queryPunjabPracticeBulletins(bad as never);
      assert.equal(r.ok, false, JSON.stringify(bad)?.slice(0, 60));
      assert.ok(r.errors.join(' ').length < 1000);
    }
    assert.equal(queryPunjabPracticeBulletins({}).ok, true);
    assert.equal(queryPunjabPracticeBulletins({ treatment: 'all' }).ok, true);
  });

  it('bulletin transition/brief: malformed input, bounded echo, bogus language normalised', () => {
    const draft = PUNJAB_PRACTICE_BULLETINS.find((b) => b.editorialStage === 'draft')!;
    assert.equal(evaluateBulletinStageTransition(null as never).ok, false);
    const unknown = evaluateBulletinStageTransition({
      bulletinId: HUGE, targetStage: 'legal_review', actorIsSoleOwner: true,
      precedentTreatment: 'unverified', evidenceCount: 0,
    });
    assert.equal(unknown.ok, false);
    assert.ok(String(unknown.bulletinId).length <= 201);
    assert.ok(unknown.errors.join(' ').length < 1000);
    const get = flipping('legal_review', 'verified');
    const input = {
      bulletinId: draft.id, actorIsSoleOwner: true,
      precedentTreatment: 'no_negative_treatment_found', evidenceCount: 0,
      verification: draft.verification,
    };
    Object.defineProperty(input, 'targetStage', { get });
    const snap = evaluateBulletinStageTransition(input as never);
    assert.equal(snap.ok, true);
    assert.equal(snap.resultingStage, 'legal_review');
    const brief = compilePracticeBulletinBrief(draft.id, 'bogus-lang' as never);
    assert.equal(brief.ok, true);
    assert.equal(brief.brief?.language, 'en');
    const badBrief = compilePracticeBulletinBrief(HUGE);
    assert.equal(badBrief.ok, false);
    assert.ok(badBrief.errors.join(' ').length < 1000);
    assert.equal(compilePracticeBulletinBrief(null as never).ok, false);
  });

  it('narration payload/study sheet: malformed input, bounded echo, snapshot-once', () => {
    const item = listNarrationItems()[0];
    assert.equal(buildAccessibleNarrationPayload(null as never).ok, false);
    const huge = buildAccessibleNarrationPayload({ itemId: HUGE });
    assert.equal(huge.ok, false);
    assert.ok(huge.itemId.length <= 201 && huge.errors.join(' ').length < 1000);
    assert.equal(buildAccessibleNarrationPayload({ itemId: 42 as never }).ok, false);
    const get = flipping(item.id, 'evil');
    const input = { locale: 'en-IN' };
    Object.defineProperty(input, 'itemId', { get });
    assert.equal(buildAccessibleNarrationPayload(input as never).ok, true);
    assert.equal(compileBilingualAudioStudySheet(null as never).ok, false);
    const sheet = compileBilingualAudioStudySheet({ itemId: HUGE });
    assert.equal(sheet.ok, false);
    assert.ok(sheet.itemId.length <= 201 && sheet.errors.join(' ').length < 1000);
    // returned narration items are isolated copies
    const a = listNarrationItems();
    const original = a[0].body.en;
    a[0].body.en = 'MUTATED';
    a[0].correspondence.length = 0;
    const b = listNarrationItems();
    assert.equal(b[0].body.en, original);
    assert.ok(b[0].correspondence.length > 0);
    const report = evaluateBilingualParityReport();
    assert.equal(Object.isFrozen(report.correspondenceBadges), true);
  });

  it('validateBilingualAudioRequest rejects truthy non-boolean forbidden flags', () => {
    for (const bad of [
      { externalTtsEnabled: 'true' }, { paidAiEnabled: 1 }, { paymentProcessingEnabled: 'yes' },
      { filingReady: 1 }, { filingReady: 'false' },
      { action: 'validate_storage', dataKind: 'ui_preference', containsConfidentialClientData: 'yes' },
      { action: 'validate_storage', dataKind: 'client_note', isEncrypted: 'true' },
      { action: 'validate_storage', dataKind: HUGE },
    ]) {
      const r = validateBilingualAudioRequest(bad);
      assert.equal(r.ok, false, JSON.stringify(bad).slice(0, 60));
      assert.ok(r.errors.join(' ').length < 1000);
    }
    const evil: Record<string, unknown> = {};
    Object.defineProperty(evil, 'goodLaw', { get() { throw new Error('boom'); } });
    assert.equal(validateBilingualAudioRequest(evil).ok, false);
    assert.equal(validateBilingualAudioRequest({ action: 'build_narration' }).ok, true);
    assert.equal(validateBilingualAudioRequest({ externalTtsEnabled: false, filingReady: false }).ok, true);
  });

  it('evaluateCitationAlertRule fails closed on malformed/truthy/bogus declarations', () => {
    const base = { id: 'r1', targetType: 'statute' as const, watchQuery: 'BNSS 482', cadence: 'daily' as const };
    assert.equal(evaluateCitationAlertRule(base).ok, true);
    for (const bad of [null, [], { ...base, watchQuery: 42 }, { ...base, paidAiEnabled: 'true' },
      { ...base, filingReady: 1 }, { ...base, containsConfidentialClientData: 'yes' },
      { ...base, containsConfidentialClientNotes: 1 }, { ...base, treatmentStatus: 123 },
      { ...base, treatmentStatus: ' GOOD_LAW ' }, { ...base, courtFilter: 'bogus-court' },
      { ...base, recordType: 'bogus' }, { ...base, id: HUGE },
      { ...base, label: { en: HUGE, pa: 'p', hi: 'h' } },
      { ...base, label: { en: 5, pa: 'p', hi: 'h' } }]) {
      const r = evaluateCitationAlertRule(bad as never);
      assert.equal(r.ok, false, JSON.stringify(bad)?.slice(0, 60));
      if (!r.ok) assert.ok(r.errors.join(' ').length < 1000);
    }
    const get = flipping('BNSS 482', HUGE);
    const rule = { ...base };
    Object.defineProperty(rule, 'watchQuery', { get });
    assert.equal(evaluateCitationAlertRule(rule as never).ok, true);
  });

  it('compileCourtWorkflowChecklist tolerates malformed checked ids/options, bounded echo', () => {
    const wf = PUNJAB_COURT_WORKFLOWS[0];
    assert.equal(compileCourtWorkflowChecklist(wf.id, null as never).ok, false);
    assert.equal(compileCourtWorkflowChecklist(wf.id, 'step' as never).ok, false);
    assert.equal(compileCourtWorkflowChecklist(wf.id, [], null as never).ok, true);
    const huge = compileCourtWorkflowChecklist(HUGE, []);
    assert.equal(huge.ok, false);
    if (!huge.ok) assert.ok(huge.errors.join(' ').length < 1000);
    const many = compileCourtWorkflowChecklist(wf.id, Array.from({ length: 100_000 }, () => wf.steps[0].id));
    assert.equal(many.ok, true);
    if (many.ok) assert.equal(many.progress.completedCount, 1);
    const bogusLang = compileCourtWorkflowChecklist(wf.id, [], { language: 'bogus' as never });
    assert.equal(bogusLang.ok, true);
    assert.equal(getPunjabCourtWorkflow(42 as never), undefined);
    assert.equal(compileCourtWorkflowChecklist(wf.id, [], { paidAiEnabled: 'true' as never }).ok, false);
  });

  it('cn preserves valid merging behaviour', () => {
    assert.equal(cn('px-2', false && 'hidden', 'px-4'), 'px-4');
    assert.equal(cn(), '');
    assert.equal(cn(null, undefined, 'a'), 'a');
  });
});
