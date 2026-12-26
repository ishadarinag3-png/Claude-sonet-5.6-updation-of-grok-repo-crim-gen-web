import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { NextResponse } from 'next/server';
import { INITIAL_BILLING_STATE, type BillingState } from '@/lib/commercial/billing-state-machine';
import { resolveCommercialMode } from '@/lib/commercial/plans';
import {
  BillingEventStore,
  BillingEventStoreCapacityError,
  parseBillingWebhook,
  verifyWebhookSignature,
  verifyWebhookSignatureWithTimestamp,
} from '@/lib/commercial/webhook';
import { AiGuardError, readBoundedRequestBytes } from '@/lib/ai-route-guard.server';
import { alertOnWebhookFailure } from '@/lib/ops-alerting.server';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

export const dynamic = 'force-dynamic';

/**
 * Sandbox webhook receiver. Raw-body HMAC verification + idempotency by
 * provider event id. State is in-memory sandbox state only — no Firestore
 * write, no real entitlement grant. Outside sandbox mode: 503.
 * A client redirect never reaches this handler and grants nothing.
 *
 * Ops alerting (provider OFF / no-send) fires on signature rejection,
 * replay/quarantine outcomes and event-store capacity exhaustion —
 * coarse category only, never payload, signature or provider ids —
 * and never changes acceptance semantics or response codes.
 */
const eventStore = new BillingEventStore();
const sandboxStates = new Map<string, BillingState>();
const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const MAX_SANDBOX_SUBSCRIPTIONS = 10_000;
// Webhook outcomes are per-delivery state: never cacheable.
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

/** Alerting must never change acceptance semantics or response codes. */
async function safeAlert(
  input: Parameters<typeof alertOnWebhookFailure>[0]
): Promise<void> {
  try {
    await alertOnWebhookFailure(input);
  } catch {
    // Provider OFF / no-send: a broken alert sink changes nothing.
  }
}

async function handlePOST(request: Request) {
  const { mode } = resolveCommercialMode();
  // Kill switch overrides every mode incl. sandbox, before secret,
  // body or signature work; the kill value itself is never echoed.
  if (isKillSwitchActive('payments')) {
    return NextResponse.json(
      { code: 'PAYMENTS_DISABLED', message: 'Payments are not enabled.', mode },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  if (mode !== 'sandbox') {
    return NextResponse.json(
      { code: 'PAYMENTS_DISABLED', message: 'Payments are not enabled.', mode },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  const secret = process.env.CLPA_SANDBOX_WEBHOOK_SECRET;
  // A blank/whitespace secret is no secret: never HMAC with a blank key.
  if (!secret || !secret.trim()) {
    return NextResponse.json(
      { code: 'SANDBOX_NOT_CONFIGURED' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  let rawBody: string;
  try {
    // Bounded read before signature work: an unauthenticated sender must
    // not be able to force unbounded memory allocation in sandbox mode.
    const rawBytes = await readBoundedRequestBytes(request, MAX_WEBHOOK_BODY_BYTES);
    rawBody = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
  } catch (error) {
    if (error instanceof AiGuardError) {
      return NextResponse.json({ code: 'PAYLOAD_TOO_LARGE' }, { status: error.status, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(
      { code: 'MALFORMED_BODY' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const signature = request.headers.get('x-clpa-signature');
  // Timestamped headers (t=<unix>,sha256=<hex>) get replay-window
  // enforcement; the legacy sandbox header remains accepted in sandbox
  // only, where event-id dedupe still applies. Outside sandbox: 503 above.
  const signatureOk =
    signature !== null && /(^|,)\s*t=/.test(signature)
      ? verifyWebhookSignatureWithTimestamp(rawBody, signature, secret)
      : verifyWebhookSignature(rawBody, signature, secret);
  if (!signatureOk) {
    try {
      await alertOnWebhookFailure({ category: 'signature_rejected' });
    } catch {
      // Alerting never changes acceptance semantics or response codes.
    }
    const rejected = NextResponse.json({ code: 'INVALID_SIGNATURE' }, { status: 400 });
    rejected.headers.set('Cache-Control', 'no-store, max-age=0');
    return rejected;
  }
  const parsed = parseBillingWebhook(rawBody);
  if (!parsed.ok) {
    if (parsed.code === 'UNKNOWN_EVENT_TYPE' && parsed.eventId) {
      // Quarantine under the event id (ack-ignore): a later same-id
      // delivery can never apply or grant.
      try {
        const quarantined = eventStore.quarantine(parsed.eventId, parsed.eventType ?? 'unknown');
        await safeAlert({
          category:
            quarantined.outcome === 'duplicate' && quarantined.fingerprintMismatch
              ? 'fingerprint_mismatch'
              : quarantined.outcome === 'duplicate'
                ? 'duplicate_replay'
                : 'quarantined_unknown_type',
        });
        return NextResponse.json(
          { code: parsed.code, applied: false, outcome: quarantined.outcome },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      } catch (error) {
        if (error instanceof BillingEventStoreCapacityError) {
          await safeAlert({ category: 'event_store_capacity', error });
          return NextResponse.json({ code: error.code }, { status: error.status, headers: NO_STORE_HEADERS });
        }
        // Unknown internal failure: constant generic shape,
        // internals never leak via a framework 500.
        return NextResponse.json(
          { code: 'WEBHOOK_UNAVAILABLE', applied: false },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
    }
    return NextResponse.json(
      { code: parsed.code, applied: false },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (
    !sandboxStates.has(parsed.event.subscriptionId) &&
    sandboxStates.size >= MAX_SANDBOX_SUBSCRIPTIONS
  ) {
    return NextResponse.json({ code: 'SANDBOX_CAPACITY_FULL' }, { status: 503, headers: NO_STORE_HEADERS });
  }
  const current = sandboxStates.get(parsed.event.subscriptionId) ?? { ...INITIAL_BILLING_STATE };
  let result;
  try {
    result = eventStore.process(parsed.event, current);
  } catch (error) {
    if (error instanceof BillingEventStoreCapacityError) {
      await safeAlert({ category: 'event_store_capacity', error });
      return NextResponse.json({ code: error.code }, { status: error.status, headers: NO_STORE_HEADERS });
    }
    // Unknown internal failure: constant generic shape,
    // internals never leak via a framework 500.
    return NextResponse.json(
      { code: 'WEBHOOK_UNAVAILABLE', applied: false },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  // Only an applied event moves sandbox state: a duplicate returns the
  // prior result, which must not overwrite newer state.
  if (result.outcome === 'applied') {
    sandboxStates.set(parsed.event.subscriptionId, result.state);
  }
  if (result.outcome === 'duplicate') {
    await safeAlert({
      category: result.fingerprintMismatch
        ? 'fingerprint_mismatch'
        : 'duplicate_replay',
    });
  }
  return NextResponse.json(
    {
      outcome: result.outcome,
      status: result.state.status,
      cancelAtPeriodEnd: result.state.cancelAtPeriodEnd,
      sandbox: true,
      entitlementGranted: false,
    },
    { headers: NO_STORE_HEADERS }
  );
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED' },
      { status: 405, headers: { ...NO_STORE_HEADERS, Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}
