import { createHash } from 'node:crypto';
import type { AuditLogEntry, AuditLogStore } from './audit-log.server';
import {
  SESSION_MAX_CLOCK_SKEW_SECONDS,
  type SessionRevocationStore,
} from './session-revocation.server';
import { sessionRevocationUidHash } from './session-revocation-persistence.server';

/**
 * Session-revocation issuance service (server-only, not runtime-registered).
 *
 * The gap this fills: lib/session-revocation.server.ts can *check* a
 * watermark and lib/session-revocation-persistence.server.ts can *store*
 * one (per-uid and global), and lib/audit-log.server.ts provides a
 * hash-chained audit log — but nothing tied them together, so a future
 * admin route could have revoked sessions unauthorised or unaudited.
 * This layer is the only intended issuance path:
 *
 * 1. Validate: reason is an enum code only (free text, which could carry
 *    PII, is refused), uids/keys are bounded, the watermark is a sane
 *    epoch second (far-future values would brick accounts because
 *    watermarks are monotonic).
 * 2. Authorise via an injected verifier (no live Firebase call here):
 *    owner may revoke per-uid or global; delegated-admin per-uid only
 *    (global revocation is an owner-only incident action). A missing,
 *    throwing or malformed verifier denies. Denials are audited
 *    best-effort; no issuance ever follows a denial.
 * 3. Audit intent BEFORE issuance into the hash chain. If the intent
 *    append fails, nothing is revoked. After issuance a completion
 *    entry must also append; if that fails the call throws instead of
 *    silently succeeding (the revocation itself is monotonic and in the
 *    safe direction, and an idempotent retry finishes the audit).
 * 4. Idempotency: the caller key is hashed and bound to a fingerprint of
 *    the exact parameters. Re-issuing with the same key+parameters
 *    returns already-issued counts with no new audit entries; the same
 *    key with different parameters is refused. A crash between intent
 *    and completion is resumed by retrying with the same key.
 *
 * Privacy: audit/alert payloads carry only SHA-256(uid) for the target,
 * the actor is hashed by the audit module, and the result is counts
 * only — no uid, watermark or hash is returned. Production requires a
 * durable revocation store AND a durable audit store. No UI, no runtime
 * registration, no rules deployment, payments/external AI untouched.
 */

export const REVOCATION_REASON_CODES = [
  'compromised-credential',
  'suspected-compromise',
  'key-compromise',
  'role-change',
  'offboarding',
  'incident-response',
  'policy-enforcement',
  'user-request',
] as const;
export type RevocationReasonCode = (typeof REVOCATION_REASON_CODES)[number];

export type RevocationActorRole = 'owner' | 'delegated-admin';

/** Injected authorisation check; must fail closed in its own adapter. */
export type RevocationActorVerifier = (input: {
  actorUid: string;
  scope: 'uid' | 'global';
}) => Promise<{ authorised: boolean; role: string } | null | undefined>;

/**
 * Existing store interface plus the global-watermark methods the CAS
 * persistence store already implements. A store without them can still
 * issue per-uid revocations; global issuance then fails closed.
 */
export interface RevocationIssuanceStore extends SessionRevocationStore {
  getGlobalRevokedBeforeSeconds?: () => Promise<number | null>;
  revokeAllUsersSessionsIssuedBefore?: (revokedBeforeSeconds: number) => Promise<number>;
}

/** Counts-only alert payload: hashed target, enum codes, no PII/secrets. */
export interface RevocationIssuanceAlert {
  code: 'session.revocation.issued';
  scope: 'uid' | 'global';
  reasonCode: RevocationReasonCode;
  actorRole: RevocationActorRole;
  targetUidHash: string | null;
  issuedCount: number;
  alreadyIssuedCount: number;
}
export type RevocationAlertHook = (alert: RevocationIssuanceAlert) => void | Promise<void>;

export interface RevocationIssuanceRequest {
  actorUid: string;
  scope: 'uid' | 'global';
  /** Required for scope 'uid'; must be absent for scope 'global'. */
  targetUid?: string;
  revokedBeforeSeconds: number;
  reasonCode: RevocationReasonCode;
  idempotencyKey: string;
  nowSeconds?: number;
  verifyActor: RevocationActorVerifier;
}

export interface RevocationIssuanceDeps {
  store: RevocationIssuanceStore;
  auditStore: AuditLogStore;
  /**
   * Production declaration; defaults to process.env.NODE_ENV. Omitting
   * it never bypasses the durable store + audit requirement.
   */
  production?: boolean;
  alertHook?: RevocationAlertHook;
}

/** Counts only: no uid, watermark, hash or free text leaves this layer. */
export interface RevocationIssuanceResult {
  requestedCount: number;
  issuedCount: number;
  alreadyIssuedCount: number;
  auditEntryCount: number;
}

export class RevocationIssuanceValidationError extends Error {
  readonly status = 400;
  readonly code = 'REVOCATION_ISSUANCE_INVALID';
  readonly reasons: string[];
  constructor(reasons: string[]) {
    super('Session revocation request is invalid.');
    this.name = 'RevocationIssuanceValidationError';
    this.reasons = reasons;
  }
}

export class RevocationIssuanceDeniedError extends Error {
  readonly status = 403;
  readonly code = 'REVOCATION_ISSUANCE_DENIED';
  readonly reasons: string[];
  constructor(reasons: string[]) {
    super('Session revocation is not authorised for this actor.');
    this.name = 'RevocationIssuanceDeniedError';
    this.reasons = reasons;
  }
}

export class RevocationIssuanceUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'REVOCATION_ISSUANCE_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'RevocationIssuanceUnavailableError';
  }
}

const UID_MAX_LENGTH = 128;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function isBoundedUid(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= UID_MAX_LENGTH;
}

interface ValidatedRequest {
  actorUid: string;
  scope: 'uid' | 'global';
  targetUidHash: string | null;
  revokedBeforeSeconds: number;
  reasonCode: RevocationReasonCode;
  idempotencyKeyHash: string;
  fingerprint: string;
  nowSeconds: number;
}

function validate(request: RevocationIssuanceRequest): ValidatedRequest {
  if (typeof request !== 'object' || request === null || Array.isArray(request)) {
    throw new RevocationIssuanceValidationError(['request-invalid']);
  }
  const reasons: string[] = [];
  const now = request.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(now) || now <= 0) reasons.push('clock-invalid');
  if (!isBoundedUid(request.actorUid)) reasons.push('actor-uid-invalid');
  if (request.scope !== 'uid' && request.scope !== 'global') reasons.push('scope-invalid');
  if (request.scope === 'uid' && !isBoundedUid(request.targetUid)) {
    reasons.push('target-uid-invalid');
  }
  if (request.scope === 'global' && request.targetUid !== undefined) {
    reasons.push('target-uid-not-allowed-for-global');
  }
  if (
    !Number.isSafeInteger(request.revokedBeforeSeconds) ||
    request.revokedBeforeSeconds <= 0 ||
    (Number.isSafeInteger(now) &&
      request.revokedBeforeSeconds > now + SESSION_MAX_CLOCK_SKEW_SECONDS)
  ) {
    reasons.push('revoked-before-invalid');
  }
  if (!REVOCATION_REASON_CODES.includes(request.reasonCode)) {
    reasons.push('reason-code-invalid');
  }
  if (
    typeof request.idempotencyKey !== 'string' ||
    !IDEMPOTENCY_KEY_PATTERN.test(request.idempotencyKey)
  ) {
    reasons.push('idempotency-key-invalid');
  }
  if (typeof request.verifyActor !== 'function') reasons.push('verifier-missing');
  if (reasons.length > 0) throw new RevocationIssuanceValidationError(reasons);

  const targetUidHash =
    request.scope === 'uid' ? sessionRevocationUidHash(request.targetUid as string) : null;
  const idempotencyKeyHash = sha256(`clpa-revocation-idempotency-v1\n${request.idempotencyKey}`);
  const fingerprint = sha256(
    [
      'clpa-revocation-issuance-v1',
      idempotencyKeyHash,
      sessionRevocationUidHash(request.actorUid),
      request.scope,
      targetUidHash ?? 'global',
      String(request.revokedBeforeSeconds),
      request.reasonCode,
    ].join('\n'),
  );
  return {
    actorUid: request.actorUid,
    scope: request.scope,
    targetUidHash,
    revokedBeforeSeconds: request.revokedBeforeSeconds,
    reasonCode: request.reasonCode,
    idempotencyKeyHash,
    fingerprint,
    nowSeconds: now,
  };
}

function auditMetadata(v: ValidatedRequest, actorRole: RevocationActorRole | 'unknown') {
  return {
    scope: v.scope,
    reasonCode: v.reasonCode,
    actorRole,
    targetUidHash: v.targetUidHash,
    revokedBeforeSeconds: v.revokedBeforeSeconds,
    idempotencyKeyHash: v.idempotencyKeyHash,
    fingerprint: v.fingerprint,
  };
}

function auditDescriptor(
  v: ValidatedRequest,
  actorRole: RevocationActorRole | 'unknown',
  phase: 'intent' | 'issued' | 'denied' | 'failed',
  outcome: 'success' | 'denied' | 'failure',
  extra: Record<string, unknown> = {},
) {
  return {
    eventId: `rev1-${phase}-${v.fingerprint.slice(0, 40)}`,
    occurredAt: new Date(v.nowSeconds * 1000).toISOString(),
    actorRef: v.actorUid,
    action:
      phase === 'denied'
        ? 'session.revocation.denied'
        : phase === 'failed'
          ? 'session.revocation.issued'
          : `session.revocation.${phase}`,
    entityType: 'sessionRevocation',
    entityId: v.targetUidHash ?? 'global',
    outcome,
    summary: 'Session revocation issuance',
    metadata: { ...auditMetadata(v, actorRole), ...extra },
  };
}

function metadataOf(entry: AuditLogEntry): Record<string, unknown> {
  return typeof entry.metadata === 'object' && entry.metadata !== null
    ? (entry.metadata as Record<string, unknown>)
    : {};
}

function assertStoreDeclaration(
  store: unknown,
  methods: string[],
  label: string,
): void {
  const candidate = store as Record<string, unknown> | null;
  if (
    !candidate ||
    methods.some((method) => typeof candidate[method] !== 'function') ||
    (candidate.kind !== 'durable' && candidate.kind !== 'in-memory') ||
    typeof candidate.durable !== 'boolean' ||
    (candidate.kind === 'durable') !== candidate.durable
  ) {
    throw new RevocationIssuanceUnavailableError(
      `Injected ${label} store is malformed; failing closed.`,
    );
  }
}

export async function issueSessionRevocation(
  request: RevocationIssuanceRequest,
  deps: RevocationIssuanceDeps,
): Promise<RevocationIssuanceResult> {
  const v = validate(request);
  if (!deps?.store || !deps?.auditStore) {
    throw new RevocationIssuanceUnavailableError(
      'Revocation store and audit store must be injected; failing closed.',
    );
  }
  if (
    (deps.production !== undefined && typeof deps.production !== 'boolean') ||
    (deps.alertHook !== undefined && typeof deps.alertHook !== 'function')
  ) {
    throw new RevocationIssuanceUnavailableError(
      'Revocation issuance dependencies are malformed; failing closed.',
    );
  }
  assertStoreDeclaration(
    deps.store,
    ['getRevokedBeforeSeconds', 'revokeSessionsIssuedBefore'],
    'revocation',
  );
  assertStoreDeclaration(deps.auditStore, ['append', 'list', 'headHash'], 'audit');

  // --- Durability / capability gates, before authorisation, audit or
  // issuance: a misconfigured production process must not append even
  // a denial entry to a volatile audit store. ---
  const production = deps.production ?? (process.env.NODE_ENV === 'production');
  if (production && (!deps.store.durable || !deps.auditStore.durable)) {
    throw new RevocationIssuanceUnavailableError(
      'Production revocation issuance requires a durable revocation store and a durable audit store; failing closed.',
    );
  }
  if (
    v.scope === 'global' &&
    (typeof deps.store.revokeAllUsersSessionsIssuedBefore !== 'function' ||
      typeof deps.store.getGlobalRevokedBeforeSeconds !== 'function')
  ) {
    throw new RevocationIssuanceUnavailableError(
      'Revocation store does not support global revocation; failing closed.',
    );
  }

  // --- Authorisation (injected verifier, fail closed) ---
  let actorRole: RevocationActorRole | null = null;
  let denyReason = 'actor-not-authorised';
  try {
    const verdict = await request.verifyActor({ actorUid: v.actorUid, scope: v.scope });
    if (
      verdict &&
      verdict.authorised === true &&
      (verdict.role === 'owner' || verdict.role === 'delegated-admin')
    ) {
      actorRole = verdict.role;
    }
  } catch {
    denyReason = 'actor-verifier-unavailable';
  }
  if (actorRole !== null && v.scope === 'global' && actorRole !== 'owner') {
    actorRole = null;
    denyReason = 'global-revocation-owner-only';
  }
  if (actorRole === null) {
    // Best-effort denial audit; the denial stands either way and no
    // issuance can follow it.
    try {
      await deps.auditStore.append(
        auditDescriptor(v, 'unknown', 'denied', 'denied', { denyReason }),
      );
    } catch {
      // Denied regardless; a missing denial entry is a visible chain gap.
    }
    throw new RevocationIssuanceDeniedError([denyReason]);
  }

  // --- Idempotency replay / crash-resume scan ---
  let existing: AuditLogEntry[];
  try {
    existing = await deps.auditStore.list();
  } catch {
    throw new RevocationIssuanceUnavailableError(
      'Audit log unavailable; refusing unaudited revocation issuance.',
    );
  }
  let intentRecorded = false;
  for (const entry of existing) {
    const meta = metadataOf(entry);
    if (meta.idempotencyKeyHash !== v.idempotencyKeyHash) continue;
    if (meta.fingerprint !== v.fingerprint) {
      throw new RevocationIssuanceValidationError(['idempotency-key-parameter-mismatch']);
    }
    if (entry.action === 'session.revocation.intent') intentRecorded = true;
    if (entry.action === 'session.revocation.issued' && entry.outcome === 'success') {
      return {
        requestedCount: 1,
        issuedCount: 0,
        alreadyIssuedCount: 1,
        auditEntryCount: 0,
      };
    }
  }

  let auditEntryCount = 0;
  if (!intentRecorded) {
    try {
      await deps.auditStore.append(auditDescriptor(v, actorRole, 'intent', 'success'));
      auditEntryCount += 1;
    } catch {
      throw new RevocationIssuanceUnavailableError(
        'Audit intent could not be recorded; revocation not issued.',
      );
    }
  }

  // --- Issuance over the existing store interface ---
  let issuedCount = 0;
  let alreadyIssuedCount = 0;
  try {
    const current =
      v.scope === 'uid'
        ? await deps.store.getRevokedBeforeSeconds(request.targetUid as string)
        : await (deps.store.getGlobalRevokedBeforeSeconds as () => Promise<number | null>)();
    if (current !== null && current >= v.revokedBeforeSeconds) {
      alreadyIssuedCount = 1;
    } else if (v.scope === 'uid') {
      await deps.store.revokeSessionsIssuedBefore(
        request.targetUid as string,
        v.revokedBeforeSeconds,
      );
      issuedCount = 1;
    } else {
      await (deps.store.revokeAllUsersSessionsIssuedBefore as (n: number) => Promise<number>)(
        v.revokedBeforeSeconds,
      );
      issuedCount = 1;
    }
  } catch {
    try {
      await deps.auditStore.append(auditDescriptor(v, actorRole, 'failed', 'failure'));
    } catch {
      // Original failure stays authoritative.
    }
    throw new RevocationIssuanceUnavailableError(
      'Session revocation store unavailable; issuance not confirmed.',
    );
  }

  // --- Completion audit must land; never silently succeed unaudited ---
  try {
    await deps.auditStore.append(
      auditDescriptor(v, actorRole, 'issued', 'success', { issuedCount, alreadyIssuedCount }),
    );
    auditEntryCount += 1;
  } catch {
    throw new RevocationIssuanceUnavailableError(
      'Revocation issued but completion audit could not be recorded; retry with the same idempotency key to finish the audit trail.',
    );
  }

  if (deps.alertHook) {
    try {
      await deps.alertHook({
        code: 'session.revocation.issued',
        scope: v.scope,
        reasonCode: v.reasonCode,
        actorRole,
        targetUidHash: v.targetUidHash,
        issuedCount,
        alreadyIssuedCount,
      });
    } catch {
      // Alerting is secondary to the audited issuance; never undo it.
    }
  }

  return { requestedCount: 1, issuedCount, alreadyIssuedCount, auditEntryCount };
}
