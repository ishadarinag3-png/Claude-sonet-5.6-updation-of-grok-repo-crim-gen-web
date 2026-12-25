import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleSearchRequest } from '../../lib/search/search-route.server';
import {
  InMemorySearchIndexAdapter,
  resetSearchIndexAdapterForTests,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';

const guest = async (): Promise<SearchPrincipal> => ({ kind: 'guest' });
const noLease = () => ({ release: () => {}, deferUntilSettled: () => {} });

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('search API route handler (fail-closed adapter wiring)', () => {
  it('production without an injected durable adapter returns typed 503, no sample data', async () => {
    const res = await handleSearchRequest(post({ query: 'BNSS' }), {
      env: { NODE_ENV: 'production' },
      resolvePrincipal: guest,
      acquireLease: noLease,
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, 'SEARCH_INDEX_UNAVAILABLE');
    assert.equal('results' in body, false);
  });

  it('production refuses an injected non-durable adapter', async () => {
    const res = await handleSearchRequest(post({ query: 'BNSS' }), {
      env: { NODE_ENV: 'production' },
      resolvePrincipal: guest,
      acquireLease: noLease,
      adapter: new InMemorySearchIndexAdapter(),
    });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'SEARCH_INDEX_UNAVAILABLE');
  });

  it('non-production serves only clearly-labelled sample records, Level C, no verified badge', async () => {
    resetSearchIndexAdapterForTests();
    const res = await handleSearchRequest(post({ query: 'BNSS' }), {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: guest,
      acquireLease: noLease,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.corpus.kind, 'sample');
    assert.match(body.corpus.label, /sample/i);
    assert.equal(body.corpus.levelACount, 0);
    assert.ok(body.total >= 1);
    for (const r of body.results) {
      assert.equal(r.officialVerifiedBadge, false);
      assert.equal(r.authenticationLevel, 'C');
      assert.match(r.sourceLabel, /sample/i);
      assert.equal(r.citation, null, 'placeholder sample citation is never served as a citation');
      assert.equal('text' in r, false);
    }
  });

  it('rejects client-supplied principal/visibility/features/isOwner', async () => {
    for (const extra of [
      { principal: { kind: 'authenticated', uid: 'x', features: ['judgment.fulltext'] } },
      { visibility: 'entitled' },
      { features: ['judgment.fulltext'] },
      { isOwner: true },
      { uid: 'x' },
    ]) {
      const res = await handleSearchRequest(post({ query: 'BNSS', ...extra }), {
        env: { NODE_ENV: 'test' },
        resolvePrincipal: guest,
        acquireLease: noLease,
      });
      assert.equal(res.status, 400, JSON.stringify(extra));
    }
    const get = await handleSearchRequest(
      new Request('http://localhost/api/search?q=BNSS&features=judgment.fulltext'),
      { env: { NODE_ENV: 'test' }, resolvePrincipal: guest, acquireLease: noLease }
    );
    assert.equal(get.status, 400);
  });

  it('enforces JSON content type (415), body cap (413) and malformed JSON (400)', async () => {
    const deps = { env: { NODE_ENV: 'test' }, resolvePrincipal: guest, acquireLease: noLease };
    const plain = await handleSearchRequest(
      new Request('http://localhost/api/search', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'BNSS',
      }),
      deps
    );
    assert.equal(plain.status, 415);

    const big = await handleSearchRequest(post({ query: 'x'.repeat(20_000) }), deps);
    assert.equal(big.status, 413);

    const malformed = await handleSearchRequest(post('{not json'), deps);
    assert.equal(malformed.status, 400);
  });

  it('validates query and filters; Level D filter refused', async () => {
    const deps = { env: { NODE_ENV: 'test' }, resolvePrincipal: guest, acquireLease: noLease };
    for (const body of [
      {},
      { query: '  ' },
      { query: 'BNSS', court: 'district' },
      { query: 'BNSS', limit: 0 },
      { query: 'BNSS', limit: 1.5 },
      { query: 'BNSS', offset: -1 },
      { query: 'BNSS', levels: ['D'] },
      { query: 'BNSS', dateFrom: '2025-02-01', dateTo: '2025-01-01' },
      { query: 'x'.repeat(501) },
    ]) {
      const res = await handleSearchRequest(post(body), deps);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    }
  });

  it('GET searches with bounded params', async () => {
    resetSearchIndexAdapterForTests();
    const res = await handleSearchRequest(
      new Request('http://localhost/api/search?q=BNSS&court=phhc&limit=5'),
      { env: { NODE_ENV: 'test' }, resolvePrincipal: guest, acquireLease: noLease }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.results.every((r: { court: string }) => r.court === 'phhc'));
    const bad = await handleSearchRequest(
      new Request('http://localhost/api/search?q=BNSS&limit=abc'),
      { env: { NODE_ENV: 'test' }, resolvePrincipal: guest, acquireLease: noLease }
    );
    assert.equal(bad.status, 400);
  });

  it('visibility comes from the server-resolved principal only', async () => {
    const adapter = new InMemorySearchIndexAdapter();
    await adapter.index({
      id: 'ENT-1',
      title: 'Synthetic entitled sample',
      court: 'phhc',
      decisionDate: '2025-01-01',
      citation: null,
      cnr: null,
      authenticationLevel: 'C',
      sourceLabel: 'Fixture sample — not a real judgment record',
      visibility: 'entitled',
      requiredFeature: 'judgment.fulltext',
      text: 'quixotic entitled passage',
    });
    const asGuest = await handleSearchRequest(post({ query: 'quixotic' }), {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: guest,
      acquireLease: noLease,
      adapter,
    });
    assert.equal((await asGuest.json()).total, 0);

    const asEntitled = await handleSearchRequest(post({ query: 'quixotic' }), {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: async () => ({
        kind: 'authenticated',
        uid: 'u1',
        features: ['judgment.fulltext'],
      }),
      acquireLease: noLease,
      adapter,
    });
    const body = await asEntitled.json();
    assert.equal(body.total, 1);
    assert.equal(body.results[0].officialVerifiedBadge, false);
  });

  it('rate-limit lease refusal surfaces as 429 and lease is released on success', async () => {
    const { AiGuardError } = await import('../../lib/ai-route-guard.server');
    const limited = await handleSearchRequest(post({ query: 'BNSS' }), {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: guest,
      acquireLease: () => {
        throw new AiGuardError('Too many requests.', 429, 30);
      },
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '30');

    let released = false;
    const ok = await handleSearchRequest(post({ query: 'BNSS' }), {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: guest,
      acquireLease: () => ({
        release: () => {
          released = true;
        },
        deferUntilSettled: () => {},
      }),
    });
    assert.equal(ok.status, 200);
    assert.equal(released, true);
  });

  it('principal resolution failure fails closed (no guest downgrade)', async () => {
    const { AiGuardError } = await import('../../lib/ai-route-guard.server');
    const res = await handleSearchRequest(post({ query: 'BNSS' }), {
      env: { NODE_ENV: 'test' },
      resolvePrincipal: async () => {
        throw new AiGuardError('Invalid token.', 401);
      },
      acquireLease: noLease,
    });
    assert.equal(res.status, 401);
  });
});
