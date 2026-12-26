import { createHash } from 'node:crypto';

/**
 * User data rights infrastructure (interface grade, fail-closed).
 *
 * Covers three surfaces that must exist before any commercial launch:
 *   1. Consent records + evaluation (latest record wins, anything
 *      missing / withdrawn / stale-version / malformed denies).
 *   2. User data export manifests (deterministic, SHA-256 hashed,
 *      secret-shaped keys redacted, other-user records refused).
 *   3. Deletion-request lifecycle (request -> identity verification ->
 *      owner approval for MANUAL processing -> manual completion with
 *      evidence reference).
 *
 * This module deliberately performs NO live deletion and NO live export
 * delivery. There is no delete function here at all: completion can only
 * be recorded as a manual owner action with an evidence reference, and
 * `systemDeleted` is typed `false`. Retention periods, response SLAs,
 * identity-verification method and the legal basis for retained
 * categories are owner/counsel decisions; the numbers below are preview
 * policy, NOT owner-approved.
 *
 * Store injection is required in every environment: there is no
 * default/fallback store, because a silently minted in-memory store
 * would fork consent/deletion records across instances. Production
 * and `requireDurable` callers refuse volatile state with 503,
 * matching the consent / audit-log / owner-decisions / Gate 0 /
 * privacy services. The in-memory store below exists only for
 * explicit injection in dev/test.
 */
export const USER_RIGHTS_POLICY = Object.freeze({
  mode: 'preview',
  ownerApproved: false,
  liveDeletionEnabled: false,
  liveExportDeliveryEnabled: false,
  requiresInjectedStore: true,
  fallbackStore: false,
  maxExportRecords: 10_000,
  maxExportBytes: 25 * 1024 * 1024,
  maxConsentRecords: 10_000,
  maxDeletionRequests: 10_000,
  consentClockSkewMs: 5 * 60 * 1000,
  deletionConfirmationPhrase: 'DELETE MY DATA',
} as const);

export class UserRightsUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'USER_RIGHTS_STORE_UNAVAILABLE';
  constructor(message = 'User rights store unavailable: durable adapter required in production') {
    super(message);
    this.name = 'UserRightsUnavailableError';
  }
}

export class UserRightsRequestError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'UserRightsRequestError';
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* Data category registry                                              */
/* ------------------------------------------------------------------ */

export type DataCategoryId =
  | 'profile'
  | 'learning_progress'
  | 'diary_workspace'
  | 'ai_usage'
  | 'consent_records'
  | 'subscriptions_billing'
  | 'security_audit';

export interface DataCategory {
  id: DataCategoryId;
  exportable: boolean;
  selfServiceDeletable: boolean;
  retentionNote: string;
}

export const DATA_CATEGORIES: readonly DataCategory[] = [
  {
    id: 'profile',
    exportable: true,
    selfServiceDeletable: true,
    retentionNote: 'Account profile; deletion subject to owner identity verification.',
  },
  {
    id: 'learning_progress',
    exportable: true,
    selfServiceDeletable: true,
    retentionNote: 'Lesson progress and assessment history owned by the user.',
  },
  {
    id: 'diary_workspace',
    exportable: true,
    selfServiceDeletable: true,
    retentionNote: 'Advocate diary / chamber workspace entries; may contain third-party matter data, manual review required.',
  },
  {
    id: 'ai_usage',
    exportable: true,
    selfServiceDeletable: true,
    retentionNote: 'AI usage counters and reservations; financial reconciliation may require retention, owner decision.',
  },
  {
    id: 'consent_records',
    exportable: true,
    selfServiceDeletable: false,
    retentionNote: 'Consent history is the evidence that processing was authorised; retained while the account exists.',
  },
  {
    id: 'subscriptions_billing',
    exportable: true,
    selfServiceDeletable: false,
    retentionNote: 'Billing/tax records retained under statutory obligations; exact period is a counsel/owner decision.',
  },
  {
    id: 'security_audit',
    exportable: false,
    selfServiceDeletable: false,
    retentionNote: 'Security audit trail retained for abuse investigation; never self-service deletable.',
  },
] as const;

const CATEGORY_BY_ID = new Map(DATA_CATEGORIES.map((c) => [c.id, c]));

/* ------------------------------------------------------------------ */
/* Consent                                                             */
/* ------------------------------------------------------------------ */

export type ConsentPurpose =
  | 'account_service'
  | 'learning_progress'
  | 'external_ai_processing'
  | 'marketing_communications';

export const CONSENT_PURPOSES: readonly ConsentPurpose[] = [
  'account_service',
  'learning_progress',
  'external_ai_processing',
  'marketing_communications',
] as const;

export interface ConsentRecord {
  uid: string;
  purpose: ConsentPurpose;
  granted: boolean;
  /** Consent text version the user saw, e.g. '2026-12-25'. */
  version: string;
  capturedAt: string;
  source: string;
  locale: 'en' | 'pa' | 'hi' | 'bilingual';
}

export type ConsentDenyReason =
  | 'granted'
  | 'missing'
  | 'withdrawn'
  | 'version_mismatch'
  | 'future_dated'
  | 'malformed'
  | 'conflicting_records';

export interface ConsentEvaluation {
  allowed: boolean;
  reason: ConsentDenyReason;
  record: ConsentRecord | null;
}

function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

export function validateConsentRecord(record: ConsentRecord): void {
  if (!record || typeof record.uid !== 'string' || !record.uid.trim()) {
    throw new UserRightsRequestError('consent record requires a uid');
  }
  if (!CONSENT_PURPOSES.includes(record.purpose)) {
    throw new UserRightsRequestError(`unknown consent purpose: ${String(record.purpose)}`);
  }
  if (typeof record.granted !== 'boolean') {
    throw new UserRightsRequestError('consent granted must be boolean');
  }
  if (typeof record.version !== 'string' || !record.version.trim()) {
    throw new UserRightsRequestError('consent record requires a version');
  }
  if (!isValidIsoDate(record.capturedAt)) {
    throw new UserRightsRequestError('consent record requires a valid capturedAt');
  }
  if (typeof record.source !== 'string' || !record.source.trim() || record.source.length > 100) {
    throw new UserRightsRequestError('consent record requires a bounded source');
  }
  if (!['en', 'pa', 'hi', 'bilingual'].includes(record.locale)) {
    throw new UserRightsRequestError(`unknown consent locale: ${String(record.locale)}`);
  }
}

/**
 * Latest record for (uid, purpose) decides. Missing, withdrawn,
 * stale-version, future-dated, malformed or same-instant-conflicting
 * records all deny — consent is never inferred.
 */
export function evaluateConsent(
  records: readonly ConsentRecord[],
  query: { uid: string; purpose: ConsentPurpose; requiredVersion: string; now: string },
): ConsentEvaluation {
  const deny = (reason: ConsentDenyReason): ConsentEvaluation => ({
    allowed: false,
    reason,
    record: null,
  });
  if (!query.uid || !CONSENT_PURPOSES.includes(query.purpose) || !query.requiredVersion) {
    return deny('malformed');
  }
  const nowMs = Date.parse(query.now);
  if (Number.isNaN(nowMs)) return deny('malformed');

  const matching = records.filter((r) => r && r.uid === query.uid && r.purpose === query.purpose);
  if (!matching.length) return deny('missing');

  for (const record of matching) {
    try {
      validateConsentRecord(record);
    } catch {
      return deny('malformed');
    }
    if (Date.parse(record.capturedAt) > nowMs + USER_RIGHTS_POLICY.consentClockSkewMs) {
      return deny('future_dated');
    }
  }

  const latestMs = Math.max(...matching.map((r) => Date.parse(r.capturedAt)));
  const latest = matching.filter((r) => Date.parse(r.capturedAt) === latestMs);
  if (new Set(latest.map((r) => r.granted)).size > 1) return deny('conflicting_records');
  const record = latest[0];
  if (!record.granted) return { allowed: false, reason: 'withdrawn', record };
  if (record.version !== query.requiredVersion) {
    return { allowed: false, reason: 'version_mismatch', record };
  }
  return { allowed: true, reason: 'granted', record };
}

/* ------------------------------------------------------------------ */
/* Export manifest                                                     */
/* ------------------------------------------------------------------ */

const SECRET_KEY =
  /(password|passwd|secret|token|api[-_]?key|credential|private[-_]?key|authorization|cookie|session)/i;
const SECRET_VALUE = /(-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+\S+|sk-[A-Za-z0-9_-]{16,})/;

function sha256(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

function redact(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') return SECRET_VALUE.test(value) ? '[redacted]' : value;
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new UserRightsRequestError('export record is circular');
    seen.add(value);
    const out = value.map((item) => redact(item, seen));
    seen.delete(value);
    return out;
  }
  if (typeof value === 'object') {
    if (seen.has(value)) throw new UserRightsRequestError('export record is circular');
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = SECRET_KEY.test(key)
        ? '[redacted]'
        : redact((value as Record<string, unknown>)[key], seen);
    }
    seen.delete(value);
    return out;
  }
  throw new UserRightsRequestError('export record contains a non-JSON value');
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export interface ExportSection {
  category: DataCategoryId;
  recordCount: number;
  sha256: string;
  records: unknown[];
}

export interface UserDataExport {
  version: 1;
  uid: string;
  generatedAt: string;
  format: 'json';
  /** Typed false: this builds a manifest, it never delivers live data. */
  liveDelivery: false;
  recordCount: number;
  sections: ExportSection[];
  manifestSha256: string;
}

export function buildUserDataExport(input: {
  uid: string;
  generatedAt: string;
  categories: Partial<Record<DataCategoryId, readonly unknown[]>>;
}): UserDataExport {
  if (!input.uid?.trim()) throw new UserRightsRequestError('export requires a uid');
  if (!isValidIsoDate(input.generatedAt)) {
    throw new UserRightsRequestError('export requires a valid generatedAt');
  }
  const sections: ExportSection[] = [];
  let recordCount = 0;
  let totalBytes = 0;

  for (const categoryId of Object.keys(input.categories).sort()) {
    const category = CATEGORY_BY_ID.get(categoryId as DataCategoryId);
    if (!category) throw new UserRightsRequestError(`unknown data category: ${categoryId}`);
    if (!category.exportable) {
      throw new UserRightsRequestError(`data category is not exportable: ${categoryId}`);
    }
    const raw = input.categories[category.id] ?? [];
    recordCount += raw.length;
    if (recordCount > USER_RIGHTS_POLICY.maxExportRecords) {
      throw new UserRightsRequestError('export record cap exceeded');
    }
    const records = raw.map((record) => {
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        throw new UserRightsRequestError('export record must be an object scoped to the user');
      }
      const owner =
        (record as Record<string, unknown>).uid ??
        (record as Record<string, unknown>).ownerUid;
      if (owner !== input.uid) {
        throw new UserRightsRequestError('export refused: record belongs to another user');
      }
      return redact(record, new WeakSet());
    });
    records.sort((a, b) => canonical(a).localeCompare(canonical(b)));
    const body = canonical(records);
    totalBytes += Buffer.byteLength(body, 'utf8');
    if (totalBytes > USER_RIGHTS_POLICY.maxExportBytes) {
      throw new UserRightsRequestError('export size cap exceeded');
    }
    sections.push({
      category: category.id,
      recordCount: records.length,
      sha256: sha256(body),
      records,
    });
  }

  const manifestSha256 = sha256(
    canonical({
      uid: input.uid,
      generatedAt: input.generatedAt,
      sections: sections.map((s) => ({
        category: s.category,
        recordCount: s.recordCount,
        sha256: s.sha256,
      })),
    }),
  );
  return {
    version: 1,
    uid: input.uid,
    generatedAt: input.generatedAt,
    format: 'json',
    liveDelivery: false,
    recordCount,
    sections,
    manifestSha256,
  };
}

/* ------------------------------------------------------------------ */
/* Deletion-request lifecycle (manual only, never live deletion)       */
/* ------------------------------------------------------------------ */

export type DeletionRequestStatus =
  | 'pending_verification'
  | 'identity_verified'
  | 'approved_for_manual_processing'
  | 'rejected'
  | 'cancelled_by_user'
  | 'completed_manual';

export interface DeletionHistoryEntry {
  action: string;
  actor: 'user' | 'owner' | 'system';
  at: string;
  evidenceRef?: string;
}

export interface DeletionRequest {
  id: string;
  uid: string;
  status: DeletionRequestStatus;
  eligibleCategories: DataCategoryId[];
  retainedCategories: { id: DataCategoryId; retentionNote: string }[];
  requestedAt: string;
  /** Typed false: nothing in this module deletes live data. */
  liveDeletion: false;
  systemDeleted: false;
  scheduledDeletionAt: null;
  history: DeletionHistoryEntry[];
}

export function createDeletionRequest(input: {
  uid: string;
  authenticatedUid: string;
  confirmation: string;
  requestedCategories: readonly DataCategoryId[];
  now: string;
}): DeletionRequest {
  if (!input.uid || input.authenticatedUid !== input.uid) {
    throw new UserRightsRequestError(
      'deletion request requires the authenticated user to match the account',
      403,
    );
  }
  if (input.confirmation !== USER_RIGHTS_POLICY.deletionConfirmationPhrase) {
    throw new UserRightsRequestError(
      `deletion request requires exact confirmation: ${USER_RIGHTS_POLICY.deletionConfirmationPhrase}`,
    );
  }
  if (!isValidIsoDate(input.now)) {
    throw new UserRightsRequestError('deletion request requires a valid timestamp');
  }
  const requested = [...new Set(input.requestedCategories)];
  if (!requested.length) {
    throw new UserRightsRequestError('deletion request requires at least one data category');
  }
  const eligible: DataCategoryId[] = [];
  const retained: DeletionRequest['retainedCategories'] = [];
  for (const id of requested) {
    const category = CATEGORY_BY_ID.get(id);
    if (!category) throw new UserRightsRequestError(`unknown data category: ${String(id)}`);
    if (category.selfServiceDeletable) eligible.push(id);
    else retained.push({ id, retentionNote: category.retentionNote });
  }
  eligible.sort();
  retained.sort((a, b) => a.id.localeCompare(b.id));
  const id = `del_${sha256(`${input.uid}|${input.now}|${requested.sort().join(',')}`).slice(0, 16)}`;
  return {
    id,
    uid: input.uid,
    status: 'pending_verification',
    eligibleCategories: eligible,
    retainedCategories: retained,
    requestedAt: input.now,
    liveDeletion: false,
    systemDeleted: false,
    scheduledDeletionAt: null,
    history: [{ action: 'created', actor: 'user', at: input.now }],
  };
}

export type DeletionAction =
  | 'verify_identity'
  | 'approve_for_manual_processing'
  | 'reject'
  | 'cancel_by_user'
  | 'mark_completed_manual';

const TRANSITIONS: Record<DeletionAction, { from: DeletionRequestStatus[]; to: DeletionRequestStatus; actor: 'user' | 'owner' }> = {
  verify_identity: { from: ['pending_verification'], to: 'identity_verified', actor: 'owner' },
  approve_for_manual_processing: {
    from: ['identity_verified'],
    to: 'approved_for_manual_processing',
    actor: 'owner',
  },
  reject: {
    from: ['pending_verification', 'identity_verified', 'approved_for_manual_processing'],
    to: 'rejected',
    actor: 'owner',
  },
  cancel_by_user: {
    from: ['pending_verification', 'identity_verified'],
    to: 'cancelled_by_user',
    actor: 'user',
  },
  mark_completed_manual: {
    from: ['approved_for_manual_processing'],
    to: 'completed_manual',
    actor: 'owner',
  },
};

export function transitionDeletionRequest(
  request: DeletionRequest,
  input: { action: DeletionAction; actor: 'user' | 'owner'; now: string; evidenceRef?: string },
): DeletionRequest {
  // Own-property lookup only: 'constructor'/'__proto__'/'toString'
  // are unknown actions, never inherited-object "rules". Echo is
  // bounded; malformed request/input is a typed error, not TypeError.
  const action: unknown =
    input && typeof input === 'object' ? input.action : undefined;
  const rule =
    typeof action === 'string' &&
    Object.prototype.hasOwnProperty.call(TRANSITIONS, action)
      ? TRANSITIONS[action as DeletionAction]
      : undefined;
  if (!rule) {
    let echo = '<unprintable>';
    try { echo = String(action).slice(0, 128); } catch { /* keep placeholder */ }
    throw new UserRightsRequestError(`unknown deletion action: ${echo}`);
  }
  if (!request || typeof request !== 'object') {
    throw new UserRightsRequestError('deletion transition requires a request record');
  }
  if (!isValidIsoDate(input.now)) {
    throw new UserRightsRequestError('deletion transition requires a valid timestamp');
  }
  if (input.actor !== rule.actor) {
    throw new UserRightsRequestError(
      `deletion action ${input.action} requires the ${rule.actor}`,
      403,
    );
  }
  if (!rule.from.includes(request.status)) {
    throw new UserRightsRequestError(
      `invalid deletion transition: ${input.action} from ${request.status}`,
      409,
    );
  }
  if (input.action === 'mark_completed_manual') {
    if (!input.evidenceRef?.trim()) {
      throw new UserRightsRequestError(
        'manual completion requires an evidence reference (ticket/record id)',
      );
    }
  }
  return {
    ...request,
    status: rule.to,
    liveDeletion: false,
    systemDeleted: false,
    scheduledDeletionAt: null,
    history: [
      ...request.history,
      {
        action: input.action,
        actor: input.actor,
        at: input.now,
        ...(input.evidenceRef ? { evidenceRef: input.evidenceRef } : {}),
      },
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Store boundary                                                      */
/* ------------------------------------------------------------------ */

export interface UserRightsStore {
  kind: 'in-memory' | 'durable';
  durable: boolean;
  saveConsent(record: ConsentRecord): Promise<void>;
  listConsent(uid: string): Promise<ConsentRecord[]>;
  saveDeletionRequest(request: DeletionRequest): Promise<void>;
  getDeletionRequest(uid: string, id: string): Promise<DeletionRequest | null>;
}

export function createInMemoryUserRightsStore(): UserRightsStore {
  const consents: ConsentRecord[] = [];
  const requests = new Map<string, DeletionRequest>();
  return {
    kind: 'in-memory',
    durable: false,
    async saveConsent(record) {
      validateConsentRecord(record);
      if (consents.length >= USER_RIGHTS_POLICY.maxConsentRecords) {
        throw new UserRightsRequestError('consent record cap exceeded', 429);
      }
      consents.push({ ...record });
    },
    async listConsent(uid) {
      return consents.filter((r) => r.uid === uid).map((r) => ({ ...r }));
    },
    async saveDeletionRequest(request) {
      if (!requests.has(request.id) && requests.size >= USER_RIGHTS_POLICY.maxDeletionRequests) {
        throw new UserRightsRequestError('deletion request cap exceeded', 429);
      }
      requests.set(request.id, structuredClone(request));
    },
    async getDeletionRequest(uid, id) {
      const found = requests.get(id);
      if (!found || found.uid !== uid) return null;
      return structuredClone(found);
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ResolveUserRightsStoreOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Injected store. Required: no live/default fallback exists. */
  store?: UserRightsStore;
  /** Refuse a non-durable store even outside production. */
  requireDurable?: boolean;
}

/**
 * An injected store is required in every environment; naming one in
 * env text never enables it and no in-memory fallback is minted.
 * Production / `requireDurable` additionally require the injected
 * store to declare durable. Malformed stores, malformed env
 * declarations and non-boolean `requireDurable` fail closed with 503.
 */
export function resolveUserRightsStore(
  options: ResolveUserRightsStoreOptions = {},
): UserRightsStore {
  if (
    options.requireDurable !== undefined &&
    typeof options.requireDurable !== 'boolean'
  ) {
    throw new UserRightsUnavailableError(
      'User rights store unavailable: requireDurable must be a boolean; failing closed.',
    );
  }
  if (
    options.env !== undefined &&
    (!isRecord(options.env) ||
      (options.env.NODE_ENV !== undefined &&
        typeof options.env.NODE_ENV !== 'string'))
  ) {
    throw new UserRightsUnavailableError(
      'User rights store unavailable: env declaration is malformed; failing closed.',
    );
  }
  const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
  const store = options.store;
  if (!store) {
    throw new UserRightsUnavailableError(
      'A user rights store must be injected; no live or preview fallback exists. Failing closed.',
    );
  }
  if (
    typeof store.saveConsent !== 'function' ||
    typeof store.listConsent !== 'function' ||
    typeof store.saveDeletionRequest !== 'function' ||
    typeof store.getDeletionRequest !== 'function' ||
    (store.kind !== 'durable' && store.kind !== 'in-memory') ||
    typeof store.durable !== 'boolean' ||
    (store.kind === 'durable') !== store.durable
  ) {
    throw new UserRightsUnavailableError(
      'Injected user rights store is malformed; failing closed.',
    );
  }
  if (nodeEnv === 'production' && !store.durable) {
    throw new UserRightsUnavailableError(
      'Durable user rights store is not configured; user rights fail closed in production rather than falling back to in-memory state.',
    );
  }
  if (options.requireDurable === true && !store.durable) {
    throw new UserRightsUnavailableError(
      'Durable user rights store is required but not configured; failing closed rather than falling back to in-memory state.',
    );
  }
  return store;
}
