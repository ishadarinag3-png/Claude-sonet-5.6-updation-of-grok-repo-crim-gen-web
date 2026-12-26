import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AI_EMPTY_PROVIDER_RESPONSE_CODE,
  alertOnAiRouteProviderFailure,
  classifyAiProviderFailure,
  formatGeminiError,
} from '../../lib/gemini';
import {
  CorpusEmbeddingsIncompleteError,
  CorpusEmbeddingsTimeoutError,
} from '../../lib/corpus-embeddings.server';
import { AiGuardError } from '../../lib/ai-route-guard.server';
import {
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';

// Corpus-embedding failures in /api/ai/semantic-search must classify
// like their existing route equivalents instead of falling through to
// the generic 500 / provider_unavailable (critical) bucket:
// - shared-computation timeout == route time-budget timeout
//   (504, provider_timeout warning, guard-style message, no code —
//   the guard 504 body carries no code either);
// - incomplete corpus vectors == empty/unusable provider payload
//   (502 + AI_EMPTY_PROVIDER_RESPONSE, provider_empty_response
//   warning), like the empty query-embedding branch in the route.
// External AI and the alert provider stay OFF; alerts land in an
// in-memory local sink only.

describe('corpus embedding timeout classification (504 parity)', () => {
  it('formats the typed timeout as the route-budget 504, leaking no internals', () => {
    const formatted = formatGeminiError(new CorpusEmbeddingsTimeoutError(30_000));
    assert.equal(formatted.status, 504);
    assert.equal(
      formatted.message,
      'Semantic legal search exceeded the server time budget (30s). Please narrow your request and retry.'
    );
    assert.ok(!formatted.message.includes('Corpus embedding'));
    assert.ok(!formatted.message.includes('30000'));
    assert.equal(formatted.code, undefined);
  });

  it('classifies the typed timeout as provider_timeout, like the guard timeout', () => {
    assert.equal(
      classifyAiProviderFailure(new CorpusEmbeddingsTimeoutError(30_000)),
      'provider_timeout'
    );
    assert.equal(
      classifyAiProviderFailure(
        new AiGuardError(
          'Semantic legal search exceeded the server time budget (30s). Please narrow your request and retry.',
          504
        )
      ),
      'provider_timeout'
    );
  });
});

describe('corpus embedding incomplete classification (502 empty-provider parity)', () => {
  it('formats incomplete vectors as 502 with the stable empty-provider code', () => {
    // Counts/indexes in the internal message must neither leak nor be
    // string-matched as a 403/429/404 provider error.
    const formatted = formatGeminiError(
      new CorpusEmbeddingsIncompleteError(
        'Corpus embedding incomplete: expected 403 vectors, got 429.'
      )
    );
    assert.equal(formatted.status, 502);
    assert.equal(formatted.code, AI_EMPTY_PROVIDER_RESPONSE_CODE);
    assert.equal(formatted.message, 'Unable to compute embedding vectors for search.');
    assert.ok(!formatted.message.includes('403'));
    assert.ok(!formatted.message.includes('429'));
  });

  it('classifies incomplete vectors as provider_empty_response', () => {
    assert.equal(
      classifyAiProviderFailure(
        new CorpusEmbeddingsIncompleteError(
          'Corpus embedding incomplete: missing or invalid vector at index 404.'
        )
      ),
      'provider_empty_response'
    );
  });
});

describe('corpus embedding failure alerting', () => {
  it('alerts timeout/incomplete as warnings with reason codes only', async () => {
    const sink = createInMemoryAlertSink();
    const alertDispatcher = createAlertDispatcher({ sink });

    await alertOnAiRouteProviderFailure(
      new CorpusEmbeddingsTimeoutError(30_000),
      {
        operation: 'ai-semantic-search',
        method: 'POST',
        pathname: '/api/ai/semantic-search',
        status: 504,
      },
      alertDispatcher
    );
    await alertOnAiRouteProviderFailure(
      new CorpusEmbeddingsIncompleteError(
        'Corpus embedding incomplete: expected 12 vectors, got 3.'
      ),
      {
        operation: 'ai-semantic-search',
        method: 'POST',
        pathname: '/api/ai/semantic-search',
        status: 502,
      },
      alertDispatcher
    );

    assert.equal(sink.records.length, 2);
    assert.equal(sink.records[0].signal, 'ai_provider_failure');
    assert.equal(sink.records[0].severity, 'warning');
    assert.deepEqual(sink.records[0].context, {
      operation: 'ai-semantic-search',
      category: 'provider_timeout',
    });
    assert.equal(sink.records[1].severity, 'warning');
    assert.deepEqual(sink.records[1].context, {
      operation: 'ai-semantic-search',
      category: 'provider_empty_response',
    });
    const serialized = JSON.stringify(sink.records);
    assert.ok(!serialized.includes('Corpus embedding'));
    assert.ok(!serialized.includes('expected 12'));
  });

  it('keeps expected guard outcomes silent (OFF stays unclassified)', () => {
    assert.equal(
      classifyAiProviderFailure(
        new AiGuardError('External AI is disabled pending explicit owner authorization.', 503)
      ),
      null
    );
  });
});

describe('semantic-search route catch wiring', () => {
  it('releases usage, keeps guard precedence, and forwards the formatted code', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'app/api/ai/semantic-search/route.ts'),
      'utf8'
    );
    const releaseAt = source.indexOf('await usage?.release()');
    const guardAt = source.indexOf('guardErrorToResponse(error)');
    const formatAt = source.indexOf('formatGeminiError(error)');
    assert.ok(releaseAt !== -1 && guardAt !== -1 && formatAt !== -1);
    assert.ok(releaseAt < guardAt, 'usage release precedes guard response');
    assert.ok(guardAt < formatAt, 'guard responses keep precedence over formatting');
    assert.ok(
      source.includes('...(formatted.code ? { code: formatted.code } : {})'),
      'stable code forwarded when the shared formatter provides one'
    );
    assert.ok(source.includes('{ status: formatted.status }'));
  });
});
