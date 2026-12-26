import { withVerifiedUidApiRateLimit } from '@/lib/authenticated-api-rate-limit.server';
import { NextResponse } from 'next/server';
import {
  PaymentDisabledError,
  selectPaymentProvider,
} from '@/lib/commercial/payment-provider';
import { resolveCommercialMode, type PlanId } from '@/lib/commercial/plans';
import { readJsonObject, RequestBodyError } from '@/lib/request-body.server';
import type { VerifiedAiCaller } from '@/lib/ai-route-guard.server';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

export const dynamic = 'force-dynamic';

// Checkout responses carry a session id / caller uid: never cacheable.
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

/**
 * Checkout is disabled in preview/off/live (no real provider implemented).
 * In explicit sandbox mode it returns a fake session that grants nothing;
 * entitlement could only ever follow a verified webhook.
 */
async function handlePOST(request: Request, caller: VerifiedAiCaller | null) {
  const { mode } = resolveCommercialMode();
  // Kill switch overrides every mode incl. sandbox, before body parsing;
  // the kill value itself is never echoed.
  if (isKillSwitchActive('payments')) {
    return NextResponse.json(
      { code: 'PAYMENTS_DISABLED', message: 'Payments are not enabled. No purchase is offered.', mode },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  if (mode !== 'sandbox') {
    return NextResponse.json(
      { code: 'PAYMENTS_DISABLED', message: 'Payments are not enabled. No purchase is offered.', mode },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  // Even in sandbox, a checkout session is bound to the verified caller:
  // authorisation precedes body parsing, so an anonymous caller gets 401
  // regardless of body shape and no unauthenticated bytes are parsed. A
  // caller-supplied uid must never create a session for someone else.
  // The wrapper verified any presented token; anonymous reaches here only
  // for the payments-disabled response above.
  if (!caller) {
    return NextResponse.json(
      { code: 'UNAUTHORIZED' },
      { status: 401, headers: NO_STORE_HEADERS }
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
        { status: error.status, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ code: 'INVALID_JSON' }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const { uid, planId } = (body ?? {}) as { uid?: unknown; planId?: unknown };
  if (
    (uid !== undefined && uid !== caller.uid) ||
    typeof planId !== 'string' || !planId || planId.length > 64
  ) {
    return NextResponse.json({ code: 'INVALID_REQUEST' }, { status: 400, headers: NO_STORE_HEADERS });
  }
  try {
    const session = await selectPaymentProvider().createCheckout({
      uid: caller.uid,
      planId: planId as PlanId,
    });
    // Route-level invariants win over anything the provider returns:
    // sandbox only, and checkout creation never grants entitlement.
    return NextResponse.json(
      { ...session, mode, sandbox: true, entitlementGranted: false },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (error instanceof PaymentDisabledError) {
      return NextResponse.json(
        { code: error.code, message: error.message },
        { status: error.status, headers: NO_STORE_HEADERS }
      );
    }
    // Unknown provider failure: constant generic shape, internals never
    // leak via a framework 500; nothing was granted.
    return NextResponse.json(
      { code: 'CHECKOUT_UNAVAILABLE', message: 'Checkout is unavailable. No purchase was made.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

// Optional mode: a presented token is verified and its uid keys the rate
// limiter; anonymous keeps the payments-disabled response under IP
// limiting. Production fails closed without a durable shared store.
export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED' },
      { status: 405, headers: { ...NO_STORE_HEADERS, Allow: 'POST' } }
    );
  }
  return withVerifiedUidApiRateLimit(
    request,
    {},
    (caller) => handlePOST(request, caller),
    { mode: 'optional' }
  );
}
