import { NextResponse } from 'next/server';
import {
  PaymentDisabledError,
  selectPaymentProvider,
} from '@/lib/commercial/payment-provider';
import { resolveCommercialMode, type PlanId } from '@/lib/commercial/plans';

export const dynamic = 'force-dynamic';

/**
 * Checkout is disabled in preview/off/live (no real provider implemented).
 * In explicit sandbox mode it returns a fake session that grants nothing;
 * entitlement could only ever follow a verified webhook.
 */
export async function POST(request: Request) {
  const { mode } = resolveCommercialMode();
  if (mode !== 'sandbox') {
    return NextResponse.json(
      { code: 'PAYMENTS_DISABLED', message: 'Payments are not enabled. No purchase is offered.', mode },
      { status: 503 }
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ code: 'INVALID_JSON' }, { status: 400 });
  }
  const { uid, planId } = (body ?? {}) as { uid?: unknown; planId?: unknown };
  if (typeof uid !== 'string' || !uid || typeof planId !== 'string' || !planId) {
    return NextResponse.json({ code: 'INVALID_REQUEST' }, { status: 400 });
  }
  try {
    const session = await selectPaymentProvider().createCheckout({
      uid,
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
