import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCorpusFreeze,
  hashCorpusText,
  type CorpusFreezeManifest,
  type CorpusRecordInput,
} from '../../lib/corpus-freeze.server';
import { verifyRagProvenance } from '../../lib/rag-provenance.server';

// Synthetic fixtures only. Gate 0 is open, real Level A is 0, the
// provider stays OFF and nothing here is wired to a route or live AI.
const CANON_B = 'Alpha synthetic passage. Beta synthetic passage.';
const CANON_C = 'Gamma synthetic passage only.';
const CANON_A = 'Synthetic level A passage.';
const CANON_D = 'Synthetic quarantined passage SECRET-D-TEXT.';
const RECORDS: CorpusRecordInput[] = [
  { id: 'syn-b-1', level: 'B', text: CANON_B, chunkCount: 2 },
  { id: 'syn-c-1', level: 'C', text: CANON_C, chunkCount: 1 },
  { id: 'syn-a-1', level: 'A', text: CANON_A, chunkCount: 1 },
  { id: 'syn-d-1', level: 'D', text: CANON_D, chunkCount: 1 },
];

function manifest(records: CorpusRecordInput[] = RECORDS): CorpusFreezeManifest {
  return buildCorpusFreeze({
    corpusId: 'synthetic-provenance-v1',
    frozenAt: '2026-12-26T00:00:00.000Z',
    records,
  });
}

function chunk(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chunkId: 'chunk-b-1',
    caseId: 'syn-b-1',
    authenticationLevel: 'B',
    text: 'Alpha synthetic passage.',
    canonicalText: CANON_B,
    charStart: 0,
    charEnd: 24,
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { provider: 'off', manifest: manifest(), chunks: [chunk()], ...overrides };
}

function reasons(result: ReturnType<typeof verifyRagProvenance>): string[] {
  return [...result.reasons, ...result.chunks.flatMap((c) => c.reasons)];
}

describe('RAG provenance binding to corpus-freeze manifest', () => {
  it('binds B and C chunks, including two chunks of one case, counts only', () => {
    const result = verifyRagProvenance(input({
      chunks: [
        chunk(),
        chunk({ chunkId: 'chunk-b-2', text: 'Beta synthetic passage.', charStart: 25, charEnd: 48 }),
        chunk({
          chunkId: 'chunk-c-1', caseId: 'syn-c-1', authenticationLevel: 'C',
          text: CANON_C, canonicalText: CANON_C, charStart: 0, charEnd: CANON_C.length,
        }),
      ],
    }));
    assert.equal(result.status, 'bound');
    assert.deepEqual(result.reasons, []);
    assert.deepEqual(result.counts, {
      totalChunks: 3, boundChunks: 3, rejectedChunks: 0,
      distinctBoundCases: 2, manifestEntries: 4,
      boundLevelA: 0, boundLevelB: 2, boundLevelC: 1,
      officialVerifiedBadgeCount: 0,
    });
    assert.equal(result.provider, 'off');
    assert.equal(result.gate0, 'open');
    assert.equal(result.commercialUse, false);
    assert.ok(result.chunks.every((c) => c.status === 'bound' && c.officialVerifiedBadge === false));
    const serialised = JSON.stringify(result);
    for (const leaked of [CANON_B, CANON_C, 'syn-b-1', 'chunk-b-1', hashCorpusText(CANON_B)]) {
      assert.ok(!serialised.includes(leaked), `output must not echo ${leaked}`);
    }
    assert.equal(Object.isFrozen(result), true);
  });

  it('synthetic Level A binds but never earns the official-verified badge', () => {
    // Badge is Level-A-only AND requires a manifest that allows it;
    // a synthetic Gate-0-open manifest never does (real Level A is 0).
    const result = verifyRagProvenance(input({
      chunks: [chunk({
        chunkId: 'chunk-a-1', caseId: 'syn-a-1', authenticationLevel: 'A',
        text: CANON_A, canonicalText: CANON_A, charStart: 0, charEnd: CANON_A.length,
      })],
    }));
    assert.equal(result.status, 'bound');
    assert.equal(result.counts.boundLevelA, 1);
    assert.equal(result.chunks[0].officialVerifiedBadge, false);
    assert.equal(result.counts.officialVerifiedBadgeCount, 0);
  });

  it('accepts level / char_start aliases only when they do not conflict', () => {
    const ok = verifyRagProvenance(input({
      chunks: [{
        chunkId: 'chunk-b-1', caseId: 'syn-b-1', level: 'B',
        text: 'Alpha synthetic passage.', canonicalText: CANON_B,
        char_start: 0, char_end: 24,
      }],
    }));
    assert.equal(ok.status, 'bound');
    const conflict = verifyRagProvenance(input({
      chunks: [chunk({ level: 'A' })],
    }));
    assert.equal(conflict.status, 'rejected');
    assert.ok(reasons(conflict).includes('MALFORMED_CHUNK'));
    const offsetConflict = verifyRagProvenance(input({
      chunks: [chunk({ char_start: 1 })],
    }));
    assert.equal(offsetConflict.status, 'rejected');
    assert.ok(reasons(offsetConflict).includes('MALFORMED_CHUNK'));
  });

  it('binds Gurmukhi + astral text by code-point offsets, not UTF-16 units', () => {
    // cp: [0..5]=ਪੰਜਾਬੀ(6cp) space emoji space bail ; 'bail' is cp [9,13)
    const canonical = '\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40 \u{1F600} bail end';
    const m = manifest([{ id: 'syn-b-uni', level: 'B', text: canonical, chunkCount: 1 }]);
    const result = verifyRagProvenance({
      provider: 'off', manifest: m,
      chunks: [chunk({
        chunkId: 'chunk-uni', caseId: 'syn-b-uni', text: 'bail',
        canonicalText: canonical, charStart: 9, charEnd: 13,
      })],
    });
    assert.equal(result.status, 'bound');
    // UTF-16 indices for the same span would be [10,14): must reject.
    const utf16 = verifyRagProvenance({
      provider: 'off', manifest: m,
      chunks: [chunk({
        chunkId: 'chunk-uni', caseId: 'syn-b-uni', text: 'bail',
        canonicalText: canonical, charStart: 10, charEnd: 14,
      })],
    });
    assert.equal(utf16.status, 'rejected');
    assert.ok(reasons(utf16).includes('CHUNK_OFFSET_MISMATCH'));
  });

  it('rejects unknown caseId and duplicate manifest caseId (exactly-once)', () => {
    const unknown = verifyRagProvenance(input({ chunks: [chunk({ caseId: 'syn-missing' })] }));
    assert.equal(unknown.status, 'rejected');
    assert.ok(reasons(unknown).includes('UNKNOWN_CASE_ID'));
    assert.equal(unknown.counts.boundChunks, 0);

    const dup = manifest();
    const tampered = { ...dup, entries: [...dup.entries, dup.entries[0]] };
    const result = verifyRagProvenance(input({ manifest: tampered }));
    assert.equal(result.status, 'rejected');
    assert.ok(reasons(result).includes('DUPLICATE_MANIFEST_CASE_ID'));
    assert.ok(reasons(result).includes('MANIFEST_INVALID'));
  });

  it('rejects level mismatch, including claiming A for a B entry', () => {
    for (const claimed of ['A', 'C', 'D']) {
      const result = verifyRagProvenance(input({
        chunks: [chunk({ authenticationLevel: claimed })],
      }));
      assert.equal(result.status, 'rejected', claimed);
      assert.ok(reasons(result).includes('LEVEL_MISMATCH'), claimed);
      assert.equal(result.chunks[0].officialVerifiedBadge, false);
    }
  });

  it('rejects canonical text whose hash differs from the manifest entry', () => {
    const tamperedCanonical = 'Alpha synthetic passage. Beta synthetic passage!';
    const result = verifyRagProvenance(input({
      chunks: [chunk({ canonicalText: tamperedCanonical })],
    }));
    assert.equal(result.status, 'rejected');
    assert.ok(reasons(result).includes('CANONICAL_HASH_MISMATCH'));
    // A caller-supplied hash that disagrees is likewise refused.
    const supplied = verifyRagProvenance(input({
      chunks: [chunk({ canonicalSha256: '0'.repeat(64) })],
    }));
    assert.equal(supplied.status, 'rejected');
    assert.ok(reasons(supplied).includes('CANONICAL_HASH_MISMATCH'));
    const suppliedOk = verifyRagProvenance(input({
      chunks: [chunk({ canonicalSha256: hashCorpusText(CANON_B) })],
    }));
    assert.equal(suppliedOk.status, 'bound');
  });

  it('rejects chunk text that is not the canonical slice at its offsets', () => {
    const cases: Record<string, unknown>[] = [
      { text: 'Beta synthetic passage.' }, // right text, wrong offsets
      { charStart: 0, charEnd: 23 },
      { charStart: -1, charEnd: 24 },
      { charStart: 24, charEnd: 24 },
      { charStart: 30, charEnd: 24 },
      { charStart: 0.5, charEnd: 24 },
      { charStart: 0, charEnd: 10_000 },
      { charStart: '0', charEnd: 24 },
      { text: '' },
      { text: 'Alpha synthetic passage.\uD800' },
    ];
    for (const overrides of cases) {
      const result = verifyRagProvenance(input({ chunks: [chunk(overrides)] }));
      assert.equal(result.status, 'rejected', JSON.stringify(overrides));
      assert.ok(
        reasons(result).includes('CHUNK_OFFSET_MISMATCH') ||
          reasons(result).includes('MALFORMED_CHUNK'),
        JSON.stringify(overrides),
      );
    }
  });

  it('rejects Level D and quarantined chunks without echoing their text or ids', () => {
    const levelD = verifyRagProvenance(input({
      chunks: [chunk({
        chunkId: 'chunk-d-1', caseId: 'syn-d-1', authenticationLevel: 'D',
        text: CANON_D, canonicalText: CANON_D, charStart: 0, charEnd: CANON_D.length,
      })],
    }));
    assert.equal(levelD.status, 'rejected');
    assert.ok(reasons(levelD).includes('LEVEL_D_OR_QUARANTINED'));
    assert.ok(!JSON.stringify(levelD).includes('SECRET-D-TEXT'));
    assert.ok(!JSON.stringify(levelD).includes('syn-d-1'));

    const flagged = verifyRagProvenance(input({ chunks: [chunk({ quarantined: true })] }));
    assert.equal(flagged.status, 'rejected');
    assert.ok(reasons(flagged).includes('LEVEL_D_OR_QUARANTINED'));

    // One quarantined chunk poisons the whole retrieval set.
    const mixed = verifyRagProvenance(input({
      chunks: [chunk(), chunk({ chunkId: 'chunk-b-2', quarantined: true })],
    }));
    assert.equal(mixed.status, 'rejected');
    assert.equal(mixed.counts.boundChunks, 1);
    assert.equal(mixed.counts.rejectedChunks, 1);
  });

  it('fails closed on provider not OFF, empty and malformed input', () => {
    for (const bad of [null, undefined, 'x', 42, [], {}]) {
      const result = verifyRagProvenance(bad);
      assert.equal(result.status, 'rejected');
      assert.ok(reasons(result).length > 0);
    }
    for (const provider of ['on', 'gemini', '', undefined, true]) {
      const result = verifyRagProvenance(input({ provider }));
      assert.equal(result.status, 'rejected', String(provider));
      assert.ok(reasons(result).includes('PROVIDER_NOT_OFF'), String(provider));
    }
    const empty = verifyRagProvenance(input({ chunks: [] }));
    assert.equal(empty.status, 'rejected');
    assert.ok(reasons(empty).includes('EMPTY_RETRIEVAL'));
    assert.ok(reasons(verifyRagProvenance(input({ chunks: 'nope' }))).includes('INVALID_INPUT'));
    assert.ok(reasons(verifyRagProvenance(input({ manifest: null }))).includes('MANIFEST_INVALID'));
  });

  it('fails closed on malformed chunks and duplicate chunkIds', () => {
    const malformed: unknown[] = [
      null, 'chunk', {},
      chunk({ chunkId: '' }), chunk({ chunkId: ' padded ' }),
      chunk({ caseId: '' }), chunk({ caseId: 7 }),
      chunk({ authenticationLevel: 'Z' }), chunk({ authenticationLevel: 'b' }),
      chunk({ text: 3 }), chunk({ canonicalText: null }),
      chunk({ quarantined: 'yes' }),
      chunk({ canonicalSha256: 'not-hex' }),
    ];
    for (const bad of malformed) {
      const result = verifyRagProvenance(input({ chunks: [bad] }));
      assert.equal(result.status, 'rejected', JSON.stringify(bad));
      assert.ok(reasons(result).includes('MALFORMED_CHUNK'), JSON.stringify(bad));
    }
    const dup = verifyRagProvenance(input({ chunks: [chunk(), chunk()] }));
    assert.equal(dup.status, 'rejected');
    assert.ok(reasons(dup).includes('DUPLICATE_CHUNK_ID'));
  });

  it('rejects tampered manifests: hash, counts, Gate 0, commercial, badge', () => {
    const m = manifest();
    const tampered: unknown[] = [
      { ...m, manifestHash: '0'.repeat(64) },
      { ...m, counts: { ...m.counts, levelB: 99 } },
      { ...m, gate0: 'closed' },
      { ...m, commercialUse: true },
      { ...m, synthetic: false },
      { ...m, officialVerifiedBadgeAllowed: true },
      { ...m, entries: m.entries.map((e) => (e.id === 'syn-b-1' ? { ...e, level: 'A' as const } : e)) },
      { ...m, entries: m.entries.map((e) => (e.id === 'syn-d-1' ? { ...e, quarantined: false } : e)) },
      { ...m, entries: 'nope' },
      { ...m, entries: [null] },
    ];
    for (const bad of tampered) {
      const result = verifyRagProvenance(input({ manifest: bad }));
      assert.equal(result.status, 'rejected');
      assert.ok(reasons(result).includes('MANIFEST_INVALID'));
      assert.equal(result.counts.boundChunks, 0);
    }
  });

  it('rejects more retrieved chunks for a case than the manifest froze', () => {
    const zero = manifest([{ id: 'syn-b-1', level: 'B', text: CANON_B, chunkCount: 0 }]);
    const zeroResult = verifyRagProvenance(input({ manifest: zero }));
    assert.equal(zeroResult.status, 'rejected');
    assert.ok(reasons(zeroResult).includes('CHUNK_COUNT_EXCEEDED'));

    const three = verifyRagProvenance(input({
      chunks: [
        chunk(),
        chunk({ chunkId: 'chunk-b-2', text: 'Beta synthetic passage.', charStart: 25, charEnd: 48 }),
        chunk({ chunkId: 'chunk-b-3' }),
      ],
    }));
    assert.equal(three.status, 'rejected');
    assert.ok(reasons(three).includes('CHUNK_COUNT_EXCEEDED'));
  });

  it('bounds retrieval size and canonical length', () => {
    const many = Array.from({ length: 201 }, (_, i) => chunk({ chunkId: `chunk-${i}` }));
    const result = verifyRagProvenance(input({ chunks: many }));
    assert.equal(result.status, 'rejected');
    assert.ok(reasons(result).includes('INVALID_INPUT'));
  });
});
