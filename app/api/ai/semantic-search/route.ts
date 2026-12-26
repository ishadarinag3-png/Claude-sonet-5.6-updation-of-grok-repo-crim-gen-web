import { withApiObservability } from '@/lib/api-observability.server';
import { NextRequest } from 'next/server';
import {
  getGeminiClient,
  formatGeminiError,
  alertOnAiRouteProviderFailure,
  alertOnAiEmptyProviderResponse,
  AI_EMPTY_PROVIDER_RESPONSE_CODE,
} from '@/lib/gemini';
import { SEARCHABLE_KNOWLEDGE_CORPUS } from '@/lib/searchable-knowledge-corpus.server';
import {
  acquireAiQuotaLease,
  assertJsonContentType,
  guardErrorToResponse,
  jsonNoStore,
  readBoundedRequestBytes,
  requireAiEntitlement,
  reserveAiRouteUsage,
  requireVerifiedAiCaller,
  runAiWorkWithTimeout,
  type AiUsageHandle,
  type QuotaLease,
} from '@/lib/ai-route-guard.server';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';
import { createCorpusEmbeddingCache } from '@/lib/corpus-embeddings.server';
import {
  GEMINI_EMBEDDING_MODEL,
  extractEmbeddingVectors,
  extractQueryEmbeddingVector,
  parseSemanticSearchRequest,
  rankSemanticMatches,
  resolveSemanticSearchEmbeddingConfig,
} from '@/lib/semantic-search.server';

const MAX_JSON_BODY_BYTES = 16 * 1024;

const SEMANTIC_SEARCH_QUOTA = {
  routeKey: 'ai:semantic-search',
  maxRequestsPerWindow: 20,
  windowMs: 60_000,
  maxConcurrentPerUser: 2,
  timeoutMs: 30_000,
};

// Shared corpus embedding (BUG-002/003 residual): concurrent first
// requests share one in-flight provider computation; a request's
// timeout/disconnect signal only stops that request waiting and never
// cancels the shared computation; failures and incomplete embedding
// results are not cached. The shared computation has its own internal
// timeout, set to this route's time budget, so a hung provider call
// cannot hold the in-flight slot forever: on timeout waiters reject
// with CorpusEmbeddingsTimeoutError, the next request retries fresh,
// and the cache-internal signal aborts the provider call itself. See
// lib/corpus-embeddings.server.ts. The Gemini client is constructed
// inside the embed call so external-AI OFF / missing-key errors
// surface at request time, not import time, and no per-request abort
// signal is passed to this shared call — only the internal one.
// Declared embedding dimension (lib/semantic-search.server.ts): no
// dimension is documented in this codebase, so none is invented —
// the owner declares it via CLPA_SEMANTIC_SEARCH_EMBEDDING_DIMENSION
// once verified against the provider. Resolved once here, matching
// the process-lifetime cache. A bogus declaration is carried as
// configError and fails every request closed (503, before usage
// reserve/provider) rather than being silently ignored; the cache
// below is only used when configError is null. When declared, the
// cache rejects a consistently-wrong-dimension corpus as incomplete
// instead of caching it.
const embeddingConfig = resolveSemanticSearchEmbeddingConfig();
const corpusEmbeddings = createCorpusEmbeddingCache(
  SEARCHABLE_KNOWLEDGE_CORPUS,
  async (texts, signal) => {
    const ai = getGeminiClient();
    const result = await ai.models.embedContent({
      model: GEMINI_EMBEDDING_MODEL,
      contents: [...texts],
      config: { abortSignal: signal },
    });
    return extractEmbeddingVectors(result);
  },
  {
    timeoutMs: SEMANTIC_SEARCH_QUOTA.timeoutMs,
    ...(embeddingConfig.expectedDimension !== undefined
      ? { expectedDimension: embeddingConfig.expectedDimension }
      : {}),
  }
);

async function handlePOST(req: NextRequest) {
  let lease: QuotaLease | null = null;
  let usage: AiUsageHandle | null = null;
  try {
    // Search kill switch first: no auth, quota or provider work while
    // killed (invalid kill value also kills).
    if (isKillSwitchActive('judgmentSearch')) {
      return jsonNoStore(
        { error: 'Search is temporarily disabled.', code: 'SEARCH_DISABLED' },
        { status: 503 }
      );
    }
    const caller = await requireVerifiedAiCaller(req);
    const entitlement = await requireAiEntitlement(caller, 'ai.semantic_search');
    lease = acquireAiQuotaLease(caller, SEMANTIC_SEARCH_QUOTA);

    // Bogus declared embedding dimension: fail closed before reading
    // the body, reserving usage or touching the provider.
    if (embeddingConfig.configError) {
      return jsonNoStore(
        { error: 'Semantic search is misconfigured.', code: 'SEMANTIC_SEARCH_MISCONFIGURED' },
        { status: 503 }
      );
    }

    assertJsonContentType(req);
    const rawBytes = await readBoundedRequestBytes(req, MAX_JSON_BODY_BYTES);
    let body: unknown;
    try {
      body = JSON.parse(Buffer.from(rawBytes).toString('utf8'));
    } catch {
      return jsonNoStore({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const parsed = parseSemanticSearchRequest(body);
    if (!parsed) {
      return jsonNoStore(
        { error: 'Please enter a search query (2–500 characters).' },
        { status: 400 }
      );
    }

    const { query, topK } = parsed;
    usage = await reserveAiRouteUsage(req, caller, entitlement, 'ai.semantic_search');
    const ai = getGeminiClient();

    const [corpus, queryEmbedRes] = await runAiWorkWithTimeout(
      { lease, timeoutMs: SEMANTIC_SEARCH_QUOTA.timeoutMs, label: 'Semantic legal search', clientSignal: req.signal, usage },
      (signal) => Promise.all([
        corpusEmbeddings.get(signal),
        ai.models.embedContent({
          model: GEMINI_EMBEDDING_MODEL,
          contents: [query],
          config: { abortSignal: signal },
        }),
      ])
    );

    // Exactly one finite query vector, of the declared dimension when
    // declared, and dimension-consistent with the corpus: anything
    // else is an empty/unusable provider payload (alerted 502, usage
    // already committed and stands), never all-zero/NaN scores.
    const queryVector = extractQueryEmbeddingVector(
      queryEmbedRes,
      embeddingConfig.expectedDimension
    );
    const ranked = queryVector
      ? rankSemanticMatches(corpus, queryVector, topK, embeddingConfig.expectedDimension)
      : null;
    if (!ranked) {
      await alertOnAiEmptyProviderResponse({
        operation: 'ai-semantic-search', method: req.method, pathname: '/api/ai/semantic-search', status: 502,
      });
      return jsonNoStore(
        { error: 'Unable to compute embedding vector for query.', code: AI_EMPTY_PROVIDER_RESPONSE_CODE },
        { status: 502 }
      );
    }

    return jsonNoStore({
      query,
      modelUsed: GEMINI_EMBEDDING_MODEL,
      matches: ranked,
    });
  } catch (error: unknown) {
    try { await usage?.release(); } catch { /* TTL reconciles */ }
    const guardResp = guardErrorToResponse(error);
    if (guardResp) {
      // Provider time-budget timeouts alert here (claiming the generic
      // 5xx slot); expected OFF/auth/quota guard outcomes stay silent.
      await alertOnAiRouteProviderFailure(error, {
        operation: 'ai-semantic-search', method: req.method, pathname: '/api/ai/semantic-search', status: guardResp.status,
      });
      return guardResp;
    }
    const formatted = formatGeminiError(error);
    // Reason-coded provider alert: the 403/429/404 mappings are
    // invisible to the generic 5xx alert; 5xx claims its slot. Typed
    // corpus-embedding failures arrive here too: timeout formats as
    // the route-budget 504/provider_timeout and incomplete vectors as
    // 502/AI_EMPTY_PROVIDER_RESPONSE/provider_empty_response (shared
    // classification in lib/gemini.ts); usage was released above.
    await alertOnAiRouteProviderFailure(error, {
      operation: 'ai-semantic-search', method: req.method, pathname: '/api/ai/semantic-search', status: formatted.status,
    });
    return jsonNoStore(
      { error: formatted.message, ...(formatted.code ? { code: formatted.code } : {}) },
      { status: formatted.status }
    );
  } finally {
    lease?.release();
  }
}

// Observability wiring: request ID + coarse completion log, provider OFF.
export async function POST(req: NextRequest) {
  if (req.method !== 'POST') {
    return jsonNoStore(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { Allow: 'POST' } }
    );
  }
  return withApiObservability(req, () => handlePOST(req));
}
