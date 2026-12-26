import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SIMULATOR_FORUMS,
  SIMULATOR_SCENARIOS,
  evaluateSimulatorDecision,
  evaluateSimulatorDebrief,
  formatSimulatorText,
  getLinkedSimulatorStatutoryMapping,
} from '../../lib/courtroom-simulator';
import {
  COURT_FORUM_PROFILES,
  DRAFTING_TEMPLATES_PHASE56,
  assertDraftStorageSafety,
  compilePracticeDraft,
  getLocalizedDraftingTemplate,
} from '../../lib/drafting-studio';
import {
  ANALYSIS_DISCLAIMER,
  CATEGORY_LABELS,
  CONTRADICTION_CATEGORIES,
  FICTIONAL_CASE_DOSSIERS,
  PUNJABI_CRIMINAL_GLOSSARY,
  SEVERITY_LABELS,
  analyzeCaseContradictions,
  buildContradictionBriefExport,
  formatAnalysisText,
  getDossierById,
} from '../../lib/fir-evidence-analysis';
import {
  ADVANCED_LEGAL_GLOSSARY,
  ADVANCED_SOCRATIC_DRILLS,
  ADVANCED_TUTOR_DISCLAIMER,
  buildPrintableTutorStudySummary,
  checkUnencryptedTutorStorage,
  evaluateSocraticStep,
  lookupLegalTerminology,
  validateAdvancedTutorRequest,
  verifySectionOrCitation,
} from '../../lib/advanced-legal-tutor';
import {
  CORRESPONDENCE_BADGE_LABELS,
  STATUTORY_MAPPINGS,
  UNVERIFIED_BADGE_LABELS,
  getLocalizedMappingText,
  searchStatutoryMappings,
  validateStatutoryMappingSubmission,
} from '../../lib/statutory-comparison';

const bad = (v: unknown): any => v as any;

function flipping(values: unknown[]) {
  let reads = 0;
  return {
    get reads() {
      return reads;
    },
    get value() {
      const v = values[Math.min(reads, values.length - 1)];
      reads += 1;
      return v;
    },
  };
}

function tryMutate(fn: () => void) {
  try {
    fn();
  } catch {
    /* frozen in strict mode */
  }
}

describe('infra practicetools2 — shared constants are immutable', () => {
  it('statutory mappings/labels cannot be flipped to verified', () => {
    tryMutate(() => {
      (STATUTORY_MAPPINGS[0] as any).verificationStatus = 'verified';
      (STATUTORY_MAPPINGS[0] as any).editorialStage = 'verified';
      (STATUTORY_MAPPINGS as any).push({ id: 'fake' });
      (CORRESPONDENCE_BADGE_LABELS as any).equivalent.en = 'Verified';
      (UNVERIFIED_BADGE_LABELS as any).en = 'VERIFIED';
    });
    assert.equal(STATUTORY_MAPPINGS[0].verificationStatus, 'unverified');
    assert.equal(STATUTORY_MAPPINGS[0].editorialStage, 'draft');
    assert.ok(!STATUTORY_MAPPINGS.some((m) => m.id === 'fake'));
    assert.equal(CORRESPONDENCE_BADGE_LABELS.equivalent.en, 'Equivalent');
    assert.match(UNVERIFIED_BADGE_LABELS.en, /UNVERIFIED/);
    assert.ok(Object.isFrozen(STATUTORY_MAPPINGS[0].title));
    assert.ok(Object.isFrozen(STATUTORY_MAPPINGS[0].legacyProvisions));
  });

  it('simulator/drafting/fir/tutor constants cannot be flipped', () => {
    tryMutate(() => {
      (SIMULATOR_SCENARIOS[0] as any).filingReady = true;
      (SIMULATOR_SCENARIOS[0] as any).verificationStatus = 'verified';
      (SIMULATOR_FORUMS as any).length = 0;
      (DRAFTING_TEMPLATES_PHASE56[0] as any).verificationStatus = 'verified';
      (DRAFTING_TEMPLATES_PHASE56[0].linkedStatutoryIds as any).push('x');
      (COURT_FORUM_PROFILES[0].heading as any).en = 'HACKED';
      (FICTIONAL_CASE_DOSSIERS[0] as any).verificationStatus = 'verified';
      (FICTIONAL_CASE_DOSSIERS[0].baselineDiscrepancies as any).length = 0;
      (CONTRADICTION_CATEGORIES as any).push('bogus');
      (CATEGORY_LABELS as any).timeline_delay.en = 'HACKED';
      (SEVERITY_LABELS as any).high.en = 'HACKED';
      (ANALYSIS_DISCLAIMER as any).en = 'FILING READY';
      (PUNJABI_CRIMINAL_GLOSSARY as any).length = 0;
      (ADVANCED_TUTOR_DISCLAIMER as any).en = 'FILING-READY: TRUE';
      (ADVANCED_LEGAL_GLOSSARY[0].term as any).en = 'HACKED';
      (ADVANCED_SOCRATIC_DRILLS[0].steps[0].options[0] as any).score = 100;
      (ADVANCED_SOCRATIC_DRILLS as any).length = 0;
    });
    assert.equal(SIMULATOR_SCENARIOS[0].filingReady, false);
    assert.equal(SIMULATOR_SCENARIOS[0].verificationStatus, 'unverified');
    assert.ok(SIMULATOR_FORUMS.length > 0);
    assert.equal(DRAFTING_TEMPLATES_PHASE56[0].verificationStatus, 'unverified');
    assert.ok(!DRAFTING_TEMPLATES_PHASE56[0].linkedStatutoryIds.includes('x'));
    assert.notEqual(COURT_FORUM_PROFILES[0].heading.en, 'HACKED');
    assert.equal(FICTIONAL_CASE_DOSSIERS[0].verificationStatus, 'unverified');
    assert.ok(FICTIONAL_CASE_DOSSIERS[0].baselineDiscrepancies.length > 0);
    assert.equal(CONTRADICTION_CATEGORIES.length, 4);
    assert.notEqual(CATEGORY_LABELS.timeline_delay.en, 'HACKED');
    assert.match(ANALYSIS_DISCLAIMER.en, /NOT FILING-READY/);
    assert.ok(PUNJABI_CRIMINAL_GLOSSARY.length > 0);
    assert.match(ADVANCED_TUTOR_DISCLAIMER.en, /FILING-READY: FALSE/);
    assert.notEqual(ADVANCED_LEGAL_GLOSSARY[0].term.en, 'HACKED');
    assert.ok(ADVANCED_SOCRATIC_DRILLS.length > 0);
  });
});

describe('infra practicetools2 — statutory-comparison', () => {
  it('search fails closed on malformed options', () => {
    assert.deepEqual(searchStatutoryMappings(bad(null)), []);
    assert.deepEqual(searchStatutoryMappings(bad([])), []);
    assert.deepEqual(searchStatutoryMappings(bad({ query: 438 })), []);
    assert.deepEqual(searchStatutoryMappings(bad({ query: '438', direction: 'sideways' })), []);
    assert.deepEqual(searchStatutoryMappings(bad({ onlyVerified: 'yes' })), []);
    assert.deepEqual(searchStatutoryMappings({ query: 'x'.repeat(5000) }), []);
    const flip = flipping(['438', '482']);
    const input: any = {};
    Object.defineProperty(input, 'query', { get: () => flip.value });
    const res = searchStatutoryMappings(input);
    assert.equal(flip.reads, 1);
    assert.ok(res.some((m) => m.id === 'map-crpc-438-bnss-482'));
    // valid behaviour preserved
    assert.ok(searchStatutoryMappings({ query: '438' }).length > 0);
    assert.deepEqual(searchStatutoryMappings({ onlyVerified: true }), []);
  });

  it('localized text survives malformed mapping and keeps unverified badge', () => {
    const out = getLocalizedMappingText(bad(null), 'en');
    assert.equal(out.title, '');
    assert.match(out.unverifiedBadge, /UNVERIFIED/);
    const bogus = getLocalizedMappingText(
      bad({ correspondence: 'equivalent_verified', title: { en: 'T' } }),
      bad('xx')
    );
    assert.equal(bogus.title, 'T');
    assert.equal(bogus.correspondenceLabel, '');
    assert.match(bogus.unverifiedBadge, /UNVERIFIED/);
  });

  it('submission validation rejects bogus stages and malformed input', () => {
    assert.equal(validateStatutoryMappingSubmission(bad(null)).ok, false);
    assert.equal(validateStatutoryMappingSubmission(bad([])).ok, false);
    for (const stage of ['published', 'Verified', 'VERIFIED', 'level_a', '', 1, null]) {
      const r = validateStatutoryMappingSubmission(
        bad({ correspondence: 'equivalent', editorialStage: stage, actorIsSoleOwner: true })
      );
      assert.equal(r.ok, false, `stage ${String(stage)} must fail`);
    }
    assert.equal(
      validateStatutoryMappingSubmission(
        bad({
          correspondence: 'equivalent',
          editorialStage: 'draft',
          previousStage: 'bogus',
          actorIsSoleOwner: false,
        })
      ).ok,
      false
    );
    // truthy non-boolean owner + verified claim still rejected
    assert.equal(
      validateStatutoryMappingSubmission(
        bad({ correspondence: 'equivalent', editorialStage: 'verified', actorIsSoleOwner: 'yes' })
      ).ok,
      false
    );
    // flipping stage: first read wins, verified without record rejected
    const flip = flipping(['verified', 'draft']);
    const input: any = { correspondence: 'equivalent', actorIsSoleOwner: true };
    Object.defineProperty(input, 'editorialStage', { get: () => flip.value });
    assert.equal(validateStatutoryMappingSubmission(input).ok, false);
    assert.equal(flip.reads, 1);
    // valid draft preserved
    assert.equal(
      validateStatutoryMappingSubmission({
        correspondence: 'equivalent',
        editorialStage: 'draft',
        actorIsSoleOwner: false,
      }).ok,
      true
    );
  });
});

describe('infra practicetools2 — drafting-studio', () => {
  const valid = {
    templateId: 'anticipatory-bail',
    forumId: 'sangrur-sessions' as const,
    language: 'en' as const,
    petitionerAlias: 'Applicant A (synthetic)',
    respondentAlias: 'State (synthetic)',
    firReference: 'FIR-SYN-1',
    policeStation: 'PS Synthetic',
    briefFacts: 'Synthetic facts.',
    reliefGrounds: 'Synthetic grounds.',
    checkedChecklistIndices: [0, 1],
  };

  it('compile fails closed on malformed input without throwing', () => {
    assert.equal(compilePracticeDraft(bad(null)).ok, false);
    assert.equal(compilePracticeDraft(bad([])).ok, false);
    assert.equal(compilePracticeDraft(bad({ ...valid, petitionerAlias: 42 })).ok, false);
    assert.equal(compilePracticeDraft(bad({ ...valid, briefFacts: null })).ok, false);
    assert.equal(compilePracticeDraft(bad({ ...valid, language: 'xx' })).ok, false);
    assert.equal(compilePracticeDraft({ ...valid, briefFacts: 'x'.repeat(100_000) }).ok, false);
    assert.equal(compilePracticeDraft(valid).ok, true);
  });

  it('checked checklist indices must be unique in-range integers', () => {
    for (const idx of [[0, 0], [99], [-1], [1.5], ['0'], 'all', [Number.NaN]]) {
      assert.equal(
        compilePracticeDraft(bad({ ...valid, checkedChecklistIndices: idx })).ok,
        false,
        `indices ${JSON.stringify(idx)} must fail`
      );
    }
  });

  it('fields are snapshotted once (flipping getter cannot smuggle PII)', () => {
    const flip = flipping(['Applicant A (synthetic)', '1234 5678 9012']);
    const input: any = { ...valid };
    Object.defineProperty(input, 'petitionerAlias', { get: () => flip.value });
    const res = compilePracticeDraft(input);
    assert.equal(flip.reads, 1);
    assert.equal(res.ok, true);
    if (res.ok) assert.ok(!res.previewText.includes('1234 5678 9012'));
    const throwing: any = { ...valid };
    Object.defineProperty(throwing, 'briefFacts', {
      get() {
        throw new Error('boom');
      },
    });
    assert.equal(compilePracticeDraft(throwing).ok, false);
  });

  it('localized template + storage safety survive malformed input', () => {
    const out = getLocalizedDraftingTemplate(bad(null), 'en');
    assert.deepEqual(out.checklist, []);
    assert.equal(out.title, '');
    assert.equal(assertDraftStorageSafety().unencryptedDraftStorageAllowed, false);
    assert.equal(assertDraftStorageSafety().storageMode, 'memory-only');
  });
});

describe('infra practicetools2 — courtroom-simulator', () => {
  const scenario = SIMULATOR_SCENARIOS[0];
  const step = scenario.steps[0];
  const choice = step.choices[0];

  it('decision fails closed on malformed/flipping input', () => {
    assert.equal(evaluateSimulatorDecision(bad(null)).ok, false);
    assert.equal(evaluateSimulatorDecision(bad([])).ok, false);
    assert.equal(
      evaluateSimulatorDecision(bad({ scenarioId: 1, stepId: step.id, choiceId: choice.id })).ok,
      false
    );
    const flip = flipping([scenario.id, 'bogus']);
    const input: any = { stepId: step.id, choiceId: choice.id };
    Object.defineProperty(input, 'scenarioId', { get: () => flip.value });
    assert.equal(evaluateSimulatorDecision(input).ok, true);
    assert.equal(flip.reads, 1);
    const ok = evaluateSimulatorDecision({
      scenarioId: scenario.id,
      stepId: step.id,
      choiceId: choice.id,
    });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.filingReady, false);
  });

  it('debrief fails closed on malformed selections', () => {
    assert.equal(evaluateSimulatorDebrief(bad(null)).ok, false);
    assert.equal(
      evaluateSimulatorDebrief(bad({ scenarioId: scenario.id, selections: 'all' })).ok,
      false
    );
    assert.equal(
      evaluateSimulatorDebrief(
        bad({ scenarioId: scenario.id, selections: scenario.steps.map(() => null) })
      ).ok,
      false
    );
    const selections = scenario.steps.map((s) => ({ stepId: s.id, choiceId: s.choices[0].id }));
    assert.equal(evaluateSimulatorDebrief({ scenarioId: scenario.id, selections }).ok, true);
  });

  it('linked mapping + text formatting fail closed', () => {
    assert.equal(getLinkedSimulatorStatutoryMapping(bad(42)), null);
    assert.equal(getLinkedSimulatorStatutoryMapping('  '), null);
    assert.equal(formatSimulatorText(bad(null), 'en'), '');
    assert.equal(formatSimulatorText(bad({ en: 5 }), 'en'), '');
  });
});

describe('infra practicetools2 — fir-evidence-analysis', () => {
  const dossier = FICTIONAL_CASE_DOSSIERS[0];

  it('analyze fails closed on malformed dossier/options', () => {
    const empty = analyzeCaseContradictions(bad(null), bad(null));
    assert.equal(empty.totalFindingsBeforeFilter, 0);
    assert.equal(empty.editorialStage, 'draft');
    assert.equal(empty.syntheticCaseFile, true);
    const bogus = analyzeCaseContradictions(
      bad({
        id: 'fake',
        editorialStage: 'verified',
        baselineDiscrepancies: [
          { id: 'a', category: 'bogus', severity: 'critical', linkedStatutoryMappingIds: [] },
          { id: '', category: 'timeline_delay', severity: 'high', linkedStatutoryMappingIds: [] },
          { id: 'dup', category: 'timeline_delay', severity: 'high', linkedStatutoryMappingIds: 'x' },
          { id: 'dup', category: 'timeline_delay', severity: 'high', linkedStatutoryMappingIds: [] },
          null,
        ],
      }),
      bad({ customNote: 42 })
    );
    assert.equal(bogus.editorialStage, 'draft');
    assert.equal(bogus.totalFindingsBeforeFilter, 1);
    assert.equal(bogus.categoryCounts.timeline_delay, 1);
    assert.ok(Number.isFinite(bogus.severityCounts.high));
    // valid preserved
    const real = analyzeCaseContradictions(dossier);
    assert.ok(real.totalFindingsBeforeFilter > 0);
    assert.equal(real.dossierId, dossier.id);
  });

  it('brief export survives fabricated analysis and stays not filing-ready', () => {
    const analysis = analyzeCaseContradictions(dossier);
    const brief = buildContradictionBriefExport(dossier, analysis, 'en');
    assert.equal(brief.readiness.filingReady, false);
    const fake = buildContradictionBriefExport(
      bad(null),
      bad({
        contradictions: [
          { id: 'x', category: 'bogus', severity: 'high', title: { en: 'T' } },
          null,
          { id: 'y', category: 'timeline_delay', severity: 'bogus', title: null },
        ],
      }),
      bad('xx')
    );
    assert.equal(fake.readiness.filingReady, false);
    assert.match(fake.summaryText, /Filing Ready: false/);
  });

  it('dossier lookup + text formatting fail closed', () => {
    assert.equal(getDossierById(bad(42)), undefined);
    assert.equal(getDossierById(''), undefined);
    assert.equal(getDossierById(dossier.id)?.id, dossier.id);
    assert.equal(formatAnalysisText(bad(null), 'pa'), '');
  });
});

describe('infra practicetools2 — advanced-legal-tutor', () => {
  it('hard-disable flags reject truthy non-booleans', () => {
    for (const v of ['yes', 1, {}, [], 'true']) {
      assert.equal(validateAdvancedTutorRequest({ paidAiEnabled: v }).ok, false);
      assert.equal(validateAdvancedTutorRequest({ externalAiEnabled: v }).ok, false);
      assert.equal(validateAdvancedTutorRequest({ filingReady: v }).ok, false);
    }
    assert.equal(validateAdvancedTutorRequest(bad(null)).ok, false);
    assert.equal(validateAdvancedTutorRequest(bad([])).ok, false);
    assert.equal(validateAdvancedTutorRequest({ paidAiEnabled: false }).ok, true);
    assert.equal(validateAdvancedTutorRequest({}).ok, true);
    for (const t of ['good_law', 'GOOD_LAW', ' good-law ', 'good law']) {
      assert.equal(validateAdvancedTutorRequest({ treatmentStatus: t }).ok, false);
    }
    assert.equal(validateAdvancedTutorRequest(bad({ recordType: 'bogus_type' })).ok, false);
    const flip = flipping([true, false]);
    const input: any = {};
    Object.defineProperty(input, 'paidAiEnabled', { get: () => flip.value });
    assert.equal(validateAdvancedTutorRequest(input).ok, false);
    assert.equal(flip.reads, 1);
  });

  it('sensitive-data flags are strict; storage check fails closed', () => {
    assert.equal(
      validateAdvancedTutorRequest({
        recordType: 'ui_preference',
        containsClientPii: 'yes',
        isEncrypted: 'yes',
      }).ok,
      false
    );
    assert.equal(checkUnencryptedTutorStorage(bad(null)).allowed, false);
    assert.equal(
      checkUnencryptedTutorStorage(
        bad({ recordType: 'ui_preference', containsClientPii: 'yes', isEncrypted: false })
      ).allowed,
      false
    );
    assert.equal(
      checkUnencryptedTutorStorage({ recordType: 'ui_preference' }).allowed,
      true
    );
  });

  it('terminology lookup fails closed on malformed input', () => {
    assert.deepEqual(lookupLegalTerminology(bad(null)).entries, []);
    assert.deepEqual(lookupLegalTerminology(bad({ query: 42 })).entries, []);
    assert.deepEqual(lookupLegalTerminology(bad({ category: 'bogus' })).entries, []);
    assert.deepEqual(lookupLegalTerminology({ query: 'x'.repeat(5000) }).entries, []);
    assert.ok(lookupLegalTerminology({}).totalCount > 0);
    assert.equal(lookupLegalTerminology({}).policy.paidAiEnabled, false);
  });

  it('citation verification survives malformed input, never filing-ready/good-law', () => {
    const r = verifySectionOrCitation(bad(null));
    assert.equal(r.filingReady, false);
    assert.equal(r.goodLawAllowed, false);
    assert.equal(r.treatmentClassification, 'unverified_pending_4_part_check');
    assert.deepEqual(r.statutoryMatches, []);
    const r2 = verifySectionOrCitation(bad({ query: 482, officialUrl: 42 }));
    assert.equal(r2.officialUrlCheck, null);
    const flip = flipping(['BNSS 482', 'IPC 302']);
    const input: any = {};
    Object.defineProperty(input, 'query', { get: () => flip.value });
    verifySectionOrCitation(input);
    assert.equal(flip.reads, 1);
  });

  it('socratic step rejects malformed indices/reasoning', () => {
    const drill = ADVANCED_SOCRATIC_DRILLS[0];
    const opt = drill.steps[0].options[0];
    assert.equal(evaluateSocraticStep(bad(null)).ok, false);
    for (const idx of ['0', 0.5, Number.NaN, -1, 999]) {
      assert.equal(
        evaluateSocraticStep(bad({ drillId: drill.id, stepIndex: idx, selectedOptionId: opt.id }))
          .ok,
        false
      );
    }
    const ok = evaluateSocraticStep({
      drillId: drill.id,
      stepIndex: 0,
      selectedOptionId: opt.id,
      learnerReasoning: bad(42),
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.learnerReasoningAcknowledged, false);
      assert.equal(ok.filingReady, false);
    }
  });

  it('printable summary never substitutes another drill or trusts scores', () => {
    const unknown = buildPrintableTutorStudySummary({
      drillId: 'bogus-drill',
      completedSteps: [{ stepIndex: 0, selectedOptionId: 'x', score: 100 }],
    });
    assert.match(unknown, /FILING-READY: FALSE/);
    assert.ok(!unknown.includes(ADVANCED_SOCRATIC_DRILLS[0].title.en));
    const drill = ADVANCED_SOCRATIC_DRILLS[0];
    const opt = drill.steps[0].options[0];
    const summary = buildPrintableTutorStudySummary(
      bad({
        drillId: drill.id,
        completedSteps: [
          { stepIndex: 0, selectedOptionId: opt.id, score: 9999 },
          { stepIndex: 0, selectedOptionId: opt.id, score: 9999 },
          { stepIndex: 99, selectedOptionId: opt.id, score: 100 },
          { stepIndex: 1, selectedOptionId: 'bogus', score: 100 },
          null,
        ],
      })
    );
    assert.ok(!summary.includes('9999'));
    assert.match(summary, new RegExp(`Steps Completed: 1 / ${drill.steps.length}`));
    assert.equal(
      buildPrintableTutorStudySummary(bad(null)).includes('FILING-READY: FALSE'),
      true
    );
  });
});
