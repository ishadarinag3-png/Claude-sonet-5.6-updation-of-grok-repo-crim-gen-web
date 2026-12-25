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
  test('invalid queries fail closed with errors', () => {
    for (const q of ['', '"unterminated', '(bail', 'bail AND', 'bail NEAR/0 liberty', 'bail NEAR/x liberty', 'citation:""']) {
      assert.throws(() => parseJudgmentQuery(q));
    }
  });
});
