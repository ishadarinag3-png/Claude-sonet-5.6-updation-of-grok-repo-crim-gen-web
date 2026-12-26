import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// Advanced-practice progress + private study-timer widgets (advanced
// practice index/phase/chapter pages) chrome only: buttons, count line,
// privacy/timer notes and storage errors. Exercise content, localStorage
// keys and timing behaviour unchanged. PA/HI drafts for Sim review.
describe('Advanced-practice progress/timer widget chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').advancedPracticeWidgets, {
      practisedUndo: 'Practised ✓ — undo',
      markPractised: 'Mark exercise practised · ਅਭਿਆਸ ਕੀਤਾ',
      markedSuffix: 'practice exercises marked on this device',
      clearHistory: 'Clear device history',
      progressPrivacyNote:
        'Optional anonymous exercise IDs only. Shared-device history, separate from account progress and owner acceptance. No answers or case files saved.',
      storageUnavailable: 'Device storage unavailable.',
      clearHistoryError: 'Could not clear device history.',
      timerTitle: 'Private device study timer',
      optIn: 'Opt in',
      today: 'Today',
      last7Days: 'Last 7 days',
      streak: 'Streak',
      streakDays: '{count} days',
      timerNote:
        'Approximate active practice time in 15-second intervals; IST calendar. Only counts after interaction on focused phase/chapter pages, stops after inactivity, deduplicates overlapping buckets. Last 35 days, this device only. No account sync or remote analytics.',
      clearTimer: 'Clear and turn off timer',
      clearTimerError: 'Could not clear device time',
      timerNotRecordedError: 'Device storage unavailable. Time was not recorded.',
    });
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').advancedPracticeWidgets, 'advancedPracticeWidgets'));
    assert.equal(en.size, 17);
    for (const [locale, script] of [
      ['pa', GURMUKHI],
      ['hi', DEVANAGARI],
    ] as const) {
      const localised = new Map(
        flatten(getUiStrings(locale).advancedPracticeWidgets, 'advancedPracticeWidgets'),
      );
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
        const placeholders = (text: string) =>
          [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
        assert.deepEqual(placeholders(value), placeholders(en.get(key) ?? ''), `${locale}.${key} placeholders`);
      }
    }
    // Bilingual mode keeps EN chrome (incl. its Gurmukhi suffix), as elsewhere.
    assert.deepEqual(
      getUiStrings('bilingual').advancedPracticeWidgets,
      getUiStrings('en').advancedPracticeWidgets,
    );
  });

  test('widgets route chrome through ui-strings, no hardcoded English left', () => {
    for (const rel of [
      'components/advanced-practice/Progress.tsx',
      'components/advanced-practice/StudyTime.tsx',
    ]) {
      const text = source(rel);
      assert.match(text, /getUiStrings\(language\)\.advancedPracticeWidgets/, rel);
      assert.match(text, /useAcademy\(\)/, rel);
    }
    const progress = source('components/advanced-practice/Progress.tsx');
    for (const hardcoded of [
      'Practised ✓ — undo',
      'Mark exercise practised',
      'practice exercises marked on this device',
      'Clear device history',
      'Optional anonymous exercise IDs only',
      'Device storage unavailable',
      'Could not clear device history',
    ]) {
      assert.ok(!progress.includes(hardcoded), `Progress.tsx still hardcodes: ${hardcoded}`);
    }
    const timer = source('components/advanced-practice/StudyTime.tsx');
    for (const hardcoded of [
      'Private device study timer',
      'Last 7 days',
      'Approximate active practice time',
      'Clear and turn off timer',
      'Could not clear device time',
      'Time was not recorded',
      "'Today'",
      "'Streak'",
      ' days',
    ]) {
      assert.ok(!timer.includes(hardcoded), `StudyTime.tsx still hardcodes: ${hardcoded}`);
    }
    // Behaviour preserved: same storage keys, error role, aria-pressed.
    assert.match(progress, /clpa-advanced-practice-v1/);
    assert.match(progress, /aria-pressed=\{done\}/);
    assert.match(timer, /clpa-advanced-time-enabled/);
    assert.match(timer, /clpa-advanced-time-buckets/);
  });
});
