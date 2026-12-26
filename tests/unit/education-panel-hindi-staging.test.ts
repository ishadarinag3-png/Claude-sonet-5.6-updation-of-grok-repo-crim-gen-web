import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MOTOR_ACCIDENT_MACT_JOURNEY_STAGES } from '@/lib/phase18-motor-accidents-mact';
import { PUNJAB_SPECIAL_CYBER_JOURNEY_STAGES } from '@/lib/phase19-punjab-special-cyber-financial';
import { resolvePanelHindiField } from '@/lib/panel-hindi-draft';
import {
  HINDI_DRAFT_LABEL,
  HINDI_FALLBACK_LABEL,
} from '@/lib/academic-phases/section-language';

const DEVANAGARI = /[\u0900-\u097F]/;
const GURMUKHI = /[\u0A00-\u0A7F]/;

describe('panel Hindi draft staging (Phase 18/19 QP-PNL)', () => {
  it('stages titleHi/summaryHi for all 14 stages as unverified drafts with provenance', () => {
    const groups = [
      { phase: 18, stages: MOTOR_ACCIDENT_MACT_JOURNEY_STAGES },
      { phase: 19, stages: PUNJAB_SPECIAL_CYBER_JOURNEY_STAGES },
    ];
    for (const { phase, stages } of groups) {
      assert.equal(stages.length, 7);
      stages.forEach((stage, i) => {
        assert.ok(stage.titleHi && DEVANAGARI.test(stage.titleHi), stage.id);
        assert.ok(stage.summaryHi && DEVANAGARI.test(stage.summaryHi), stage.id);
        assert.equal(GURMUKHI.test(stage.titleHi!), false, stage.id);
        assert.deepEqual(stage.hindiDraft, {
          sourceUnitId: `QP-PNL-PH${phase}-STG0${i + 1}-HI-01`,
          status: 'draft_unverified',
          verified: false,
          filingReady: false,
          review: 'legal_and_language_review_pending',
        });
        // Staging Hindi never upgrades the stage itself.
        assert.equal(stage.editorialStage, 'draft', stage.id);
        assert.equal(stage.filingReady, false, stage.id);
        assert.equal(stage.precedentTreatmentStatus, 'unverified', stage.id);
      });
    }
  });

  it('renders present Hindi only with the honest draft label', () => {
    const stage = MOTOR_ACCIDENT_MACT_JOURNEY_STAGES[0];
    const title = resolvePanelHindiField('hi', {
      en: stage.titleEn, pa: stage.titlePa, hi: stage.titleHi,
    });
    assert.equal(title.text, stage.titleHi);
    assert.equal(title.lang, 'hi');
    assert.equal(title.isFallback, false);
    assert.equal(title.label, HINDI_DRAFT_LABEL);
    assert.match(title.label!, /draft/i);
    assert.match(title.label!, /review pending/i);
  });

  it('falls back to labelled English when Hindi is missing or blank', () => {
    for (const hi of [undefined, '', '   ']) {
      const display = resolvePanelHindiField('hi', { en: 'English', pa: 'ਪੰਜਾਬੀ', hi });
      assert.deepEqual(display, {
        text: 'English', lang: 'en', isFallback: true, label: HINDI_FALLBACK_LABEL,
      });
    }
  });

  it('leaves English, Punjabi and bilingual rendering unchanged and unlabelled', () => {
    const field = { en: 'English', pa: 'ਪੰਜਾਬੀ', hi: 'हिंदी' };
    assert.deepEqual(resolvePanelHindiField('en', field),
      { text: 'English', lang: 'en', isFallback: false, label: null });
    assert.deepEqual(resolvePanelHindiField('pa', field),
      { text: 'ਪੰਜਾਬੀ', lang: 'pa', isFallback: false, label: null });
    assert.deepEqual(resolvePanelHindiField('bilingual', field),
      { text: 'English', lang: 'en', isFallback: false, label: null });
  });

  it('wires both panels through the resolver with the draft label shown', () => {
    for (const panel of [
      'components/courses/Phase18MotorAccidentsMactPanel.tsx',
      'components/courses/Phase19PunjabSpecialCyberFinancialPanel.tsx',
    ]) {
      const source = readFileSync(join(process.cwd(), panel), 'utf8');
      assert.match(source, /resolvePanelHindiField/, panel);
      assert.match(source, /stageTitle\(stage\)\.text/, panel);
      assert.match(source, /stageSummary\(activeStage\)\.label/, panel);
      assert.match(source, /hindiDraft\.sourceUnitId/, panel);
      assert.doesNotMatch(source, /pick\(activeStage\.titleEn, activeStage\.titlePa\)/, panel);
      assert.doesNotMatch(source, /pick\(activeStage\.summaryEn, activeStage\.summaryPa\)/, panel);
    }
  });
});
