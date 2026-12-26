import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AI_EMPTY_PROVIDER_RESPONSE_CODE,
  requireAiProviderText,
} from '../../lib/gemini';
import {
  createAlertDispatcher,
  createInMemoryAlertSink,
  type AlertDispatcher,
} from '../../lib/ops-alerting.server';

// Empty provider text must be a distinguishable 5xx failure (with the
// provider_empty_response ops alert), never an HTTP 200 pseudo-answer.
// Synthetic fixtures only; external AI and the alert provider stay OFF.

const root = join(process.cwd());
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

function harness() {
  const sink = createInMemoryAlertSink();
  const alertDispatcher = createAlertDispatcher({ sink });
  return { sink, alertDispatcher };
}

const tutorInput = {
  operation: 'ai-tutor',
  method: 'POST',
  pathname: '/api/ai/tutor',
  error: 'The AI provider returned no answer. Please try again.',
};

describe('requireAiProviderText (empty provider response)', () => {
  it('treats missing, empty and whitespace-only text as a 502 failure and alerts', async () => {
    for (const text of [undefined, null, '', '   ', '\n\t ']) {
      const { sink, alertDispatcher } = harness();
      const result = await requireAiProviderText(
        { ...tutorInput, text },
        alertDispatcher
      );
      assert.equal(result.ok, false, JSON.stringify(text));
      if (!result.ok) {
        assert.equal(result.status, 502);
        assert.equal(result.code, 'AI_EMPTY_PROVIDER_RESPONSE');
        assert.equal(result.code, AI_EMPTY_PROVIDER_RESPONSE_CODE);
        assert.equal(result.error, tutorInput.error);
      }
      assert.equal(sink.records.length, 1, JSON.stringify(text));
      assert.equal(sink.records[0].signal, 'ai_provider_failure');
      assert.deepEqual(sink.records[0].context, {
        operation: 'ai-tutor',
        category: 'provider_empty_response',
      });
      assert.equal(sink.records[0].provider, 'off');
      assert.equal(sink.records[0].externalSendingEnabled, false);
    }
  });

  it('returns non-empty text byte-identical and never alerts', async () => {
    const { sink, alertDispatcher } = harness();
    for (const text of ['Answer.', '  padded answer\n', 'ਜਵਾਬ']) {
      const result = await requireAiProviderText(
        { ...tutorInput, text },
        alertDispatcher
      );
      assert.deepEqual(result, { ok: true, text });
    }
    assert.equal(sink.records.length, 0);
  });

  it('still fails closed with 502 when the alert sink throws', async () => {
    const throwingDispatcher: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('sink exploded');
      },
    };
    const result = await requireAiProviderText(
      { ...tutorInput, text: undefined },
      throwingDispatcher
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 502);
  });
});

describe('tutor + analyze-doc empty-response wiring', () => {
  it('both routes route provider text through the shared helper', () => {
    const tutor = read('app/api/ai/tutor/route.ts');
    const analyzeDoc = read('app/api/ai/analyze-doc/route.ts');
    for (const [source, operation, pathname] of [
      [tutor, 'ai-tutor', '/api/ai/tutor'],
      [analyzeDoc, 'ai-analyze-doc', '/api/ai/analyze-doc'],
    ] as const) {
      assert.ok(source.includes('requireAiProviderText'), pathname);
      assert.ok(source.includes(`operation: '${operation}'`), pathname);
      assert.ok(source.includes(`pathname: '${pathname}'`), pathname);
      // No HTTP 200 pseudo-answer fallback remains.
      assert.ok(!source.includes('response.text ??'), pathname);
    }
    assert.ok(!tutor.includes('No response generated'));
    assert.ok(!analyzeDoc.includes('Unable to extract analysis from this file.'));
  });
});

describe('deep-research empty-response wiring', () => {
  it('grounded-search routes provider text through the shared helper', () => {
    const source = read('app/api/ai/deep-research/route.ts');
    assert.ok(source.includes('requireAiProviderText'));
    assert.ok(source.includes("operation: 'ai-deep-research',"));
    assert.ok(source.includes("pathname: '/api/ai/deep-research',"));
    // No HTTP 200 pseudo-report fallback remains; success report is
    // the byte-identical provider text and grounding-source
    // sanitisation still runs on the success path.
    assert.ok(!source.includes('No findings returned.'));
    assert.ok(!source.includes('response.text ??'));
    assert.ok(source.includes('report: providerText.text,'));
    assert.ok(source.includes('extractGroundingSources('));
    assert.ok(source.includes('groundingSourcesStep(sources.length)'));
  });

  it('background-start missing interaction id carries the stable code', () => {
    const source = read('app/api/ai/deep-research/route.ts');
    assert.ok(
      source.includes(
        "{ error: 'Unable to initialize background research session.', code: AI_EMPTY_PROVIDER_RESPONSE_CODE }"
      )
    );
  });

  it('poll completed-with-empty-report is gated, in-progress is not', () => {
    const source = read('app/api/ai/deep-research/route.ts');
    assert.ok(source.includes("if (extracted.status === 'completed') {"));
    assert.ok(source.includes("operation: 'ai-deep-research-poll',"));
    assert.ok(source.includes('text: extracted.report,'));
  });
});

describe('semantic-search empty-embedding wiring', () => {
  it('empty query embedding is alerted 502 with the stable code, not 500', () => {
    const source = read('app/api/ai/semantic-search/route.ts');
    assert.ok(source.includes('AI_EMPTY_PROVIDER_RESPONSE_CODE'));
    assert.ok(
      source.includes(
        "operation: 'ai-semantic-search', method: req.method, pathname: '/api/ai/semantic-search', status: 502,"
      )
    );
    assert.ok(
      source.includes(
        "{ error: 'Unable to compute embedding vector for query.', code: AI_EMPTY_PROVIDER_RESPONSE_CODE }"
      )
    );
    assert.ok(!source.includes('{ status: 500 }'));
  });
});
