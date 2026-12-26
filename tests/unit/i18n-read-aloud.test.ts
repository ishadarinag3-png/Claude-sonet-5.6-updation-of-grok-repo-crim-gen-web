import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// ReadAloudButton (shared by course stage panels, bilingual-audio parity
// panel and advanced tutor) chrome only: transport buttons, speed control,
// aria labels and the aria-live status line. Narration segment text stays
// as authored by callers; a caller-supplied `label` prop still overrides
// the localised default label. PA/HI are drafts for Sim review, not approved.
describe('Read-aloud control chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').readAloud, {
      defaultLabel: 'Read aloud',
      controlsAria: '{label} controls (local browser speech only)',
      play: 'Play',
      resume: 'Resume',
      pause: 'Pause',
      stop: 'Stop',
      speed: 'Speed',
      rateAria: 'Read-aloud speech rate',
      playAria: 'Play {label}',
      resumeAria: 'Resume {label}',
      pauseAria: 'Pause {label}',
      stopAria: 'Stop {label}',
      statusReady: 'Ready for local read-aloud.',
      statusStoppedSelection: 'Read-aloud stopped because the selection changed.',
      statusUnavailable:
        'Read-aloud unavailable: this browser does not support local speechSynthesis. The text remains readable on screen.',
      statusResumed: 'Resumed local read-aloud.',
      statusNoScript: 'No narration script selected.',
      statusFinished: 'Local read-aloud finished.',
      statusError:
        'Local read-aloud could not play on this device. The text remains readable on screen.',
      statusPlaying:
        'Playing local read-aloud at {rate}x via browser speechSynthesis (no external TTS).',
      statusPaused: 'Local read-aloud paused.',
      statusStopped: 'Local read-aloud stopped.',
      fallback:
        'Read-aloud is unavailable in this browser (local speechSynthesis not supported). Please read the text on screen.',
      stageLabel: 'Listen to Stage (Local)',
      selectedNarrationLabel: 'selected narration',
      socraticPromptLabel: 'Socratic prompt',
      readTermLabel: 'Read {term}',
    });
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').readAloud, 'readAloud'));
    assert.equal(en.size, 27);
    for (const [locale, script] of [
      ['pa', GURMUKHI],
      ['hi', DEVANAGARI],
    ] as const) {
      const localised = new Map(
        flatten(getUiStrings(locale).readAloud, 'readAloud'),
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
      getUiStrings('en').readAloud.statusPlaying.replace('{rate}', '1.00'),
      'Playing local read-aloud at 1.00x via browser speechSynthesis (no external TTS).',
    );
    assert.equal(
      getUiStrings('en').readAloud.playAria.replace('{label}', 'Read aloud'),
      'Play Read aloud',
    );
    assert.equal(
      getUiStrings('en').readAloud.readTermLabel.replace('{term}', 'Anticipatory Bail'),
      'Read Anticipatory Bail',
    );
  });

  test('button is wired through ui-strings with no residual chrome literals', () => {
    const button = source('components/accessibility/ReadAloudButton.tsx');
    assert.ok(button.includes("from '@/lib/i18n/ui-strings'"), 'imports ui-strings');
    assert.ok(button.includes('readAloud'), 'resolves readAloud strings');
    assert.ok(button.includes('useAcademy'), 'reads language from AcademyProvider');
    const residuals = [
      "'Read aloud'",
      'controls (local browser speech only)',
      "'Resume' : 'Play'",
      'Pause\n',
      'Stop\n',
      '<span>Speed</span>',
      'Read-aloud speech rate',
      'Ready for local read-aloud.',
      'stopped because the selection changed',
      'does not support local speechSynthesis',
      'Resumed local read-aloud.',
      'No narration script selected.',
      'Local read-aloud finished.',
      'could not play on this device',
      'Playing local read-aloud at',
      'Local read-aloud paused.',
      'Local read-aloud stopped.',
      'is unavailable in this browser',
    ];
    for (const literal of residuals) {
      assert.ok(!button.includes(literal), `residual hardcoded chrome: ${literal}`);
    }
    // Authored narration data and local-only speech behaviour stay wired.
    for (const kept of ['segment.text', 'segment.lang', 'speechSynthesis']) {
      assert.ok(button.includes(kept), `behaviour still present: ${kept}`);
    }
  });

  test('PA/HI read-aloud drafts are marked for Sim review, not approved', () => {
    const strings = source('lib/i18n/ui-strings.ts');
    assert.ok(
      strings.includes('TODO(Sim review): PA read-aloud draft translations'),
      'PA Sim-review marker',
    );
    assert.ok(
      strings.includes('TODO(Sim review): HI read-aloud draft translations'),
      'HI Sim-review marker',
    );
  });

  test('caller-passed label props are localised, no English label literals remain', () => {
    const stagePanels = [
      'components/courses/Phase11ComplaintJourneyPanel.tsx',
      'components/courses/Phase12CustodyBailOfficesPanel.tsx',
      'components/courses/Phase13MedicalForensicRecordsPanel.tsx',
      'components/courses/Phase14ExhibitsElectronicEvidencePanel.tsx',
      'components/courses/Phase15TrialAdvocacyPanel.tsx',
      'components/courses/Phase16VigilanceNdpsArmsPanel.tsx',
      'components/courses/Phase17MatrimonialProtectiveRemediesPanel.tsx',
    ];
    for (const rel of stagePanels) {
      const src = source(rel);
      assert.ok(src.includes("from '@/lib/i18n/ui-strings'"), `${rel} imports ui-strings`);
      assert.ok(src.includes('readAloud.stageLabel'), `${rel} uses stageLabel`);
      assert.ok(!src.includes('Listen to Stage (Local)'), `${rel} residual stage label`);
    }
    const parity = source('components/digests/BilingualAudioParityPanel.tsx');
    assert.ok(parity.includes('readAloud.selectedNarrationLabel'), 'parity uses selectedNarrationLabel');
    assert.ok(!parity.includes('label="selected narration"'), 'parity residual label');
    const tutor = source('components/tutor/AdvancedLegalTutorPanel.tsx');
    assert.ok(tutor.includes('readAloudStrings.socraticPromptLabel'), 'tutor uses socraticPromptLabel');
    assert.ok(tutor.includes('readAloudStrings.readTermLabel'), 'tutor uses readTermLabel');
    assert.ok(!tutor.includes('label="Socratic prompt"'), 'tutor residual socratic label');
    assert.ok(!tutor.includes('label={`Read ${entry.term.en}`}'), 'tutor residual term label');
  });
});
