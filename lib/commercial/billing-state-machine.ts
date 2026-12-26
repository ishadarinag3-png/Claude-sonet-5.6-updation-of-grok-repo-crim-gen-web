/**
 * Billing subscription state machine (pure logic, preview/sandbox).
 *
 * No real payment provider is wired. Transitions are driven only by
 * verified webhook events (see webhook.ts) or the sandbox provider's fake
 * lifecycle — never by a client redirect. Illegal transitions are rejected
 * so a replayed or out-of-order event cannot resurrect a cancelled or
 * expired subscription.
 */

export type BillingStatus =
  | 'incomplete'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'grace'
  | 'suspended'
  | 'cancelled'
  | 'expired';

export type BillingEventType =
  | 'checkout.completed'
  | 'trial.started'
  | 'payment.succeeded'
  | 'payment.failed'
  | 'grace.started'
  | 'grace.expired'
  | 'subscription.cancel_scheduled'
  | 'subscription.cancelled'
  | 'subscription.expired'
  | 'subscription.resumed';

export interface BillingState {
  status: BillingStatus;
  cancelAtPeriodEnd: boolean;
}

export const INITIAL_BILLING_STATE: BillingState = {
  status: 'incomplete',
  cancelAtPeriodEnd: false,
};

const TRANSITIONS: Record<BillingStatus, Partial<Record<BillingEventType, BillingStatus>>> = {
  incomplete: {
    'checkout.completed': 'active',
    'trial.started': 'trialing',
    'subscription.expired': 'expired',
    'subscription.cancelled': 'cancelled',
  },
  trialing: {
    'payment.succeeded': 'active',
    'payment.failed': 'past_due',
    'subscription.cancelled': 'cancelled',
    'subscription.expired': 'expired',
  },
  active: {
    'payment.succeeded': 'active',
    'payment.failed': 'past_due',
    'subscription.cancelled': 'cancelled',
    'subscription.expired': 'expired',
  },
  past_due: {
    'payment.succeeded': 'active',
    'payment.failed': 'past_due',
    'grace.started': 'grace',
    'subscription.cancelled': 'cancelled',
    'subscription.expired': 'expired',
  },
  grace: {
    'payment.succeeded': 'active',
    'grace.expired': 'suspended',
    'subscription.cancelled': 'cancelled',
    'subscription.expired': 'expired',
  },
  suspended: {
    'payment.succeeded': 'active',
    'subscription.resumed': 'active',
    'subscription.cancelled': 'cancelled',
    'subscription.expired': 'expired',
  },
  cancelled: {},
  expired: {},
};

export class IllegalBillingTransitionError extends Error {
  readonly code = 'ILLEGAL_BILLING_TRANSITION';
  constructor(
    readonly from: BillingStatus,
    readonly event: BillingEventType
  ) {
    super(`Illegal billing transition: ${event} is not allowed from ${from}.`);
    this.name = 'IllegalBillingTransitionError';
  }
}

const BILLING_STATUSES: ReadonlySet<string> = new Set([
  'incomplete', 'trialing', 'active', 'past_due', 'grace', 'suspended', 'cancelled', 'expired',
]);
const BILLING_EVENTS: ReadonlySet<string> = new Set([
  'checkout.completed', 'trial.started', 'payment.succeeded', 'payment.failed',
  'grace.started', 'grace.expired', 'subscription.cancel_scheduled',
  'subscription.cancelled', 'subscription.expired', 'subscription.resumed',
]);

export function isBillingStatus(value: unknown): value is BillingStatus {
  return typeof value === 'string' && BILLING_STATUSES.has(value);
}
export function isBillingEventType(value: unknown): value is BillingEventType {
  return typeof value === 'string' && BILLING_EVENTS.has(value);
}

export function canTransition(from: BillingStatus, event: BillingEventType): boolean {
  // Allowlist first: bogus/prototype keys ('constructor', '__proto__')
  // must never resolve through Object.prototype into a transition.
  if (!isBillingStatus(from) || !isBillingEventType(event)) return false;
  if (event === 'subscription.cancel_scheduled') {
    return from === 'trialing' || from === 'active' || from === 'past_due' || from === 'grace';
  }
  return TRANSITIONS[from][event] !== undefined;
}

/** Apply one verified billing event. Throws on illegal transitions. */
export function applyBillingEvent(state: BillingState, event: BillingEventType): BillingState {
  // Snapshot once; truthy-string flags and flipping getters fail closed.
  const snap =
    state && typeof state === 'object' ? { ...(state as unknown as Record<string, unknown>) } : null;
  const status = snap?.status;
  const cancelAtPeriodEnd = snap?.cancelAtPeriodEnd;
  if (!isBillingStatus(status) || typeof cancelAtPeriodEnd !== 'boolean' || !isBillingEventType(event)) {
    throw new IllegalBillingTransitionError(
      (isBillingStatus(status) ? status : 'incomplete') as BillingStatus,
      event as BillingEventType
    );
  }
  if (event === 'subscription.cancel_scheduled') {
    if (!canTransition(status, event)) {
      throw new IllegalBillingTransitionError(status, event);
    }
    return { status, cancelAtPeriodEnd: true };
  }
  const next = TRANSITIONS[status][event];
  if (!next) throw new IllegalBillingTransitionError(status, event);
  return {
    status: next,
    cancelAtPeriodEnd:
      next === 'cancelled' || next === 'expired' ? false : cancelAtPeriodEnd,
  };
}

/** Whether this billing status may grant plan entitlements (grace included). */
export function billingStatusGrantsAccess(status: BillingStatus): boolean {
  return status === 'trialing' || status === 'active' || status === 'grace';
}
