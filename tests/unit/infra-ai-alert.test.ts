import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnAiProviderFailure,
  alertOnRagGateRejection,
  buildAiProviderFailureAlert,
  buildRagGateRejectionAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
  type AlertDispatcher,
} from '../../lib/ops-alerting.server';
import {
  alertOnAiRouteProviderFailure,
  classifyAiProviderFailure,
} from '../../lib/gemini';
import { AiGuardError } from '../../lib/ai-route-guard.server';
import { withApiObservability } from '../../lib/api-observability.server';
import {
  validateGroundedAnswerWithAlerting,
  verifyAnswerCitationsWithAlerting,
} from '../../lib/rag-gate-alerting.server';
import { verifyAnswerCitations } from '../../lib/rag-citation-verification';
import { validateGroundedAnswer } from '../../lib/rag-grounding';
import { reserveAiUsage } from '../../lib/commercial/ai-usage.server';
import { UsageLedgerError } from '../../lib/commercial/usage-ledger';

// Synthetic fixtures only: no real prompt, judgment, citation or provider.
// External AI and the alert provider stay OFF throughout; every alert
// lands in an in-memory local sink or a fail-closed no-send.

const SECRET = 'secretprompt person@example.com uid-secret-123';

function harness() {
  const sink = createInMemoryAlertSink();
  const alertDispatcher = createAlertDispatcher({ sink });
  return { sink, alertDispatcher };
}

const throwingDispatcher: AlertDispatcher = {
  dispatch: async () => {
    throw new Error(`sink exploded ${SECRET}`);
  },
};

describe('AI provider failure classification (audit gap: 4xx provider failures)', () => {
  it('classifies provider auth/quota/model/unavailable failures formatGeminiError maps to 4xx/500', () => {
    assert.equal(
      classifyAiProviderFailure(new Error('API_KEY_INVALID for key')),
      'provider_auth_rejected'
    );
    assert.equal(
      classifyAiProviderFailure(new Error('PERMISSION_DENIED')),
      'provider_auth_rejected'
    );
    assert.equal(
      classifyAiProviderFailure(new Error('RESOURCE_EXHAUSTED')),
      'provider_quota_exhausted'
    );
    assert.equal(
      classifyAiProviderFailure(new Error('NOT_FOUND model')),
      'provider_model_unavailable'
    );
    assert.equal(
      classifyAiProviderFailure(new Error('socket reset')),
      'provider_unavailable'
    );
    assert.equal(
      classifyAiProviderFailure(
        new Error('GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.')
      ),
      'provider_not_configured'
    );
  });

  it('classifies only the route time-budget guard error as provider timeout', () => {
    assert.equal(
      classifyAiProviderFailure(
        new AiGuardError('AI legal tutor exceeded the server time budget (45s). Please narrow your request and retry.', 504)
      ),
      'provider_timeout'
    );
  });

  it('never classifies expected OFF, client abort, auth or quota guard outcomes as provider failure', () => {
    assert.equal(
      classifyAiProviderFailure(
        new AiGuardError('External AI is disabled pending explicit owner authorization.', 503)
      ),
      null
    );
    assert.equal(
      classifyAiProviderFailure(new AiGuardError('Client disconnected; AI request cancelled.', 499)),
      null
    );
    assert.equal(
      classifyAiProviderFailure(new AiGuardError('Invalid authentication token format.', 401)),
      null
    );
    assert.equal(
      classifyAiProviderFailure(new AiGuardError('Rate limit reached for this AI tool.', 429, 5)),
      null
    );
  });
});

describe('AI provider failure alert builder', () => {
  it('is critical for broken key/config/unavailable, warning for quota/model/timeout/empty', () => {
    for (const category of [
      'provider_auth_rejected',
      'provider_not_configured',
      'provider_unavailable',
    ] as const) {
      const alert = buildAiProviderFailureAlert({ category, operation: 'ai-tutor' });
      assert.equal(alert.signal, 'ai_provider_failure');
      assert.equal(alert.severity, 'critical', category);
      assert.equal(alert.dedupeKey, `ai-provider:${category}`);
    }
    for (const category of [
      'provider_quota_exhausted',
      'provider_model_unavailable',
      'provider_timeout',
      'provider_empty_response',
      'unclassified',
    ] as const) {
      assert.equal(
        buildAiProviderFailureAlert({ category }).severity,
        'warning',
        category
      );
    }
  });

  it('buckets unknown runtime categories and never echoes error message content', async () => {
    const { sink, alertDispatcher } = harness();
    const error = new Error(`provider said ${SECRET}`);
    (error as { code?: string }).code = 'PROVIDER_X';
    await alertOnAiProviderFailure(
      // Deliberately invalid runtime category: must bucket, not echo.
      { category: SECRET as never, operation: 'ai-tutor', error },
      alertDispatcher
    );
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.signal, 'ai_provider_failure');
    assert.deepEqual(record.context, { operation: 'ai-tutor', category: 'unclassified' });
    assert.deepEqual(record.error, { name: 'Error', code: 'PROVIDER_X' });
    assert.ok(!JSON.stringify(record).includes('secretprompt'));
    assert.ok(!JSON.stringify(record).includes('person@example.com'));
    assert.ok(!JSON.stringify(record).includes('uid-secret-123'));
    assert.equal(record.provider, 'off');
    assert.equal(record.externalSendingEnabled, false);
  });

  it('claims the generic api-server-error slot only when asked (no double alert)', async () => {
    const { sink, alertDispatcher } = harness();
    const req = new Request('http://localhost/api/ai/tutor', { method: 'POST' });
    const response = await withApiObservability(
      req,
      async () => {
        await alertOnAiRouteProviderFailure(
          new Error('socket reset'),
          { operation: 'ai-tutor', method: 'POST', pathname: '/api/ai/tutor', status: 500 },
          alertDispatcher
        );
        return Response.json({ error: 'An unexpected error occurred while contacting Gemini.' }, { status: 500 });
      },
      { alertDispatcher }
    );
    assert.equal(response.status, 500);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'ai_provider_failure');
  });

  it('alerts a 403 provider-auth failure the generic 5xx wrapper cannot see', async () => {
    const { sink, alertDispatcher } = harness();
    const req = new Request('http://localhost/api/ai/tutor', { method: 'POST' });
    const response = await withApiObservability(
      req,
      async () => {
        await alertOnAiRouteProviderFailure(
          new Error('API_KEY_INVALID'),
          { operation: 'ai-tutor', method: 'POST', pathname: '/api/ai/tutor', status: 403 },
          alertDispatcher
        );
        return Response.json({ error: 'key' }, { status: 403 });
      },
      { alertDispatcher }
    );
    assert.equal(response.status, 403);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'critical');
    assert.deepEqual(sink.records[0].context, {
      operation: 'ai-tutor',
      category: 'provider_auth_rejected',
    });
  });

  it('stays silent for expected external-AI-OFF and never throws on a throwing sink', async () => {
    const { sink, alertDispatcher } = harness();
    const silent = await alertOnAiRouteProviderFailure(
      new AiGuardError('External AI is disabled pending explicit owner authorization.', 503),
      { operation: 'ai-tutor', method: 'POST', pathname: '/api/ai/tutor', status: 503 },
      alertDispatcher
    );
    assert.equal(silent, null);
    assert.equal(sink.records.length, 0);
    const result = await alertOnAiRouteProviderFailure(
      new Error('RESOURCE_EXHAUSTED'),
      { operation: 'ai-tutor', method: 'POST', pathname: '/api/ai/tutor', status: 429 },
      throwingDispatcher
    );
    assert.equal(result, null);
  });

  it('is a fail-closed no-send with no local sink (provider OFF)', async () => {
    const dispatcher = createAlertDispatcher({ env: { CLPA_ALERT_PROVIDER: 'pagerduty' } });
    const result = await alertOnAiProviderFailure(
      { category: 'provider_unavailable', operation: 'ai-tutor' },
      dispatcher
    );
    assert.equal(result?.status, 'no_send_provider_off');
    assert.equal(result?.record.provider, 'off');
    assert.equal(result?.record.externalSendingEnabled, false);
  });
});

// --- RAG gate rejection alerting (gates have no route call site yet) ---

const canonical =
  'Synthetic opening. The synthetic court recorded a narrow procedural point. Synthetic closing.';
const chunkText = 'The synthetic court recorded a narrow procedural point.';
const start = canonical.indexOf('The synthetic');
const chunk = {
  chunkId: 'syn-chunk-secret',
  judgmentId: 'syn-judgment-1',
  citation: '[Synthetic Citation]',
  paragraph: 12,
  page: 4,
  language: 'en',
  text: chunkText,
  canonicalText: canonical,
  charStart: start,
  charEnd: start + chunkText.length,
  authenticationLevel: 'B',
  quarantined: false,
  treatment: 'no_negative_treatment_found',
  treatmentEvidenceCount: 0,
};
const citation = {
  chunkId: 'syn-chunk-secret',
  judgmentId: 'syn-judgment-1',
  paragraph: 12,
  page: 4,
  citation: '[Synthetic Citation]',
  quote: 'recorded a narrow procedural point',
};
const verifiedInput = {
  language: 'en',
  provider: 'off',
  answerText: `A narrow procedural point was recorded ${SECRET}. [[cite:syn-chunk-secret]]`,
  citations: [citation],
  chunks: [chunk],
};

describe('RAG gate rejection alerting', () => {
  it('builds reason-code/count-only alerts; fabrication/quarantine/provider-not-off are critical', () => {
    const alert = buildRagGateRejectionAlert({
      operation: 'rag-answer',
      reasonCodes: ['UNSUPPORTED_CITATION', 'UNSUPPORTED_CITATION', 'PARAGRAPH_MISMATCH'],
    });
    assert.equal(alert.signal, 'rag_gate_rejection');
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(alert.context, {
      operation: 'rag-answer',
      totalRejections: 3,
      reasonCounts: { UNSUPPORTED_CITATION: 2, PARAGRAPH_MISMATCH: 1 },
    });
    assert.equal(
      buildRagGateRejectionAlert({ reasonCodes: ['PARAGRAPH_MISMATCH'] }).severity,
      'warning'
    );
    assert.equal(
      buildRagGateRejectionAlert({ reasonCodes: ['PROVIDER_NOT_OFF'] }).severity,
      'critical'
    );
    // Unknown runtime codes bucket instead of echoing.
    const bucketed = buildRagGateRejectionAlert({ reasonCodes: [SECRET] });
    assert.deepEqual(
      (bucketed.context as { reasonCounts: unknown }).reasonCounts,
      { UNCLASSIFIED: 1 }
    );
    assert.ok(!JSON.stringify(bucketed).includes('secretprompt'));
  });

  it('alerts a refused citation verification, result byte-identical, no ids/text leaked', async () => {
    const { sink, alertDispatcher } = harness();
    const input = {
      ...verifiedInput,
      citations: [{ ...citation, chunkId: 'syn-fabricated-secret' }],
      answerText: `Fabricated ${SECRET}. [[cite:syn-fabricated-secret]]`,
    };
    const expected = verifyAnswerCitations(input);
    const result = await verifyAnswerCitationsWithAlerting(input, { alertDispatcher });
    assert.equal(result.status, 'refused');
    assert.deepEqual(result, expected);
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.signal, 'rag_gate_rejection');
    assert.equal(record.severity, 'critical');
    const serialized = JSON.stringify(record);
    assert.ok(!serialized.includes('secretprompt'));
    assert.ok(!serialized.includes('syn-fabricated-secret'));
    assert.ok(!serialized.includes('person@example.com'));
  });

  it('alerts provider-not-off refusal as critical (config breach signal)', async () => {
    const { sink, alertDispatcher } = harness();
    const result = await verifyAnswerCitationsWithAlerting(
      { ...verifiedInput, provider: 'gemini' },
      { alertDispatcher }
    );
    assert.equal(result.status, 'refused');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'critical');
    assert.deepEqual(
      (sink.records[0].context as { reasonCounts: unknown }).reasonCounts,
      { PROVIDER_NOT_OFF: 1 }
    );
  });

  it('never alerts verified or abstain outcomes', async () => {
    const { sink, alertDispatcher } = harness();
    const verified = await verifyAnswerCitationsWithAlerting(verifiedInput, {
      alertDispatcher,
    });
    assert.equal(verified.status, 'verified');
    const abstain = await verifyAnswerCitationsWithAlerting(
      { ...verifiedInput, answerText: '', citations: [] },
      { alertDispatcher }
    );
    assert.equal(abstain.status, 'abstain');
    assert.equal(sink.records.length, 0);
  });

  it('alerts a rejected grounded answer and stays silent when grounded/abstain', async () => {
    const { sink, alertDispatcher } = harness();
    const passage = {
      id: 'syn-passage-secret',
      judgmentId: 'syn-judgment-1',
      citation: '[Synthetic Citation]',
      paragraph: 12,
      text: chunkText,
      canonicalText: canonical,
      charStart: start,
      charEnd: start + chunkText.length,
      authenticationLevel: 'B' as const,
      treatment: 'no_negative_treatment_found',
      treatmentEvidenceCount: 0,
    };
    const fabricated = {
      language: 'en' as const,
      passages: [passage],
      claims: [
        {
          text: `Claim ${SECRET}`,
          citations: [{ passageId: 'syn-missing-secret', paragraph: 12 }],
        },
      ],
    };
    const expected = validateGroundedAnswer(fabricated);
    const result = await validateGroundedAnswerWithAlerting(fabricated, {
      alertDispatcher,
    });
    assert.equal(result.status, 'rejected');
    assert.deepEqual(result, expected);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'critical');
    assert.ok(!JSON.stringify(sink.records[0]).includes('syn-missing-secret'));
    assert.ok(!JSON.stringify(sink.records[0]).includes('secretprompt'));

    const grounded = await validateGroundedAnswerWithAlerting(
      {
        language: 'en',
        passages: [passage],
        claims: [
          { text: 'Claim.', citations: [{ passageId: passage.id, paragraph: 12 }] },
        ],
      },
      { alertDispatcher }
    );
    assert.equal(grounded.status, 'grounded');
    const abstain = await validateGroundedAnswerWithAlerting(
      { language: 'en', passages: [], claims: [] },
      { alertDispatcher }
    );
    assert.equal(abstain.status, 'abstain');
    assert.equal(sink.records.length, 1);
  });

  it('a throwing sink changes neither refusal nor abstention semantics', async () => {
    const refused = await verifyAnswerCitationsWithAlerting(
      { ...verifiedInput, provider: 'gemini' },
      { alertDispatcher: throwingDispatcher }
    );
    assert.equal(refused.status, 'refused');
    const direct = await alertOnRagGateRejection(
      { reasonCodes: ['QUARANTINED_CHUNK'] },
      throwingDispatcher
    );
    assert.equal(direct, null);
  });
});

describe('reserve-without-commit expiry (ai_reserve_expired; pinned)', () => {
  it('commit after reservation expiry alerts ai_reserve_expired at the ai-usage boundary', async () => {
    const { sink, alertDispatcher } = harness();
    const store = {
      durable: true,
      reserveUsage: async () => ({ replayed: false }),
      commitUsage: async () => {
        throw new UsageLedgerError(
          'INVALID_TRANSITION',
          'Reservation feature:key expired before commit; credits were not charged.'
        );
      },
      releaseUsage: async () => ({}),
    };
    const handle = await reserveAiUsage({
      caller: { uid: 'uid-secret-123', email: 'person@example.com' } as never,
      snapshot: {
        isOwner: false,
        quotas: { aiCreditsPerMonth: 100 },
      } as never,
      feature: 'ai.tutor',
      idempotencyKey: 'key-1',
      store: store as never,
      alertDispatcher,
    });
    await assert.rejects(() => handle.commit());
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'ai_reserve_expired');
    assert.equal(sink.records[0].severity, 'warning');
    assert.ok(!JSON.stringify(sink.records[0]).includes('uid-secret-123'));
  });
});
