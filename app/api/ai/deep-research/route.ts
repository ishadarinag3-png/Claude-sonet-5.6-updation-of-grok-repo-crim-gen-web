import { withApiObservability } from '@/lib/api-observability.server';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  getGeminiClient,
  formatGeminiError,
  alertOnAiRouteProviderFailure,
  alertOnAiEmptyProviderResponse,
  requireAiProviderText,
  AI_EMPTY_PROVIDER_RESPONSE_CODE,
} from '@/lib/gemini';
import {
  acquireAiQuotaLease,
  assertJsonContentType,
  createResearchPollToken,
  guardErrorToResponse,
  jsonNoStore,
  readBoundedRequestBytes,
  requireAiEntitlement,
  reserveAiRouteUsage,
  requireVerifiedAiCaller,
  verifyResearchPollToken,
  runAiWorkWithTimeout,
  type AiUsageHandle,
  type QuotaLease,
} from '@/lib/ai-route-guard.server';
import { extractGroundingSources, groundingSourcesStep } from '@/lib/grounding-sources';

const MAX_JSON_BODY_BYTES = 32 * 1024;

const DEEP_RESEARCH_START_QUOTA = {
  routeKey: 'ai:deep-research:start',
  maxRequestsPerWindow: 4,
  windowMs: 60_000,
  maxConcurrentPerUser: 1,
  timeoutMs: 60_000,
};

const DEEP_RESEARCH_POLL_QUOTA = {
  routeKey: 'ai:deep-research:poll',
  maxRequestsPerWindow: 30,
  windowMs: 60_000,
  maxConcurrentPerUser: 2,
  timeoutMs: 20_000,
  // Status poll only: the start request already counted against the
  // AI daily cap, so polling must not cross-exhaust it.
  exemptFromDailyCap: true,
};

const startResearchSchema = z.object({
  topic: z.string().min(5).max(2000),
  mode: z.enum(['grounded-search', 'deep-research-agent']).default('grounded-search'),
  jurisdiction: z.string().max(200).optional(),
});

// Poll path returns no sources and makes no verification claim; the
// grounded-search path sanitises provider chunks via extractGroundingSources.
function extractInteractionProgress(interaction: unknown) {
  const data = interaction as {
    status?: string;
    error?: unknown;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
  };

  let fullOutput = '';
  let stepCount = 0;

  for (const step of data.steps ?? []) {
    if (step.type) {
      stepCount += 1;
    }
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item.type === 'text' && typeof item.text === 'string') {
          fullOutput += item.text;
        }
      }
    }
  }

  return {
    status: data.status ?? 'in_progress',
    error: data.error ? 'Research agent reported an execution error. Please retry.' : null,
    stepCount,
    report: fullOutput,
  };
}

async function handlePOST(req: NextRequest) {
  let lease: QuotaLease | null = null;
  let usage: AiUsageHandle | null = null;
  try {
    const caller = await requireVerifiedAiCaller(req);
    const entitlement = await requireAiEntitlement(caller, 'ai.deep_research');
    lease = acquireAiQuotaLease(caller, DEEP_RESEARCH_START_QUOTA);

    assertJsonContentType(req);
    const rawBytes = await readBoundedRequestBytes(req, MAX_JSON_BODY_BYTES);
    let body: unknown;
    try {
      body = JSON.parse(Buffer.from(rawBytes).toString('utf8'));
    } catch {
      return jsonNoStore({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const parsed = startResearchSchema.safeParse(body);
    if (!parsed.success) {
      return jsonNoStore(
        { error: 'Please provide a clear legal research topic (5–2000 characters).' },
        { status: 400 }
      );
    }

    const { topic, mode, jurisdiction } = parsed.data;
    usage = await reserveAiRouteUsage(req, caller, entitlement, 'ai.deep_research');
    const ai = getGeminiClient();

    const researchPrompt = `Conduct rigorous Indian criminal law research for an advocate practicing in ${jurisdiction || 'Punjab, Sangrur District Courts, Sunam Court Complex, and the Punjab & Haryana High Court'}.

Research Topic:
${topic}

Mandatory Requirements:
1. Prioritize official primary Indian sources: India Code (indiacode.nic.in), Supreme Court of India (sci.gov.in), Punjab & Haryana High Court (highcourtchd.gov.in), eCourts, and Gazette of India.
2. Distinguish clearly between pre-01 July 2024 laws (IPC/CrPC/IEA) and post-01 July 2024 laws (BNS/BNSS/BSA) including Section 531 BNSS transitional savings.
3. NEVER fabricate case citations, case numbers, or judgment dates. Only cite cases found directly in the provider-returned search results; otherwise explicitly note where independent verification on official court portals is required.
4. Structure the memorandum with:
   - Executive Legal Position
   - Governing Statutory Provisions (Old Law vs New Law)
   - Judicial Principles & Verified Precedents
   - Practical Punjab Courtroom Procedure & Remedies
   - Verification Checklist for Counsel`;

    if (mode === 'deep-research-agent') {
      const interaction = await runAiWorkWithTimeout(
        { lease, timeoutMs: DEEP_RESEARCH_START_QUOTA.timeoutMs, label: 'Deep research initialization', clientSignal: req.signal, usage },
        (signal) => ai.interactions.create({
          agent: 'deep-research-preview-04-2026',
          input: researchPrompt,
          background: true,
          agent_config: {
            type: 'deep-research',
            thinking_summaries: 'auto',
          },
        }, { signal })
      );

      if (!interaction.id) {
        await alertOnAiEmptyProviderResponse({
          operation: 'ai-deep-research', method: req.method, pathname: '/api/ai/deep-research', status: 502,
        });
        return jsonNoStore(
          { error: 'Unable to initialize background research session.', code: AI_EMPTY_PROVIDER_RESPONSE_CODE },
          { status: 502 }
        );
      }

      const pollToken = createResearchPollToken(caller.uid, interaction.id);

      return jsonNoStore({
        mode: 'deep-research-agent',
        pollToken,
        status: interaction.status ?? 'in_progress',
      });
    }

    const response = await runAiWorkWithTimeout(
      { lease, timeoutMs: DEEP_RESEARCH_START_QUOTA.timeoutMs, label: 'Grounded legal web research', clientSignal: req.signal, usage },
      (signal) => ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: researchPrompt,
        config: {
          tools: [{ googleSearch: {} }],
          abortSignal: signal,
        },
      })
    );

    // Missing/whitespace-only provider text is a 502 provider
    // failure (alerted), never an HTTP 200 pseudo-report. Usage was
    // already committed inside runAiWorkWithTimeout and stands.
    const providerText = await requireAiProviderText({
      text: response.text,
      operation: 'ai-deep-research',
      method: req.method,
      pathname: '/api/ai/deep-research',
      error: 'The AI provider returned no research findings. Please try again.',
    });
    if (!providerText.ok) {
      return jsonNoStore(
        { error: providerText.error, code: providerText.code },
        { status: providerText.status }
      );
    }

    const sources = extractGroundingSources(
      response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []
    );

    return jsonNoStore({
      mode: 'grounded-search',
      status: 'completed',
      report: providerText.text,
      sources,
      steps: [
        'Parsed Indian criminal statutory scope & 01 July 2024 transitional boundary',
        'Queried live web search for statutory text and official judicial rulings',
        groundingSourcesStep(sources.length),
        'Synthesized structured chamber memorandum with verification checklist',
      ],
      // Additive: lets the client localise step chrome (EN/PA/HI) while
      // `steps` above stays the English fallback for unknown codes.
      stepCodes: [
        'parsedScope',
        'queriedWeb',
        { code: 'sourcesReceived', count: sources.length },
        'synthesizedMemo',
      ],
    });
  } catch (error: unknown) {
    try { await usage?.release(); } catch { /* TTL reconciles */ }
    const guardResp = guardErrorToResponse(error);
    if (guardResp) {
      await alertOnAiRouteProviderFailure(error, {
        operation: 'ai-deep-research', method: req.method, pathname: '/api/ai/deep-research', status: guardResp.status,
      });
      return guardResp;
    }
    const formatted = formatGeminiError(error);
    await alertOnAiRouteProviderFailure(error, {
      operation: 'ai-deep-research', method: req.method, pathname: '/api/ai/deep-research', status: formatted.status,
    });
    return jsonNoStore({ error: formatted.message }, { status: formatted.status });
  } finally {
    lease?.release();
  }
}

async function handleGET(req: NextRequest) {
  let lease: QuotaLease | null = null;
  try {
    const caller = await requireVerifiedAiCaller(req);
    // No entitlement re-check on poll: job was authorised at start and the
    // poll token is uid-bound; a mid-job plan lapse must not strand results.
    lease = acquireAiQuotaLease(caller, DEEP_RESEARCH_POLL_QUOTA);

    const pollToken = req.headers.get('x-research-token')?.trim() || '';
    const { interactionId } = verifyResearchPollToken(pollToken, caller.uid);

    const ai = getGeminiClient();
    const interaction = await runAiWorkWithTimeout(
      { lease, timeoutMs: DEEP_RESEARCH_POLL_QUOTA.timeoutMs, label: 'Deep research status check', clientSignal: req.signal },
      (signal) => ai.interactions.get(interactionId, undefined, { signal })
    );
    const extracted = extractInteractionProgress(interaction);

    // A completed interaction with a missing/whitespace-only report
    // is the same empty-provider pseudo-success: alerted 502, not a
    // 200 'completed' with no findings. In-progress (report still
    // empty) and failed (client surfaces the error) pass through.
    if (extracted.status === 'completed') {
      const providerText = await requireAiProviderText({
        text: extracted.report,
        operation: 'ai-deep-research-poll',
        method: req.method,
        pathname: '/api/ai/deep-research',
        error: 'The AI provider returned no research report. Please try again.',
      });
      if (!providerText.ok) {
        return jsonNoStore(
          { error: providerText.error, code: providerText.code },
          { status: providerText.status }
        );
      }
    }

    return jsonNoStore(extracted);
  } catch (error: unknown) {
    const guardResp = guardErrorToResponse(error);
    if (guardResp) {
      await alertOnAiRouteProviderFailure(error, {
        operation: 'ai-deep-research-poll', method: req.method, pathname: '/api/ai/deep-research', status: guardResp.status,
      });
      return guardResp;
    }
    const formatted = formatGeminiError(error);
    await alertOnAiRouteProviderFailure(error, {
      operation: 'ai-deep-research-poll', method: req.method, pathname: '/api/ai/deep-research', status: formatted.status,
    });
    return jsonNoStore({ error: formatted.message }, { status: formatted.status });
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

export async function GET(req: NextRequest) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonNoStore(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { Allow: 'GET' } }
    );
  }
  return withApiObservability(req, () => handleGET(req));
}
