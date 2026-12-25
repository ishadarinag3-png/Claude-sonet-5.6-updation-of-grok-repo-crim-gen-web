import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST as checkoutPOST } from '../../app/api/billing/checkout/route';
import { POST as webhookPOST } from '../../app/api/billing/webhook/route';
import { POST as analyzeDocPOST } from '../../app/api/ai/analyze-doc/route';
import { POST as semanticSearchPOST } from '../../app/api/ai/semantic-search/route';
import { GET as judgmentSearchGET } from '../../app/api/judgment-search/route';
import { GET as groupedSearchGET } from '../../app/api/judgment-search/grouped/route';
import { GET as precedentGET } from '../../app/api/precedent-intelligence/route';
import { POST as practiceUploadPOST } from '../../app/api/practice/upload/route';
import { POST as practiceEvaluatePOST } from '../../app/api/practice/evaluate/route';
import { selectPaymentProvider } from '../../lib/commercial/payment-provider';
import { handleSearchRequest } from '../../lib/search/search-route.server';
import {
  InMemorySearchIndexAdapter,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';

// CLPA_KILL_PAYMENTS / CLPA_KILL_UPLOADS / CLPA_KILL_SEARCH must gate the
// actual call paths, not only staging-readiness reporting (mirrors the
// CLPA_KILL_EXTERNAL_AI wiring in lib/gemini.ts). Invalid kill values
// also kill (fail-closed) and are never echoed. Payments/external AI
// remain OFF: a false kill switch never enables anything by itself.

const ENV_KEYS = [
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH',
  'CLPA_SANDBOX_WEBHOOK_SECRET',
] as const;

type EnvValues = Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>;

async function withEnv<T>(values: EnvValues, run: () => Promise<T> | T): Promise<T> {
  const prior = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of ENV_KEYS) {
      const value = values[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return await run();
  } finally {
    for (const key of ENV_KEYS) {
      const value = prior.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const KILLED = ['true', 'TRUE', ' true ', 'yes', '1', 'maybe-secret-value'];

describe('CLPA_KILL_PAYMENTS on the actual payments call paths', () => {
  it('provider selection: kill overrides sandbox, invalid kills, false never enables live', () => {
    for (const kill of KILLED) {
      assert.equal(
        selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: kill }).kind,
        'disabled',
        `kill=${kill} must disable even the sandbox provider`
      );
    }
    assert.equal(
      selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: 'false' }).kind,
      'sandbox'
    );
    // Payments remain OFF: every live flag set + kill false still yields
    // the disabled provider (no real provider is implemented).
    assert.equal(
      selectPaymentProvider({
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
        CLPA_KILL_PAYMENTS: 'false',
      }).kind,
      'disabled'
    );
  });

  it('checkout route: killed sandbox returns 503 PAYMENTS_DISABLED before body/auth work', async () => {
    for (const kill of KILLED) {
      await withEnv({ CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: kill }, async () => {
        const res = await checkoutPOST(
          new Request('http://localhost/api/billing/checkout', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ planId: 'pro' }),
          })
        );
        assert.equal(res.status, 503);
        const body = await res.json();
        assert.equal(body.code, 'PAYMENTS_DISABLED');
        assert.ok(!JSON.stringify(body).includes('maybe-secret-value'));
      });
    }
  });

  it('webhook route: killed sandbox returns 503 before secret/signature work', async () => {
    for (const kill of KILLED) {
      await withEnv(
        { CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: kill },
        async () => {
          const res = await webhookPOST(
            new Request('http://localhost/api/billing/webhook', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '{}',
            })
          );
          assert.equal(res.status, 503);
          assert.equal((await res.json()).code, 'PAYMENTS_DISABLED');
        }
      );
    }
  });
});

describe('CLPA_KILL_UPLOADS on the actual upload call paths', () => {
  it('analyze-doc: killed returns 503 UPLOADS_DISABLED before auth/body/quota', async () => {
    for (const kill of KILLED) {
      await withEnv({ CLPA_KILL_UPLOADS: kill }, async () => {
        // No Authorization header and no multipart body: reaching auth or
        // body parsing would give 401/400, so 503 proves the kill gate
        // runs first and no upload bytes are consumed.
        const res = await analyzeDocPOST(
          new NextRequest('http://localhost/api/ai/analyze-doc', { method: 'POST' })
        );
        assert.equal(res.status, 503);
        const body = await res.json();
        assert.equal(body.code, 'UPLOADS_DISABLED');
        assert.ok(!JSON.stringify(body).includes('maybe-secret-value'));
      });
    }
  });

  it('practice upload: killed returns 503, not killed keeps deterministic 403', async () => {
    await withEnv({ CLPA_KILL_UPLOADS: 'true' }, async () => {
      const res = await practiceUploadPOST(
        new NextRequest('http://localhost/api/practice/upload', { method: 'POST' })
      );
      assert.equal(res.status, 503);
      assert.equal((await res.json()).code, 'UPLOADS_DISABLED');
    });
    await withEnv({ CLPA_KILL_UPLOADS: 'false' }, async () => {
      const res = await practiceUploadPOST(
        new NextRequest('http://localhost/api/practice/upload', { method: 'POST' })
      );
      assert.equal(res.status, 403);
    });
  });

  it('practice evaluate: killed blocks upload attempts but not JSON evaluation', async () => {
    await withEnv({ CLPA_KILL_UPLOADS: 'true' }, async () => {
      const multipart = await practiceEvaluatePOST(
        new NextRequest('http://localhost/api/practice/evaluate', {
          method: 'POST',
          headers: { 'content-type': 'multipart/form-data; boundary=x' },
          body: '--x--',
        })
      );
      assert.equal(multipart.status, 503);
      assert.equal((await multipart.json()).code, 'UPLOADS_DISABLED');

      const smuggled = await practiceEvaluatePOST(
        new NextRequest('http://localhost/api/practice/evaluate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            eventId: 'bail',
            scenarioRevision: 'rev-1',
            rubricRevision: 'rub-1',
            choiceId: 'choice-1',
            uploadedFile: 'smuggled',
          }),
        })
      );
      assert.equal(smuggled.status, 503);
      assert.equal((await smuggled.json()).code, 'UPLOADS_DISABLED');
    });
  });
});

describe('CLPA_KILL_SEARCH on the actual search call paths', () => {
  it('search route handler: killed returns 503 before principal/quota/adapter', async () => {
    for (const kill of KILLED) {
      let principalResolved = false;
      const res = await handleSearchRequest(
        new Request('http://localhost/api/search', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: 'BNSS' }),
        }),
        {
          env: { NODE_ENV: 'test', CLPA_KILL_SEARCH: kill },
          resolvePrincipal: async (): Promise<SearchPrincipal> => {
            principalResolved = true;
            return { kind: 'guest' };
          },
          acquireLease: () => ({ release: () => {}, deferUntilSettled: () => {} }),
          adapter: new InMemorySearchIndexAdapter(),
        }
      );
      assert.equal(res.status, 503, `kill=${kill}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(body.code, 'SEARCH_DISABLED');
      assert.equal('results' in body, false);
      assert.equal(principalResolved, false, 'kill gate must precede principal resolution');
      assert.ok(!JSON.stringify(body).includes('maybe-secret-value'));
    }
  });

  it('search route handler: kill false serves normally', async () => {
    const res = await handleSearchRequest(
      new Request('http://localhost/api/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'BNSS' }),
      }),
      {
        env: { NODE_ENV: 'test', CLPA_KILL_SEARCH: 'false' },
        resolvePrincipal: async (): Promise<SearchPrincipal> => ({ kind: 'guest' }),
        acquireLease: () => ({ release: () => {}, deferUntilSettled: () => {} }),
        adapter: new InMemorySearchIndexAdapter(),
      }
    );
    assert.equal(res.status, 200);
  });

  it('judgment-search, grouped and precedent GETs: killed returns 503 SEARCH_DISABLED', async () => {
    for (const kill of ['true', 'yes']) {
      await withEnv({ CLPA_KILL_SEARCH: kill }, async () => {
        const plain = await judgmentSearchGET(
          new Request('http://localhost/api/judgment-search?q=BNSS')
        );
        assert.equal(plain.status, 503);
        assert.equal((await plain.json()).code, 'SEARCH_DISABLED');

        const grouped = await groupedSearchGET(
          new Request('http://localhost/api/judgment-search/grouped?q=BNSS')
        );
        assert.equal(grouped.status, 503);
        const groupedBody = await grouped.json();
        assert.equal(groupedBody.code, 'SEARCH_DISABLED');
        assert.equal('results' in groupedBody, false);

        const precedent = await precedentGET(
          new Request('http://localhost/api/precedent-intelligence')
        );
        assert.equal(precedent.status, 503);
        assert.equal((await precedent.json()).code, 'SEARCH_DISABLED');
      });
    }
    await withEnv({ CLPA_KILL_SEARCH: 'false' }, async () => {
      const plain = await judgmentSearchGET(
        new Request('http://localhost/api/judgment-search?q=BNSS')
      );
      assert.equal(plain.status, 200);
    });
  });

  it('semantic-search: killed returns 503 SEARCH_DISABLED before auth/quota/provider', async () => {
    for (const kill of KILLED) {
      await withEnv({ CLPA_KILL_SEARCH: kill }, async () => {
        // No Authorization header: reaching auth would give 401.
        const res = await semanticSearchPOST(
          new NextRequest('http://localhost/api/ai/semantic-search', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ query: 'bail' }),
          })
        );
        assert.equal(res.status, 503);
        assert.equal((await res.json()).code, 'SEARCH_DISABLED');
      });
    }
  });
});
