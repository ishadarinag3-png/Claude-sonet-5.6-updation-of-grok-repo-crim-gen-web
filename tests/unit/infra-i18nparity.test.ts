import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { verifyUtf8ScriptIntegrity } from '@/lib/i18n/config';

// Residual i18n parity guard (monkey/infra-i18nparity, base c55462c).
// Complements i18n-chrome-parity (key sets / script presence / English
// fallback) with placeholder, digit, Latin-sentence, wrong-script and
// whitespace parity across the full 698-key dictionary. PA/HI copy remains
// draft pending Sim naturalness review; nothing here claims sign-off.

const flatten = (value: unknown, prefix = ''): [string, string][] => {
  if (typeof value === 'string') return [[prefix, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    flatten(child, prefix ? `${prefix}.${key}` : key),
  );
};

const en = new Map(flatten(getUiStrings('en')));
const pa = new Map(flatten(getUiStrings('pa')));
const hi = new Map(flatten(getUiStrings('hi')));
const locales = [
  ['pa', pa],
  ['hi', hi],
] as const;

// Brand name and credit line intentionally stay in English in every locale
// (Roman brand identity preserved; see i18n-chrome-parity).
const ENGLISH_BY_DESIGN = new Set(['brandTitle', 'credit']);
// Sentence fragments joined around inline citation examples in the client.
const FRAGMENT_WHITESPACE = new Set(['precedentInspector.introBetween']);
// Keys that intentionally show the other language's script as a search /
// language-name example (e.g. हिन्दी inside PA copy, ਪੰਜਾਬੀ inside HI copy).
const PA_DEVANAGARI_EXAMPLES = new Set([
  'sharedChrome.dialog.globalSearchDescription',
  'judgmentsArchive.advanced.fields.headnote',
  'judgmentsArchive.advanced.fields.headnotePlaceholder',
  'settings.languageBody',
]);
const HI_GURMUKHI_EXAMPLES = new Set([
  'practiceHub.crossAcademyHeading',
  'practiceHub.noMatchHint',
  'sharedChrome.dialog.globalSearchDescription',
  'sharedChrome.dialog.globalSearchPlaceholder',
  'judgmentsArchive.advanced.fields.headnote',
  'judgmentsArchive.advanced.fields.headnotePlaceholder',
  'settings.languageBody',
]);
// Devanagari letters excluding the shared danda punctuation U+0964/U+0965,
// which also terminates Gurmukhi sentences and proves nothing about script.
const DEVANAGARI_LETTER = /[\u0900-\u0963\u0966-\u097F]/;
const GURMUKHI = /[\u0A00-\u0A7F]/;

describe('ui-strings residual parity (infra-i18nparity)', () => {
  test('full dictionary: equal key counts, no empty or stray-whitespace values', () => {
    assert.ok(en.size > 600, `dictionary size ${en.size}`);
    for (const [locale, map] of locales) {
      assert.equal(map.size, en.size, `${locale} key count`);
      assert.deepEqual([...map.keys()].sort(), [...en.keys()].sort(), `${locale} keys`);
    }
    for (const [locale, map] of [['en', en], ...locales] as const) {
      for (const [key, value] of map) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty/whitespace-only`);
        if (!FRAGMENT_WHITESPACE.has(key)) {
          assert.equal(value, value.trim(), `${locale}.${key} leading/trailing whitespace`);
        }
        assert.equal(value, value.normalize('NFC'), `${locale}.${key} not NFC`);
        assert.doesNotMatch(value, /[\uFFFD\u200B-\u200F\u202A-\u202E\uFEFF]/, `${locale}.${key} control/zw`);
      }
    }
  });

  test('PA/HI differ from EN and from each other except brand/credit by design', () => {
    for (const [key, value] of en) {
      if (ENGLISH_BY_DESIGN.has(key)) continue;
      assert.notEqual(pa.get(key), value, `pa.${key} is English copy`);
      assert.notEqual(hi.get(key), value, `hi.${key} is English copy`);
      assert.notEqual(pa.get(key), hi.get(key), `pa/hi.${key} identical`);
    }
  });

  test('placeholder/token multiset parity for every key', () => {
    const tokens = (s: string) =>
      (s.match(/\{[^}]+\}|%[sdif%]|\$\{[^}]+\}/g) ?? []).sort().join(',');
    let withTokens = 0;
    for (const [key, value] of en) {
      if (tokens(value)) withTokens += 1;
      for (const [locale, map] of locales) {
        assert.equal(tokens(map.get(key) ?? ''), tokens(value), `${locale}.${key} tokens`);
      }
    }
    assert.ok(withTokens >= 20, `placeholder-bearing keys ${withTokens}`);
  });

  test('digit multiset parity (order may follow local word order)', () => {
    const digits = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).sort().join(',');
    for (const [key, value] of en) {
      for (const [locale, map] of locales) {
        assert.equal(digits(map.get(key) ?? ''), digits(value), `${locale}.${key} digits`);
      }
    }
  });

  test('no untranslated Latin sentences in PA/HI beyond the brand phrase', () => {
    const latinSentence = /[A-Za-z]{2,}(?:\s+[A-Za-z]{2,}){3,}/;
    for (const [locale, map] of locales) {
      for (const [key, value] of map) {
        if (key === 'brandTitle' || key === 'chrome.brandHomeAria') continue;
        assert.doesNotMatch(value, latinSentence, `${locale}.${key} Latin sentence: ${value}`);
      }
    }
  });

  test('wrong-script contamination only in allowlisted cross-script examples', () => {
    for (const [key, value] of pa) {
      if (PA_DEVANAGARI_EXAMPLES.has(key)) {
        assert.match(value, DEVANAGARI_LETTER, `pa.${key} allowlist stale`);
      } else {
        assert.doesNotMatch(value, DEVANAGARI_LETTER, `pa.${key} contains Devanagari`);
      }
    }
    for (const [key, value] of hi) {
      if (HI_GURMUKHI_EXAMPLES.has(key)) {
        assert.match(value, GURMUKHI, `hi.${key} allowlist stale`);
      } else {
        assert.doesNotMatch(value, GURMUKHI, `hi.${key} contains Gurmukhi`);
      }
    }
  });

  test('script integrity: shared danda does not prove Devanagari', () => {
    // A Punjabi sentence ending in danda (U+0964) is not Hindi.
    assert.equal(verifyUtf8ScriptIntegrity('ਕਾਨੂੰਨ ਸਿੱਖੋ।', 'Devanagari'), false);
    assert.equal(verifyUtf8ScriptIntegrity('ਕਾਨੂੰਨ ਸਿੱਖੋ।', 'Gurmukhi'), true);
    assert.equal(verifyUtf8ScriptIntegrity('।', 'Devanagari'), false);
    assert.equal(verifyUtf8ScriptIntegrity('कानून सीखो।', 'Devanagari'), true);
    assert.equal(verifyUtf8ScriptIntegrity('कानून सीखो।', 'Gurmukhi'), false);
  });
});
