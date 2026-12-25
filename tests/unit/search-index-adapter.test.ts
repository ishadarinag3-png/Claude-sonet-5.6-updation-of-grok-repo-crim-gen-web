import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemorySearchIndexAdapter,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_OFFSET,
  SearchIndexError,
  SearchIndexUnavailableError,
  resolveSearchIndexAdapter,
  type SearchDocument,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';

const guest: SearchPrincipal = { kind: 'guest' };
const member: SearchPrincipal = { kind: 'authenticated', uid: 'u1', features: ['judgment.search.basic'] };
const entitled: SearchPrincipal = {
  kind: 'authenticated',
  uid: 'u2',
  features: ['judgment.search.basic', 'judgment.search.advanced', 'judgment.fulltext'],
};

function doc(overrides: Partial<SearchDocument> = {}): SearchDocument {
  return {
    id: 'DOC-1',
    title: 'Synthetic bail principles (sample record)',
    court: 'supreme_court',
    decisionDate: '2025-01-15',
    citation: '[2099] 1 S.C.R. 1',
    cnr: 'ESCR999999999999',
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    visibility: 'public',
    requiredFeature: null,
    text: 'Synthetic passage: bail is the rule and jail the exception. Anticipatory bail requires scrutiny.',
    ...overrides,
  };
}

describe('search index adapter (interface + in-memory reference)', () => {
  it('indexes and finds a public document for a guest, with honest Level B labelling', async () => {
    const index = new InMemorySearchIndexAdapter();
    const receipt = await index.index(doc());
    assert.deepEqual(receipt, { indexed: true, id: 'DOC-1', replaced: false });
    const r = await index.search({ query: 'bail anticipatory', principal: guest });
    assert.equal(r.total, 1);
    assert.equal(r.results[0]?.id, 'DOC-1');
    assert.equal(r.results[0]?.authenticationLevel, 'B');
    assert.match(r.results[0]?.levelDefinition ?? '', /Not official-verified/);
    assert.equal(r.results[0]?.officialVerifiedBadge, false);
    assert.ok((r.results[0]?.snippet.length ?? 0) <= 300);
    assert.equal('text' in (r.results[0] as object), false, 'full text is never returned by search');
  });

  it('Level D is quarantined: never indexed, never returned, and re-indexing as D evicts', async () => {
    const index = new InMemorySearchIndexAdapter();
    const refused = await index.index(doc({ id: 'DOC-D', authenticationLevel: 'D', text: 'secret quarantined bail' }));
    assert.deepEqual(refused, { indexed: false, id: 'DOC-D', reason: 'quarantined_level_d' });
    assert.equal((await index.search({ query: 'quarantined', principal: entitled })).total, 0);

    await index.index(doc());
    assert.equal((await index.search({ query: 'bail', principal: guest })).total, 1);
    const evicted = await index.index(doc({ authenticationLevel: 'D' }));
    assert.equal(evicted.indexed, false);
    assert.equal((await index.search({ query: 'bail', principal: entitled })).total, 0);
    assert.equal((await index.health()).documentCount, 0);
  });

  it('visibility and entitlement are enforced server-side before counting', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc({ id: 'PUB', text: 'bail public passage' }));
    await index.index(doc({ id: 'AUTH', visibility: 'authenticated', text: 'bail members passage' }));
    await index.index(doc({
      id: 'PAID',
      visibility: 'entitled',
      requiredFeature: 'judgment.fulltext',
      text: 'bail entitled passage',
    }));

    const asGuest = await index.search({ query: 'bail', principal: guest });
    assert.deepEqual(asGuest.results.map((x) => x.id), ['PUB']);
    assert.equal(asGuest.total, 1, 'total must not leak hidden documents');

    const asMember = await index.search({ query: 'bail', principal: member });
    assert.deepEqual(new Set(asMember.results.map((x) => x.id)), new Set(['PUB', 'AUTH']));
    assert.equal(asMember.total, 2);

    const asEntitled = await index.search({ query: 'bail', principal: entitled });
    assert.equal(asEntitled.total, 3);

    // A malformed principal fails closed to guest, never widens access.
    const malformed = await index.search({
      query: 'bail',
      principal: { kind: 'admin', features: ['judgment.fulltext'] } as unknown as SearchPrincipal,
    });
    assert.deepEqual(malformed.results.map((x) => x.id), ['PUB']);
  });

  it('an entitled document without a required feature is refused at index time', async () => {
    const index = new InMemorySearchIndexAdapter();
    await assert.rejects(
      index.index(doc({ visibility: 'entitled', requiredFeature: null })),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_DOCUMENT'
    );
    await assert.rejects(
      index.index(doc({ requiredFeature: 'not.a.feature' as never })),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_DOCUMENT'
    );
  });

  it('no verified badge for any level while Level A count is 0, including a claimed A', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc({ id: 'CLAIMED-A', authenticationLevel: 'A' }));
    await index.index(doc({ id: 'LEVEL-C', authenticationLevel: 'C' }));
    const r = await index.search({ query: 'bail', principal: guest });
    assert.equal(r.total, 2);
    assert.ok(r.results.every((x) => x.officialVerifiedBadge === false));
  });

  it('supports boolean, phrase, NEAR and citation queries via the shared parser', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc());
    await index.index(doc({
      id: 'DOC-2', court: 'phhc', decisionDate: '2024-05-01', citation: null, cnr: null,
      text: 'Quashing of FIR where allegations disclose no offence.',
    }));
    assert.equal((await index.search({ query: '"bail is the rule"', principal: guest })).total, 1);
    assert.equal((await index.search({ query: 'bail NEAR/4 exception', principal: guest })).total, 1);
    assert.equal((await index.search({ query: 'bail AND NOT quashing', principal: guest })).total, 1);
    assert.equal((await index.search({ query: 'bail OR quashing', principal: guest })).total, 2);
    const byCitation = await index.search({ query: 'citation:"[2099] 1 S.C.R. 1"', principal: guest });
    assert.equal(byCitation.total, 1);
    assert.equal(byCitation.results[0]?.matchType, 'exact_citation');
    await assert.rejects(
      index.search({ query: '  ', principal: guest }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY'
    );
  });

  it('every exact citation in an OR is labelled exact, and Level D stays quarantined', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc());
    await index.index(doc({ id: 'DOC-2', citation: '2099 SCC 7', text: 'Quashing passage.' }));
    await index.index(doc({ id: 'DOC-D', authenticationLevel: 'D', citation: '2099 SCC 7', text: 'quarantined' }));
    const r = await index.search({
      query: 'citation:"[2099] 1 S.C.R. 1" OR citation:"2099 SCC 7"',
      principal: entitled,
    });
    assert.equal(r.total, 2, 'quarantined Level D is never returned, even on exact citation');
    assert.ok(r.results.every((x) => x.matchType === 'exact_citation'));
    assert.ok(r.results.every((x) => x.score >= 1_000));
    const dotted = await index.search({ query: 'citation:"2099 1 SCR 1"', principal: guest });
    assert.equal(dotted.total, 1);
    assert.equal(dotted.results[0]?.matchType, 'exact_citation');
  });

  it('prefix terms and double negation score as positive matches', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc());
    const prefix = await index.search({ query: 'anticip*', principal: guest });
    assert.equal(prefix.total, 1);
    assert.ok((prefix.results[0]?.score ?? 0) > 0, 'prefix match must not score 0');
    const doubleNot = await index.search({ query: 'NOT NOT bail', principal: guest });
    assert.equal(doubleNot.total, 1);
    assert.ok((doubleNot.results[0]?.score ?? 0) > 0, 'double negation is a positive term');
    const doubleNotCitation = await index.search({
      query: 'NOT NOT citation:"[2099] 1 S.C.R. 1"',
      principal: guest,
    });
    assert.equal(doubleNotCitation.results[0]?.matchType, 'exact_citation');
  });

  it('Punjabi terms and punctuation-bearing terms execute in the adapter', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc({ id: 'PA', citation: null, text: 'ਜ਼ਮਾਨਤ ਮਿਲੀ। Bail, under section-482.' }));
    assert.equal((await index.search({ query: 'ਜ਼ਮਾਨਤ', principal: guest })).total, 1);
    assert.equal((await index.search({ query: 'bail, AND section-482', principal: guest })).total, 1);
    await assert.rejects(
      index.search({ query: '"!!!"', principal: guest }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY'
    );
  });

  it('filters by court, date range and level; a D level filter is refused', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc());
    await index.index(doc({ id: 'DOC-2', court: 'phhc', decisionDate: '2024-05-01', authenticationLevel: 'C' }));
    assert.equal((await index.search({ query: 'bail', principal: guest, court: 'phhc' })).total, 1);
    assert.equal((await index.search({ query: 'bail', principal: guest, dateFrom: '2025-01-01' })).total, 1);
    assert.equal((await index.search({ query: 'bail', principal: guest, dateTo: '2024-12-31' })).total, 1);
    assert.equal((await index.search({ query: 'bail', principal: guest, levels: ['C'] })).total, 1);
    await assert.rejects(
      index.search({ query: 'bail', principal: guest, levels: ['D' as never] }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY'
    );
    await assert.rejects(
      index.search({ query: 'bail', principal: guest, dateFrom: '2025-02-01', dateTo: '2025-01-01' }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY'
    );
  });

  it('pagination is bounded and ordering is deterministic', async () => {
    const index = new InMemorySearchIndexAdapter();
    for (let i = 0; i < 60; i++) {
      await index.index(doc({
        id: `DOC-${String(i).padStart(2, '0')}`,
        decisionDate: i % 2 === 0 ? '2025-01-15' : '2025-01-16',
        text: 'bail passage',
      }));
    }
    const page = await index.search({ query: 'bail', principal: guest, limit: 10_000, offset: 0 });
    assert.equal(page.limit, MAX_SEARCH_LIMIT);
    assert.equal(page.results.length, MAX_SEARCH_LIMIT);
    assert.equal(page.total, 60);
    // Same score: newer date first, then id ascending — stable across calls.
    const again = await index.search({ query: 'bail', principal: guest, limit: 10_000, offset: 0 });
    assert.deepEqual(page.results.map((x) => x.id), again.results.map((x) => x.id));
    assert.equal(page.results[0]?.id, 'DOC-01');
    const second = await index.search({ query: 'bail', principal: guest, limit: 10, offset: 10 });
    assert.equal(second.results.length, 10);
    assert.equal(new Set([...page.results.slice(0, 10), ...second.results].map((x) => x.id)).size, 20);
    await assert.rejects(
      index.search({ query: 'bail', principal: guest, offset: MAX_SEARCH_OFFSET + 1 }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY'
    );
    await assert.rejects(
      index.search({ query: 'bail', principal: guest, limit: 0 }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY'
    );
  });

  it('timeout and abort fail closed with an error, never partial results', async () => {
    let tick = 0;
    const index = new InMemorySearchIndexAdapter({ now: () => (tick += 10_000) });
    await index.index(doc());
    await assert.rejects(
      index.search({ query: 'bail', principal: guest, timeoutMs: 100 }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'SEARCH_TIMEOUT'
    );
    const controller = new AbortController();
    controller.abort();
    const fresh = new InMemorySearchIndexAdapter();
    await fresh.index(doc());
    await assert.rejects(
      fresh.search({ query: 'bail', principal: guest, signal: controller.signal }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'SEARCH_TIMEOUT'
    );
    await assert.rejects(
      fresh.search({ query: 'bail', principal: guest, timeoutMs: 999_999 }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY'
    );
  });

  it('delete is idempotent and bulk indexing reports per-document outcomes', async () => {
    const index = new InMemorySearchIndexAdapter();
    const bulk = await index.indexMany([
      doc({ id: 'A1' }),
      doc({ id: 'A2', authenticationLevel: 'D' }),
      doc({ id: 'A3', court: 'phhc' }),
    ]);
    assert.deepEqual(bulk.map((x) => x.indexed), [true, false, true]);
    assert.deepEqual(await index.delete('A1'), { deleted: true, id: 'A1' });
    assert.deepEqual(await index.delete('A1'), { deleted: false, id: 'A1' });
    assert.equal((await index.search({ query: 'bail', principal: guest })).total, 1);
    const health = await index.health();
    assert.equal(health.status, 'ok');
    assert.equal(health.backend, 'in-memory-reference');
    assert.equal(health.durable, false);
    assert.equal(health.documentCount, 1);
  });

  it('invalid documents are refused without mutating the existing record', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc());
    await assert.rejects(
      index.index(doc({ decisionDate: '15-01-2025' })),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_DOCUMENT'
    );
    await assert.rejects(
      index.index(doc({ id: '  ' })),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_DOCUMENT'
    );
    assert.equal((await index.search({ query: 'bail', principal: guest })).total, 1);
  });

  it('production resolution fails closed without an injected durable adapter', () => {
    assert.throws(
      () => resolveSearchIndexAdapter({ env: { NODE_ENV: 'production', CLPA_SEARCH_BACKEND: 'opensearch' } }),
      (e: unknown) => e instanceof SearchIndexUnavailableError && e.status === 503
    );
    const dev = resolveSearchIndexAdapter({ env: { NODE_ENV: 'test' } });
    assert.equal(dev.backend, 'in-memory-reference');
    assert.equal(dev.durable, false);
    assert.throws(
      () => resolveSearchIndexAdapter({
        env: { NODE_ENV: 'production' },
        adapter: new InMemorySearchIndexAdapter(),
      }),
      (e: unknown) => e instanceof SearchIndexUnavailableError
    );
  });
});
