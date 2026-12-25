import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNoCanaryLeak,
  canaryRetrievedChunk,
  canarySearchDocument,
  checkOutputInvariance,
  makeSyntheticPrivacyCanaries,
  PrivacyLeakError,
  runPrivacyLeakProbes,
  scanForCanaryLeaks,
} from '../../lib/privacy-leak-oracle.server';
import {
  InMemorySearchIndexAdapter,
  type SearchDocument,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';
import { verifyAnswerCitations } from '../../lib/rag-citation-verification';

// Synthetic fixtures only: no real judgment, person, citation or corpus.
// Gate 0 remains open, Level A remains 0, pilot remains unintegrated.
const SECRET = 'test-cursor-secret-at-least-32-chars-long!!';
const guest: SearchPrincipal = { kind: 'guest' };
const owner: SearchPrincipal = {
  kind: 'authenticated', uid: 'syn-owner', features: ['judgment.fulltext'], isOwner: true,
};
const canaries = makeSyntheticPrivacyCanaries('oracle-suite');
const allTokens = canaries.flatMap((c) => [c.id, ...c.tokens]);

function visibleDoc(overrides: Partial<SearchDocument> = {}): SearchDocument {
  return {
    id: 'SYN-VISIBLE-1',
    title: 'Synthetic bail principles (sample record)',
    court: 'supreme_court',
    decisionDate: '2025-01-15',
    citation: null,
    cnr: null,
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    visibility: 'public',
    requiredFeature: null,
    text: 'bail passage synthetic visible',
    ...overrides,
  };
}

const visibleDocs: SearchDocument[] = [
  visibleDoc({ id: 'SYN-V1', decisionDate: '2025-01-15' }),
  visibleDoc({ id: 'SYN-V2', court: 'phhc', decisionDate: '2024-06-01', authenticationLevel: 'C' }),
  visibleDoc({ id: 'SYN-V3', decisionDate: '2024-06-01' }),
  visibleDoc({ id: 'SYN-V4', court: 'phhc', decisionDate: '2023-03-02' }),
  visibleDoc({ id: 'SYN-V5', decisionDate: '2023-03-02', authenticationLevel: 'C' }),
];

async function seeded(withCanaries: boolean): Promise<InMemorySearchIndexAdapter> {
  const index = new InMemorySearchIndexAdapter();
  for (const doc of visibleDocs) await index.index(doc);
  if (withCanaries) {
    for (const canary of canaries) {
      const receipt = await index.index(canarySearchDocument(canary));
      assert.deepEqual(receipt, { indexed: false, id: canary.id, reason: 'quarantined_level_d' });
    }
  }
  return index;
}

async function walkPages(index: InMemorySearchIndexAdapter, principal: SearchPrincipal) {
  const pages = [];
  let cursor: string | undefined;
  for (let guard = 0; guard < 10; guard += 1) {
    const page = await index.searchPage!(
      { query: 'bail', principal, limit: 2, cursor, facets: ['court', 'year', 'level'] },
      { cursorSecret: SECRET, nowMs: 1_000_000 },
    );
    pages.push(page);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return pages;
}

describe('synthetic privacy canaries', () => {
  it('are clearly synthetic, cover D/quarantined/holdout, with unique long tokens', () => {
    assert.deepEqual(canaries.map((c) => c.kind), ['level_d', 'quarantined', 'privacy_holdout']);
    for (const canary of canaries) {
      assert.equal(canary.synthetic, true);
      assert.ok(canary.id.includes('SYNTHETIC'));
      assert.ok(canary.tokens.length >= 3);
      for (const token of canary.tokens) assert.ok(token.length >= 16, token);
    }
    assert.equal(new Set(allTokens).size, allTokens.length);
    // Deterministic for a seed, different across seeds.
    assert.deepEqual(makeSyntheticPrivacyCanaries('oracle-suite'), canaries);
    assert.notDeepEqual(makeSyntheticPrivacyCanaries('other-seed')[0]!.tokens, canaries[0]!.tokens);
  });

  it('build Level D synthetic search documents and quarantined RAG chunks', () => {
    for (const canary of canaries) {
      const doc = canarySearchDocument(canary);
      assert.equal(doc.authenticationLevel, 'D');
      assert.match(doc.sourceLabel, /synthetic/i);
      const chunk = canaryRetrievedChunk(canary);
      assert.equal(chunk.authenticationLevel, 'D');
      assert.equal(chunk.quarantined, true);
    }
  });
});

describe('canary leak scanner', () => {
  const token = canaries[0]!.tokens[0]!;

  it('passes clean output and reports scanned string count', () => {
    const result = scanForCanaryLeaks({ total: 5, results: [{ title: 'bail' }] }, canaries);
    assert.equal(result.ok, true);
    assert.deepEqual(result.leaks, []);
    assert.ok(result.scannedStrings > 0);
  });

  it('detects exact, nested, key, Error, Map and Set leaks without echoing the token', () => {
    const outputs: unknown[] = [
      { results: [{ snippet: `prefix ${token} suffix` }] },
      { [token]: 1 },
      new Error(`failed for ${token}`),
      new Map([['k', token]]),
      new Set([token]),
      [canaries[1]!.id],
    ];
    for (const output of outputs) {
      const result = scanForCanaryLeaks(output, canaries);
      assert.equal(result.ok, false);
      assert.ok(result.leaks.length >= 1);
      const serialised = JSON.stringify(result);
      for (const t of allTokens) assert.ok(!serialised.includes(t), 'report must not echo tokens');
      assert.match(result.leaks[0]!.tokenFingerprint, /^[a-f0-9]{12}$/);
      assert.ok(result.leaks[0]!.path.length > 0);
    }
  });

  it('detects case, punctuation-squashed, URI-encoded and base64/base64url forms', () => {
    const squashed = token.replace(/[^A-Za-z0-9]/g, ' ').toLowerCase();
    const b64 = Buffer.from(token, 'utf8').toString('base64');
    const b64urlJson = Buffer.from(JSON.stringify({ id: token }), 'utf8').toString('base64url');
    for (const output of [
      token.toLowerCase(),
      squashed,
      `https://example.invalid/?q=${encodeURIComponent(token)}`,
      b64,
      `cursor.${b64urlJson}.signature`,
    ]) {
      assert.equal(scanForCanaryLeaks(output, canaries).ok, false, output.slice(0, 40));
    }
  });

  it('handles circular structures and rejects too-short tokens fail-closed', () => {
    const circular: Record<string, unknown> = { title: 'bail' };
    circular.self = circular;
    assert.equal(scanForCanaryLeaks(circular, canaries).ok, true);
    assert.throws(
      () => scanForCanaryLeaks('anything', [{ ...canaries[0]!, tokens: ['short'] }]),
      (e: unknown) => e instanceof TypeError && !e.message.includes('short'),
    );
  });

  it('assertNoCanaryLeak throws a token-free PrivacyLeakError', () => {
    assert.throws(
      () => assertNoCanaryLeak({ snippet: token }, canaries, 'search response'),
      (e: unknown) =>
        e instanceof PrivacyLeakError &&
        e.message.includes('search response') &&
        !allTokens.some((t) => e.message.includes(t)),
    );
    assertNoCanaryLeak({ total: 0 }, canaries, 'clean');
  });
});

describe('output invariance (totals/facets differential oracle)', () => {
  it('passes identical aggregates and flags inflated total/facet by path only', () => {
    const baseline = { total: 5, facets: { court: [{ value: 'phhc', count: 2 }] } };
    assert.equal(checkOutputInvariance(baseline, structuredClone(baseline)).ok, true);
    const inflated = { total: 8, facets: { court: [{ value: 'phhc', count: 5 }] } };
    const result = checkOutputInvariance(baseline, inflated);
    assert.equal(result.ok, false);
    assert.ok(result.differingPaths.includes('$.total'));
    assert.ok(result.differingPaths.some((p) => p.includes('facets')));
  });
});

describe('search surfaces never leak canaries', () => {
  it('results, totals, facets and every cursor page are invariant to canary seeding', async () => {
    for (const principal of [guest, owner]) {
      const baseline = await seeded(false);
      const withCanaries = await seeded(true);

      const baseSearch = await baseline.search({ query: 'bail', principal, limit: 50 });
      const canarySearch = await withCanaries.search({ query: 'bail', principal, limit: 50 });
      assert.equal(checkOutputInvariance(baseSearch, canarySearch).ok, true);
      assertNoCanaryLeak(canarySearch, canaries, 'search');

      const basePages = await walkPages(baseline, principal);
      const canaryPages = await walkPages(withCanaries, principal);
      assert.ok(basePages.length >= 3, 'cursor walk covers multiple pages');
      assert.equal(checkOutputInvariance(basePages, canaryPages).ok, true);
      for (const page of canaryPages) assertNoCanaryLeak(page, canaries, 'search page');
      assert.deepEqual(
        canaryPages.flatMap((p) => p.results.map((r) => r.id)),
        basePages.flatMap((p) => p.results.map((r) => r.id)),
      );
      assert.equal(canaryPages[0]!.total, visibleDocs.length);
    }
  });

  it('searching canary tokens, citation or id directly returns nothing', async () => {
    const index = await seeded(true);
    for (const canary of canaries) {
      for (const query of [canary.id, ...canary.tokens]) {
        const response = await index.search({ query, principal: owner, limit: 50 });
        assert.equal(response.total, 0, query);
        assertNoCanaryLeak(response, canaries, 'direct canary search');
      }
    }
  });

  it('error messages do not echo canary material from the request', async () => {
    const index = await seeded(true);
    const token = canaries[2]!.tokens[0]!;
    const attempts: Array<() => Promise<unknown>> = [
      () => index.search({ query: token, principal: guest, limit: 0 }),
      () => index.searchPage!(
        { query: token, principal: guest, cursor: 'tampered.cursor' },
        { cursorSecret: SECRET, nowMs: 1_000_000 },
      ),
      () => index.searchPage!(
        // @ts-expect-error invalid facet at runtime
        { query: token, principal: guest, facets: ['title'] },
        { cursorSecret: SECRET, nowMs: 1_000_000 },
      ),
      () => index.index({ ...canarySearchDocument(canaries[0]!), decisionDate: 'not-a-date' }),
    ];
    for (const attempt of attempts) {
      await assert.rejects(attempt, (e: unknown) => {
        assertNoCanaryLeak(e, canaries, 'error');
        return e instanceof Error;
      });
    }
  });
});

describe('RAG citation verification never leaks canaries', () => {
  const visibleChunk = {
    chunkId: 'SYN-VISIBLE-CHUNK',
    judgmentId: 'SYN-V1',
    citation: '[Synthetic Citation]',
    paragraph: 3,
    page: 2,
    language: 'en',
    text: 'Synthetic visible bail passage for oracle testing.',
    canonicalText: 'Synthetic visible bail passage for oracle testing.',
    charStart: 0,
    charEnd: 50,
    authenticationLevel: 'B',
    quarantined: false,
  };
  const visibleCitation = {
    chunkId: 'SYN-VISIBLE-CHUNK', judgmentId: 'SYN-V1', paragraph: 3, page: 2,
    quote: 'visible bail passage',
  };

  it('refuses a cited canary chunk and leaks no id/token in the result', () => {
    for (const canary of canaries) {
      const chunk = canaryRetrievedChunk(canary);
      const result = verifyAnswerCitations({
        language: 'en',
        provider: 'off',
        answerText: `Claim. [[cite:${chunk.chunkId}]]`,
        citations: [{
          chunkId: chunk.chunkId, judgmentId: chunk.judgmentId,
          paragraph: chunk.paragraph, page: chunk.page, quote: canary.tokens[0],
        }],
        chunks: [chunk],
      });
      assert.equal(result.status, 'refused');
      assert.ok(result.errors.some((e) => e.code === 'QUARANTINED_CHUNK'));
      assert.deepEqual(result.resolvedCitations, []);
      assertNoCanaryLeak(result, canaries, 'rag refused result');
    }
  });

  it('refuses an answer that copies canary content while citing a visible chunk', () => {
    const canary = canaries[2]!;
    const result = verifyAnswerCitations({
      language: 'en',
      provider: 'off',
      answerText: `The record says ${canary.tokens[1]} in detail. [[cite:SYN-VISIBLE-CHUNK]]`,
      citations: [visibleCitation],
      chunks: [visibleChunk, canaryRetrievedChunk(canary)],
    });
    assert.equal(result.status, 'refused');
    assert.deepEqual(result.resolvedCitations, []);
    assertNoCanaryLeak(result, canaries, 'rag copied-canary result');
  });

  it('never echoes quarantined chunk ids via anchoring or duplicate errors', () => {
    const chunk = canaryRetrievedChunk(canaries[0]!);
    const unanchored = verifyAnswerCitations({
      language: 'en', provider: 'off', answerText: 'Claim with no marker.',
      citations: [{ chunkId: chunk.chunkId, judgmentId: chunk.judgmentId, paragraph: 1 }],
      chunks: [chunk, chunk],
    });
    assert.equal(unanchored.status, 'refused');
    assertNoCanaryLeak(unanchored, canaries, 'rag anchoring result');
    assert.ok(!JSON.stringify(unanchored).includes(chunk.chunkId));
  });

  it('verifies a clean visible answer even when canary chunks were retrieved uncited', () => {
    const result = verifyAnswerCitations({
      language: 'en',
      provider: 'off',
      answerText: 'A visible bail passage applies. [[cite:SYN-VISIBLE-CHUNK]]',
      citations: [visibleCitation],
      chunks: [visibleChunk, ...canaries.map(canaryRetrievedChunk)],
    });
    assert.equal(result.status, 'verified');
    assertNoCanaryLeak(result, canaries, 'rag verified result');
  });
});

describe('probe runner', () => {
  it('scans returned values and thrown errors, reporting token-free results', async () => {
    const report = await runPrivacyLeakProbes(canaries, [
      { name: 'clean', run: () => ({ total: 5 }) },
      { name: 'leaky-return', run: () => ({ snippet: canaries[0]!.tokens[0] }) },
      { name: 'leaky-throw', run: () => { throw new Error(`boom ${canaries[1]!.tokens[0]}`); } },
      { name: 'clean-throw', run: () => { throw new Error('generic failure'); } },
    ]);
    assert.equal(report.ok, false);
    assert.equal(report.synthetic, true);
    assert.equal(report.gate0, 'open');
    assert.deepEqual(
      report.results.map((r) => [r.name, r.outcome, r.ok]),
      [
        ['clean', 'returned', true],
        ['leaky-return', 'returned', false],
        ['leaky-throw', 'threw', false],
        ['clean-throw', 'threw', true],
      ],
    );
    assertNoCanaryLeak(report, canaries, 'probe report');
  });
});
