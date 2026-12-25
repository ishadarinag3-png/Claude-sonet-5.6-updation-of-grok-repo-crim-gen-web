import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const rules = read('firestore.rules');
const ci = read('.github/workflows/clpav4-quality.yml');
const emulator = read('tests/firestore-rules/rules.test.mjs');

function block(marker: string): string {
  const start = rules.indexOf(marker);
  assert.ok(start >= 0, `missing ${marker}`);
  const open = rules.indexOf('{', start + marker.length);
  let depth = 0;
  for (let i = open; i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    if (rules[i] === '}' && --depth === 0) return rules.slice(start, i + 1);
  }
  throw new Error(`unclosed ${marker}`);
}

describe('emulator/rules CI proof hardening', () => {
  it('CI runs emulator proof on PRs and Monkey/Muse branches, not only clpav4', () => {
    assert.match(ci, /pull_request:/);
    assert.match(ci, /'muse\/\*\*'/);
    assert.match(ci, /'monkey\/\*\*'/);
    assert.match(ci, /demo-clpa-rules/);
    assert.match(ci, /node --test tests\/firestore-rules\/rules\.test\.mjs/);
  });

  it('reviewer identity cannot be forged at create on editorial collections', () => {
    for (const marker of [
      'match /precedents/{precedentId}',
      'match /studyChangeNotices/{noticeId}',
      'match /contentRevisions/{revisionId}',
    ]) {
      const b = block(marker);
      const create = b.slice(b.indexOf('allow create'), b.indexOf('allow update'));
      assert.match(
        create,
        /reviewerUid.*request\.auth\.uid|hasNoForgedReviewer/,
        `${marker} create must bind reviewerUid to caller`,
      );
    }
  });

  it('official/pdf URLs on judgments and precedents are https-only when present', () => {
    for (const fn of ['function isValidJudgment(data)', 'function isValidPrecedentRecord(data, precedentId)']) {
      const b = block(fn);
      assert.match(b, /isOptionalHttpsUrl\(data, 'official(Source)?Url'\)/, fn);
      assert.match(b, /isOptionalHttpsUrl\(data, 'pdfUrl'\)/, fn);
    }
  });

  it('emulator suite covers delegated draft/publish and commercial server-only docs', () => {
    for (const needle of [
      'delegated draft-only: judgments/courses/roadmap',
      'delegated cannot publish precedent/study notice/content revision/intake',
      'commercial docs server-written only',
      'reviewer forgery at create denied',
    ]) assert.ok(emulator.includes(needle), needle);
  });
});
