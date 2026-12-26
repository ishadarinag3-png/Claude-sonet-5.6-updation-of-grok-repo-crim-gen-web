import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { LEARNING_BENCH_STEPS } from '@/lib/development-roadmap';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// EvidenceLearningBench (home evidence spotlight) chrome only: image alt,
// figure caption, habit note, title, intro, four step titles/questions and
// footer note. Step hrefs and PA subtitles stay in LEARNING_BENCH_STEPS;
// artwork, links and Roman design unchanged. PA/HI drafts for Sim review.
describe('Evidence learning bench chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').evidenceLearningBench, {
      imageAlt:
        'Educational illustration of a forensic workbench with anonymised evidence containers and seal verification notes.',
      figureCaption:
        'Fictional evidence setting · Original Academy educational illustration (CLPA-IND-003). No real case exhibits.',
      habitNote:
        'A useful habit: separate what you can observe in an exhibit from what someone alleges and what still requires verification.',
      title: 'Evidence review study bench',
      intro:
        'Work through a fictional file using four linked study tasks. This is a learning checklist, not a statutory sequence or verified local court procedure.',
      step1Title: 'Identify the record',
      step1Question: 'Which document or exhibit is being relied on, and what is missing?',
      step2Title: 'Compare the accounts',
      step2Question:
        'Do the fictional FIR, statements and other records agree? Mark the precise difference.',
      step3Title: 'Check the governing law',
      step3Question:
        'Which statute, version and source need checking before drawing a conclusion?',
      step4Title: 'Rehearse the argument',
      step4Question:
        'Can you explain the record, its limits and unresolved questions in a fictional hearing?',
      footerNote:
        'Study only · All linked scenarios remain draft; use reviewed official sources before practical reliance.',
    });
    // EN step copy still matches the canonical roadmap step data.
    const en = getUiStrings('en').evidenceLearningBench;
    const titles = [en.step1Title, en.step2Title, en.step3Title, en.step4Title];
    const questions = [en.step1Question, en.step2Question, en.step3Question, en.step4Question];
    assert.deepEqual(titles, LEARNING_BENCH_STEPS.map((step) => step.title));
    assert.deepEqual(questions, LEARNING_BENCH_STEPS.map((step) => step.question));
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').evidenceLearningBench, 'evidenceLearningBench'));
    assert.equal(en.size, 14);
    for (const [locale, script] of [
      ['pa', GURMUKHI],
      ['hi', DEVANAGARI],
    ] as const) {
      const localised = new Map(
        flatten(getUiStrings(locale).evidenceLearningBench, 'evidenceLearningBench'),
      );
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
      }
      // Artwork registration code survives translation in the caption.
      assert.match(localised.get('evidenceLearningBench.figureCaption') ?? '', /CLPA-IND-003/);
    }
    // Bilingual mode keeps EN chrome (with its PA subtitle lines), as elsewhere.
    assert.deepEqual(
      getUiStrings('bilingual').evidenceLearningBench,
      getUiStrings('en').evidenceLearningBench,
    );
  });

  test('bench routes chrome through ui-strings, no hardcoded English left', () => {
    const view = source('components/home/EvidenceLearningBench.tsx');
    assert.match(view, /getUiStrings\(language\)\.evidenceLearningBench/);
    assert.match(view, /useAcademy\(\)/);
    for (const hardcoded of [
      'Educational illustration of a forensic workbench',
      'Fictional evidence setting',
      'A useful habit',
      'Evidence review study bench',
      'Work through a fictional file',
      'Study only · All linked scenarios',
      'step.title',
      'step.question',
    ]) {
      assert.ok(!view.includes(hardcoded), `EvidenceLearningBench.tsx still hardcodes: ${hardcoded}`);
    }
    // Preserved: artwork, step hrefs, PA subtitle lines (en/bilingual only,
    // so PA/HI titles are not duplicated), aria wiring and draft caution.
    assert.match(view, /forensic_evidence_lab_1797235433043\.jpg/);
    assert.match(view, /href=\{step\.href\}/);
    assert.match(view, /step\.pa/);
    assert.match(view, /aria-labelledby="evidence-learning-bench-title"/);
    assert.match(source('lib/i18n/ui-strings.ts'), /No real case exhibits/);
  });
});
