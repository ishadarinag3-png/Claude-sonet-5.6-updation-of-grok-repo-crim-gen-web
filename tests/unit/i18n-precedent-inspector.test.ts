import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// PrecedentInspectorPanel (on the judgments portal) chrome only: aria
// labels, eyebrow/heading/intro, checklist counter, input/button labels,
// result year/verify labels, protocol heading/hint and basis label. The
// checklist step data (title/titlePa/checkQuestion/statutoryBasis) and the
// inspection result data (formatLabel/guidanceNote/officialPortalName)
// stay as authored in lib/punjab-criminal-laws. PA/HI are drafts for Sim
// review, not approved.
describe('Precedent inspector panel chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').precedentInspector, {
      sectionAria: 'Precedent and Neutral Citation Inspector',
      eyebrow: 'Phase 05 · Precedent & Citation Inspection Workbench (M10)',
      heading:
        'Neutral Citation Format Validator & Courtroom Verification Checklist',
      introBefore: 'Inspect Indian Neutral Citation structure (',
      introBetween: ' or ',
      introAfter:
        ') and complete the 6-point advocate verification protocol before handing up any precedent in court. Format recognition is not legal verification. Manual checks do not establish binding authority or subsequent treatment.',
      checklistCount: 'Checklist: {completed}/{total} checked',
      libraryLink: 'Precedent Library & Source Registry',
      inputAria:
        'Enter Indian Neutral Citation or Law Reporter citation to inspect',
      inputPlaceholder:
        'e.g., 2024:INSC:0001 or 2025:PHHC:000123 or 2024 (2) RCR (Criminal) 100',
      inspectButton: 'Inspect Citation Format',
      yearLabel: 'Year {year}',
      verifyLive: 'Verify Live on {portal}',
      protocolHeading: '6-Point Courtroom Precedent Readiness Protocol',
      inspectFirstHint:
        'Inspect a recognized citation format before recording manual checks.',
      basisLabel: 'Basis: {basis}',
    });
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(
      flatten(getUiStrings('en').precedentInspector, 'precedentInspector'),
    );
    assert.equal(en.size, 16);
    for (const [locale, script] of [
      ['pa', GURMUKHI],
      ['hi', DEVANAGARI],
    ] as const) {
      const localised = new Map(
        flatten(getUiStrings(locale).precedentInspector, 'precedentInspector'),
      );
      assert.deepEqual(
        [...localised.keys()].sort(),
        [...en.keys()].sort(),
        `${locale} key set`,
      );
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
        const placeholders = (text: string) =>
          [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
        assert.deepEqual(
          placeholders(value),
          placeholders(en.get(key) ?? ''),
          `${locale}.${key} placeholder parity`,
        );
      }
    }
    assert.equal(
      getUiStrings('en')
        .precedentInspector.checklistCount.replace('{completed}', '2')
        .replace('{total}', '6'),
      'Checklist: 2/6 checked',
    );
    assert.equal(
      getUiStrings('en').precedentInspector.verifyLive.replace(
        '{portal}',
        'eCourts',
      ),
      'Verify Live on eCourts',
    );
  });

  test('panel is wired through ui-strings with no residual chrome literals', () => {
    const panel = source('components/PrecedentInspectorPanel.tsx');
    assert.ok(panel.includes("from '@/lib/i18n/ui-strings'"), 'imports ui-strings');
    assert.ok(
      panel.includes('precedentInspector'),
      'resolves precedentInspector strings',
    );
    const residuals = [
      'Precedent and Neutral Citation Inspector',
      'Precedent &amp; Citation Inspection Workbench',
      'Neutral Citation Format Validator',
      'Inspect Indian Neutral Citation structure',
      'Format recognition is not legal verification',
      'Checklist: {completedCount}',
      'Precedent Library &amp; Source Registry',
      'Enter Indian Neutral Citation or Law Reporter citation to inspect',
      'e.g., 2024:INSC:0001',
      'Inspect Citation Format',
      'Year ${result.year}',
      'Verify Live on {result.officialPortalName}',
      '6-Point Courtroom Precedent Readiness Protocol',
      'Inspect a recognized citation format before recording manual checks.',
      'Basis: {step.statutoryBasis}',
    ];
    for (const literal of residuals) {
      assert.ok(!panel.includes(literal), `residual hardcoded chrome: ${literal}`);
    }
    // Authored legal/checklist data stays wired from its source, untouched.
    for (const kept of [
      'step.checkQuestion',
      'step.statutoryBasis',
      'result.formatLabel',
      'result.guidanceNote',
      'result.officialPortalName',
    ]) {
      assert.ok(panel.includes(kept), `authored data still rendered: ${kept}`);
    }
  });

  test('PA/HI precedent-inspector drafts are marked for Sim review, not approved', () => {
    const strings = source('lib/i18n/ui-strings.ts');
    assert.ok(
      strings.includes('TODO(Sim review): PA precedent-inspector draft translations'),
      'PA Sim-review marker',
    );
    assert.ok(
      strings.includes('TODO(Sim review): HI precedent-inspector draft translations'),
      'HI Sim-review marker',
    );
  });
});
