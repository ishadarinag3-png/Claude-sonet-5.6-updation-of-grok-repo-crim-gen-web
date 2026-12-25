import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJudgmentQuery, evaluateJudgmentQuery } from '@/lib/judgment-query';

const doc = { title: 'Synthetic Bail Matter', citation: '2024 SCC 123', text: 'Anticipatory bail protects personal liberty. Custody was not required for investigation.' };

describe('judgment query parser (synthetic infrastructure)', () => {
  test('boolean AND OR NOT parentheses and implicit AND', () => {
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail AND liberty'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail custody'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('(murder OR bail) AND NOT conviction'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail AND conviction'), doc), false);
  });
  test('phrase exact order', () => {
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('"personal liberty"'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('"liberty personal"'), doc), false);
  });
  test('proximity NEAR/n', () => {
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail NEAR/3 liberty'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail NEAR/1 liberty'), doc), false);
  });
  test('citation exact normalized, not substring', () => {
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('citation:"2024 SCC 123"'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('citation:"2024 SCC 12"'), doc), false);
  });
  test('prefix wildcard', () => {
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('investig*'), doc), true);
  });
  test('punctuation-bearing terms match the indexed words', () => {
    const punct = { title: 'Synthetic', citation: '[2099] 1 S.C.R. 1', text: 'Anticipatory bail, under section-482 Cr.P.C., protects personal liberty.' };
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail,'), punct), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('section-482'), punct), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('section-483'), punct), false);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('cr.p.c.'), punct), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('personal-liberty'), punct), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('liberty-personal'), punct), false);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('section-48*'), punct), true);
  });
  test('Punjabi and Hindi terms and phrases match whole words', () => {
    const indic = { title: 'Synthetic', text: 'ਜ਼ਮਾਨਤ ਮਿਲੀ। ज़मानत मिली।' };
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('ਜ਼ਮਾਨਤ'), indic), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('"ਜ਼ਮਾਨਤ ਮਿਲੀ"'), indic), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('"ਮਿਲੀ ਜ਼ਮਾਨਤ"'), indic), false);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('ज़मानत'), indic), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('ਜ਼ਮਾਨਤ AND NOT custody'), indic), true);
  });
  test('citation exact matching equates dotted and undotted abbreviations only', () => {
    const dotted = { title: 'Synthetic', citation: '[2099] 1 S.C.R. 1', text: 'bail' };
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('citation:"2099 1 SCR 1"'), dotted), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('citation:"2099 1 S C R 1"'), dotted), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('citation:"2099 1 SCR 2"'), dotted), false);
    // Single digits are never merged: 1 2 is not 12.
    const digits = { title: 'Synthetic', citation: '2099 1 2', text: 'bail' };
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('citation:"2099 12"'), digits), false);
  });
  test('proximity honours prefix wildcards on either side', () => {
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('anticip* NEAR/3 bail'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail NEAR/3 liber*'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('anticip* NEAR/3 custody'), doc), false);
  });
  test('invalid queries fail closed with errors', () => {
    for (const q of ['', '"unterminated', '(bail', 'bail AND', 'bail NEAR/0 liberty', 'bail NEAR/x liberty', 'citation:""', '"!!!"', '!!!', 'citation:"!!!"', '*']) {
      assert.throws(() => parseJudgmentQuery(q), Error, q);
    }
  });
});
