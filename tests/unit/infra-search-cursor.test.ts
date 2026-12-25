import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateSearchFacets,
  compareSearchPosition,
  decodeSearchCursor,
  encodeSearchCursor,
  resolveSearchPageSize,
  searchCursorFingerprint,
  SearchCursorError,
  MAX_SEARCH_PAGE_SIZE,
} from '../../lib/search/search-pagination.server';
import {
  InMemorySearchIndexAdapter,
  SearchIndexUnavailableError,
  type SearchDocument,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';
import { handleSearchRequest } from '../../lib/search/search-route.server';

const SECRET = 'test-cursor-secret-at-least-32-chars-long!!';
const guest: SearchPrincipal = { kind: 'guest' };
const entitled: SearchPrincipal = {
  kind: 'authenticated',
  uid: 'u2',
  features: ['judgment.search.basic', 'judgment.fulltext'],
};

function doc(overrides: Partial<SearchDocument> = {}): SearchDocument {
  return {
    id: 'DOC-1',
    title: 'Synthetic bail principles (sample record)',
    court: 'supreme_court',
    decisionDate: '2025-01-15',
    citation: null,
    cnr: null,
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    visibility: 'public',
    requiredFeature: null,
    text: 'bail passage',
    ...overrides,
  };
}

async function seeded(): Promise<InMemorySearchIndexAdapter> {
  const index = new InMemorySearchIndexAdapter();
  // Identical score/date for A/B/C: id asc is the stable tie-break.
  await index.index(doc({ id: 'DOC-C', court: 'phhc', decisionDate: '2024-06-01' }));
  await index.index(doc({ id: 'DOC-A', decisionDate: '2024-06-01' }));
  await index.index(doc({ id: 'DOC-B', decisionDate: '2024-06-01', authenticationLevel: 'C' }));
  await index.index(doc({ id: 'DOC-D1', authenticationLevel: 'D', court: 'phhc', decisionDate: '2024-06-01' }));
  await index.index(doc({
    id: 'DOC-PAID',
    visibility: 'entitled',
    requiredFeature: 'judgment.fulltext',
    court: 'phhc',
    decisionDate: '2023-01-01',
  }));
  return index;
}

describe('search cursor codec (opaque, signed, expiring)', () => {
  const fp = searchCursorFingerprint({ query: 'bail', principal: 'guest' });
  const pos = { score: 3, decisionDate: '2024-06-01', id: 'DOC-A' };

  it('round-trips and is opaque (no plaintext id/query)', () => {
    const cursor = encodeSearchCursor(pos, { secret: SECRET, fingerprint: fp, nowMs: 1_000 });
    assert.ok(!cursor.includes('DOC-A') && !cursor.includes('bail'));
    assert.deepEqual(decodeSearchCursor(cursor, { secret: SECRET, fingerprint: fp, nowMs: 2_000 }), pos);
  });

  it('rejects tampered payload, tampered signature, wrong secret and malformed input', () => {
    const cursor = encodeSearchCursor(pos, { secret: SECRET, fingerprint: fp, nowMs: 1_000 });
    const [payload, sig] = cursor.split('.');
    const flip = (s: string) => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
    for (const bad of [`${flip(payload!)}.${sig}`, `${payload}.${flip(sig!)}`, 'not-a-cursor', '', 'x'.repeat(600)]) {
      assert.throws(
        () => decodeSearchCursor(bad, { secret: SECRET, fingerprint: fp, nowMs: 2_000 }),
        (e: unknown) => e instanceof SearchCursorError && e.code === 'INVALID_CURSOR' && e.status === 400
      );
    }
    assert.throws(
      () => decodeSearchCursor(cursor, { secret: 'another-secret-at-least-32-chars-long!!', fingerprint: fp, nowMs: 2_000 }),
      SearchCursorError
    );
  });

  it('rejects expired cursors and fingerprint (query/principal) mismatch', () => {
    const cursor = encodeSearchCursor(pos, { secret: SECRET, fingerprint: fp, nowMs: 1_000, ttlMs: 5_000 });
    assert.throws(
      () => decodeSearchCursor(cursor, { secret: SECRET, fingerprint: fp, nowMs: 6_001 }),
      (e: unknown) => e instanceof SearchCursorError && e.code === 'CURSOR_EXPIRED'
    );
    const other = searchCursorFingerprint({ query: 'murder', principal: 'guest' });
    assert.throws(
      () => decodeSearchCursor(cursor, { secret: SECRET, fingerprint: other, nowMs: 2_000 }),
      (e: unknown) => e instanceof SearchCursorError && e.code === 'INVALID_CURSOR'
    );
  });

  it('fails closed without a sufficiently long secret', () => {
    for (const secret of [undefined, '', 'short']) {
      assert.throws(
        () => encodeSearchCursor(pos, { secret, fingerprint: fp, nowMs: 1_000 }),
        (e: unknown) => e instanceof SearchCursorError && e.code === 'CURSOR_UNAVAILABLE' && e.status === 503
      );
    }
  });

  it('page size defaults, caps, and rejects invalid values', () => {
    assert.equal(resolveSearchPageSize(undefined), 20);
    assert.equal(resolveSearchPageSize(10_000), MAX_SEARCH_PAGE_SIZE);
    assert.equal(MAX_SEARCH_PAGE_SIZE, 50);
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      assert.throws(() => resolveSearchPageSize(bad), SearchCursorError);
    }
  });

  it('ordering is score desc, date desc, id asc', () => {
    const items = [
      { score: 1, decisionDate: '2025-01-01', id: 'A' },
      { score: 2, decisionDate: '2020-01-01', id: 'Z' },
      { score: 1, decisionDate: '2025-01-01', id: 'B' },
      { score: 1, decisionDate: '2026-01-01', id: 'C' },
    ];
    assert.deepEqual([...items].sort(compareSearchPosition).map((i) => i.id), ['Z', 'C', 'A', 'B']);
  });
});

describe('search facet aggregation (allowlist, no quarantined leakage)', () => {
  it('aggregates only court/year/level and never counts Level D', () => {
    const facets = aggregateSearchFacets(
      [
        { court: 'supreme_court', decisionDate: '2024-06-01', authenticationLevel: 'B' },
        { court: 'phhc', decisionDate: '2024-01-01', authenticationLevel: 'C' },
        { court: 'phhc', decisionDate: '2023-01-01', authenticationLevel: 'D' },
      ],
      ['court', 'year', 'level']
    );
    assert.deepEqual(facets.court, [
      { value: 'phhc', count: 1 },
      { value: 'supreme_court', count: 1 },
    ]);
    assert.deepEqual(facets.year, [{ value: '2024', count: 2 }]);
    assert.deepEqual(facets.level, [
      { value: 'B', count: 1 },
      { value: 'C', count: 1 },
    ]);
  });

  it('rejects non-allowlisted facet names', () => {
    for (const bad of [['judge'], ['visibility'], ['D'], ['court', 'court']]) {
      assert.throws(
        () => aggregateSearchFacets([], bad as never),
        (e: unknown) => e instanceof SearchCursorError && e.code === 'INVALID_FACET'
      );
    }
  });
});

describe('adapter cursor pagination + facets', () => {
  it('pages stably through tied score/date with no dup/skip; D and hidden excluded everywhere', async () => {
    const index = await seeded();
    const page1 = await index.searchPage(
      { query: 'bail', principal: guest, limit: 2, facets: ['court', 'year', 'level'] },
      { cursorSecret: SECRET, nowMs: 1_000 }
    );
    assert.deepEqual(page1.results.map((r) => r.id), ['DOC-A', 'DOC-B']);
    assert.equal(page1.total, 3, 'total excludes Level D and entitled-hidden');
    assert.ok(page1.nextCursor);
    // Facets over the full visible set, not the page; no D / paid leakage.
    assert.deepEqual(page1.facets.court, [
      { value: 'supreme_court', count: 2 },
      { value: 'phhc', count: 1 },
    ]);
    assert.deepEqual(page1.facets.year, [{ value: '2024', count: 3 }]);
    assert.deepEqual(page1.facets.level, [
      { value: 'B', count: 2 },
      { value: 'C', count: 1 },
    ]);

    const page2 = await index.searchPage(
      { query: 'bail', principal: guest, limit: 2, cursor: page1.nextCursor! },
      { cursorSecret: SECRET, nowMs: 2_000 }
    );
    assert.deepEqual(page2.results.map((r) => r.id), ['DOC-C']);
    assert.equal(page2.nextCursor, null);
    assert.equal(page2.total, 3);
  });

  it('cursor is bound to query/filters/principal: replay elsewhere is rejected', async () => {
    const index = await seeded();
    const page1 = await index.searchPage(
      { query: 'bail', principal: guest, limit: 1 },
      { cursorSecret: SECRET, nowMs: 1_000 }
    );
    await assert.rejects(
      index.searchPage(
        { query: 'bail', principal: entitled, limit: 1, cursor: page1.nextCursor! },
        { cursorSecret: SECRET, nowMs: 2_000 }
      ),
      SearchCursorError
    );
    await assert.rejects(
      index.searchPage(
        { query: 'bail', principal: guest, court: 'phhc', limit: 1, cursor: page1.nextCursor! },
        { cursorSecret: SECRET, nowMs: 2_000 }
      ),
      SearchCursorError
    );
  });

  it('caps page size at 50 and fails closed without a cursor secret', async () => {
    const index = await seeded();
    const page = await index.searchPage(
      { query: 'bail', principal: guest, limit: 10_000 },
      { cursorSecret: SECRET, nowMs: 1_000 }
    );
    assert.equal(page.limit, 50);
    await assert.rejects(
      index.searchPage({ query: 'bail', principal: guest }, { nowMs: 1_000 }),
      (e: unknown) => e instanceof SearchIndexUnavailableError || e instanceof SearchCursorError
    );
  });
});

describe('search route cursor/facet wiring', () => {
  const noLease = () => ({ release: () => {}, deferUntilSettled: () => {} });
  const guestFn = async (): Promise<SearchPrincipal> => ({ kind: 'guest' });
  const post = (body: unknown) =>
    new Request('http://localhost/api/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('serves cursor pages + facets, then the next page via cursor', async () => {
    const adapter = await seeded();
    const deps = {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: guestFn,
      acquireLease: noLease,
      adapter,
      cursorSecret: SECRET,
      nowMs: 1_000,
    };
    const res1 = await handleSearchRequest(post({ query: 'bail', limit: 2, facets: ['court', 'level'] }), deps);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.deepEqual(body1.results.map((r: { id: string }) => r.id), ['DOC-A', 'DOC-B']);
    assert.ok(typeof body1.nextCursor === 'string');
    assert.deepEqual(body1.facets.level, [
      { value: 'B', count: 2 },
      { value: 'C', count: 1 },
    ]);
    const res2 = await handleSearchRequest(
      post({ query: 'bail', limit: 2, cursor: body1.nextCursor }),
      { ...deps, nowMs: 2_000 }
    );
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.deepEqual(body2.results.map((r: { id: string }) => r.id), ['DOC-C']);
    assert.equal(body2.nextCursor, null);
  });

  it('tampered cursor is 400 and consumes no daily quota; bad facet is 400', async () => {
    const adapter = await seeded();
    let quotaAcquires = 0;
    const quotaStore = {
      kind: 'in-memory' as const,
      durable: false,
      acquire: async () => {
        quotaAcquires += 1;
        return { leaseId: 'x', expiresAtMs: 0, release: async () => {}, deferUntilSettled: () => {} };
      },
      release: async () => {},
    };
    const deps = {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: guestFn,
      acquireLease: noLease,
      adapter,
      cursorSecret: SECRET,
      quotaStore,
      nowMs: 1_000,
    };
    const bad = await handleSearchRequest(post({ query: 'bail', cursor: 'AAAA.BBBB' }), deps);
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, 'INVALID_CURSOR');
    assert.equal(quotaAcquires, 0, 'invalid cursor must not consume daily quota');

    const badFacet = await handleSearchRequest(post({ query: 'bail', facets: ['judge'] }), deps);
    assert.equal(badFacet.status, 400);
    assert.equal(quotaAcquires, 0);
  });

  it('fails closed (503) when cursor/facets requested without a secret', async () => {
    const adapter = await seeded();
    const res = await handleSearchRequest(post({ query: 'bail', facets: ['court'] }), {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: guestFn,
      acquireLease: noLease,
      adapter,
    });
    assert.equal(res.status, 503);
    assert.equal('results' in (await res.json()), false);
  });
});
