import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseJudgmentQuery,
  evaluateJudgmentQuery,
  wordsOf,
  normalizeCitation,
} from '@/lib/judgment-query';
import {
  J01_ARCHIVE_JUDGMENTS,
  J01_DRAFT_ARCHIVE_JUDGMENTS,
  findArchiveJudgmentBySlug,
  isDraftVerificationPending,
} from '@/lib/judgments-archive';
import { OFFICIAL_AUTHORITATIVE_SOURCES } from '@/lib/official-sources';

const doc = { title: 'Bail Matter', citation: '2024 SCC 123', text: 'Anticipatory bail protects liberty.' };
const asNode = (v: unknown) => v as Parameters<typeof evaluateJudgmentQuery>[0];
const asDoc = (v: unknown) => v as Parameters<typeof evaluateJudgmentQuery>[1];

describe('judgment-query fail-closed (infra-judgquery2)', () => {
  test('valid parsed queries still evaluate', () => {
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail AND NOT conviction'), doc), true);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('citation:"2024 SCC 123"'), doc), true);
  });

  test('malformed hand-built nodes never match, even under NOT', () => {
    const bad: unknown[] = [
      null, undefined, 42, 'bail', [],
      { kind: 'bogus', value: 'bail' },
      { kind: 'and', children: [] },
      { kind: 'or', children: [] },
      { kind: 'and', children: 'bail' },
      { kind: 'and', children: [{ kind: 'term', value: 'bail', prefix: false }, null] },
      { kind: 'term', value: '', prefix: true },
      { kind: 'term', value: 'bai', prefix: 'yes' },
      { kind: 'term', value: 'bai', prefix: 1 },
      { kind: 'term', value: 'bail' },
      { kind: 'term', value: 'BAIL', prefix: false },
      { kind: 'term', value: 'bail liberty', prefix: false },
      { kind: 'term', value: 42, prefix: false },
      { kind: 'phrase', words: [] },
      { kind: 'phrase', words: [''] },
      { kind: 'phrase', words: 'bail' },
      { kind: 'phrase', words: ['bail'], lastWordPrefix: 'yes' },
      { kind: 'proximity', left: 'bail', right: 'liberty', distance: 0 },
      { kind: 'proximity', left: 'bail', right: 'liberty', distance: -1 },
      { kind: 'proximity', left: 'bail', right: 'liberty', distance: 1.5 },
      { kind: 'proximity', left: 'bail', right: 'liberty', distance: Number.NaN },
      { kind: 'proximity', left: 'bail', right: 'liberty', distance: Number.POSITIVE_INFINITY },
      { kind: 'proximity', left: 'bail', right: 'liberty', distance: 51 },
      { kind: 'proximity', left: 'bail', right: 'liberty', distance: '3' },
      { kind: 'proximity', left: '', right: 'liberty', distance: 3, leftPrefix: true },
      { kind: 'proximity', left: 'bai', right: 'liberty', distance: 3, leftPrefix: 'yes' },
      { kind: 'citation', value: '' },
      { kind: 'citation', value: '!!!' },
      { kind: 'citation', value: '2024 SCC 123' },
      { kind: 'not' },
      { kind: 'not', child: null },
    ];
    for (const node of bad) {
      assert.equal(evaluateJudgmentQuery(asNode(node), doc), false, JSON.stringify(node));
      assert.equal(
        evaluateJudgmentQuery(asNode({ kind: 'not', child: node }), doc),
        false,
        `NOT ${JSON.stringify(node)}`,
      );
    }
    // Empty citation value must not match a punctuation-only doc citation.
    assert.equal(
      evaluateJudgmentQuery(asNode({ kind: 'citation', value: '' }), { text: 'bail', citation: '!!!' }),
      false,
    );
  });

  test('prototype-carried and accessor-carried node/doc values are rejected', () => {
    const protoNode = Object.create({ kind: 'term', value: 'bail', prefix: false });
    assert.equal(evaluateJudgmentQuery(asNode(protoNode), doc), false);
    const protoChild = { kind: 'and', children: [Object.create({ kind: 'term', value: 'bail', prefix: false })] };
    assert.equal(evaluateJudgmentQuery(asNode(protoChild), doc), false);

    let flips = 0;
    const flipping = { kind: 'term', prefix: false, get value() { flips++; return flips === 1 ? 'bail' : 'conviction'; } };
    assert.equal(evaluateJudgmentQuery(asNode(flipping), doc), false);
    const throwing = { kind: 'term', prefix: false, get value(): string { throw new Error('boom'); } };
    assert.equal(evaluateJudgmentQuery(asNode(throwing), doc), false);

    const protoDoc = Object.create({ text: 'bail' });
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail'), asDoc(protoDoc)), false);
    const getterDoc = { get text() { return 'bail'; } };
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail'), asDoc(getterDoc)), false);
  });

  test('malformed documents fail closed without coercion', () => {
    const q = parseJudgmentQuery('bail');
    for (const d of [null, undefined, 42, 'bail', [], { text: 42 }, { text: { toString: () => 'bail' } },
      { text: 'bail', title: 42 }, { text: 'bail', citation: 42 }, {}]) {
      assert.equal(evaluateJudgmentQuery(q, asDoc(d)), false, JSON.stringify(d));
    }
    // A NOT query must not turn a malformed document into a match.
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('NOT conviction'), asDoc(null)), false);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('NOT conviction'), asDoc({ text: 42 })), false);
  });

  test('deeply nested / oversized node trees fail closed, no stack overflow', () => {
    let node: unknown = { kind: 'term', value: 'bail', prefix: false };
    for (let i = 0; i < 5000; i++) node = { kind: 'not', child: node };
    assert.equal(evaluateJudgmentQuery(asNode(node), doc), false);
    const wide = { kind: 'or', children: Array.from({ length: 5000 }, () => ({ kind: 'term', value: 'bail', prefix: false })) };
    assert.equal(evaluateJudgmentQuery(asNode(wide), doc), false);
  });

  test('parser rejects non-strings, malformed NEAR, stray wildcards and control chars', () => {
    for (const input of [null, undefined, 42, ['bail'], { toString: () => 'bail' }, new String('bail')]) {
      assert.throws(() => parseJudgmentQuery(input as never), Error, String(input));
    }
    for (const q of [
      'bail NEAR/01 liberty', 'bail NEAR/+3 liberty', 'bail NEAR/3.0 liberty',
      'bail NEAR/3e1 liberty', 'bail NEAR/51 liberty', 'ba*il', '*bail', 'bail**',
      '"bail* liberty"', 'citation:"2024 SCC *"', 'bail\u0000liberty', 'bail\u0007',
    ]) {
      assert.throws(() => parseJudgmentQuery(q), Error, q);
    }
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('investig*'), { text: 'investigation' }), true);
  });

  test('wordsOf / normalizeCitation fail closed on non-strings', () => {
    assert.deepEqual(wordsOf(null as never), []);
    assert.deepEqual(wordsOf(42 as never), []);
    assert.equal(normalizeCitation(null as never), '');
    assert.equal(normalizeCitation({ toString: () => '2024 SCC 123' } as never), '');
  });
});

describe('judgments-archive / official-sources fail-closed (infra-judgquery2)', () => {
  test('archive constants are frozen; draft status cannot be flipped to published', () => {
    assert.ok(Object.isFrozen(J01_DRAFT_ARCHIVE_JUDGMENTS));
    assert.ok(Object.isFrozen(J01_ARCHIVE_JUDGMENTS));
    for (const j of J01_ARCHIVE_JUDGMENTS) {
      assert.ok(Object.isFrozen(j), j.slug);
      assert.ok(Object.isFrozen(j.statutes), j.slug);
      if (j.caseNumbers) assert.ok(Object.isFrozen(j.caseNumbers), j.slug);
    }
    const draft = J01_DRAFT_ARCHIVE_JUDGMENTS[0];
    assert.ok(draft);
    try { (draft as { status: string }).status = 'published'; } catch { /* frozen */ }
    try { (draft as { isSample: boolean }).isSample = true; } catch { /* frozen */ }
    try { (J01_ARCHIVE_JUDGMENTS as unknown[]).push({ slug: 'bogus', status: 'published' }); } catch { /* frozen */ }
    assert.equal(draft.status, 'draft');
    assert.equal(draft.isSample, false);
    assert.equal(findArchiveJudgmentBySlug('bogus'), null);
  });

  test('every draft official source is an https Supreme Court host; no Level A claim', () => {
    assert.ok(J01_DRAFT_ARCHIVE_JUDGMENTS.length >= 16);
    for (const j of J01_DRAFT_ARCHIVE_JUDGMENTS) {
      const pdf = new URL(j.pdfUrl ?? '');
      assert.equal(pdf.protocol, 'https:');
      assert.equal(pdf.hostname, 'api.sci.gov.in');
      const official = new URL(j.officialSourceUrl);
      assert.equal(official.protocol, 'https:');
      assert.ok(['api.sci.gov.in', 'www.sci.gov.in', 'sci.gov.in'].includes(official.hostname), j.officialSourceUrl);
      assert.equal(j.status, 'draft');
      assert.ok(!/level\s*a|officially verified/i.test(JSON.stringify(j)), j.slug);
    }
  });

  test('isDraftVerificationPending requires own exact draft + isSample false', () => {
    assert.equal(isDraftVerificationPending({ status: 'draft', isSample: false }), true);
    const bad: unknown[] = [
      null, undefined, 42, 'draft', [],
      { status: 'published', isSample: false },
      { status: 'Draft', isSample: false },
      { status: 'draft', isSample: 'false' },
      { status: 'draft', isSample: 0 },
      { status: 'draft' },
      Object.create({ status: 'draft', isSample: false }),
      { get status() { return 'draft'; }, isSample: false },
      { status: 'draft', get isSample() { return false; } },
    ];
    for (const v of bad) {
      assert.equal(isDraftVerificationPending(v as never), false, JSON.stringify(v));
    }
  });

  test('findArchiveJudgmentBySlug rejects non-string / coerced slugs', () => {
    const slug = J01_DRAFT_ARCHIVE_JUDGMENTS[0]?.slug ?? '';
    assert.ok(slug);
    assert.equal(findArchiveJudgmentBySlug(slug)?.slug, slug);
    for (const v of [null, undefined, 42, '', ` ${slug}`, slug.toUpperCase(), { toString: () => slug }, [slug]]) {
      assert.equal(findArchiveJudgmentBySlug(v as never), null, String(v));
    }
  });

  test('official authoritative sources are frozen against bogus-source injection', () => {
    assert.ok(Object.isFrozen(OFFICIAL_AUTHORITATIVE_SOURCES));
    for (const s of OFFICIAL_AUTHORITATIVE_SOURCES) {
      assert.ok(Object.isFrozen(s), s.name);
      assert.equal(new URL(s.url).protocol, 'https:');
    }
    const before = OFFICIAL_AUTHORITATIVE_SOURCES.length;
    try {
      (OFFICIAL_AUTHORITATIVE_SOURCES as unknown[]).push({ name: 'Bogus Official', url: 'https://evil.example/' });
    } catch { /* frozen */ }
    try { (OFFICIAL_AUTHORITATIVE_SOURCES[0] as { url: string }).url = 'https://evil.example/'; } catch { /* frozen */ }
    assert.equal(OFFICIAL_AUTHORITATIVE_SOURCES.length, before);
    assert.ok(!OFFICIAL_AUTHORITATIVE_SOURCES.some((s) => s.url.includes('evil.example')));
  });
});
