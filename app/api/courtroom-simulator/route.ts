import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  COURTROOM_SIMULATOR_DISCLAIMER,
  SIMULATOR_FORUMS,
  SIMULATOR_SCENARIOS,
  assertSimulatorStorageSafety,
  evaluateSimulatorDebrief,
  evaluateSimulatorDecision,
} from '@/lib/courtroom-simulator';

// Strict objects: smuggled declarations (filingReady, ...) are refused,
// never stripped into a clean evaluation.
const EvaluateStepSchema = z
  .object({
    action: z.literal('evaluate_step'),
    scenarioId: z.string().min(1).max(128),
    stepId: z.string().min(1).max(128),
    choiceId: z.string().min(1).max(128),
  })
  .strict();

const EvaluateDebriefSchema = z
  .object({
    action: z.literal('evaluate_debrief'),
    scenarioId: z.string().min(1).max(128),
    selections: z
      .array(
        z
          .object({
            stepId: z.string().min(1).max(128),
            choiceId: z.string().min(1).max(128),
          })
          .strict()
      )
      .min(1)
      .max(50),
  })
  .strict();

const SimulatorPostSchema = z.discriminatedUnion('action', [
  EvaluateStepSchema,
  EvaluateDebriefSchema,
]);

async function handleGET() {
  const storageSafety = assertSimulatorStorageSafety();

  return NextResponse.json(
    {
      fictionalTrainingOnly: true,
      unencryptedClientNotesAllowed: false,
      filingReady: false,
      notLegalAdvice: true,
      editorialStage: 'draft',
      disclaimer: COURTROOM_SIMULATOR_DISCLAIMER,
      storageSafety,
      forums: SIMULATOR_FORUMS,
      scenarios: SIMULATOR_SCENARIOS,
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

async function handlePOST(request: Request) {
  let body: unknown;
  try {
    body = await readJsonObject(request);
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const parsed = SimulatorPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Validation failed for courtroom simulator request.',
        // Bounded: an oversized selections array yields an issue per
        // element — cap count and length (intake pattern).
        issues: parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`.slice(0, 200)),
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (parsed.data.action === 'evaluate_step') {
    const result = evaluateSimulatorDecision({
      scenarioId: parsed.data.scenarioId,
      stepId: parsed.data.stepId,
      choiceId: parsed.data.choiceId,
    });
    return NextResponse.json(result, {
      status: result.ok ? 200 : 422,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const debrief = evaluateSimulatorDebrief({
    scenarioId: parsed.data.scenarioId,
    selections: parsed.data.selections,
  });
  return NextResponse.json(debrief, {
    status: debrief.ok ? 200 : 422,
    headers: { 'Cache-Control': 'no-store' },
  });
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: Request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, () => handleGET());
}

export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}
