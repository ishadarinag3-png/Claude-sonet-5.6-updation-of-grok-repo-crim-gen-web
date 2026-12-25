import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { NextResponse } from 'next/server';
import {
  PaymentDisabledError,
  selectPaymentProvider,
} from '@/lib/commercial/payment-provider';
import { resolveCommercialMode, type PlanId } from '@/lib/commercial/plans';
import { readJsonObject, RequestBodyError } from '@/lib/request-body.server';
import { guardErrorToResponse, requireVerifiedAiCaller } from '@/lib/ai-route-guard.server';

export const dynamic = 'force-dynamic';

/**
 * Checkout is disabled in preview/off/live (no real provider implemented).
 * In explicit sandbox mode it returns a fake session that grants nothing;
 * entitlement could only ever follow a verified webhook.
 */
async function handlePOST(request: Request) {
  const { mode } = resolveCommercialMode();
  if (mode !== 'sandbox') {
    return NextResponse.json(
      { code: 'PAYMENTS_DISABLED', message: 'Payments are not enabled. No purchase is offered.', mode },
      { status: 503 }
    );
  }
  let body: Record<string, unknown>;
  try {
    // Bounded, Content-Type-checked parse (BUG-009): non-JSON → 415,
    // oversized → 413, malformed/non-object → 400 INVALID_JSON as before.
    body = await readJsonObject(request, 16 * 1024);
  } catch (error) {
    if (error instanceof RequestBodyError && error.status !== 400) {
      return NextResponse.json(
        { code: error.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'PAYLOAD_TOO_LARGE' },
        { status: error.status }
      );
    }
    return NextResponse.json({ code: 'INVALID_JSON' }, { status: 400 });
  }
  // Even in sandbox, a checkout session is bound to the verified caller:
  // a caller-supplied uid must never create a session for someone else.
  let caller;
  try {
    caller = await requireVerifiedAiCaller(request);
  } catch (error) {
    return guardErrorToResponse(error) ??
      NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
  }
  const { uid, planId } = (body ?? {}) as { uid?: unknown; planId?: unknown };
  if (
    (uid !== undefined && uid !== caller.uid) ||
    typeof planId !== 'string' || !planId || planId.length > 64
  ) {
    return NextResponse.json({ code: 'INVALID_REQUEST' }, { status: 400 });
  }
  try {
    const session = await selectPaymentProvider().createCheckout({
      uid: caller.uid,
      planId: planId as PlanId,
    });
    return NextResponse.json({ ...session, mode, sandbox: true });
  } catch (error) {
    if (error instanceof PaymentDisabledError) {
      return NextResponse.json({ code: error.code, message: error.message }, { status: error.status });
    }
    throw error;
  }
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function POST(request: Request) {
  return withApiRateLimit(request, {}, () => handlePOST(request));
}
