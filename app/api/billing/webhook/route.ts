import { NextResponse } from 'next/server';
import { INITIAL_BILLING_STATE, type BillingState } from '@/lib/commercial/billing-state-machine';
import { resolveCommercialMode } from '@/lib/commercial/plans';
import {
  BillingEventStore,
  parseBillingWebhook,
  verifyWebhookSignature,
} from '@/lib/commercial/webhook';

export const dynamic = 'force-dynamic';

/**
 * Sandbox webhook receiver. Raw-body HMAC verification + idempotency by
 * provider event id. State is in-memory sandbox state only — no Firestore
 * write, no real entitlement grant. Outside sandbox mode: 503.
 * A client redirect never reaches this handler and grants nothing.
 */
const eventStore = new BillingEventStore();
const sandboxStates = new Map<string, BillingState>();

export async function POST(request: Request) {
  const { mode } = resolveCommercialMode();
  if (mode !== 'sandbox') {
    return NextResponse.json(
      { code: 'PAYMENTS_DISABLED', message: 'Payments are not enabled.', mode },
      { status: 503 }
    );
  }
  const secret = process.env.CLPA_SANDBOX_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ code: 'SANDBOX_NOT_CONFIGURED' }, { status: 503 });
  }
  const rawBody = await request.text();
  const signature = request.headers.get('x-clpa-signature');
  if (!verifyWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json({ code: 'INVALID_SIGNATURE' }, { status: 400 });
  }
  const parsed = parseBillingWebhook(rawBody);
  if (!parsed.ok) {
    // Unknown event types are ack-ignored; malformed payloads are rejected.
    const status = parsed.code === 'UNKNOWN_EVENT_TYPE' ? 200 : 400;
    return NextResponse.json({ code: parsed.code, applied: false }, { status });
  }
  const current = sandboxStates.get(parsed.event.subscriptionId) ?? { ...INITIAL_BILLING_STATE };
  const result = eventStore.process(parsed.event, current);
  sandboxStates.set(parsed.event.subscriptionId, result.state);
  return NextResponse.json({
    outcome: result.outcome,
    status: result.state.status,
    cancelAtPeriodEnd: result.state.cancelAtPeriodEnd,
    sandbox: true,
    entitlementGranted: false,
  });
}
