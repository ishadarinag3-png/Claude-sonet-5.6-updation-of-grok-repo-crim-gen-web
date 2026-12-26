import { createHash } from 'node:crypto';
import {
  createObservabilityLogger,
  redactForLogging,
  type ObservabilityLogger,
} from './observability.server';
import type { OpsHealth } from './ops-health.server';

/**
 * Ops alerting interface, wired fail-closed into the health route, the
 * API observability wrapper, the quota-store failure paths
 * (shared-quota / entitlement-quota resolvers, AI-usage
 * reserve/commit/release (commit-after-expiry reclassified to
 * ai_reserve_expired), file-store and rate-limit acquire, subscription
 * lookup), the auth verification boundary (auth-failure spike
 * counting in lib/ai-route-guard.server.ts), the billing webhook
 * failure paths (signature rejection with spike escalation, replay/quarantine, durable
 * ledger store failure), the search failure paths (adapter
 * resolution, search route, ingestion planner), the AI provider
 * failure paths (provider auth/quota/model/timeout/empty/unavailable
 * classification in lib/gemini.ts — the 403/429/404 mappings are
 * invisible to the generic 5xx alert) and the RAG grounding /
 * citation-verification gate rejections and the RAG answer/abstain
 * policy gate (lib/rag-gate-alerting.server.ts; the gates have no route
 * call site yet, so those wrappers are the integration point when one
 * lands) and the Gate 0 register service rejections/persistence
 * failures (lib/gate0-register-service.server.ts; no route call site
 * yet, so the builder below is the integration point when one lands)
 * and the privacy-disposition service failures
 * (lib/privacy-disposition-service.server.ts; likewise no route call
 * site yet, so its builder below is the integration point) and the
 * owner-decisions service rejections/persistence failures
 * (lib/owner-decisions-service.server.ts; likewise no route call
 * site yet, so its builder below is the integration point) and the
 * session-revocation service failures
 * (lib/session-revocation-service.server.ts; likewise no route call
 * site yet, so its builder below is the integration point) and the
 * consent service blocked/failed outcomes
 * (lib/consent-service.server.ts; likewise no route call site yet,
 * so its builder below is the integration point) and the audit-log
 * store/governance failures and hash-chain verification failures
 * (lib/audit-log.server.ts / lib/audit-log-service.server.ts /
 * lib/audit-wire.server.ts; likewise no alert call site yet, so its
 * builder below is the integration point) and the user-rights
 * store/request failures and consent-integrity deny reasons
 * (lib/user-rights.server.ts; likewise no alert call site yet, so its
 * builder below is the integration point) and the sandbox billing
 * coordinator failures (lib/commercial/billing-coordinator.server.ts;
 * likewise no alert call site yet, so its builder below is the
 * integration point) and the sandbox billing-state persistence
 * failures (lib/commercial/billing-state-persistence.server.ts;
 * likewise no alert call site yet, so its builder below is the
 * integration point) and the corpus reconciliation manifest
 * verifier failures (lib/corpus-reconciliation.server.ts; likewise
 * no alert call site yet, so its builder below is the integration
 * point) and the RAG provenance binding rejections
 * (lib/rag-provenance.server.ts; likewise no alert call site yet, so
 * its builder below is the integration point) and the index apply
 * ledger failures (lib/search/index-apply-ledger.server.ts; likewise
 * no alert call site yet, so its builder below is the integration
 * point) and the sandbox invoice / invoice-sequence / refund failures
 * (lib/commercial/invoice-sandbox.ts,
 * lib/commercial/invoice-sequence.server.ts,
 * lib/commercial/refund-sandbox.ts; likewise no alert call site yet,
 * so their builders below are the integration point).
 * No live provider is
 * wired and none can
 * be enabled from the environment: naming a provider (PagerDuty, Slack,
 * email, ...) or setting an enable flag is recorded as a blocked request
 * and external sending stays OFF, mirroring observability. The only
 * destination is a local sink (in-memory in tests, one structured
 * `ops.alert` log line in-process by default); with the local log
 * silenced (CLPA_ALERT_LOG=off) the dispatcher is a no-send. Every
 * payload is redacted with the observability redactor before a sink sees
 * it, repeats are deduped inside a cooldown window (severity escalation
 * bypasses it), and a failing sink or dispatcher never throws into
 * request handling. Wiring a real provider needs owner approval, a
 * retention agreement and a separate reviewed change; payments/external
 * AI stay OFF, Gate 0 stays open and Level A stays 0 regardless of
 * alerting configuration.
 */

export type AlertSeverity = 'info' | 'warning' | 'critical';

export type AlertSignalType =
  | 'quota_store_failure'
  | 'ai_reserve_expired'
  | 'search_index_failure'
  | 'auth_failure_spike'
  | 'webhook_failure'
  | 'ai_provider_failure'
  | 'rag_gate_rejection'
  | 'gate0_register_failure'
  | 'privacy_disposition_failure'
  | 'owner_decisions_failure'
  | 'session_revocation_failure'
  | 'consent_service_failure'
  | 'audit_log_failure'
  | 'user_rights_failure'
  | 'billing_coordinator_failure'
  | 'billing_state_failure'
  | 'corpus_reconciliation_failure'
  | 'rag_provenance_failure'
  | 'index_apply_ledger_failure'
  | 'refund_sandbox_failure'
  | 'invoice_sequence_failure'
  | 'invoice_sandbox_failure'
  | 'health_degradation'
  | 'generic';

export type AlertRoute = 'log_only' | 'ops' | 'owner';

export interface AlertingConfig {
  provider: 'off';
  externalSendingEnabled: false;
  requestedProviderBlocked: boolean;
}

export interface AlertInput {
  signal: AlertSignalType;
  severity?: AlertSeverity;
  message: string;
  dedupeKey?: string;
  context?: unknown;
  error?: unknown;
  now?: Date;
}

export interface AlertRecord {
  fingerprint: string;
  timestamp: string;
  signal: AlertSignalType;
  severity: AlertSeverity;
  routes: AlertRoute[];
  message: string;
  dedupeKey: string;
  provider: 'off';
  externalSendingEnabled: false;
  suppressedSinceLast: number;
  context?: unknown;
  error?: unknown;
}

export interface AlertSink {
  send(record: AlertRecord): void | Promise<void>;
}

export type AlertDispatchStatus =
  | 'recorded'
  | 'suppressed_cooldown'
  | 'no_send_provider_off'
  | 'rejected_invalid'
  | 'sink_failed';

export interface AlertDispatchResult {
  status: AlertDispatchStatus;
  record: AlertRecord;
  suppressedCount: number;
  sinkError?: string;
}

export interface AlertDispatcher {
  dispatch(input: AlertInput): Promise<AlertDispatchResult>;
}

const SEVERITIES: readonly AlertSeverity[] = ['info', 'warning', 'critical'];
const SIGNALS: readonly AlertSignalType[] = [
  'quota_store_failure',
  'ai_reserve_expired',
  'search_index_failure',
  'auth_failure_spike',
  'webhook_failure',
  'ai_provider_failure',
  'rag_gate_rejection',
  'gate0_register_failure',
  'privacy_disposition_failure',
  'owner_decisions_failure',
  'session_revocation_failure',
  'consent_service_failure',
  'audit_log_failure',
  'user_rights_failure',
  'billing_coordinator_failure',
  'billing_state_failure',
  'corpus_reconciliation_failure',
  'rag_provenance_failure',
  'index_apply_ledger_failure',
  'refund_sandbox_failure',
  'invoice_sequence_failure',
  'invoice_sandbox_failure',
  'health_degradation',
  'generic',
];

const DEFAULT_SEVERITY: Record<AlertSignalType, AlertSeverity> = {
  quota_store_failure: 'critical',
  ai_reserve_expired: 'warning',
  search_index_failure: 'critical',
  auth_failure_spike: 'critical',
  webhook_failure: 'warning',
  ai_provider_failure: 'warning',
  rag_gate_rejection: 'warning',
  gate0_register_failure: 'warning',
  privacy_disposition_failure: 'warning',
  owner_decisions_failure: 'warning',
  session_revocation_failure: 'warning',
  consent_service_failure: 'warning',
  audit_log_failure: 'critical',
  user_rights_failure: 'warning',
  billing_coordinator_failure: 'warning',
  billing_state_failure: 'warning',
  corpus_reconciliation_failure: 'warning',
  rag_provenance_failure: 'warning',
  index_apply_ledger_failure: 'warning',
  refund_sandbox_failure: 'warning',
  invoice_sequence_failure: 'warning',
  invoice_sandbox_failure: 'warning',
  health_degradation: 'warning',
  generic: 'info',
};

const DEFAULT_COOLDOWN_MS = 5 * 60_000;
const MAX_TRACKED_KEYS = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read a field without letting a throwing getter break alerting. */
function safeField(value: unknown, key: string): unknown {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) {
    return undefined;
  }
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

const MALFORMED_ENV_VALUE = Symbol('malformed-env-value');

/**
 * Fail-closed env resolution (mirrors ops-health): a supplied env object
 * that omits a safety key inherits the actual process value, so env:{}
 * can never mask a production process declaration (provider request,
 * alert-log silencing, spike thresholds). An explicitly declared value
 * (including explicit undefined) always wins. A non-record env resolves
 * against process.env; a non-string declared value is malformed and is
 * never coerced (truthy booleans/arrays do not become flags).
 */
function resolveEnvValue(
  env: unknown,
  key: string
): string | undefined | typeof MALFORMED_ENV_VALUE {
  if (isRecord(env)) {
    let declared: boolean;
    try {
      declared = key in env;
    } catch {
      return MALFORMED_ENV_VALUE;
    }
    if (declared) {
      // Read directly, not via safeField: a throwing getter is a
      // malformed declaration, not an explicit undefined that would
      // mask a requested provider / silencing posture.
      let value: unknown;
      try {
        value = env[key];
      } catch {
        return MALFORMED_ENV_VALUE;
      }
      if (value === undefined || typeof value === 'string') return value;
      return MALFORMED_ENV_VALUE;
    }
  }
  return process.env[key];
}

/** Strict decimal-integer env value; hex/exponent/decimal-point forms are malformed. */
function resolveEnvInteger(
  env: unknown,
  key: string,
  fallback: number,
  max: number,
  min = 1
): number {
  const raw = resolveEnvValue(env, key);
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) return fallback;
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value <= 0) return fallback;
  return Math.min(Math.max(value, min), max);
}

function validDateOrNow(value: unknown): Date {
  // Snapshot the epoch through the Date prototype and return a plain
  // Date: a subclass overriding getTime/toISOString cannot flip the
  // validity check or inject an arbitrary timestamp string.
  try {
    if (value instanceof Date) {
      const ms = Date.prototype.getTime.call(value);
      if (Number.isFinite(ms)) return new Date(ms);
    }
  } catch {
    // fall through to wall clock
  }
  return new Date();
}

const MAX_REASON_CODES = 1_000;

/**
 * Normalise a reason-code declaration: a real array is copied (bounded,
 * throwing entries bucket as undefined), a single string is one code
 * (never one code per character), and any other malformed declaration
 * counts once as an unclassified rejection instead of throwing into
 * the wrapper, which would swallow the alert entirely.
 */
function normalizeReasonCodes(raw: unknown): unknown[] {
  if (raw === undefined || raw === null) return [];
  if (typeof raw === 'string') return [raw];
  if (!Array.isArray(raw)) return [raw];
  const out: unknown[] = [];
  // Snapshot length once: a flipping length declaration must not
  // change the bound between the copy loop and the overflow marker.
  let declaredLength = 0;
  try {
    declaredLength = raw.length;
  } catch {
    declaredLength = 0;
  }
  const length = Math.min(declaredLength, MAX_REASON_CODES);
  for (let i = 0; i < length; i += 1) {
    try {
      out.push(raw[i]);
    } catch {
      out.push(undefined);
    }
  }
  if (declaredLength > MAX_REASON_CODES) out.push('UNCLASSIFIED');
  return out;
}

function normalizeFailures(raw: unknown): unknown[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return [raw];
  return normalizeReasonCodes(raw);
}

export function resolveAlertingConfig(
  env: Record<string, string | undefined> = process.env
): AlertingConfig {
  const primary = resolveEnvValue(env, 'CLPA_ALERT_PROVIDER');
  const raw =
    primary === undefined
      ? resolveEnvValue(env, 'CLPA_ALERTING_PROVIDER')
      : primary;
  const requested =
    raw === MALFORMED_ENV_VALUE
      ? null
      : typeof raw === 'string'
        ? raw.trim().toLowerCase()
        : '';
  return {
    provider: 'off',
    externalSendingEnabled: false,
    // A malformed (non-string) provider declaration is a blocked
    // request, never silently treated as "no provider requested".
    requestedProviderBlocked:
      requested === null || (requested !== '' && requested !== 'off'),
  };
}

export function routeForSeverity(severity: AlertSeverity): AlertRoute[] {
  if (severity === 'info') return ['log_only'];
  if (severity === 'warning') return ['ops'];
  // 'critical' and any bogus severity declaration escalate to ops+owner:
  // a malformed severity must never downgrade an alert to log-only.
  return ['ops', 'owner'];
}

function sanitizeDedupeKey(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || !raw) return fallback;
  const redacted = String(redactForLogging(raw));
  const cleaned = redacted
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}

function buildRecord(
  input: AlertInput,
  severity: AlertSeverity,
  suppressedSinceLast: number
): AlertRecord {
  const message = String(redactForLogging(input.message.trim()));
  const fingerprint = createHash('sha256')
    .update(`${input.signal}\n${severity}\n${message}`)
    .digest('hex')
    .slice(0, 16);
  const record: AlertRecord = {
    fingerprint,
    timestamp: validDateOrNow(input.now).toISOString(),
    signal: input.signal,
    severity,
    routes: routeForSeverity(severity),
    message,
    dedupeKey: sanitizeDedupeKey(input.dedupeKey, `${input.signal}:${fingerprint}`),
    provider: 'off',
    externalSendingEnabled: false,
    suppressedSinceLast,
  };
  if (input.context !== undefined) record.context = redactForLogging(input.context);
  if (input.error !== undefined && input.error !== null) {
    record.error = redactForLogging(input.error);
  }
  return record;
}

interface CooldownEntry {
  lastSentAtMs: number;
  severityRank: number;
  suppressed: number;
}

const MAX_COOLDOWN_MS = 3_600_000;

export function createAlertDispatcher(options?: {
  env?: Record<string, string | undefined>;
  sink?: AlertSink;
  cooldownMs?: number;
  now?: () => Date;
}): AlertDispatcher {
  // Resolved for gate semantics only: a requested provider never enables
  // external sending, and without an explicit local sink nothing is sent.
  resolveAlertingConfig(
    safeField(options, 'env') as Record<string, string | undefined> | undefined
  );
  const declaredSink = safeField(options, 'sink');
  const sink: AlertSink | undefined =
    declaredSink === undefined || declaredSink === null
      ? undefined
      : (declaredSink as AlertSink);
  const declaredCooldown = safeField(options, 'cooldownMs');
  // A bogus/oversized cooldown must not suppress repeats for years:
  // malformed values use the default, valid values cap at one hour.
  const cooldownMs =
    typeof declaredCooldown === 'number' &&
    Number.isFinite(declaredCooldown) &&
    declaredCooldown >= 0
      ? Math.min(declaredCooldown, MAX_COOLDOWN_MS)
      : DEFAULT_COOLDOWN_MS;
  const declaredNow = safeField(options, 'now');
  const clock = (): Date => {
    if (typeof declaredNow !== 'function') return new Date();
    try {
      return validDateOrNow((declaredNow as () => unknown)());
    } catch {
      return new Date();
    }
  };
  const tracked = new Map<string, CooldownEntry>();

  const prune = (nowMs: number) => {
    // Expired entries are kept until cap pressure so the next recorded
    // alert can report how many repeats were suppressed; the cooldown
    // check itself is time-based, so keeping them cannot over-suppress.
    if (tracked.size <= MAX_TRACKED_KEYS) return;
    for (const [key, entry] of tracked) {
      if (nowMs - entry.lastSentAtMs >= cooldownMs) tracked.delete(key);
    }
    while (tracked.size > MAX_TRACKED_KEYS) {
      const oldest = tracked.keys().next().value;
      if (oldest === undefined) break;
      tracked.delete(oldest);
    }
  };

  return {
    async dispatch(input: AlertInput): Promise<AlertDispatchResult> {
      // Snapshot fields safely: throwing getters or a malformed shape
      // are rejected_invalid, never thrown into the caller.
      const signal = safeField(input, 'signal');
      const declaredSeverity = safeField(input, 'severity');
      const message = safeField(input, 'message');
      const valid =
        SIGNALS.includes(signal as AlertSignalType) &&
        (declaredSeverity === undefined ||
          SEVERITIES.includes(declaredSeverity as AlertSeverity)) &&
        typeof message === 'string' &&
        message.trim().length > 0;
      if (!valid) {
        // Still return a bounded, redacted record shape for logging; the
        // invalid payload itself is never forwarded to a sink.
        const record = buildRecord(
          {
            signal: 'generic',
            message: 'invalid alert rejected',
            now: validDateOrNow(safeField(input, 'now')),
          },
          'info',
          0
        );
        return { status: 'rejected_invalid', record, suppressedCount: 0 };
      }

      const severity =
        (declaredSeverity as AlertSeverity | undefined) ??
        DEFAULT_SEVERITY[signal as AlertSignalType];
      const declaredInputNow = safeField(input, 'now');
      const now =
        declaredInputNow === undefined
          ? clock()
          : validDateOrNow(declaredInputNow);
      const nowMs = now.getTime();
      prune(nowMs);

      const normalized: AlertInput = {
        signal: signal as AlertSignalType,
        severity,
        message: message as string,
        dedupeKey: safeField(input, 'dedupeKey') as string | undefined,
        context: safeField(input, 'context'),
        error: safeField(input, 'error'),
        now,
      };
      const probe = buildRecord(normalized, severity, 0);
      const existing = tracked.get(probe.dedupeKey);
      const severityRank = SEVERITIES.indexOf(severity);
      if (
        existing &&
        nowMs - existing.lastSentAtMs < cooldownMs &&
        severityRank <= existing.severityRank
      ) {
        existing.suppressed += 1;
        return {
          status: 'suppressed_cooldown',
          record: probe,
          suppressedCount: existing.suppressed,
        };
      }

      const record = buildRecord(normalized, severity, existing?.suppressed ?? 0);

      if (!sink) {
        // Provider OFF and no local sink: fail-closed no-send. Cooldown is
        // still tracked so a later sink does not receive a burst backlog.
        tracked.set(record.dedupeKey, {
          lastSentAtMs: nowMs,
          severityRank,
          suppressed: 0,
        });
        return { status: 'no_send_provider_off', record, suppressedCount: 0 };
      }

      // Reserve the cooldown slot before awaiting the sink: concurrent
      // repeats (e.g. fire-and-forget resolver alerts in a burst) must
      // dedupe against this dispatch, not slip past an unset entry.
      const reserved: CooldownEntry = {
        lastSentAtMs: nowMs,
        severityRank,
        suppressed: 0,
      };
      tracked.set(record.dedupeKey, reserved);
      try {
        const send = safeField(sink, 'send');
        if (typeof send !== 'function') {
          throw new Error('alert sink declaration is malformed');
        }
        await (send as (record: AlertRecord) => unknown).call(sink, record);
      } catch (error) {
        // Never throw into the caller, and do not start the cooldown: a
        // failed delivery may be retried by the next occurrence. Restore
        // the prior entry unless a newer dispatch replaced ours.
        if (tracked.get(record.dedupeKey) === reserved) {
          if (existing) tracked.set(record.dedupeKey, existing);
          else tracked.delete(record.dedupeKey);
        }
        const rawSinkMessage =
          error instanceof Error ? safeField(error, 'message') : undefined;
        const sinkError = String(
          redactForLogging(
            typeof rawSinkMessage === 'string' ? rawSinkMessage : 'sink failed'
          )
        );
        return { status: 'sink_failed', record, suppressedCount: 0, sinkError };
      }

      return { status: 'recorded', record, suppressedCount: 0 };
    },
  };
}

export interface InMemoryAlertSink extends AlertSink {
  records: AlertRecord[];
  clear(): void;
}

export function createInMemoryAlertSink(): InMemoryAlertSink {
  const records: AlertRecord[] = [];
  return {
    records,
    send(record: AlertRecord) {
      records.push(record);
    },
    clear() {
      records.length = 0;
    },
  };
}

// --- Signal builders (pure; dispatch through a dispatcher to record) ---

export function buildQuotaStoreFailureAlert(input: {
  operation: string;
  error?: unknown;
}): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'unknown');
  // Snapshot the error declaration once: a flipping getter must not
  // declare undefined to the check and a raw value to the redactor.
  const declaredError = safeField(input, 'error');
  return {
    signal: 'quota_store_failure',
    severity: 'critical',
    message: `Quota store failure during ${operation}; failing closed.`,
    dedupeKey: `quota-store:${operation}`,
    context: { operation },
    // Redacted here as well as at dispatch, so a built alert is safe to log.
    error: declaredError === undefined ? undefined : redactForLogging(declaredError),
  };
}

/**
 * Coarse auth-failure categories counted at the verification boundary.
 * Only these allowlisted labels may reach an alert — never a UID, email,
 * IP, token or header value. Anything else at runtime is bucketed as
 * `unclassified` rather than echoed. Labels deliberately avoid the
 * observability redactor's sensitive-key substrings (token, credential,
 * session, ...) so the numeric category counts survive redaction.
 */
export type AuthFailureCategory =
  | 'missing_bearer'
  | 'invalid_bearer'
  | 'revoked'
  | 'owner_identity_rejected'
  | 'unclassified';

const AUTH_FAILURE_CATEGORIES: readonly AuthFailureCategory[] = [
  'missing_bearer',
  'invalid_bearer',
  'revoked',
  'owner_identity_rejected',
  'unclassified',
];

function sanitizeAuthFailureCategory(raw: unknown): AuthFailureCategory {
  return AUTH_FAILURE_CATEGORIES.includes(raw as AuthFailureCategory)
    ? (raw as AuthFailureCategory)
    : 'unclassified';
}

function sanitizeCategoryCounts(
  raw: Partial<Record<AuthFailureCategory, number>> | undefined
): Partial<Record<AuthFailureCategory, number>> | undefined {
  if (!isRecord(raw)) return undefined;
  const counts: Partial<Record<AuthFailureCategory, number>> = {};
  for (const category of AUTH_FAILURE_CATEGORIES) {
    const value = safeField(raw, category);
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      counts[category] = Math.floor(value);
    }
  }
  return Object.keys(counts).length > 0 ? counts : undefined;
}

export function buildAuthFailureSpikeAlert(input: {
  failures: number;
  windowMs: number;
  threshold: number;
  categoryCounts?: Partial<Record<AuthFailureCategory, number>>;
}): AlertInput | null {
  const failures = safeField(input, 'failures');
  const windowMs = safeField(input, 'windowMs');
  const threshold = safeField(input, 'threshold');
  if (
    typeof failures !== 'number' ||
    typeof windowMs !== 'number' ||
    typeof threshold !== 'number' ||
    !Number.isFinite(failures) ||
    !Number.isFinite(windowMs) ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    windowMs <= 0 ||
    failures < threshold
  ) {
    return null;
  }
  const categoryCounts = sanitizeCategoryCounts(
    safeField(input, 'categoryCounts') as
      | Partial<Record<AuthFailureCategory, number>>
      | undefined
  );
  return {
    signal: 'auth_failure_spike',
    severity: 'critical',
    message: `Auth failure spike: ${Math.floor(failures)} failures in ${Math.floor(windowMs)}ms (threshold ${Math.floor(threshold)}).`,
    dedupeKey: 'auth-failure-spike',
    context: {
      failures: Math.floor(failures),
      windowMs: Math.floor(windowMs),
      threshold: Math.floor(threshold),
      ...(categoryCounts ? { categoryCounts } : {}),
    },
  };
}

/**
 * Hard cap on retained failure timestamps (bounded memory under a
 * credential-stuffing flood). A configured threshold above the cap is
 * clamped to it, so the spike fires at the cap instead of retaining an
 * unbounded window or never firing.
 */
export const AUTH_FAILURE_TRACKER_MAX_ENTRIES = 1_000;

export interface AuthFailureSpikeTracker {
  recordFailure(now?: Date, category?: AuthFailureCategory): AlertInput | null;
}

export function createAuthFailureSpikeTracker(options: {
  threshold: number;
  windowMs: number;
}): AuthFailureSpikeTracker {
  // Invalid config falls back to the defaults (fail-closed counting):
  // a bogus threshold must never silently disable spike detection or
  // retain an unbounded window.
  const declaredThreshold = safeField(options, 'threshold');
  const declaredWindow = safeField(options, 'windowMs');
  const threshold =
    typeof declaredThreshold === 'number' &&
    Number.isFinite(declaredThreshold) &&
    declaredThreshold > 0
      ? Math.min(Math.floor(declaredThreshold), AUTH_FAILURE_TRACKER_MAX_ENTRIES)
      : AUTH_FAILURE_SPIKE_DEFAULTS.threshold;
  const windowMs =
    typeof declaredWindow === 'number' &&
    Number.isFinite(declaredWindow) &&
    declaredWindow > 0
      ? Math.min(declaredWindow, 3_600_000)
      : AUTH_FAILURE_SPIKE_DEFAULTS.windowMs;
  let failures: Array<{ atMs: number; category: AuthFailureCategory }> = [];
  return {
    recordFailure(
      now: Date = new Date(),
      category?: AuthFailureCategory
    ): AlertInput | null {
      const rawMs = validDateOrNow(now).getTime();
      // A broken clock must not corrupt the window or drop the count:
      // fall back to wall-clock now (fail-closed counting).
      const nowMs = Number.isFinite(rawMs) ? rawMs : Date.now();
      failures = failures.filter((entry) => nowMs - entry.atMs < windowMs);
      failures.push({ atMs: nowMs, category: sanitizeAuthFailureCategory(category) });
      if (failures.length < threshold) return null;
      const categoryCounts: Partial<Record<AuthFailureCategory, number>> = {};
      for (const entry of failures) {
        categoryCounts[entry.category] = (categoryCounts[entry.category] ?? 0) + 1;
      }
      const alert = buildAuthFailureSpikeAlert({
        failures: failures.length,
        windowMs,
        threshold,
        categoryCounts,
      });
      // Reset after firing so the next spike must re-earn the threshold;
      // dispatcher cooldown additionally dedupes repeat alerts.
      failures = [];
      return alert;
    },
  };
}

export interface AuthFailureSpikeConfig {
  threshold: number;
  windowMs: number;
}

export const AUTH_FAILURE_SPIKE_DEFAULTS: AuthFailureSpikeConfig = Object.freeze({
  threshold: 20,
  windowMs: 60_000,
});

/**
 * Threshold/window from the environment, clamped to sane bounds. Invalid
 * or disabling values (0, negative, non-numeric) fall back to the
 * defaults: counting cannot be switched off by configuration, and no
 * value here can enable an external alert provider.
 */
export function resolveAuthFailureSpikeConfig(
  env: Record<string, string | undefined> = process.env
): AuthFailureSpikeConfig {
  return {
    threshold: resolveEnvInteger(
      env,
      'CLPA_AUTH_SPIKE_THRESHOLD',
      AUTH_FAILURE_SPIKE_DEFAULTS.threshold,
      AUTH_FAILURE_TRACKER_MAX_ENTRIES
    ),
    windowMs: resolveEnvInteger(
      env,
      'CLPA_AUTH_SPIKE_WINDOW_MS',
      AUTH_FAILURE_SPIKE_DEFAULTS.windowMs,
      3_600_000,
      1_000
    ),
  };
}

export function buildHealthDegradationAlert(health: OpsHealth): AlertInput | null {
  // Snapshot each declaration once. Only an exact boolean true is
  // serving-ready, and a contradictory declaration (ok:false,
  // non-empty reasons, or a requested-blocked gate beside
  // servingReady:true) must still alert: a bogus health shape cannot
  // silence the degradation alert.
  const servingReady = safeField(health, 'servingReady');
  const ok = safeField(health, 'ok');
  const rawReasons = safeField(health, 'reasons');
  const reasonCount = Array.isArray(rawReasons)
    ? normalizeReasonCodes(rawReasons).filter(
        (reason): reason is string => typeof reason === 'string' && reason.length > 0
      ).length
    : 0;
  const rawGates = safeField(health, 'gates');
  // Allowlisted gate snapshot only: arbitrary nested gate objects are
  // never forwarded by reference into an alert context.
  const gateValue = (key: string, allowed: readonly string[]): string => {
    const value = isRecord(rawGates) ? safeField(rawGates, key) : undefined;
    return typeof value === 'string' && allowed.includes(value) ? value : 'unknown';
  };
  const gates = {
    payments: gateValue('payments', ['off', 'requested-blocked']),
    externalAi: gateValue('externalAi', ['off', 'requested-blocked']),
    firestoreRules: gateValue('firestoreRules', ['undeployed']),
    gate0SourceLegality: gateValue('gate0SourceLegality', ['open']),
    levelAVerifiedJudgments:
      isRecord(rawGates) && safeField(rawGates, 'levelAVerifiedJudgments') === 0
        ? 0
        : 'unknown',
  };
  const requestedBlocked =
    gates.payments === 'requested-blocked' ||
    gates.externalAi === 'requested-blocked';
  if (servingReady === true && ok !== false && reasonCount === 0 && !requestedBlocked) {
    return null;
  }
  const checkedAt = safeField(health, 'checkedAt');
  return {
    signal: 'health_degradation',
    severity: 'critical',
    // Count only: reason strings are never echoed into the alert.
    message: `Ops health degraded: ${reasonCount} reason(s).`,
    dedupeKey: 'health-degradation',
    context: {
      servingReady: false,
      commercialReady: false,
      reasonCount,
      gates,
      checkedAt:
        typeof checkedAt === 'string' &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(checkedAt)
          ? checkedAt
          : 'unknown',
    },
  };
}

// --- Wiring: default local dispatcher + call-site helpers ---
//
// Call sites (health route, API observability wrapper) go through these
// helpers so provider-OFF / no-external-send semantics, redaction and
// cooldown dedupe cannot be bypassed by a direct sink or network call.

/**
 * Local structured-log sink: one `ops.alert` line via the privacy-safe
 * observability logger (itself provider-OFF). Severity maps to log
 * level; context is coarse gate/record metadata plus the already
 * redacted alert context — never headers, bodies, UIDs or IPs.
 */
function isUsableLogger(value: unknown): value is ObservabilityLogger {
  return (
    isRecord(value) &&
    typeof safeField(value, 'info') === 'function' &&
    typeof safeField(value, 'warn') === 'function' &&
    typeof safeField(value, 'error') === 'function'
  );
}

export function createLogAlertSink(
  logger: ObservabilityLogger = createObservabilityLogger()
): AlertSink {
  // A malformed logger declaration falls back to the default local
  // logger instead of silently swallowing every alert.
  const primary = isUsableLogger(logger) ? logger : createObservabilityLogger();
  return {
    send(record: AlertRecord) {
      // Snapshot every record field exactly once and allowlist its
      // shape: flipping getters cannot pass a check with one value
      // and log another, and bogus routes/fingerprint/dedupe strings
      // are never echoed raw into the log line.
      const severity = safeField(record, 'severity');
      const signal = safeField(record, 'signal');
      const rawRoutes = safeField(record, 'routes');
      const routes = Array.isArray(rawRoutes)
        ? normalizeReasonCodes(rawRoutes).filter(
            (route): route is AlertRoute =>
              route === 'log_only' || route === 'ops' || route === 'owner'
          )
        : routeForSeverity(severity as AlertSeverity);
      const fingerprint = safeField(record, 'fingerprint');
      const dedupeKey = safeField(record, 'dedupeKey');
      const suppressedSinceLast = safeField(record, 'suppressedSinceLast');
      const context: Record<string, unknown> = {
        signal: SIGNALS.includes(signal as AlertSignalType) ? signal : 'generic',
        severity: SEVERITIES.includes(severity as AlertSeverity)
          ? severity
          : 'critical',
        routes: routes.length > 0 ? routes : routeForSeverity(severity as AlertSeverity),
        fingerprint:
          typeof fingerprint === 'string' && /^[a-f0-9]{16}$/.test(fingerprint)
            ? fingerprint
            : 'unknown',
        dedupeKey:
          typeof dedupeKey === 'string' &&
          /^[a-z0-9][a-z0-9._:-]{0,119}$/.test(dedupeKey)
            ? dedupeKey
            : 'unknown',
        suppressedSinceLast:
          typeof suppressedSinceLast === 'number' &&
          Number.isInteger(suppressedSinceLast) &&
          suppressedSinceLast >= 0
            ? suppressedSinceLast
            : 0,
        provider: 'off',
        externalSendingEnabled: false,
      };
      const alertContext = safeField(record, 'context');
      if (alertContext !== undefined) {
        context.alertContext = redactForLogging(alertContext);
      }
      const alertError = safeField(record, 'error');
      if (alertError !== undefined) {
        context.alertError = redactForLogging(alertError);
      }
      // A bogus severity escalates to error level, never downgrades.
      const level =
        severity === 'info' ? 'info' : severity === 'warning' ? 'warn' : 'error';
      const rawMessage = safeField(record, 'message');
      const message =
        typeof rawMessage === 'string' && rawMessage
          ? String(redactForLogging(rawMessage.slice(0, 1_000)))
          : 'ops alert (malformed record)';
      try {
        primary[level]('ops.alert', message, { context });
      } catch {
        // A throwing logger must not lose the alert: emit once via the
        // default local logger. If that also fails, the throw reaches
        // the dispatcher, which reports sink_failed honestly.
        createObservabilityLogger()[level]('ops.alert', message, { context });
      }
    },
  };
}

/**
 * Default dispatcher posture from the resolved environment. Omitted
 * keys inherit process.env (env:{} cannot mask CLPA_ALERT_LOG=off or a
 * production NODE_ENV), and a NODE_ENV=test declaration cannot quiet a
 * production process. Only the exact value "off" silences; truthy
 * strings such as "false"/"0" never do.
 */
function defaultDispatcherPosture(
  env: Record<string, string | undefined>
): { noSend: boolean; quiet: boolean } {
  const alertLog = resolveEnvValue(env, 'CLPA_ALERT_LOG');
  const observabilityLog = resolveEnvValue(env, 'CLPA_OBSERVABILITY_LOG');
  const nodeEnv = resolveEnvValue(env, 'NODE_ENV');
  const noSend =
    typeof alertLog === 'string' && alertLog.trim().toLowerCase() === 'off';
  const quiet =
    (nodeEnv === 'test' && process.env.NODE_ENV !== 'production') ||
    (typeof observabilityLog === 'string' &&
      observabilityLog.trim().toLowerCase() === 'off');
  return { noSend, quiet };
}

/**
 * Default dispatcher for production call sites. Provider stays OFF even
 * if the environment names one; the only sink is the local structured
 * log, quiet under NODE_ENV=test / CLPA_OBSERVABILITY_LOG=off, and
 * removed entirely (fail-closed no-send) under CLPA_ALERT_LOG=off.
 */
export function createDefaultAlertDispatcher(
  env: Record<string, string | undefined> = process.env
): AlertDispatcher {
  resolveAlertingConfig(env);
  const { noSend, quiet } = defaultDispatcherPosture(env);
  if (noSend) {
    return createAlertDispatcher({ env });
  }
  const logger = createObservabilityLogger(
    quiet ? { env, sink: () => {} } : { env }
  );
  return createAlertDispatcher({ env, sink: createLogAlertSink(logger) });
}

let defaultDispatcher: AlertDispatcher | null = null;
let defaultDispatcherPostureKey: string | null = null;

/**
 * Process-wide default dispatcher (shared cooldown across call sites).
 * Keyed by posture so a stale test-quiet / silenced dispatcher created
 * earlier can never mask production alerting after the environment
 * posture changes.
 */
export function getDefaultAlertDispatcher(): AlertDispatcher {
  const { noSend, quiet } = defaultDispatcherPosture(process.env);
  const key = `${noSend ? 'no-send' : 'log'}:${quiet ? 'quiet' : 'loud'}`;
  if (!defaultDispatcher || defaultDispatcherPostureKey !== key) {
    defaultDispatcher = createDefaultAlertDispatcher();
    defaultDispatcherPostureKey = key;
  }
  return defaultDispatcher;
}

/** Test isolation only: drops the cached default dispatcher's cooldown. */
export function resetDefaultAlertDispatcherForTests(): void {
  defaultDispatcher = null;
  defaultDispatcherPostureKey = null;
}

const DISPATCH_STATUSES: readonly AlertDispatchStatus[] = [
  'recorded',
  'suppressed_cooldown',
  'no_send_provider_off',
  'rejected_invalid',
  'sink_failed',
];

/**
 * Dispatch that can never break the caller: a throwing/malformed
 * dispatcher is swallowed and reported as null, so alerting failure
 * neither changes a response nor masks the handler error that
 * triggered the alert. A bogus result shape (e.g. a forged
 * "recorded" with no record, or a record claiming an external
 * provider) is likewise null, never passed through as success.
 */
export async function dispatchOpsAlert(
  input: AlertInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    const dispatch = safeField(dispatcher, 'dispatch');
    if (typeof dispatch !== 'function') return null;
    const result: unknown = await (
      dispatch as (input: AlertInput) => unknown
    ).call(dispatcher, input);
    // Snapshot every result/record field exactly once and return a
    // plain copy: a flipping declaration cannot validate as one
    // status/provider posture and be read by the caller as another.
    const status = safeField(result, 'status');
    const record = safeField(result, 'record');
    const suppressedCount = safeField(result, 'suppressedCount');
    const sinkError = safeField(result, 'sinkError');
    if (!isRecord(record)) return null;
    const signal = safeField(record, 'signal');
    const severity = safeField(record, 'severity');
    const provider = safeField(record, 'provider');
    const externalSendingEnabled = safeField(record, 'externalSendingEnabled');
    if (
      !DISPATCH_STATUSES.includes(status as AlertDispatchStatus) ||
      !SIGNALS.includes(signal as AlertSignalType) ||
      !SEVERITIES.includes(severity as AlertSeverity) ||
      provider !== 'off' ||
      externalSendingEnabled !== false ||
      typeof suppressedCount !== 'number' ||
      !Number.isInteger(suppressedCount) ||
      suppressedCount < 0 ||
      (sinkError !== undefined && typeof sinkError !== 'string')
    ) {
      return null;
    }
    const rawRoutes = safeField(record, 'routes');
    const fingerprint = safeField(record, 'fingerprint');
    const timestamp = safeField(record, 'timestamp');
    const message = safeField(record, 'message');
    const dedupeKey = safeField(record, 'dedupeKey');
    const suppressedSinceLast = safeField(record, 'suppressedSinceLast');
    const context = safeField(record, 'context');
    const error = safeField(record, 'error');
    const snapshotRecord: AlertRecord = {
      fingerprint: typeof fingerprint === 'string' ? fingerprint : 'unknown',
      timestamp: typeof timestamp === 'string' ? timestamp : 'unknown',
      signal: signal as AlertSignalType,
      severity: severity as AlertSeverity,
      routes: Array.isArray(rawRoutes)
        ? normalizeReasonCodes(rawRoutes).filter(
            (route): route is AlertRoute =>
              route === 'log_only' || route === 'ops' || route === 'owner'
          )
        : routeForSeverity(severity as AlertSeverity),
      message: typeof message === 'string' ? message : '',
      dedupeKey: typeof dedupeKey === 'string' ? dedupeKey : 'unknown',
      provider: 'off',
      externalSendingEnabled: false,
      suppressedSinceLast:
        typeof suppressedSinceLast === 'number' &&
        Number.isInteger(suppressedSinceLast) &&
        suppressedSinceLast >= 0
          ? suppressedSinceLast
          : 0,
    };
    if (context !== undefined) snapshotRecord.context = context;
    if (error !== undefined) snapshotRecord.error = error;
    return {
      status: status as AlertDispatchStatus,
      record: snapshotRecord,
      suppressedCount,
      ...(typeof sinkError === 'string' ? { sinkError } : {}),
    };
  } catch {
    return null;
  }
}

let defaultAuthFailureTracker: AuthFailureSpikeTracker | null = null;
let defaultAuthFailureTrackerKey: string | null = null;

/**
 * Process-wide spike tracker (one shared window across auth call
 * sites), keyed by resolved config so a stale tracker cannot mask a
 * threshold/window posture change.
 */
export function getDefaultAuthFailureSpikeTracker(): AuthFailureSpikeTracker {
  const config = resolveAuthFailureSpikeConfig();
  const key = `${config.threshold}:${config.windowMs}`;
  if (!defaultAuthFailureTracker || defaultAuthFailureTrackerKey !== key) {
    defaultAuthFailureTracker = createAuthFailureSpikeTracker(config);
    defaultAuthFailureTrackerKey = key;
  }
  return defaultAuthFailureTracker;
}

/** Test isolation only: drops the cached default tracker's window. */
export function resetDefaultAuthFailureSpikeTrackerForTests(): void {
  defaultAuthFailureTracker = null;
  defaultAuthFailureTrackerKey = null;
}

/**
 * Auth-boundary counting hook: record one auth failure by coarse
 * category only and dispatch a critical spike alert when the window
 * reaches the threshold. Provider stays OFF (local log sink or
 * fail-closed no-send), dispatcher cooldown dedupes repeat spikes, and
 * this hook never throws — alerting failure must not change the auth
 * outcome or mask the original rejection. Returns null below threshold.
 */
export async function recordAuthFailure(
  category: AuthFailureCategory,
  options?: {
    tracker?: AuthFailureSpikeTracker;
    dispatcher?: AlertDispatcher;
    now?: Date;
  }
): Promise<AlertDispatchResult | null> {
  try {
    const declaredTracker = safeField(options, 'tracker');
    const tracker =
      typeof safeField(declaredTracker, 'recordFailure') === 'function'
        ? (declaredTracker as AuthFailureSpikeTracker)
        : getDefaultAuthFailureSpikeTracker();
    const declaredNow = safeField(options, 'now');
    const alert = tracker.recordFailure(
      declaredNow === undefined ? new Date() : validDateOrNow(declaredNow),
      sanitizeAuthFailureCategory(category)
    );
    if (!alert) return null;
    const declaredDispatcher = safeField(options, 'dispatcher');
    return await dispatchOpsAlert(
      alert,
      declaredDispatcher === undefined
        ? getDefaultAlertDispatcher()
        : (declaredDispatcher as AlertDispatcher)
    );
  } catch {
    return null;
  }
}

/** Health-route call site: silent when serving-ready, else critical. */
export async function alertOnHealthDegradation(
  health: OpsHealth,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    const alert = buildHealthDegradationAlert(health);
    if (!alert) return null;
    return await dispatchOpsAlert(alert, dispatcher);
  } catch {
    return null;
  }
}

const SAFE_ERROR_TOKEN = /^[A-Za-z0-9._:-]{1,80}$/;

/**
 * Only an error's name/code may reach an alert — never its message,
 * which may embed UIDs, emails, IPs, provider ids or backend detail.
 * Non-Error payloads are dropped entirely.
 */
function safeErrorSummary(
  error: unknown
): { name: string; code?: string } | undefined {
  if (!(error instanceof Error)) return undefined;
  const rawName = safeField(error, 'name');
  const summary: { name: string; code?: string } = {
    name:
      typeof rawName === 'string' && SAFE_ERROR_TOKEN.test(rawName)
        ? rawName
        : 'Error',
  };
  const code = safeField(error, 'code');
  if (typeof code === 'string' && SAFE_ERROR_TOKEN.test(code)) {
    summary.code = code;
  }
  return summary;
}

/**
 * Quota-store failure call sites (shared-quota / entitlement-quota
 * resolvers, AI-usage reserve/commit/release, file-store acquire/release,
 * API rate-limit acquire, subscription lookup). Only the operation label
 * plus the error's name/code ever reach the alert — never its message,
 * which may embed UIDs, emails, IPs or backend detail — and non-Error
 * payloads are dropped entirely. Provider stays OFF (local log sink or
 * no-send), repeats are cooldown-deduped per operation by the dispatcher,
 * and this helper never throws: callers rethrow / fail closed exactly as
 * they did before alerting existed.
 */
export async function alertOnQuotaStoreFailure(
  input: { operation: string; error?: unknown },
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildQuotaStoreFailureAlert({
        operation: safeField(input, 'operation') as string,
        error: safeErrorSummary(safeField(input, 'error')),
      }),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * AI usage reservation expired before commit (classified at the
 * ai-usage commit boundary in lib/commercial/ai-usage.server.ts). This
 * is not a quota-store failure: the store worked, the reservation TTL
 * elapsed first, credits were not charged, and provider work may have
 * run uncharged — a bounded revenue/usage-accounting signal, hence
 * warning (ops) rather than the critical store-down page. Only the
 * operation label, the fixed reason and the expired count reach the
 * alert — never a UID, idempotency key or the ledger message (which
 * embeds the key). The count is the single reservation whose commit
 * expired: orphan-expiry reconciliation inside reserveCredits frees
 * other expired reservations silently and neither ReserveResult nor
 * UsageSummary exposes that batch count, so surfacing it would widen
 * the ledger/store contract and is deliberately not done here.
 */
export function buildAiReserveExpiredAlert(input: {
  operation?: string;
  expiredCount?: number;
  error?: unknown;
}): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'ai-usage-commit');
  const declaredExpiredCount = safeField(input, 'expiredCount');
  const expiredCount =
    typeof declaredExpiredCount === 'number' &&
    Number.isFinite(declaredExpiredCount) &&
    declaredExpiredCount > 0
      ? Math.min(Math.floor(declaredExpiredCount), 1_000_000)
      : 1;
  return {
    signal: 'ai_reserve_expired',
    severity: 'warning',
    message: `AI usage reservation expired before commit during ${operation}; credits were not charged.`,
    dedupeKey: `ai-reserve-expired:${operation}`,
    context: { operation, reason: 'expired_before_commit', expiredCount },
    error: safeErrorSummary(safeField(input, 'error')),
  };
}

export async function alertOnAiReserveExpired(
  input: { operation?: string; expiredCount?: number; error?: unknown },
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(buildAiReserveExpiredAlert(input), dispatcher);
  } catch {
    return null;
  }
}

/**
 * Coarse billing-webhook failure categories. Only these allowlisted
 * labels may reach an alert — never a payload, signature, secret,
 * provider event/subscription id, UID, email or amount. Anything else
 * at runtime is bucketed as `unclassified` rather than echoed.
 * Signature rejection, plain duplicate replay and unknown-type
 * quarantine are warning (expected provider/attacker noise, cooldown
 * dedupes); a same-id/different-payload fingerprint mismatch, a
 * durable ledger store failure and event-store capacity exhaustion
 * are critical (possible tampering or a fail-closed store outage).
 */
export type WebhookFailureCategory =
  | 'signature_rejected'
  | 'duplicate_replay'
  | 'fingerprint_mismatch'
  | 'quarantined_unknown_type'
  | 'ledger_store_failure'
  | 'event_store_capacity'
  | 'unclassified';

const WEBHOOK_FAILURE_CATEGORIES: readonly WebhookFailureCategory[] = [
  'signature_rejected',
  'duplicate_replay',
  'fingerprint_mismatch',
  'quarantined_unknown_type',
  'ledger_store_failure',
  'event_store_capacity',
  'unclassified',
];

const WEBHOOK_FAILURE_SEVERITY: Record<WebhookFailureCategory, AlertSeverity> = {
  signature_rejected: 'warning',
  duplicate_replay: 'warning',
  fingerprint_mismatch: 'critical',
  quarantined_unknown_type: 'warning',
  ledger_store_failure: 'critical',
  event_store_capacity: 'critical',
  unclassified: 'warning',
};

function sanitizeWebhookFailureCategory(raw: unknown): WebhookFailureCategory {
  return WEBHOOK_FAILURE_CATEGORIES.includes(raw as WebhookFailureCategory)
    ? (raw as WebhookFailureCategory)
    : 'unclassified';
}

export function buildWebhookFailureAlert(input: {
  category: WebhookFailureCategory;
  error?: unknown;
}): AlertInput {
  const category = sanitizeWebhookFailureCategory(safeField(input, 'category'));
  return {
    signal: 'webhook_failure',
    severity: WEBHOOK_FAILURE_SEVERITY[category],
    message: `Billing webhook failure (${category}); acceptance semantics unchanged, failing closed.`,
    dedupeKey: `webhook:${category}`,
    context: { category },
    // Redacted here as well as at dispatch, so a built alert is safe to log.
    error:
      safeField(input, 'error') === undefined
        ? undefined
        : redactForLogging(safeField(input, 'error')),
  };
}

/**
 * Signature-rejection spike escalation. A single rejected signature is
 * warning noise (cooldown-deduped below); a burst inside one window is
 * a possible forgery/credential-probing campaign and escalates to
 * critical. Counting lives inside `alertOnWebhookFailure` — the one
 * helper every signature-rejection boundary (webhook route,
 * SandboxProvider.verifyWebhook, any future provider) already calls —
 * so each rejection produces exactly one dispatch: the per-occurrence
 * warning below threshold, REPLACED by the critical spike alert at
 * the threshold crossing, never both for the same occurrence and never
 * double-counted by two call sites alerting the same request. Only
 * the category and counts ever reach the alert — never a payload,
 * signature, secret or provider id. Mirrors the auth-failure spike
 * tracker (bounded window, reset after firing, dispatcher cooldown
 * caps repeat records, counting cannot be disabled by configuration).
 */
export function buildWebhookSignatureSpikeAlert(input: {
  failures: number;
  windowMs: number;
  threshold: number;
}): AlertInput | null {
  const failures = safeField(input, 'failures');
  const windowMs = safeField(input, 'windowMs');
  const threshold = safeField(input, 'threshold');
  if (
    typeof failures !== 'number' ||
    typeof windowMs !== 'number' ||
    typeof threshold !== 'number' ||
    !Number.isFinite(failures) ||
    !Number.isFinite(windowMs) ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    windowMs <= 0 ||
    failures < threshold
  ) {
    return null;
  }
  return {
    signal: 'webhook_failure',
    severity: 'critical',
    message: `Billing webhook signature-rejection spike: ${Math.floor(failures)} rejections in ${Math.floor(windowMs)}ms (threshold ${Math.floor(threshold)}); acceptance semantics unchanged, failing closed.`,
    dedupeKey: 'webhook:signature_rejected:spike',
    context: {
      category: 'signature_rejected',
      failures: Math.floor(failures),
      windowMs: Math.floor(windowMs),
      threshold: Math.floor(threshold),
    },
  };
}

/** Hard cap on retained rejection timestamps (bounded memory in a flood). */
export const WEBHOOK_SIGNATURE_TRACKER_MAX_ENTRIES = 1_000;

export interface WebhookSignatureSpikeTracker {
  recordRejection(now?: Date): AlertInput | null;
}

export function createWebhookSignatureSpikeTracker(options: {
  threshold: number;
  windowMs: number;
}): WebhookSignatureSpikeTracker {
  // Invalid config falls back to the defaults (fail-closed counting):
  // a bogus threshold must never silently disable spike detection.
  const declaredThreshold = safeField(options, 'threshold');
  const declaredWindow = safeField(options, 'windowMs');
  const threshold =
    typeof declaredThreshold === 'number' &&
    Number.isFinite(declaredThreshold) &&
    declaredThreshold > 0
      ? Math.min(
          Math.floor(declaredThreshold),
          WEBHOOK_SIGNATURE_TRACKER_MAX_ENTRIES
        )
      : WEBHOOK_SIGNATURE_SPIKE_DEFAULTS.threshold;
  const windowMs =
    typeof declaredWindow === 'number' &&
    Number.isFinite(declaredWindow) &&
    declaredWindow > 0
      ? Math.min(declaredWindow, 3_600_000)
      : WEBHOOK_SIGNATURE_SPIKE_DEFAULTS.windowMs;
  let rejections: number[] = [];
  return {
    recordRejection(now: Date = new Date()): AlertInput | null {
      const rawMs = validDateOrNow(now).getTime();
      // A broken clock must not corrupt the window or drop the count.
      const nowMs = Number.isFinite(rawMs) ? rawMs : Date.now();
      rejections = rejections.filter((atMs) => nowMs - atMs < windowMs);
      rejections.push(nowMs);
      if (rejections.length < threshold) return null;
      const alert = buildWebhookSignatureSpikeAlert({
        failures: rejections.length,
        windowMs,
        threshold,
      });
      // Reset after firing so the next spike must re-earn the threshold;
      // dispatcher cooldown additionally dedupes repeat spike records.
      rejections = [];
      return alert;
    },
  };
}

export interface WebhookSignatureSpikeConfig {
  threshold: number;
  windowMs: number;
}

export const WEBHOOK_SIGNATURE_SPIKE_DEFAULTS: WebhookSignatureSpikeConfig = Object.freeze({
  threshold: 10,
  windowMs: 60_000,
});

/**
 * Threshold/window from the environment, clamped to sane bounds.
 * Invalid or disabling values fall back to the defaults: counting
 * cannot be switched off by configuration, and no value here can
 * enable an external alert provider or payments.
 */
export function resolveWebhookSignatureSpikeConfig(
  env: Record<string, string | undefined> = process.env
): WebhookSignatureSpikeConfig {
  return {
    threshold: resolveEnvInteger(
      env,
      'CLPA_WEBHOOK_SIG_SPIKE_THRESHOLD',
      WEBHOOK_SIGNATURE_SPIKE_DEFAULTS.threshold,
      WEBHOOK_SIGNATURE_TRACKER_MAX_ENTRIES
    ),
    windowMs: resolveEnvInteger(
      env,
      'CLPA_WEBHOOK_SIG_SPIKE_WINDOW_MS',
      WEBHOOK_SIGNATURE_SPIKE_DEFAULTS.windowMs,
      3_600_000,
      1_000
    ),
  };
}

let defaultWebhookSignatureTracker: WebhookSignatureSpikeTracker | null =
  null;
let defaultWebhookSignatureTrackerKey: string | null = null;

/**
 * Process-wide tracker (one shared window across webhook call sites),
 * keyed by resolved config so a stale tracker cannot mask a
 * threshold/window posture change.
 */
export function getDefaultWebhookSignatureSpikeTracker(): WebhookSignatureSpikeTracker {
  const config = resolveWebhookSignatureSpikeConfig();
  const key = `${config.threshold}:${config.windowMs}`;
  if (!defaultWebhookSignatureTracker || defaultWebhookSignatureTrackerKey !== key) {
    defaultWebhookSignatureTracker =
      createWebhookSignatureSpikeTracker(config);
    defaultWebhookSignatureTrackerKey = key;
  }
  return defaultWebhookSignatureTracker;
}

/** Test isolation only: drops the cached default tracker's window. */
export function resetDefaultWebhookSignatureSpikeTrackerForTests(): void {
  defaultWebhookSignatureTracker = null;
  defaultWebhookSignatureTrackerKey = null;
}

/**
 * Billing webhook failure call sites (webhook route signature /
 * replay / quarantine / capacity paths, durable ledger duplicate /
 * quarantine / store-failure paths, SandboxProvider signature
 * verification). Only the coarse category plus the error's name/code
 * ever reach the alert. Provider stays OFF (local log sink or
 * no-send), repeats are cooldown-deduped per category by the
 * dispatcher, and this helper never throws: callers accept, reject,
 * quarantine or rethrow exactly as they did before alerting existed —
 * alerting must never change webhook acceptance semantics or open a
 * fail-closed path. Payments remain OFF.
 *
 * `signature_rejected` additionally feeds the spike tracker above:
 * below threshold this dispatches the usual warning; at the crossing
 * it dispatches the critical spike alert INSTEAD of that occurrence's
 * warning, so total records stay pinned (one warning + one spike per
 * cooldown window under a sustained flood).
 */
export async function alertOnWebhookFailure(
  input: { category: WebhookFailureCategory; error?: unknown },
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher(),
  options?: { tracker?: WebhookSignatureSpikeTracker; now?: Date }
): Promise<AlertDispatchResult | null> {
  try {
    const category = sanitizeWebhookFailureCategory(safeField(input, 'category'));
    if (category === 'signature_rejected') {
      const declaredTracker = safeField(options, 'tracker');
      const tracker =
        typeof safeField(declaredTracker, 'recordRejection') === 'function'
          ? (declaredTracker as WebhookSignatureSpikeTracker)
          : getDefaultWebhookSignatureSpikeTracker();
      const declaredNow = safeField(options, 'now');
      const spike = tracker.recordRejection(
        declaredNow === undefined ? new Date() : validDateOrNow(declaredNow)
      );
      if (spike) return await dispatchOpsAlert(spike, dispatcher);
    }
    return await dispatchOpsAlert(
      buildWebhookFailureAlert({
        category,
        error: safeErrorSummary(safeField(input, 'error')),
      }),
      dispatcher
    );
  } catch {
    return null;
  }
}

function sanitizeApiMethod(raw: unknown): string {
  if (typeof raw !== 'string') return 'GET';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 16);
  return cleaned || 'GET';
}

function sanitizeApiPathname(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return '/api/unknown';
  // Pathname only: strip any query/fragment a caller mistakenly passed
  // (they routinely carry tokens/PII), control characters and spaces,
  // and bound the length before it reaches a message or dedupe key.
  const pathOnly = raw.split(/[?#]/)[0].replace(/[\s\u0000-\u001f\u007f]+/g, '_');
  const bounded = pathOnly.slice(0, 200);
  return bounded.startsWith('/') ? bounded : `/${bounded}`;
}

function sanitizeApiStatus(raw: unknown): number | undefined {
  return typeof raw === 'number' &&
    Number.isInteger(raw) &&
    raw >= 100 &&
    raw <= 599
    ? raw
    : undefined;
}

/** Dedupe key of the generic API server-error alert for one slot. */
export function apiServerErrorDedupeKey(input: {
  method: string;
  pathname: string;
  status?: number;
  threw?: boolean;
}): string {
  const method = sanitizeApiMethod(safeField(input, 'method'));
  const pathname = sanitizeApiPathname(safeField(input, 'pathname'));
  const status = sanitizeApiStatus(safeField(input, 'status'));
  const threw = safeField(input, 'threw') === true;
  return `api-server-error:${method}:${pathname}:${threw ? 'threw' : (status ?? 'unknown')}`;
}

export interface ApiServerErrorInput {
  method: string;
  /** Pathname only — callers must never pass a query string. */
  pathname: string;
  status?: number;
  threw?: boolean;
}

/**
 * Generic alert for API 5xx responses (warning) and handler throws
 * (critical). Client errors (4xx) and successes build no alert; auth
 * spikes have their own signal/tracker and are not inferred here.
 * A bogus status declaration (string, NaN, out of range) builds no
 * alert rather than a malformed one; only exact boolean true counts
 * as a throw.
 */
export function buildApiServerErrorAlert(
  input: ApiServerErrorInput
): AlertInput | null {
  const threw = safeField(input, 'threw') === true;
  const status = sanitizeApiStatus(safeField(input, 'status'));
  if (!threw && (status === undefined || status < 500)) {
    return null;
  }
  const method = sanitizeApiMethod(safeField(input, 'method'));
  const pathname = sanitizeApiPathname(safeField(input, 'pathname'));
  return {
    signal: 'generic',
    severity: threw ? 'critical' : 'warning',
    message: threw
      ? `API handler threw for ${method} ${pathname}.`
      : `API request completed with server error ${status} for ${method} ${pathname}.`,
    dedupeKey: apiServerErrorDedupeKey({ method, pathname, status, threw }),
    context: threw
      ? { method, pathname, threw: true }
      : { method, pathname, status },
  };
}

export async function alertOnApiServerError(
  input: ApiServerErrorInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    const alert = buildApiServerErrorAlert(input);
    if (!alert) return null;
    return await dispatchOpsAlert(alert, dispatcher);
  } catch {
    return null;
  }
}

/**
 * A claimed generic api-server-error slot is honoured only when it is
 * a well-formed 5xx slot; a malformed claim must not suppress (or be
 * suppressed by) the generic alert for a different response.
 */
function claimApiServerErrorDedupeKey(raw: unknown): string | null {
  if (!isRecord(raw)) return null;
  const status = sanitizeApiStatus(safeField(raw, 'status'));
  if (status === undefined || status < 500) return null;
  if (typeof safeField(raw, 'method') !== 'string') return null;
  if (typeof safeField(raw, 'pathname') !== 'string') return null;
  return apiServerErrorDedupeKey({
    method: safeField(raw, 'method') as string,
    pathname: safeField(raw, 'pathname') as string,
    status,
  });
}

/**
 * Coarse search-failure reasons. Only these allowlisted labels may
 * reach an alert — never user query text, filters, document content,
 * UIDs or IPs. Anything else at runtime is bucketed as
 * `unknown_failure` rather than echoed.
 */
export type SearchFailureReason =
  | 'index_unavailable'
  | 'search_timeout'
  | 'unknown_failure'
  | 'ingestion_plan_failed';

const SEARCH_FAILURE_REASONS: readonly SearchFailureReason[] = [
  'index_unavailable',
  'search_timeout',
  'unknown_failure',
  'ingestion_plan_failed',
];

export interface SearchFailureInput {
  /** Coarse call-site label, e.g. 'adapter-resolve', 'search-route'. */
  operation: string;
  reason: SearchFailureReason;
  error?: unknown;
  /** Safe counts only (e.g. ingestion batch/manifest sizes). */
  counts?: { batchSize?: number; manifestSize?: number };
  /**
   * When the failure already surfaces as this API 5xx response, claim
   * the generic api-server-error dedupe slot for that method/path/
   * status: this reason-coded alert is recorded first (inside the
   * handler) and the observability wrapper's generic warning for the
   * same response is cooldown-suppressed, so one failure is never
   * double-alerted. 5xx responses with no search alert (quota, guard
   * infra) still get the generic alert as before.
   */
  claimApiServerErrorSlot?: { method: string; pathname: string; status: number };
}

export function buildSearchFailureAlert(input: SearchFailureInput): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'unknown');
  const declaredReason = safeField(input, 'reason');
  const reason = SEARCH_FAILURE_REASONS.includes(declaredReason as SearchFailureReason)
    ? (declaredReason as SearchFailureReason)
    : 'unknown_failure';
  const counts: Record<string, number> = {};
  for (const key of ['batchSize', 'manifestSize'] as const) {
    const value = safeField(safeField(input, 'counts'), key);
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      counts[key] = Math.floor(value);
    }
  }
  return {
    signal: 'search_index_failure',
    // A timeout is degraded-but-bounded (warning, like the generic
    // 5xx it replaces); unavailable/unknown/planner failures mean
    // search or ingestion is down (critical).
    severity: reason === 'search_timeout' ? 'warning' : 'critical',
    message: `Search failure (${reason}) during ${operation}; failing closed.`,
    dedupeKey:
      claimApiServerErrorDedupeKey(safeField(input, 'claimApiServerErrorSlot')) ??
      `search-index:${operation}:${reason}`,
    context: { operation, reason, ...counts },
    error: safeErrorSummary(safeField(input, 'error')),
  };
}

/**
 * Search failure call sites (adapter resolution, search route,
 * ingestion planner). Reason/operation/counts plus error name/code
 * only — query text, filters and document content never reach the
 * alert. Provider stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped by the dispatcher, and this helper never throws:
 * callers keep their existing error semantics exactly (an adapter
 * failure stays an error, never an empty result).
 */
export async function alertOnSearchFailure(
  input: SearchFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(buildSearchFailureAlert(input), dispatcher);
  } catch {
    return null;
  }
}

/**
 * Coarse external-AI provider failure categories, classified in
 * lib/gemini.ts from the same branches that map provider errors to
 * route responses. Only these allowlisted labels may reach an alert —
 * never prompt text, user content, a UID/email or the provider error
 * message (which may embed all three). Anything else at runtime is
 * bucketed as `unclassified` rather than echoed. A broken key, a
 * missing key and an unreachable provider are critical (every AI route
 * is down until an operator acts); quota exhaustion, an unavailable
 * model, a route time-budget timeout and an empty provider payload
 * are warning (degraded, bounded, cooldown-deduped). Expected
 * external-AI-OFF, client disconnect, auth and quota-lease outcomes
 * are not provider failures and are never classified here.
 */
export type AiProviderFailureCategory =
  | 'provider_auth_rejected'
  | 'provider_not_configured'
  | 'provider_unavailable'
  | 'provider_quota_exhausted'
  | 'provider_model_unavailable'
  | 'provider_timeout'
  | 'provider_empty_response'
  | 'unclassified';

const AI_PROVIDER_FAILURE_CATEGORIES: readonly AiProviderFailureCategory[] = [
  'provider_auth_rejected',
  'provider_not_configured',
  'provider_unavailable',
  'provider_quota_exhausted',
  'provider_model_unavailable',
  'provider_timeout',
  'provider_empty_response',
  'unclassified',
];

const AI_PROVIDER_FAILURE_SEVERITY: Record<AiProviderFailureCategory, AlertSeverity> = {
  provider_auth_rejected: 'critical',
  provider_not_configured: 'critical',
  provider_unavailable: 'critical',
  provider_quota_exhausted: 'warning',
  provider_model_unavailable: 'warning',
  provider_timeout: 'warning',
  provider_empty_response: 'warning',
  unclassified: 'warning',
};

export interface AiProviderFailureInput {
  category: AiProviderFailureCategory;
  /** Coarse call-site label, e.g. 'ai-tutor'. */
  operation?: string;
  error?: unknown;
  /**
   * When the failure already surfaces as this API 5xx response, claim
   * the generic api-server-error dedupe slot for that method/path/
   * status (same no-double-alert pattern as search): this
   * reason-coded alert is recorded first (inside the handler) and the
   * observability wrapper's generic warning for the same response is
   * cooldown-suppressed. Provider failures mapped to 4xx (403/429/404)
   * never reach the generic alert at all — that gap is why this
   * signal exists — so they claim no slot and dedupe per category.
   */
  claimApiServerErrorSlot?: { method: string; pathname: string; status: number };
}

export function buildAiProviderFailureAlert(input: AiProviderFailureInput): AlertInput {
  const declaredCategory = safeField(input, 'category');
  const category = AI_PROVIDER_FAILURE_CATEGORIES.includes(
    declaredCategory as AiProviderFailureCategory
  )
    ? (declaredCategory as AiProviderFailureCategory)
    : 'unclassified';
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'ai-route');
  return {
    signal: 'ai_provider_failure',
    severity: AI_PROVIDER_FAILURE_SEVERITY[category],
    message: `AI provider failure (${category}) during ${operation}; response semantics unchanged, external AI stays OFF unless owner-enabled.`,
    dedupeKey:
      claimApiServerErrorDedupeKey(safeField(input, 'claimApiServerErrorSlot')) ??
      `ai-provider:${category}`,
    context: { operation, category },
    // Error name/code only, never its message.
    error: safeErrorSummary(safeField(input, 'error')),
  };
}

/**
 * AI provider failure call sites (the five app/api/ai routes, via
 * alertOnAiRouteProviderFailure in lib/gemini.ts). Category/operation
 * plus error name/code only. Provider stays OFF (local log sink or
 * no-send), repeats are cooldown-deduped, and this helper never
 * throws: callers return their existing error response byte-identical
 * whether or not alerting succeeds.
 */
export async function alertOnAiProviderFailure(
  input: AiProviderFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(buildAiProviderFailureAlert(input), dispatcher);
  } catch {
    return null;
  }
}

/**
 * RAG gate rejection reason codes: the union of GroundingErrorCode
 * (lib/rag-grounding.ts), CitationErrorCode
 * (lib/rag-citation-verification.ts), the answer/abstain policy
 * codes (lib/rag-answer-policy.ts, ANSWER_ALLOWED excluded) and the
 * answer-gate service loader/misconfiguration codes
 * (lib/rag-answer-gate-service.server.ts RagGateServiceReasonCode
 * additions). Only these allowlisted codes and their counts may reach
 * an alert — never claim or answer text, judgment text, a
 * passage/chunk/judgment id, a citation string, a hash, a UID or an
 * email. Unknown runtime codes bucket as UNCLASSIFIED and are never
 * echoed. Fabrication, unsupported/quarantined citations, prompt
 * injection in a source, treatment overclaim and a provider-not-off
 * refusal are critical: each is a possible fabrication,
 * quarantine-leak or configuration-breach signal an operator must
 * see. Service misconfiguration/internal failure and chunk/manifest
 * loader failed/malformed are likewise critical (the gate cannot
 * evaluate until an operator acts); loader timeouts are warning
 * (bounded/degraded, mirroring search_timeout/provider_timeout — the
 * service still dispatches them immediately, only severity differs).
 * The composed gate's provenance-stage codes (manifest invalid /
 * duplicate manifest case id / level mismatch / canonical hash
 * mismatch) and its gate-level PROVENANCE_IDENTITY_MISMATCH (cited
 * chunk bound to one frozen case while the answer cites another)
 * are likewise critical, mirroring the RAG provenance builder;
 * EMPTY_RETRIEVAL / MALFORMED_CHUNK / CHUNK_COUNT_EXCEEDED are the
 * fail-closed verifier working and stay warning. (UNKNOWN_CASE_ID,
 * LEVEL_D_OR_QUARANTINED and CITED_CHUNK_NOT_RETRIEVED are mapped by
 * the gate service onto UNSUPPORTED_CITATION / QUARANTINED_CHUNK
 * before dispatch, so they need no separate entry here.)
 * The remaining mismatch/marker/input codes are warning (generator
 * quality drift, cooldown-deduped). Abstention is the gate working
 * as designed and never alerts.
 */
export type RagGateReasonCode =
  | 'FABRICATED_PASSAGE'
  | 'PARAGRAPH_MISMATCH'
  | 'CITATION_MISMATCH'
  | 'QUOTE_NOT_IN_PASSAGE'
  | 'CHUNK_OFFSET_MISMATCH'
  | 'PROMPT_INJECTION_IN_SOURCE'
  | 'TREATMENT_OVERCLAIM'
  | 'DUPLICATE_PASSAGE_ID'
  | 'INVALID_INPUT'
  | 'PROVIDER_NOT_OFF'
  | 'DUPLICATE_CHUNK_ID'
  | 'UNSUPPORTED_CITATION'
  | 'JUDGMENT_MISMATCH'
  | 'PAGE_MISMATCH'
  | 'PAGE_UNVERIFIABLE'
  | 'QUOTE_NOT_IN_CHUNK'
  | 'QUOTE_OFFSET_MISMATCH'
  | 'TRANSLATED_QUOTE_NOT_VERIFIABLE'
  | 'QUARANTINED_CHUNK'
  | 'UNRESOLVED_CITATION_MARKER'
  | 'CITATION_NOT_ANCHORED'
  | 'MALFORMED_CITATION_MARKER'
  | 'GROUNDING_REJECTED'
  | 'EMPTY_ANSWER'
  | 'NO_RETRIEVED_CHUNKS'
  | 'NO_CITATIONS'
  | 'NO_GROUNDED_PASSAGE'
  | 'LANGUAGE_GROUNDING_INSUFFICIENT'
  | 'ANSWER_SCRIPT_MISMATCH'
  | 'SERVICE_MISCONFIGURED'
  | 'SERVICE_INTERNAL_FAILURE'
  | 'CHUNK_LOADER_FAILED'
  | 'CHUNK_LOADER_TIMEOUT'
  | 'CHUNK_LOADER_MALFORMED'
  | 'MANIFEST_LOADER_FAILED'
  | 'MANIFEST_LOADER_TIMEOUT'
  | 'MANIFEST_LOADER_MALFORMED'
  | 'MANIFEST_INVALID'
  | 'DUPLICATE_MANIFEST_CASE_ID'
  | 'EMPTY_RETRIEVAL'
  | 'MALFORMED_CHUNK'
  | 'LEVEL_MISMATCH'
  | 'CANONICAL_HASH_MISMATCH'
  | 'CHUNK_COUNT_EXCEEDED'
  | 'PROVENANCE_IDENTITY_MISMATCH'
  | 'UNCLASSIFIED';

const RAG_GATE_REASON_CODES: readonly RagGateReasonCode[] = [
  'FABRICATED_PASSAGE',
  'PARAGRAPH_MISMATCH',
  'CITATION_MISMATCH',
  'QUOTE_NOT_IN_PASSAGE',
  'CHUNK_OFFSET_MISMATCH',
  'PROMPT_INJECTION_IN_SOURCE',
  'TREATMENT_OVERCLAIM',
  'DUPLICATE_PASSAGE_ID',
  'INVALID_INPUT',
  'PROVIDER_NOT_OFF',
  'DUPLICATE_CHUNK_ID',
  'UNSUPPORTED_CITATION',
  'JUDGMENT_MISMATCH',
  'PAGE_MISMATCH',
  'PAGE_UNVERIFIABLE',
  'QUOTE_NOT_IN_CHUNK',
  'QUOTE_OFFSET_MISMATCH',
  'TRANSLATED_QUOTE_NOT_VERIFIABLE',
  'QUARANTINED_CHUNK',
  'UNRESOLVED_CITATION_MARKER',
  'CITATION_NOT_ANCHORED',
  'MALFORMED_CITATION_MARKER',
  'GROUNDING_REJECTED',
  'EMPTY_ANSWER',
  'NO_RETRIEVED_CHUNKS',
  'NO_CITATIONS',
  'NO_GROUNDED_PASSAGE',
  'LANGUAGE_GROUNDING_INSUFFICIENT',
  'ANSWER_SCRIPT_MISMATCH',
  'SERVICE_MISCONFIGURED',
  'SERVICE_INTERNAL_FAILURE',
  'CHUNK_LOADER_FAILED',
  'CHUNK_LOADER_TIMEOUT',
  'CHUNK_LOADER_MALFORMED',
  'MANIFEST_LOADER_FAILED',
  'MANIFEST_LOADER_TIMEOUT',
  'MANIFEST_LOADER_MALFORMED',
  'MANIFEST_INVALID',
  'DUPLICATE_MANIFEST_CASE_ID',
  'EMPTY_RETRIEVAL',
  'MALFORMED_CHUNK',
  'LEVEL_MISMATCH',
  'CANONICAL_HASH_MISMATCH',
  'CHUNK_COUNT_EXCEEDED',
  'PROVENANCE_IDENTITY_MISMATCH',
  'UNCLASSIFIED',
];

const RAG_GATE_CRITICAL_CODES: ReadonlySet<RagGateReasonCode> = new Set([
  'FABRICATED_PASSAGE',
  'PROMPT_INJECTION_IN_SOURCE',
  'TREATMENT_OVERCLAIM',
  'PROVIDER_NOT_OFF',
  'UNSUPPORTED_CITATION',
  'QUARANTINED_CHUNK',
  // Service/loader infrastructure failures (timeouts stay warning).
  'SERVICE_MISCONFIGURED',
  'SERVICE_INTERNAL_FAILURE',
  'CHUNK_LOADER_FAILED',
  'CHUNK_LOADER_MALFORMED',
  'MANIFEST_LOADER_FAILED',
  'MANIFEST_LOADER_MALFORMED',
  // Provenance-stage / gate-level identity breaches (mirroring the
  // RAG provenance builder's critical set; empty/malformed/count
  // codes stay warning).
  'MANIFEST_INVALID',
  'DUPLICATE_MANIFEST_CASE_ID',
  'LEVEL_MISMATCH',
  'CANONICAL_HASH_MISMATCH',
  'PROVENANCE_IDENTITY_MISMATCH',
]);

export interface RagGateRejectionInput {
  /** Coarse call-site label, e.g. 'rag-answer'. */
  operation?: string;
  /** Gate error codes only; ids/text must never be passed here. */
  reasonCodes: readonly string[];
}

export function buildRagGateRejectionAlert(input: RagGateRejectionInput): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'rag-gate');
  const reasonCounts: Partial<Record<RagGateReasonCode, number>> = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of normalizeReasonCodes(safeField(input, 'reasonCodes'))) {
    const code =
      typeof raw === 'string' &&
      (RAG_GATE_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as RagGateReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (RAG_GATE_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the same gate.
  const primary =
    RAG_GATE_REASON_CODES.find(
      (code) => RAG_GATE_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ?? RAG_GATE_REASON_CODES.find((code) => reasonCounts[code]) ?? 'UNCLASSIFIED';
  return {
    signal: 'rag_gate_rejection',
    severity: critical ? 'critical' : 'warning',
    message: `RAG gate rejection (${primary}) during ${operation}: ${totalRejections} reason(s); answer refused/abstained semantics unchanged.`,
    dedupeKey: `rag-gate:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * RAG gate rejection call site (lib/rag-gate-alerting.server.ts).
 * Reason codes/counts only. Provider stays OFF (local log sink or
 * no-send), repeats are cooldown-deduped per operation/primary code,
 * and this helper never throws: the gate result the caller returns
 * is identical whether or not alerting succeeds.
 */
export async function alertOnRagGateRejection(
  input: RagGateRejectionInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(buildRagGateRejectionAlert(input), dispatcher);
  } catch {
    return null;
  }
}

/**
 * RAG answer/abstain policy-gate alerting (lib/rag-answer-policy.ts
 * decideRagAnswer, wired in lib/rag-gate-alerting.server.ts).
 *
 * The policy gate is the single decision surface in front of the
 * grounding/citation gates, so its wrapper is the ONLY alert path for
 * a policy decision — stacking it with the citation/grounding
 * wrappers would double-alert the same refusal. Semantics:
 *
 * - `allow` never alerts, whatever codes a forged decision carries.
 * - Benign abstentions never alert and never count toward a spike:
 *   EMPTY_ANSWER / NO_RETRIEVED_CHUNKS / NO_CITATIONS /
 *   NO_GROUNDED_PASSAGE / INVALID_INPUT are the gate working as
 *   designed (including only-quarantined retrieval, which the policy
 *   deliberately reports as NO_RETRIEVED_CHUNKS so quarantined
 *   existence cannot leak through alerting either).
 * - Critical abstentions alert immediately, once: fabricated or
 *   unsupported citations, a cited Level D / quarantined chunk,
 *   prompt injection in a source, treatment overclaim and
 *   provider-not-off are fabrication, quarantine-leak or
 *   configuration-breach signals. They are NOT also counted in the
 *   spike window, so one decision never produces two alerts.
 * - Remaining alertable abstentions (language-grounding and
 *   answer-script failures, citation/quote/offset mismatches, ...)
 *   alert only as a spike: `threshold` such abstentions inside
 *   `windowMs`, counts and coarse language (en/pa/hi) only. A single
 *   PA/HI language-grounding abstention is quality drift; a spike is
 *   a generator/retrieval regression an operator must see.
 *
 * Counts-only throughout: reason codes, counts and language tallies —
 * never chunk/answer text, ids or citation strings. Unknown runtime
 * codes bucket as UNCLASSIFIED and count toward the spike
 * (fail-closed visibility, content never echoed). Provider stays OFF
 * (local log sink or no-send); Gate 0 stays open, Level A stays 0.
 */
const RAG_POLICY_NON_ALERTING_CODES: ReadonlySet<string> = new Set([
  'ANSWER_ALLOWED',
  'EMPTY_ANSWER',
  'NO_RETRIEVED_CHUNKS',
  'NO_CITATIONS',
  'NO_GROUNDED_PASSAGE',
  'INVALID_INPUT',
]);

const RAG_POLICY_LANGUAGES = ['en', 'pa', 'hi'] as const;
export type RagPolicyLanguage = (typeof RAG_POLICY_LANGUAGES)[number];

/** Bounded memory under an abstention flood, mirroring the auth tracker. */
export const RAG_POLICY_TRACKER_MAX_ENTRIES = 1_000;

export interface RagPolicySpikeConfig {
  threshold: number;
  windowMs: number;
}

export const RAG_POLICY_SPIKE_DEFAULTS: RagPolicySpikeConfig = Object.freeze({
  threshold: 10,
  windowMs: 60_000,
});

/**
 * Threshold/window from the environment, clamped to sane bounds.
 * Invalid or disabling values (0, negative, non-numeric) fall back to
 * the defaults: spike counting cannot be switched off by
 * configuration, and no value here can enable an external provider.
 */
export function resolveRagPolicySpikeConfig(
  env: Record<string, string | undefined> = process.env
): RagPolicySpikeConfig {
  return {
    threshold: resolveEnvInteger(
      env,
      'CLPA_RAG_POLICY_SPIKE_THRESHOLD',
      RAG_POLICY_SPIKE_DEFAULTS.threshold,
      RAG_POLICY_TRACKER_MAX_ENTRIES
    ),
    windowMs: resolveEnvInteger(
      env,
      'CLPA_RAG_POLICY_SPIKE_WINDOW_MS',
      RAG_POLICY_SPIKE_DEFAULTS.windowMs,
      3_600_000,
      1_000
    ),
  };
}

function sanitizeRagPolicyReasonCounts(
  raw: Partial<Record<string, number>> | undefined
): Partial<Record<RagGateReasonCode, number>> {
  const counts: Partial<Record<RagGateReasonCode, number>> = {};
  if (!isRecord(raw)) return counts;
  for (const code of RAG_GATE_REASON_CODES) {
    if (RAG_POLICY_NON_ALERTING_CODES.has(code)) continue;
    const value = safeField(raw, code);
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    counts[code] = Math.min(Math.floor(value), 1_000_000);
  }
  return counts;
}

function sanitizeRagPolicyLanguageCounts(
  raw: Partial<Record<string, number>> | undefined
): Partial<Record<RagPolicyLanguage, number>> {
  const counts: Partial<Record<RagPolicyLanguage, number>> = {};
  for (const language of RAG_POLICY_LANGUAGES) {
    const value = safeField(raw, language);
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      counts[language] = Math.min(Math.floor(value), 1_000_000);
    }
  }
  return counts;
}

export function buildRagPolicyAbstainSpikeAlert(input: {
  operation?: string;
  abstentions: number;
  windowMs: number;
  threshold: number;
  reasonCounts: Partial<Record<string, number>>;
  languageCounts?: Partial<Record<string, number>>;
}): AlertInput | null {
  const abstentions = safeField(input, 'abstentions');
  const windowMs = safeField(input, 'windowMs');
  const threshold = safeField(input, 'threshold');
  if (
    typeof abstentions !== 'number' ||
    typeof windowMs !== 'number' ||
    typeof threshold !== 'number' ||
    !Number.isFinite(abstentions) ||
    !Number.isFinite(windowMs) ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    windowMs <= 0 ||
    abstentions < threshold
  ) {
    return null;
  }
  const reasonCounts = sanitizeRagPolicyReasonCounts(
    safeField(input, 'reasonCounts') as Partial<Record<string, number>> | undefined
  );
  if (Object.keys(reasonCounts).length === 0) return null;
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'rag-answer-policy');
  const languageCounts = sanitizeRagPolicyLanguageCounts(
    safeField(input, 'languageCounts') as Partial<Record<string, number>> | undefined
  );
  const critical = Object.keys(reasonCounts).some((code) =>
    RAG_GATE_CRITICAL_CODES.has(code as RagGateReasonCode)
  );
  return {
    signal: 'rag_gate_rejection',
    severity: critical ? 'critical' : 'warning',
    message: `RAG policy abstention spike during ${operation}: ${Math.floor(abstentions)} alertable abstention(s) in ${Math.floor(windowMs)}ms (threshold ${Math.floor(threshold)}); abstain semantics unchanged.`,
    dedupeKey: `rag-policy:${operation}:spike`,
    context: {
      operation,
      abstentions: Math.floor(abstentions),
      windowMs: Math.floor(windowMs),
      threshold: Math.floor(threshold),
      reasonCounts,
      ...(Object.keys(languageCounts).length > 0 ? { languageCounts } : {}),
    },
  };
}

export interface RagPolicyDecisionInput {
  decision: 'allow' | 'abstain';
  /** Policy reason codes only; ids/text must never be passed here. */
  reasonCodes: readonly string[];
  language?: string;
  /** Coarse call-site label, e.g. 'rag-answer'. */
  operation?: string;
}

export interface RagPolicyAbstainSpikeTracker {
  recordDecision(input: RagPolicyDecisionInput, now?: Date): AlertInput | null;
}

export function createRagPolicyAbstainSpikeTracker(options: {
  threshold: number;
  windowMs: number;
}): RagPolicyAbstainSpikeTracker {
  // Invalid config falls back to the defaults (fail-closed counting),
  // mirroring resolveRagPolicySpikeConfig.
  const declaredThreshold = safeField(options, 'threshold');
  const declaredWindow = safeField(options, 'windowMs');
  const threshold =
    typeof declaredThreshold === 'number' &&
    Number.isFinite(declaredThreshold) &&
    declaredThreshold > 0
      ? Math.min(Math.floor(declaredThreshold), RAG_POLICY_TRACKER_MAX_ENTRIES)
      : RAG_POLICY_SPIKE_DEFAULTS.threshold;
  const windowMs =
    typeof declaredWindow === 'number' &&
    Number.isFinite(declaredWindow) &&
    declaredWindow > 0
      ? Math.min(declaredWindow, 3_600_000)
      : RAG_POLICY_SPIKE_DEFAULTS.windowMs;
  let entries: Array<{
    atMs: number;
    codes: RagGateReasonCode[];
    language: RagPolicyLanguage;
  }> = [];
  return {
    recordDecision(input: RagPolicyDecisionInput, now: Date = new Date()): AlertInput | null {
      // Only an exact 'allow' is silent. A bogus decision declaration
      // carrying alertable codes is treated as an abstention (fail-
      // closed visibility), never silently dropped.
      if (safeField(input, 'decision') === 'allow') return null;
      const codes = [...new Set(
        normalizeReasonCodes(safeField(input, 'reasonCodes'))
          .filter(
            (code) =>
              !(
                typeof code === 'string' &&
                RAG_POLICY_NON_ALERTING_CODES.has(code)
              )
          )
          .map((code) =>
            typeof code === 'string' &&
            (RAG_GATE_REASON_CODES as readonly string[]).includes(code)
              ? (code as RagGateReasonCode)
              : 'UNCLASSIFIED'
          )
      )];
      if (codes.length === 0) return null;
      const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'rag-answer-policy');
      // Critical abstentions alert immediately and stay out of the
      // spike window: one decision, at most one alert.
      if (codes.some((code) => RAG_GATE_CRITICAL_CODES.has(code))) {
        const reasonCounts: Partial<Record<RagGateReasonCode, number>> = {};
        for (const code of codes) reasonCounts[code] = 1;
        const primary =
          RAG_GATE_REASON_CODES.find(
            (code) => RAG_GATE_CRITICAL_CODES.has(code) && reasonCounts[code]
          ) ?? codes[0];
        return {
          signal: 'rag_gate_rejection',
          severity: 'critical',
          message: `RAG policy abstention (${primary}) during ${operation}: ${codes.length} reason(s); answer abstained, semantics unchanged.`,
          dedupeKey: `rag-policy:${operation}:${primary.toLowerCase()}`,
          context: { operation, totalRejections: codes.length, reasonCounts },
        };
      }
      const rawMs = validDateOrNow(now).getTime();
      // A broken clock must not corrupt the window or drop the count.
      const nowMs = Number.isFinite(rawMs) ? rawMs : Date.now();
      entries = entries.filter((entry) => nowMs - entry.atMs < windowMs);
      const declaredLanguage = safeField(input, 'language');
      const language = (RAG_POLICY_LANGUAGES as readonly string[]).includes(
        declaredLanguage as string
      )
        ? (declaredLanguage as RagPolicyLanguage)
        : 'en';
      entries.push({ atMs: nowMs, codes, language });
      if (entries.length < threshold) return null;
      const reasonCounts: Partial<Record<RagGateReasonCode, number>> = {};
      const languageCounts: Partial<Record<RagPolicyLanguage, number>> = {};
      for (const entry of entries) {
        for (const code of entry.codes) {
          reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
        }
        languageCounts[entry.language] = (languageCounts[entry.language] ?? 0) + 1;
      }
      const alert = buildRagPolicyAbstainSpikeAlert({
        operation,
        abstentions: entries.length,
        windowMs,
        threshold,
        reasonCounts,
        languageCounts,
      });
      // Reset after firing so the next spike must re-earn the
      // threshold; dispatcher cooldown additionally dedupes repeats.
      entries = [];
      return alert;
    },
  };
}

let defaultRagPolicyTracker: RagPolicyAbstainSpikeTracker | null = null;
let defaultRagPolicyTrackerKey: string | null = null;

export function getDefaultRagPolicySpikeTracker(): RagPolicyAbstainSpikeTracker {
  const config = resolveRagPolicySpikeConfig();
  const key = `${config.threshold}:${config.windowMs}`;
  if (!defaultRagPolicyTracker || defaultRagPolicyTrackerKey !== key) {
    defaultRagPolicyTracker = createRagPolicyAbstainSpikeTracker(config);
    defaultRagPolicyTrackerKey = key;
  }
  return defaultRagPolicyTracker;
}

export function resetDefaultRagPolicySpikeTrackerForTests(): void {
  defaultRagPolicyTracker = null;
  defaultRagPolicyTrackerKey = null;
}

/**
 * Policy-decision alert call site. Reason codes/counts only, provider
 * OFF (local log sink or no-send), and never throws: the decision the
 * caller returns is identical whether or not alerting succeeds.
 */
export async function alertOnRagPolicyDecision(
  input: RagPolicyDecisionInput,
  options?: {
    dispatcher?: AlertDispatcher;
    tracker?: RagPolicyAbstainSpikeTracker;
    now?: Date;
  }
): Promise<AlertDispatchResult | null> {
  try {
    const declaredTracker = safeField(options, 'tracker');
    const tracker =
      typeof safeField(declaredTracker, 'recordDecision') === 'function'
        ? (declaredTracker as RagPolicyAbstainSpikeTracker)
        : getDefaultRagPolicySpikeTracker();
    const declaredNow = safeField(options, 'now');
    const alert = tracker.recordDecision(
      input,
      declaredNow === undefined ? undefined : validDateOrNow(declaredNow)
    );
    if (!alert) return null;
    const declaredDispatcher = safeField(options, 'dispatcher');
    return await dispatchOpsAlert(
      alert,
      declaredDispatcher === undefined
        ? getDefaultAlertDispatcher()
        : (declaredDispatcher as AlertDispatcher)
    );
  } catch {
    return null;
  }
}

/**
 * Gate 0 register failure reason codes: the stripped validator codes
 * the register service returns in a rejection
 * (lib/gate0-register.server.ts via lib/gate0-register-service.server.ts
 * `reasonCodes`, source-id label already removed), the service's own
 * `version-conflict` / `monotonic-preservation` rejections, and the
 * persistence error codes it throws
 * (lib/gate0-register-persistence.server.ts). Only these allowlisted
 * codes and their counts may reach an alert — never a source id,
 * source name, evidence/sign-off reference, terms URL, hash or
 * position text. Unknown runtime codes (including unstripped
 * `code:source-id` strings) bucket as UNCLASSIFIED and are never
 * echoed. An attempted `Cleared` claim without evidence or
 * counsel/owner sign-off, a monotonic-preservation breach (regressed
 * `Cleared` claim, dropped/swapped evidence or sign-off) and a
 * corrupt/unavailable/invalid-input register store are critical:
 * each is a possible clearance-breach or register-integrity signal
 * an operator must see. Ordinary validation rejections and CAS
 * version conflicts (bounded contention, already retried by the
 * service) are warning. Alerting clears no source: Gate 0 stays
 * open and Level A stays 0 regardless.
 */
export type Gate0RegisterReasonCode =
  | 'cleared-without-evidence'
  | 'cleared-without-counsel-sign-off'
  | 'cleared-without-owner-sign-off'
  | 'monotonic-preservation'
  | 'CORRUPT_RECORD'
  | 'UNAVAILABLE'
  | 'INVALID_INPUT'
  | 'unknown-field'
  | 'record-not-object'
  | 'sources-malformed'
  | 'sources-empty'
  | 'sources-too-many'
  | 'source-malformed'
  | 'source-id-malformed'
  | 'source-duplicate'
  | 'status-unknown'
  | 'evidence-malformed'
  | 'evidence-termsCaptureRef-missing'
  | 'evidence-robotsTxtPosition-missing'
  | 'evidence-capturedByRef-missing'
  | 'evidence-simReviewRef-missing'
  | 'evidence-rateLimit-missing'
  | 'evidence-redistributionPosition-missing'
  | 'evidence-privacyDuties-missing'
  | 'evidence-termsSha256-malformed'
  | 'evidence-capturedAt-malformed'
  | 'evidence-permittedMethod-unknown'
  | 'evidence-writtenPermission-malformed'
  | 'evidence-writtenPermission-reference-missing'
  | 'evidence-writtenPermission-reference-unexpected'
  | 'counsel-sign-off-malformed'
  | 'owner-sign-off-malformed'
  | 'version-conflict'
  | 'VERSION_CONFLICT'
  | 'UNCLASSIFIED';

const GATE0_REGISTER_REASON_CODES: readonly Gate0RegisterReasonCode[] = [
  'cleared-without-evidence',
  'cleared-without-counsel-sign-off',
  'cleared-without-owner-sign-off',
  'monotonic-preservation',
  'CORRUPT_RECORD',
  'UNAVAILABLE',
  'INVALID_INPUT',
  'unknown-field',
  'record-not-object',
  'sources-malformed',
  'sources-empty',
  'sources-too-many',
  'source-malformed',
  'source-id-malformed',
  'source-duplicate',
  'status-unknown',
  'evidence-malformed',
  'evidence-termsCaptureRef-missing',
  'evidence-robotsTxtPosition-missing',
  'evidence-capturedByRef-missing',
  'evidence-simReviewRef-missing',
  'evidence-rateLimit-missing',
  'evidence-redistributionPosition-missing',
  'evidence-privacyDuties-missing',
  'evidence-termsSha256-malformed',
  'evidence-capturedAt-malformed',
  'evidence-permittedMethod-unknown',
  'evidence-writtenPermission-malformed',
  'evidence-writtenPermission-reference-missing',
  'evidence-writtenPermission-reference-unexpected',
  'counsel-sign-off-malformed',
  'owner-sign-off-malformed',
  'version-conflict',
  'VERSION_CONFLICT',
  'UNCLASSIFIED',
];

const GATE0_REGISTER_CRITICAL_CODES: ReadonlySet<Gate0RegisterReasonCode> =
  new Set([
    'cleared-without-evidence',
    'cleared-without-counsel-sign-off',
    'cleared-without-owner-sign-off',
    'monotonic-preservation',
    'CORRUPT_RECORD',
    'UNAVAILABLE',
    'INVALID_INPUT',
  ]);

export interface Gate0RegisterFailureInput {
  /** Coarse call-site label, e.g. 'gate0-record-source'. */
  operation?: string;
  /** Service rejection reason codes only; ids/refs must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown persistence failure, if any: only an allowlisted `code`
   * is extracted — never its message, which may embed backend detail.
   */
  error?: unknown;
}

export function buildGate0RegisterFailureAlert(
  input: Gate0RegisterFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'gate0-register');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    const code = safeField(declaredError, 'code');
    // A forged/non-allowlisted code still counts, as UNCLASSIFIED.
    rawCodes.push(
      typeof code === 'string' &&
        (GATE0_REGISTER_REASON_CODES as readonly string[]).includes(code)
        ? code
        : 'UNCLASSIFIED'
    );
  }
  const reasonCounts: Partial<Record<Gate0RegisterReasonCode, number>> = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (GATE0_REGISTER_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as Gate0RegisterReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (GATE0_REGISTER_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the register.
  const primary =
    GATE0_REGISTER_REASON_CODES.find(
      (code) => GATE0_REGISTER_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    GATE0_REGISTER_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'gate0_register_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Gate 0 register failure (${primary}) during ${operation}: ${totalRejections} reason(s); register semantics unchanged, Gate 0 stays open, no source cleared.`,
    dedupeKey: `gate0-register:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Gate 0 register failure call site (future route/service wrapper;
 * none is wired yet). Reason codes/counts only. Provider stays OFF
 * (local log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the service
 * result the caller returns is identical whether or not alerting
 * succeeds, and alerting can never clear a source or close Gate 0.
 */
export async function alertOnGate0RegisterFailure(
  input: Gate0RegisterFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(buildGate0RegisterFailureAlert(input), dispatcher);
  } catch {
    return null;
  }
}

/**
 * Privacy-disposition failure reason codes: the sanitised service
 * error codes lib/privacy-disposition-service.server.ts throws
 * (PrivacyDispositionServiceErrorCode — register reason codes and
 * persistence failures already mapped by the service, so raw inner
 * codes such as VERSION_CONFLICT / DUPLICATE_ITEM_ID never surface
 * and are deliberately not allowlisted). Only these allowlisted
 * codes and their counts may reach an alert — never an item id,
 * reviewer id, stored value or backend text. Unknown runtime codes
 * bucket as UNCLASSIFIED and are never echoed. Register-integrity /
 * availability failures (corrupt, unavailable, invalid-input
 * persistence, CAS conflict exhausted after bounded retries) and
 * governance-breach attempts the state machine refused (four-eyes,
 * role/reason not permitted, duplicate approval, illegal or
 * terminal-state transition — an attempted clearance path) are
 * critical. Ordinary validation/lookup rejections are warning.
 * Alerting changes no disposition: quarantine semantics, Gate 0
 * (open), Level A (0) and deletion (never performed) are unchanged.
 */
export type PrivacyDispositionFailureReasonCode =
  | 'CORRUPT_RECORD'
  | 'UNAVAILABLE'
  | 'INVALID_INPUT'
  | 'CONFLICT_EXHAUSTED'
  | 'FOUR_EYES_REQUIRED'
  | 'ROLE_NOT_PERMITTED'
  | 'REASON_NOT_PERMITTED'
  | 'DUPLICATE_APPROVAL'
  | 'ILLEGAL_TRANSITION'
  | 'TERMINAL_STATE'
  | 'DUPLICATE_ITEM'
  | 'UNKNOWN_ITEM'
  | 'INVALID_ITEM_ID'
  | 'INVALID_REVIEWER_ID'
  | 'UNKNOWN_FIELD'
  | 'UNKNOWN_ACTION'
  | 'INVALID_TIMESTAMP'
  | 'MALFORMED_ENTRY'
  | 'UNCLASSIFIED';

const PRIVACY_DISPOSITION_REASON_CODES: readonly PrivacyDispositionFailureReasonCode[] = [
  'CORRUPT_RECORD',
  'UNAVAILABLE',
  'INVALID_INPUT',
  'CONFLICT_EXHAUSTED',
  'FOUR_EYES_REQUIRED',
  'ROLE_NOT_PERMITTED',
  'REASON_NOT_PERMITTED',
  'DUPLICATE_APPROVAL',
  'ILLEGAL_TRANSITION',
  'TERMINAL_STATE',
  'DUPLICATE_ITEM',
  'UNKNOWN_ITEM',
  'INVALID_ITEM_ID',
  'INVALID_REVIEWER_ID',
  'UNKNOWN_FIELD',
  'UNKNOWN_ACTION',
  'INVALID_TIMESTAMP',
  'MALFORMED_ENTRY',
  'UNCLASSIFIED',
];

const PRIVACY_DISPOSITION_CRITICAL_CODES: ReadonlySet<PrivacyDispositionFailureReasonCode> =
  new Set([
    'CORRUPT_RECORD',
    'UNAVAILABLE',
    'INVALID_INPUT',
    'CONFLICT_EXHAUSTED',
    'FOUR_EYES_REQUIRED',
    'ROLE_NOT_PERMITTED',
    'REASON_NOT_PERMITTED',
    'DUPLICATE_APPROVAL',
    'ILLEGAL_TRANSITION',
    'TERMINAL_STATE',
  ]);

export interface PrivacyDispositionFailureInput {
  /** Coarse call-site label, e.g. 'privacy-transition'. */
  operation?: string;
  /** Service error codes only; ids/values must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown service failure, if any: only an allowlisted `code` is
   * extracted — never its message, which may embed backend detail.
   */
  error?: unknown;
}

export function buildPrivacyDispositionFailureAlert(
  input: PrivacyDispositionFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'privacy-disposition');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    const code = safeField(declaredError, 'code');
    // A forged/non-allowlisted code still counts, as UNCLASSIFIED.
    rawCodes.push(
      typeof code === 'string' &&
        (PRIVACY_DISPOSITION_REASON_CODES as readonly string[]).includes(code)
        ? code
        : 'UNCLASSIFIED'
    );
  }
  const reasonCounts: Partial<Record<PrivacyDispositionFailureReasonCode, number>> = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (PRIVACY_DISPOSITION_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as PrivacyDispositionFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (PRIVACY_DISPOSITION_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the register.
  const primary =
    PRIVACY_DISPOSITION_REASON_CODES.find(
      (code) => PRIVACY_DISPOSITION_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    PRIVACY_DISPOSITION_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'privacy_disposition_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Privacy disposition failure (${primary}) during ${operation}: ${totalRejections} reason(s); disposition semantics unchanged, Gate 0 stays open, Level A stays 0, no deletion performed.`,
    dedupeKey: `privacy-disposition:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Privacy-disposition failure call site (future route/service
 * wrapper; none is wired yet). Reason codes/counts only. Provider
 * stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped per operation/primary code, and this helper
 * never throws: the service result the caller returns is identical
 * whether or not alerting succeeds, and alerting can never clear,
 * transition or delete a disposition item.
 */
export async function alertOnPrivacyDispositionFailure(
  input: PrivacyDispositionFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildPrivacyDispositionFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Owner-decisions failure reason codes: the register rejection codes
 * lib/owner-decisions.server.ts returns (surfaced unchanged by
 * lib/owner-decisions-service.server.ts `reasons`), the service's own
 * `version-conflict` rejection, and the persistence error codes it
 * throws (lib/owner-decisions-persistence.server.ts; raw
 * VERSION_CONFLICT is retried inside the service and normally never
 * surfaces, allowlisted for direct persistence callers as in the
 * Gate 0 builder). Only these allowlisted codes and their counts may
 * reach an alert — never a decision/option id, owner reference or
 * date. Unknown runtime codes bucket as UNCLASSIFIED and are never
 * echoed. Register-integrity / availability failures (corrupt,
 * unavailable, invalid-input persistence; invalid register or a
 * catalogue decision missing from it) and governance-breach attempts
 * the register refused (recording over an already-recorded decision
 * without a superseding reference, or with a mismatched one) are
 * critical. Ordinary validation rejections and CAS version conflicts
 * (bounded contention, already retried by the service) are warning.
 * Alerting records no decision: launchGateClosed stays false, Gate 0
 * stays open, Level A stays 0 and deletion is never performed.
 */
export type OwnerDecisionsFailureReasonCode =
  | 'CORRUPT_RECORD'
  | 'UNAVAILABLE'
  | 'INVALID_INPUT'
  | 'invalid-register'
  | 'decision-not-in-register'
  | 'duplicate-decision'
  | 'supersede-reference-mismatch'
  | 'invalid-input'
  | 'unexpected-field'
  | 'unknown-decision'
  | 'unknown-option'
  | 'invalid-owner-reference'
  | 'invalid-decision-date'
  | 'nothing-to-supersede'
  | 'version-conflict'
  | 'VERSION_CONFLICT'
  | 'UNCLASSIFIED';

const OWNER_DECISIONS_REASON_CODES: readonly OwnerDecisionsFailureReasonCode[] = [
  'CORRUPT_RECORD',
  'UNAVAILABLE',
  'INVALID_INPUT',
  'invalid-register',
  'decision-not-in-register',
  'duplicate-decision',
  'supersede-reference-mismatch',
  'invalid-input',
  'unexpected-field',
  'unknown-decision',
  'unknown-option',
  'invalid-owner-reference',
  'invalid-decision-date',
  'nothing-to-supersede',
  'version-conflict',
  'VERSION_CONFLICT',
  'UNCLASSIFIED',
];

const OWNER_DECISIONS_CRITICAL_CODES: ReadonlySet<OwnerDecisionsFailureReasonCode> =
  new Set([
    'CORRUPT_RECORD',
    'UNAVAILABLE',
    'INVALID_INPUT',
    'invalid-register',
    'decision-not-in-register',
    'duplicate-decision',
    'supersede-reference-mismatch',
  ]);

export interface OwnerDecisionsFailureInput {
  /** Coarse call-site label, e.g. 'owner-record-decision'. */
  operation?: string;
  /** Service rejection reason codes only; ids/refs/dates must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown persistence failure, if any: only an allowlisted `code`
   * is extracted — never its message, which may embed backend detail.
   */
  error?: unknown;
}

export function buildOwnerDecisionsFailureAlert(
  input: OwnerDecisionsFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'owner-decisions');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    const code = safeField(declaredError, 'code');
    // A forged/non-allowlisted code still counts, as UNCLASSIFIED.
    rawCodes.push(
      typeof code === 'string' &&
        (OWNER_DECISIONS_REASON_CODES as readonly string[]).includes(code)
        ? code
        : 'UNCLASSIFIED'
    );
  }
  const reasonCounts: Partial<Record<OwnerDecisionsFailureReasonCode, number>> = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (OWNER_DECISIONS_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as OwnerDecisionsFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (OWNER_DECISIONS_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the register.
  const primary =
    OWNER_DECISIONS_REASON_CODES.find(
      (code) => OWNER_DECISIONS_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    OWNER_DECISIONS_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'owner_decisions_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Owner decisions failure (${primary}) during ${operation}: ${totalRejections} reason(s); decision semantics unchanged, no decision recorded, no launch gate closed, Gate 0 stays open, Level A stays 0, no deletion performed.`,
    dedupeKey: `owner-decisions:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Owner-decisions failure call site (future route/service wrapper;
 * none is wired yet). Reason codes/counts only. Provider stays OFF
 * (local log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the service
 * result the caller returns is identical whether or not alerting
 * succeeds, and alerting can never record, supersede or delete an
 * owner decision or close a launch gate.
 */
export async function alertOnOwnerDecisionsFailure(
  input: OwnerDecisionsFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildOwnerDecisionsFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Session-revocation failure reason codes: the freshness/revocation
 * reason codes lib/session-revocation.server.ts evaluateSessionFreshness
 * returns (surfaced unchanged in SessionRevokedError.reasons by
 * lib/session-revocation-service.server.ts) and the service error
 * codes it throws (SESSION_REVOKED / SESSION_REVOCATION_UNAVAILABLE).
 * Only these allowlisted codes and their counts may reach an alert —
 * never a uid, token, timestamp or revocation watermark. Unknown
 * runtime codes bucket as UNCLASSIFIED and are never echoed. A check
 * that could not run or cannot be trusted (revocation store
 * unavailable, corrupt revocation record, invalid freshness policy)
 * is critical: sessions cannot be evaluated until an operator acts.
 * A presented session refused fail-closed as designed (revoked,
 * stale, malformed/future-dated token claims) is warning, cooldown-
 * deduped; auth-failure spikes are tracked separately. Alerting
 * revokes and un-revokes nothing: session semantics, Gate 0 (open),
 * Level A (0) and deletion (never performed) are unchanged.
 */
export type SessionRevocationFailureReasonCode =
  | 'SESSION_REVOCATION_UNAVAILABLE'
  | 'revocation-record-invalid'
  | 'invalid-clock-skew-policy'
  | 'invalid-max-auth-age-policy'
  | 'SESSION_REVOKED'
  | 'session-revoked'
  | 'auth-stale'
  | 'uid-invalid'
  | 'iat-missing-or-invalid'
  | 'auth-time-missing-or-invalid'
  | 'iat-in-future'
  | 'auth-time-in-future'
  | 'auth-time-after-issue'
  | 'UNCLASSIFIED';

const SESSION_REVOCATION_REASON_CODES: readonly SessionRevocationFailureReasonCode[] = [
  'SESSION_REVOCATION_UNAVAILABLE',
  'revocation-record-invalid',
  'invalid-clock-skew-policy',
  'invalid-max-auth-age-policy',
  'SESSION_REVOKED',
  'session-revoked',
  'auth-stale',
  'uid-invalid',
  'iat-missing-or-invalid',
  'auth-time-missing-or-invalid',
  'iat-in-future',
  'auth-time-in-future',
  'auth-time-after-issue',
  'UNCLASSIFIED',
];

const SESSION_REVOCATION_CRITICAL_CODES: ReadonlySet<SessionRevocationFailureReasonCode> =
  new Set([
    'SESSION_REVOCATION_UNAVAILABLE',
    'revocation-record-invalid',
    'invalid-clock-skew-policy',
    'invalid-max-auth-age-policy',
  ]);

export interface SessionRevocationFailureInput {
  /** Coarse call-site label, e.g. 'session-check'. */
  operation?: string;
  /** Service reason codes only; uids/tokens/timestamps must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown service failure, if any: only allowlisted `reasons`
   * (SessionRevokedError) or an allowlisted `code` is extracted —
   * never its message, which may embed backend detail. Reasons
   * outrank the wrapper code so one refusal is never double-counted.
   */
  error?: unknown;
}

export function buildSessionRevocationFailureAlert(
  input: SessionRevocationFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'session-revocation');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    const reasons = safeField(declaredError, 'reasons');
    if (Array.isArray(reasons) && reasons.length > 0) {
      rawCodes.push(...normalizeReasonCodes(reasons));
    } else {
      const code = safeField(declaredError, 'code');
      // A forged/non-allowlisted code still counts, as UNCLASSIFIED.
      rawCodes.push(
        typeof code === 'string' &&
          (SESSION_REVOCATION_REASON_CODES as readonly string[]).includes(code)
          ? code
          : 'UNCLASSIFIED'
      );
    }
  }
  const reasonCounts: Partial<Record<SessionRevocationFailureReasonCode, number>> = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (SESSION_REVOCATION_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as SessionRevocationFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (SESSION_REVOCATION_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the service.
  const primary =
    SESSION_REVOCATION_REASON_CODES.find(
      (code) => SESSION_REVOCATION_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    SESSION_REVOCATION_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'session_revocation_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Session revocation failure (${primary}) during ${operation}: ${totalRejections} reason(s); session semantics unchanged, no session revoked or un-revoked, Gate 0 stays open, Level A stays 0, no deletion performed.`,
    dedupeKey: `session-revocation:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Session-revocation failure call site (future route/service
 * wrapper; none is wired yet). Reason codes/counts only. Provider
 * stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped per operation/primary code, and this helper
 * never throws: the service result the caller returns is identical
 * whether or not alerting succeeds, and alerting can never revoke,
 * un-revoke or allow a session.
 */
export async function alertOnSessionRevocationFailure(
  input: SessionRevocationFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildSessionRevocationFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Consent service failure reason codes: the vocabulary-mapping block
 * reasons lib/consent-vocabulary.server.ts returns (surfaced unchanged
 * by lib/consent-service.server.ts `reasons`), the mapped-eligibility
 * block code, the retention-eligibility invalid-input codes, and the
 * store error code it throws (lib/consent-retention.server.ts
 * ConsentRetentionUnavailableError, also raised for an invalid
 * mapping table or ambiguous/missing backend configuration). Only
 * these allowlisted codes and their counts may reach an alert — never
 * a uid, purpose string, eventId or hash. Unknown runtime codes
 * bucket as UNCLASSIFIED and are never echoed; success/normal-outcome
 * reasons (exact_mapping, narrower_mapping_approved, eligible,
 * retention_not_expired, legal_hold, ...) are deliberately not
 * allowlisted, so they can never be echoed as failures. A store that
 * cannot be trusted is critical: consent cannot be recorded or
 * evaluated until an operator acts. A mapping/eligibility block is
 * the fail-closed design working (broader/unmapped/unknown/pending
 * purposes record nothing) and is warning, cooldown-deduped.
 * Alerting records no consent and grants none: Gate 0 stays open,
 * Level A stays 0 and deletion is never performed.
 */
export type ConsentServiceFailureReasonCode =
  | 'CONSENT_RETENTION_STORE_UNAVAILABLE'
  | 'broader_mapping_fails_closed'
  | 'unmapped_purpose'
  | 'unknown_source_purpose'
  | 'pending_owner_decision'
  | 'narrower_mapping_not_for_eligibility'
  | 'mapping_not_usable_for_eligibility'
  | 'unknown_category'
  | 'invalid_input'
  | 'UNCLASSIFIED';

const CONSENT_SERVICE_REASON_CODES: readonly ConsentServiceFailureReasonCode[] = [
  'CONSENT_RETENTION_STORE_UNAVAILABLE',
  'broader_mapping_fails_closed',
  'unmapped_purpose',
  'unknown_source_purpose',
  'pending_owner_decision',
  'narrower_mapping_not_for_eligibility',
  'mapping_not_usable_for_eligibility',
  'unknown_category',
  'invalid_input',
  'UNCLASSIFIED',
];

const CONSENT_SERVICE_CRITICAL_CODES: ReadonlySet<ConsentServiceFailureReasonCode> =
  new Set(['CONSENT_RETENTION_STORE_UNAVAILABLE']);

export interface ConsentServiceFailureInput {
  /** Coarse call-site label, e.g. 'consent-record'. */
  operation?: string;
  /** Service block reason codes only; uids/purposes/ids must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown service failure, if any: only allowlisted `reasons` or an
   * allowlisted `code` is extracted — never its message, which may
   * embed backend detail. Reasons outrank the wrapper code so one
   * failure is never double-counted.
   */
  error?: unknown;
}

export function buildConsentServiceFailureAlert(
  input: ConsentServiceFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'consent-service');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    const reasons = safeField(declaredError, 'reasons');
    if (Array.isArray(reasons) && reasons.length > 0) {
      rawCodes.push(...normalizeReasonCodes(reasons));
    } else {
      const code = safeField(declaredError, 'code');
      // A forged/non-allowlisted code still counts, as UNCLASSIFIED.
      rawCodes.push(
        typeof code === 'string' &&
          (CONSENT_SERVICE_REASON_CODES as readonly string[]).includes(code)
          ? code
          : 'UNCLASSIFIED'
      );
    }
  }
  const reasonCounts: Partial<Record<ConsentServiceFailureReasonCode, number>> = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (CONSENT_SERVICE_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as ConsentServiceFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (CONSENT_SERVICE_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the service.
  const primary =
    CONSENT_SERVICE_REASON_CODES.find(
      (code) => CONSENT_SERVICE_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    CONSENT_SERVICE_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'consent_service_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Consent service failure (${primary}) during ${operation}: ${totalRejections} reason(s); consent semantics unchanged, nothing recorded or granted by alerting, Gate 0 stays open, Level A stays 0, no deletion performed.`,
    dedupeKey: `consent-service:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Consent service failure call site (future route/service wrapper;
 * none is wired yet). Reason codes/counts only. Provider stays OFF
 * (local log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the service
 * result the caller returns is identical whether or not alerting
 * succeeds, and alerting can never record, grant or withdraw consent.
 */
export async function alertOnConsentServiceFailure(
  input: ConsentServiceFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildConsentServiceFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Audit-log failure reason codes: the store error code
 * lib/audit-log.server.ts throws (AuditLogUnavailableError, also
 * raised by lib/audit-log-service.server.ts / persistence for a
 * corrupt, contended, ambiguous or non-durable store and for a
 * stored chain that fails verification), the governance append
 * refusal code lib/audit-wire.server.ts throws
 * (GovernanceAuditError), and the hash-chain verification failure
 * categories classifyAuditChainVerificationFailures derives from
 * verifyAuditChain / verifyAuditCheckpoint failure strings. Those
 * strings embed event ids, so they are classified by category and
 * never echoed. Only these allowlisted codes and their counts may
 * reach an alert — never an actorRef/fingerprint, eventId, entityId,
 * summary, metadata or hash. Unknown runtime codes bucket as
 * UNCLASSIFIED and are never echoed; normal outcomes (success,
 * denied, recorded, ...) are deliberately not allowlisted, so they
 * can never be echoed as failures. A store that cannot be trusted,
 * a governance action refused unaudited and any chain-verification
 * failure (possible tampering) are critical: privileged work cannot
 * be audited, or the record cannot be trusted, until an operator
 * acts. Alerting appends, truncates and anchors nothing:
 * AUDIT_LOG_POLICY stays preview/unapproved, Gate 0 stays open,
 * Level A stays 0 and deletion is never performed.
 */
export type AuditLogFailureReasonCode =
  | 'AUDIT_LOG_STORE_UNAVAILABLE'
  | 'GOVERNANCE_AUDIT_UNAVAILABLE'
  | 'chain_seq_out_of_order'
  | 'chain_duplicate_event_id'
  | 'chain_prev_hash_mismatch'
  | 'chain_malformed_hash'
  | 'chain_entry_hash_mismatch'
  | 'chain_backdated_entry'
  | 'chain_head_hash_mismatch'
  | 'chain_length_mismatch'
  | 'chain_checkpoint_hash_mismatch'
  | 'UNCLASSIFIED';

const AUDIT_LOG_REASON_CODES: readonly AuditLogFailureReasonCode[] = [
  'AUDIT_LOG_STORE_UNAVAILABLE',
  'GOVERNANCE_AUDIT_UNAVAILABLE',
  'chain_seq_out_of_order',
  'chain_duplicate_event_id',
  'chain_prev_hash_mismatch',
  'chain_malformed_hash',
  'chain_entry_hash_mismatch',
  'chain_backdated_entry',
  'chain_head_hash_mismatch',
  'chain_length_mismatch',
  'chain_checkpoint_hash_mismatch',
  'UNCLASSIFIED',
];

const AUDIT_LOG_CRITICAL_CODES: ReadonlySet<AuditLogFailureReasonCode> =
  new Set(
    AUDIT_LOG_REASON_CODES.filter((code) => code !== 'UNCLASSIFIED')
  );

/**
 * Classify verifyAuditChain / verifyAuditCheckpoint failure strings
 * into allowlisted categories. The strings themselves (which embed
 * event ids) are never returned or echoed; an unrecognised string
 * buckets as UNCLASSIFIED.
 */
export function classifyAuditChainVerificationFailures(
  failures: readonly string[]
): AuditLogFailureReasonCode[] {
  if (failures === undefined || failures === null) return [];
  // A malformed (non-array) declaration counts once as UNCLASSIFIED
  // instead of throwing or being read character by character.
  if (!Array.isArray(failures)) return ['UNCLASSIFIED'];
  return normalizeReasonCodes(failures).map((failure) => {
    const text = typeof failure === 'string' ? failure : '';
    if (text.includes('seq ') && text.includes('out of order')) {
      return 'chain_seq_out_of_order';
    }
    if (text.includes('duplicate eventId')) return 'chain_duplicate_event_id';
    if (text.includes('prevHash does not match')) {
      return 'chain_prev_hash_mismatch';
    }
    if (text.includes('malformed hash')) return 'chain_malformed_hash';
    if (text.includes('entry hash mismatch')) {
      return 'chain_entry_hash_mismatch';
    }
    if (text.includes('occurredAt goes backwards')) {
      return 'chain_backdated_entry';
    }
    if (text.includes('head hash does not match expected head')) {
      return 'chain_head_hash_mismatch';
    }
    if (text.includes('does not match expected length')) {
      return 'chain_length_mismatch';
    }
    if (text.includes('checkpoint hash mismatch')) {
      return 'chain_checkpoint_hash_mismatch';
    }
    return 'UNCLASSIFIED';
  });
}

export interface AuditLogFailureInput {
  /** Coarse call-site label, e.g. 'governance-append'. */
  operation?: string;
  /** Service/chain category codes only; ids/hashes must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown service failure or chain verification result, if any:
   * only classified `failures` categories or an allowlisted `code`
   * is extracted — never its message or failure strings, which may
   * embed event ids or backend detail. Failures outrank the wrapper
   * code so one failure is never double-counted.
   */
  error?: unknown;
}

export function buildAuditLogFailureAlert(
  input: AuditLogFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'audit-log');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    const failures = safeField(declaredError, 'failures');
    const normalizedFailures = Array.isArray(failures)
      ? normalizeReasonCodes(failures)
      : [];
    if (normalizedFailures.length > 0) {
      rawCodes.push(
        ...classifyAuditChainVerificationFailures(
          normalizedFailures.filter(
            (failure): failure is string => typeof failure === 'string'
          )
        )
      );
      // A non-string failure entry still counts, as UNCLASSIFIED.
      for (const failure of normalizedFailures) {
        if (typeof failure !== 'string') rawCodes.push('UNCLASSIFIED');
      }
    } else {
      const code = safeField(declaredError, 'code');
      // A forged/non-allowlisted code still counts, as UNCLASSIFIED.
      rawCodes.push(
        typeof code === 'string' &&
          (AUDIT_LOG_REASON_CODES as readonly string[]).includes(code)
          ? code
          : 'UNCLASSIFIED'
      );
    }
  }
  const reasonCounts: Partial<Record<AuditLogFailureReasonCode, number>> = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (AUDIT_LOG_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as AuditLogFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (AUDIT_LOG_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks UNCLASSIFIED so an escalation is never
  // cooldown-suppressed behind an earlier unclassified warning.
  const primary =
    AUDIT_LOG_REASON_CODES.find(
      (code) => AUDIT_LOG_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    AUDIT_LOG_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'audit_log_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Audit log failure (${primary}) during ${operation}: ${totalRejections} reason(s); audit semantics unchanged, nothing appended, truncated or anchored by alerting, AUDIT_LOG_POLICY stays preview, Gate 0 stays open, Level A stays 0, no deletion performed.`,
    dedupeKey: `audit-log:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Audit-log failure call site (future route/service wrapper; none is
 * wired yet). Reason codes/counts only. Provider stays OFF (local
 * log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the service
 * result the caller returns is identical whether or not alerting
 * succeeds, and alerting can never append, truncate or anchor an
 * audit entry.
 */
export async function alertOnAuditLogFailure(
  input: AuditLogFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildAuditLogFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * User-rights failure reason codes: the store error code
 * lib/user-rights.server.ts throws (UserRightsUnavailableError, also
 * raised for a missing/malformed injected store, a non-boolean
 * requireDurable, and a non-durable store in production or under
 * requireDurable), the categories classifyUserRightsError derives
 * from UserRightsRequestError messages, and the consent-integrity
 * deny reasons evaluateConsent returns (conflicting_records,
 * future_dated, malformed). Those messages may embed a purpose,
 * category, action or status, so they are classified by category and
 * never echoed. Only these allowlisted codes and their counts may
 * reach an alert — never a uid, purpose/category string, confirmation
 * phrase, evidence ref, export record or hash. Unknown runtime codes
 * bucket as UNCLASSIFIED and are never echoed; normal outcomes
 * (granted, missing, withdrawn, version_mismatch and every deletion
 * lifecycle status) are deliberately not allowlisted, so they can
 * never be echoed as failures. A store that cannot be trusted and an
 * export record scoped to another user (possible cross-user scoping
 * failure) are critical: consent/deletion records cannot be trusted,
 * or another user's record reached an export, until an operator
 * acts. The remaining request/integrity/cap categories are the
 * fail-closed design working and are warning, cooldown-deduped.
 * Alerting records no consent, exports nothing and deletes nothing:
 * USER_RIGHTS_POLICY stays preview/unapproved, live deletion and live
 * export delivery stay disabled, Gate 0 stays open, Level A stays 0
 * and deletion is never performed.
 */
export type UserRightsFailureReasonCode =
  | 'USER_RIGHTS_STORE_UNAVAILABLE'
  | 'export_other_user_record'
  | 'consent_record_invalid'
  | 'consent_conflicting_records'
  | 'consent_future_dated'
  | 'consent_malformed'
  | 'consent_record_cap_exceeded'
  | 'export_record_invalid'
  | 'export_cap_exceeded'
  | 'unknown_data_category'
  | 'deletion_identity_mismatch'
  | 'deletion_confirmation_invalid'
  | 'deletion_request_invalid'
  | 'deletion_transition_invalid'
  | 'deletion_request_cap_exceeded'
  | 'UNCLASSIFIED';

const USER_RIGHTS_REASON_CODES: readonly UserRightsFailureReasonCode[] = [
  'USER_RIGHTS_STORE_UNAVAILABLE',
  'export_other_user_record',
  'consent_record_invalid',
  'consent_conflicting_records',
  'consent_future_dated',
  'consent_malformed',
  'consent_record_cap_exceeded',
  'export_record_invalid',
  'export_cap_exceeded',
  'unknown_data_category',
  'deletion_identity_mismatch',
  'deletion_confirmation_invalid',
  'deletion_request_invalid',
  'deletion_transition_invalid',
  'deletion_request_cap_exceeded',
  'UNCLASSIFIED',
];

const USER_RIGHTS_CRITICAL_CODES: ReadonlySet<UserRightsFailureReasonCode> =
  new Set(['USER_RIGHTS_STORE_UNAVAILABLE', 'export_other_user_record']);

/** Consent-evaluation integrity reasons; normal denies map to nothing. */
const USER_RIGHTS_CONSENT_REASONS: Readonly<
  Record<string, UserRightsFailureReasonCode>
> = {
  conflicting_records: 'consent_conflicting_records',
  future_dated: 'consent_future_dated',
  malformed: 'consent_malformed',
};

/**
 * Classify a thrown user-rights failure (or consent evaluation) into
 * an allowlisted category. Only an allowlisted `code`, an integrity
 * `reason`, or a known UserRightsRequestError message prefix is
 * recognised; the message itself (which may embed a purpose,
 * category, action or status) is never returned or echoed, and an
 * unrecognised failure buckets as UNCLASSIFIED.
 */
export function classifyUserRightsError(
  error: unknown
): UserRightsFailureReasonCode {
  if (!error || typeof error !== 'object') return 'UNCLASSIFIED';
  const code = safeField(error, 'code');
  if (
    typeof code === 'string' &&
    (USER_RIGHTS_REASON_CODES as readonly string[]).includes(code)
  ) {
    return code as UserRightsFailureReasonCode;
  }
  const reason = safeField(error, 'reason');
  if (
    typeof reason === 'string' &&
    Object.prototype.hasOwnProperty.call(USER_RIGHTS_CONSENT_REASONS, reason)
  ) {
    return USER_RIGHTS_CONSENT_REASONS[reason];
  }
  const message = safeField(error, 'message');
  const text = typeof message === 'string' ? message : '';
  if (text === 'consent record cap exceeded') {
    return 'consent_record_cap_exceeded';
  }
  if (text === 'deletion request cap exceeded') {
    return 'deletion_request_cap_exceeded';
  }
  if (
    text === 'export record cap exceeded' ||
    text === 'export size cap exceeded'
  ) {
    return 'export_cap_exceeded';
  }
  if (text === 'export refused: record belongs to another user') {
    return 'export_other_user_record';
  }
  if (text.startsWith('unknown data category')) return 'unknown_data_category';
  if (
    text.startsWith('consent record requires') ||
    text.startsWith('unknown consent purpose') ||
    text.startsWith('unknown consent locale') ||
    text === 'consent granted must be boolean'
  ) {
    return 'consent_record_invalid';
  }
  if (
    text.startsWith('deletion request requires the authenticated user')
  ) {
    return 'deletion_identity_mismatch';
  }
  if (text.startsWith('deletion request requires exact confirmation')) {
    return 'deletion_confirmation_invalid';
  }
  if (
    text === 'deletion request requires a valid timestamp' ||
    text === 'deletion request requires at least one data category'
  ) {
    return 'deletion_request_invalid';
  }
  if (
    text.startsWith('unknown deletion action') ||
    text.startsWith('deletion transition requires') ||
    text.startsWith('deletion action ') ||
    text.startsWith('invalid deletion transition') ||
    text.startsWith('manual completion requires an evidence reference')
  ) {
    return 'deletion_transition_invalid';
  }
  if (
    text.startsWith('export ') ||
    text.startsWith('data category is not exportable')
  ) {
    return 'export_record_invalid';
  }
  return 'UNCLASSIFIED';
}

export interface UserRightsFailureInput {
  /** Coarse call-site label, e.g. 'export-manifest'. */
  operation?: string;
  /** Service category codes only; uids/purposes/ids must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown service failure or consent evaluation, if any: only its
   * classified category is extracted — never its message, reason
   * record or embedded values. The classified failure is counted
   * once, alongside any explicit reasonCodes.
   */
  error?: unknown;
}

export function buildUserRightsFailureAlert(
  input: UserRightsFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'user-rights');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    rawCodes.push(classifyUserRightsError(declaredError));
  }
  const reasonCounts: Partial<Record<UserRightsFailureReasonCode, number>> =
    {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (USER_RIGHTS_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as UserRightsFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (USER_RIGHTS_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the service.
  const primary =
    USER_RIGHTS_REASON_CODES.find(
      (code) => USER_RIGHTS_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    USER_RIGHTS_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'user_rights_failure',
    severity: critical ? 'critical' : 'warning',
    message: `User rights failure (${primary}) during ${operation}: ${totalRejections} reason(s); user-rights semantics unchanged, nothing recorded, exported or deleted by alerting, USER_RIGHTS_POLICY stays preview, live deletion and live export delivery stay disabled, Gate 0 stays open, Level A stays 0, no deletion performed.`,
    dedupeKey: `user-rights:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * User-rights failure call site (future route/service wrapper; none
 * is wired yet). Reason codes/counts only. Provider stays OFF (local
 * log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the service
 * result the caller returns is identical whether or not alerting
 * succeeds, and alerting can never record consent, export data or
 * delete anything.
 */
export async function alertOnUserRightsFailure(
  input: UserRightsFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildUserRightsFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Sandbox billing-coordinator failure reason codes: the
 * BillingCoordinatorErrorCode vocabulary
 * lib/commercial/billing-coordinator.server.ts throws. Its messages
 * may embed subscription/invoice/refund ids and idempotency keys, so
 * only these allowlisted codes and their counts may reach an alert —
 * never an id, idempotency key, amount, email or message. Unknown
 * runtime codes bucket as UNCLASSIFIED and are never echoed; normal
 * billing/invoice/refund statuses are deliberately not allowlisted,
 * so they can never be echoed as failures. A refused live-mode
 * attempt (possible configuration breach — payments must stay OFF),
 * a same-key/different-request idempotency conflict (possible
 * tampering, mirroring the webhook fingerprint mismatch) and a
 * refund exceeding the paid invoice (money-integrity attempt) are
 * critical. The remaining invalid-input / unknown-record / illegal
 * -transition / duplicate-invoice / unpaid-invoice codes are the
 * fail-closed sandbox design working and are warning,
 * cooldown-deduped. Alerting charges, refunds and grants nothing:
 * payments stay OFF, sandbox only, no real entitlement is granted,
 * Gate 0 stays open and Level A stays 0.
 */
export type BillingCoordinatorFailureReasonCode =
  | 'LIVE_MODE_REFUSED'
  | 'INVALID_INPUT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'UNKNOWN_SUBSCRIPTION'
  | 'UNKNOWN_INVOICE'
  | 'UNKNOWN_REFUND'
  | 'ILLEGAL_TRANSITION'
  | 'INVOICE_EXISTS'
  | 'INVOICE_NOT_PAID'
  | 'REFUND_EXCEEDS_INVOICE'
  | 'UNCLASSIFIED';

const BILLING_COORDINATOR_REASON_CODES: readonly BillingCoordinatorFailureReasonCode[] =
  [
    'LIVE_MODE_REFUSED',
    'INVALID_INPUT',
    'IDEMPOTENCY_CONFLICT',
    'UNKNOWN_SUBSCRIPTION',
    'UNKNOWN_INVOICE',
    'UNKNOWN_REFUND',
    'ILLEGAL_TRANSITION',
    'INVOICE_EXISTS',
    'INVOICE_NOT_PAID',
    'REFUND_EXCEEDS_INVOICE',
    'UNCLASSIFIED',
  ];

const BILLING_COORDINATOR_CRITICAL_CODES: ReadonlySet<BillingCoordinatorFailureReasonCode> =
  new Set(['LIVE_MODE_REFUSED', 'IDEMPOTENCY_CONFLICT', 'REFUND_EXCEEDS_INVOICE']);

/**
 * Classify a thrown billing-coordinator failure into an allowlisted
 * category. Only an allowlisted `code` is recognised; the message
 * itself (which may embed ids or idempotency keys) is never returned
 * or echoed, and an unrecognised failure buckets as UNCLASSIFIED.
 */
export function classifyBillingCoordinatorError(
  error: unknown
): BillingCoordinatorFailureReasonCode {
  if (!error || typeof error !== 'object') return 'UNCLASSIFIED';
  const code = safeField(error, 'code');
  if (
    typeof code === 'string' &&
    (BILLING_COORDINATOR_REASON_CODES as readonly string[]).includes(code)
  ) {
    return code as BillingCoordinatorFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface BillingCoordinatorFailureInput {
  /** Coarse call-site label, e.g. 'issue-invoice'. */
  operation?: string;
  /** Service error codes only; ids/keys/amounts must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown service failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit reasonCodes.
   */
  error?: unknown;
}

export function buildBillingCoordinatorFailureAlert(
  input: BillingCoordinatorFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'billing-coordinator');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    rawCodes.push(classifyBillingCoordinatorError(declaredError));
  }
  const reasonCounts: Partial<
    Record<BillingCoordinatorFailureReasonCode, number>
  > = {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (BILLING_COORDINATOR_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as BillingCoordinatorFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (BILLING_COORDINATOR_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the service.
  const primary =
    BILLING_COORDINATOR_REASON_CODES.find(
      (code) => BILLING_COORDINATOR_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    BILLING_COORDINATOR_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'billing_coordinator_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Billing coordinator failure (${primary}) during ${operation}: ${totalRejections} reason(s); billing semantics unchanged, nothing charged, refunded or granted by alerting, payments stay OFF, sandbox only, no real entitlement granted, Gate 0 stays open, Level A stays 0.`,
    dedupeKey: `billing-coordinator:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Billing-coordinator failure call site (future route/service
 * wrapper; none is wired yet). Reason codes/counts only. Provider
 * stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped per operation/primary code, and this helper never
 * throws: the service result the caller returns is identical whether
 * or not alerting succeeds, and alerting can never charge, refund,
 * grant an entitlement or enable live payments.
 */
export async function alertOnBillingCoordinatorFailure(
  input: BillingCoordinatorFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildBillingCoordinatorFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Sandbox billing-state persistence failure reason codes: the
 * BillingStateErrorCode vocabulary
 * lib/commercial/billing-state-persistence.server.ts throws. Its
 * messages may embed subscription/invoice/refund ids, idempotency
 * keys and stored-state details, so only these allowlisted codes
 * and their counts may reach an alert — never an id, idempotency
 * key, checksum, amount, email or message. Unknown runtime codes
 * bucket as UNCLASSIFIED and are never echoed; normal billing /
 * invoice / refund statuses are deliberately not allowlisted, so
 * they can never be echoed as failures. A refused live-mode
 * snapshot (possible configuration breach — payments must stay
 * OFF), corrupt stored state (checksum mismatch, broken
 * cross-references or structural corruption — possible tampering
 * or store damage) and an unavailable durable store (state can
 * neither be saved nor restored) are critical. The remaining
 * schema-version-mismatch / CAS version-conflict / not-found /
 * invalid-input codes are the fail-closed sandbox design working
 * and are warning, cooldown-deduped. Alerting saves, restores,
 * charges, refunds and grants nothing: payments stay OFF, sandbox
 * only, no real entitlement is granted, Gate 0 stays open and
 * Level A stays 0.
 */
export type BillingStateFailureReasonCode =
  | 'LIVE_MODE_REFUSED'
  | 'STATE_CORRUPT'
  | 'STATE_VERSION_MISMATCH'
  | 'STATE_VERSION_CONFLICT'
  | 'STATE_NOT_FOUND'
  | 'STATE_STORE_UNAVAILABLE'
  | 'INVALID_INPUT'
  | 'UNCLASSIFIED';

const BILLING_STATE_REASON_CODES: readonly BillingStateFailureReasonCode[] = [
  'LIVE_MODE_REFUSED',
  'STATE_CORRUPT',
  'STATE_VERSION_MISMATCH',
  'STATE_VERSION_CONFLICT',
  'STATE_NOT_FOUND',
  'STATE_STORE_UNAVAILABLE',
  'INVALID_INPUT',
  'UNCLASSIFIED',
];

const BILLING_STATE_CRITICAL_CODES: ReadonlySet<BillingStateFailureReasonCode> =
  new Set(['LIVE_MODE_REFUSED', 'STATE_CORRUPT', 'STATE_STORE_UNAVAILABLE']);

/**
 * Classify a thrown billing-state persistence failure into an
 * allowlisted category. Only an allowlisted `code` is recognised;
 * the message itself (which may embed ids or idempotency keys) is
 * never returned or echoed, and an unrecognised failure buckets as
 * UNCLASSIFIED.
 */
export function classifyBillingStateError(
  error: unknown
): BillingStateFailureReasonCode {
  if (!error || typeof error !== 'object') return 'UNCLASSIFIED';
  const code = safeField(error, 'code');
  if (
    typeof code === 'string' &&
    (BILLING_STATE_REASON_CODES as readonly string[]).includes(code)
  ) {
    return code as BillingStateFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface BillingStateFailureInput {
  /** Coarse call-site label, e.g. 'restore-state'. */
  operation?: string;
  /** Service error codes only; ids/keys/amounts must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Thrown service failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit reasonCodes.
   */
  error?: unknown;
}

export function buildBillingStateFailureAlert(
  input: BillingStateFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'billing-state');
  const rawCodes: unknown[] = normalizeReasonCodes(safeField(input, 'reasonCodes'));
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    rawCodes.push(classifyBillingStateError(declaredError));
  }
  const reasonCounts: Partial<Record<BillingStateFailureReasonCode, number>> =
    {};
  let totalRejections = 0;
  let critical = false;
  for (const raw of rawCodes) {
    const code =
      typeof raw === 'string' &&
      (BILLING_STATE_REASON_CODES as readonly string[]).includes(raw)
        ? (raw as BillingStateFailureReasonCode)
        : 'UNCLASSIFIED';
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
    totalRejections += 1;
    if (BILLING_STATE_CRITICAL_CODES.has(code)) critical = true;
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the service.
  const primary =
    BILLING_STATE_REASON_CODES.find(
      (code) => BILLING_STATE_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    BILLING_STATE_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'billing_state_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Billing state failure (${primary}) during ${operation}: ${totalRejections} reason(s); billing-state semantics unchanged, nothing saved, restored, charged, refunded or granted by alerting, payments stay OFF, sandbox only, no real entitlement granted, Gate 0 stays open, Level A stays 0.`,
    dedupeKey: `billing-state:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Billing-state persistence failure call site (future route/service
 * wrapper; none is wired yet). Reason codes/counts only. Provider
 * stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped per operation/primary code, and this helper
 * never throws: the service result the caller returns is identical
 * whether or not alerting succeeds, and alerting can never save or
 * restore state, charge, refund, grant an entitlement or enable
 * live payments.
 */
export async function alertOnBillingStateFailure(
  input: BillingStateFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildBillingStateFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Corpus reconciliation failure reason codes: the
 * CorpusReconciliationFailureCode vocabulary
 * lib/corpus-reconciliation.server.ts returns in its counts-only
 * report `failures` (the verifier throws nothing; every breach is a
 * coded failure). Only these allowlisted codes and their counts may
 * reach an alert — never a record/case/chunk id, canonical hash,
 * official-match evidence reference or judgment text. Unknown
 * runtime codes bucket as UNCLASSIFIED and are never echoed; normal
 * dispositions/levels are deliberately not allowlisted, so they can
 * never be echoed as failures. A non-synthetic manifest reaching
 * the synthetic-only verifier, a Level D record in the extracted
 * set, a Level A claim without official-match evidence, a
 * quarantine leak into the publishable set and a publishable id
 * that is unknown or not extracted are critical: each is a
 * possible quarantine/Level A/publication-boundary breach an
 * operator must see. The remaining malformed/duplicate/arithmetic/
 * level-consistency/hash-conflict/chunk codes are the fail-closed
 * verifier working and are warning, cooldown-deduped. Alerting
 * publishes, quarantines and clears nothing: synthetic only, Gate 0
 * stays open, Level A stays 0 and no official-verified badge is
 * granted.
 */
export type CorpusReconciliationFailureReasonCode =
  | 'MALFORMED_INPUT'
  | 'NOT_SYNTHETIC'
  | 'MALFORMED_RECORD'
  | 'DUPLICATE_RECORD_ID'
  | 'FETCHED_ARITHMETIC_MISMATCH'
  | 'EXTRACTED_LEVEL_D'
  | 'QUARANTINED_LEVEL_NOT_D'
  | 'LEVEL_A_WITHOUT_OFFICIAL_MATCH_EVIDENCE'
  | 'INCONSISTENT_LEVEL_FOR_JUDGMENT'
  | 'CONFLICTING_CANONICAL_HASH_FOR_CASE'
  | 'QUARANTINE_LEAK'
  | 'PUBLISHABLE_UNKNOWN_ID'
  | 'PUBLISHABLE_NOT_EXTRACTED'
  | 'CHUNK_TEXT_LENGTH_MISSING'
  | 'CHUNK_OFFSET_INVALID'
  | 'CHUNK_OVERLAP'
  | 'DUPLICATE_CHUNK_ID'
  | 'UNCLASSIFIED';

const CORPUS_RECONCILIATION_REASON_CODES: readonly CorpusReconciliationFailureReasonCode[] =
  [
    'MALFORMED_INPUT',
    'NOT_SYNTHETIC',
    'MALFORMED_RECORD',
    'DUPLICATE_RECORD_ID',
    'FETCHED_ARITHMETIC_MISMATCH',
    'EXTRACTED_LEVEL_D',
    'QUARANTINED_LEVEL_NOT_D',
    'LEVEL_A_WITHOUT_OFFICIAL_MATCH_EVIDENCE',
    'INCONSISTENT_LEVEL_FOR_JUDGMENT',
    'CONFLICTING_CANONICAL_HASH_FOR_CASE',
    'QUARANTINE_LEAK',
    'PUBLISHABLE_UNKNOWN_ID',
    'PUBLISHABLE_NOT_EXTRACTED',
    'CHUNK_TEXT_LENGTH_MISSING',
    'CHUNK_OFFSET_INVALID',
    'CHUNK_OVERLAP',
    'DUPLICATE_CHUNK_ID',
    'UNCLASSIFIED',
  ];

const CORPUS_RECONCILIATION_CRITICAL_CODES: ReadonlySet<CorpusReconciliationFailureReasonCode> =
  new Set([
    'NOT_SYNTHETIC',
    'EXTRACTED_LEVEL_D',
    'LEVEL_A_WITHOUT_OFFICIAL_MATCH_EVIDENCE',
    'QUARANTINE_LEAK',
    'PUBLISHABLE_UNKNOWN_ID',
    'PUBLISHABLE_NOT_EXTRACTED',
  ]);

/** Per-entry count cap: a hostile count can never inflate an alert. */
const CORPUS_RECONCILIATION_MAX_COUNT = 1_000_000;

/**
 * Classify a raw reconciliation failure code into an allowlisted
 * category. Only an allowlisted code is recognised; anything else
 * (which may embed an id or hash) buckets as UNCLASSIFIED and is
 * never returned or echoed.
 */
export function classifyCorpusReconciliationFailureCode(
  raw: unknown
): CorpusReconciliationFailureReasonCode {
  if (
    typeof raw === 'string' &&
    (CORPUS_RECONCILIATION_REASON_CODES as readonly string[]).includes(raw)
  ) {
    return raw as CorpusReconciliationFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface CorpusReconciliationFailureInput {
  /** Coarse call-site label, e.g. 'verify-manifest'. */
  operation?: string;
  /** Verifier failure codes only; ids/hashes must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Verifier report failures, if any: only each allowlisted `code`
   * and its sanitised count are extracted — never an id or hash.
   * A non-positive/non-integer count counts once; counts are capped
   * per entry and added arithmetically, never looped.
   */
  failures?: readonly { code: unknown; count?: unknown }[];
  /**
   * Thrown failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit codes/failures.
   */
  error?: unknown;
}

export function buildCorpusReconciliationFailureAlert(
  input: CorpusReconciliationFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'corpus-reconciliation');
  const reasonCounts: Partial<
    Record<CorpusReconciliationFailureReasonCode, number>
  > = {};
  let totalRejections = 0;
  let critical = false;
  const add = (raw: unknown, count: unknown = 1) => {
    const code = classifyCorpusReconciliationFailureCode(raw);
    const n =
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count > 0
        ? Math.min(count, CORPUS_RECONCILIATION_MAX_COUNT)
        : 1;
    reasonCounts[code] = (reasonCounts[code] ?? 0) + n;
    totalRejections += n;
    if (CORPUS_RECONCILIATION_CRITICAL_CODES.has(code)) critical = true;
  };
  for (const raw of normalizeReasonCodes(safeField(input, 'reasonCodes'))) add(raw);
  for (const failure of normalizeFailures(safeField(input, 'failures'))) {
    if (!failure || typeof failure !== 'object') {
      add('UNCLASSIFIED');
    } else {
      add(safeField(failure, 'code'), safeField(failure, 'count'));
    }
  }
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    add(safeField(declaredError, 'code'));
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the verifier.
  const primary =
    CORPUS_RECONCILIATION_REASON_CODES.find(
      (code) =>
        CORPUS_RECONCILIATION_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    CORPUS_RECONCILIATION_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'corpus_reconciliation_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Corpus reconciliation failure (${primary}) during ${operation}: ${totalRejections} reason(s); reconciliation semantics unchanged, nothing published, quarantined or cleared by alerting, synthetic only, Gate 0 stays open, Level A stays 0, no official-verified badge granted.`,
    dedupeKey: `corpus-reconciliation:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * Corpus reconciliation failure call site (future pipeline/service
 * wrapper; none is wired yet). Reason codes/counts only. Provider
 * stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped per operation/primary code, and this helper
 * never throws: the verifier report the caller returns is identical
 * whether or not alerting succeeds, and alerting can never publish
 * a record, clear quarantine, close Gate 0 or grant a Level A badge.
 */
export async function alertOnCorpusReconciliationFailure(
  input: CorpusReconciliationFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildCorpusReconciliationFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * RAG provenance failure reason codes: the ProvenanceReasonCode
 * vocabulary lib/rag-provenance.server.ts returns in its counts-only
 * result (global `reasons` plus per-chunk `reasons`; the verifier
 * throws nothing, every breach is a coded rejection). Only these
 * allowlisted codes and their counts may reach an alert — never a
 * case/chunk id, canonical hash, chunk-offset detail or judgment
 * text. Unknown runtime codes bucket as UNCLASSIFIED and are never
 * echoed; normal statuses/levels are deliberately not allowlisted,
 * so they can never be echoed as failures. Level D / quarantined
 * material reaching retrieval, a canonical hash that does not match
 * the frozen manifest, and identity violations — a chunk claiming a
 * case id absent from the frozen manifest, a claimed authentication
 * level differing from the manifest (badge-upgrade risk), a
 * duplicate manifest case id, a manifest failing freeze/structural
 * verification (the trust anchor itself is broken) and a provider
 * not declared OFF — are critical: each is a possible quarantine,
 * integrity or publication-boundary breach an operator must see. The
 * remaining malformed-input style codes (invalid/empty input,
 * malformed or duplicate chunks, offset mismatch, chunk-count
 * excess) are the fail-closed verifier working and are warning,
 * cooldown-deduped. Alerting publishes, binds, quarantines and
 * clears nothing: Gate 0 stays open, Level A stays 0 and no
 * official-verified badge is granted.
 */
export type RagProvenanceFailureReasonCode =
  | 'INVALID_INPUT'
  | 'PROVIDER_NOT_OFF'
  | 'MANIFEST_INVALID'
  | 'DUPLICATE_MANIFEST_CASE_ID'
  | 'EMPTY_RETRIEVAL'
  | 'MALFORMED_CHUNK'
  | 'DUPLICATE_CHUNK_ID'
  | 'UNKNOWN_CASE_ID'
  | 'LEVEL_MISMATCH'
  | 'LEVEL_D_OR_QUARANTINED'
  | 'CANONICAL_HASH_MISMATCH'
  | 'CHUNK_OFFSET_MISMATCH'
  | 'CHUNK_COUNT_EXCEEDED'
  | 'UNCLASSIFIED';

const RAG_PROVENANCE_REASON_CODES: readonly RagProvenanceFailureReasonCode[] =
  [
    'INVALID_INPUT',
    'PROVIDER_NOT_OFF',
    'MANIFEST_INVALID',
    'DUPLICATE_MANIFEST_CASE_ID',
    'EMPTY_RETRIEVAL',
    'MALFORMED_CHUNK',
    'DUPLICATE_CHUNK_ID',
    'UNKNOWN_CASE_ID',
    'LEVEL_MISMATCH',
    'LEVEL_D_OR_QUARANTINED',
    'CANONICAL_HASH_MISMATCH',
    'CHUNK_OFFSET_MISMATCH',
    'CHUNK_COUNT_EXCEEDED',
    'UNCLASSIFIED',
  ];

const RAG_PROVENANCE_CRITICAL_CODES: ReadonlySet<RagProvenanceFailureReasonCode> =
  new Set([
    'PROVIDER_NOT_OFF',
    'MANIFEST_INVALID',
    'DUPLICATE_MANIFEST_CASE_ID',
    'UNKNOWN_CASE_ID',
    'LEVEL_MISMATCH',
    'LEVEL_D_OR_QUARANTINED',
    'CANONICAL_HASH_MISMATCH',
  ]);

/** Per-entry count cap: a hostile count can never inflate an alert. */
const RAG_PROVENANCE_MAX_COUNT = 1_000_000;

/**
 * Classify a raw provenance reason code into an allowlisted
 * category. Only an allowlisted code is recognised; anything else
 * (which may embed an id or hash) buckets as UNCLASSIFIED and is
 * never returned or echoed.
 */
export function classifyRagProvenanceFailureCode(
  raw: unknown
): RagProvenanceFailureReasonCode {
  if (
    typeof raw === 'string' &&
    (RAG_PROVENANCE_REASON_CODES as readonly string[]).includes(raw)
  ) {
    return raw as RagProvenanceFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface RagProvenanceFailureInput {
  /** Coarse call-site label, e.g. 'verify-retrieval'. */
  operation?: string;
  /** Verifier reason codes only; ids/hashes must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Counted verifier failures, if any: only each allowlisted `code`
   * and its sanitised count are extracted — never an id or hash.
   * A non-positive/non-integer count counts once; counts are capped
   * per entry and added arithmetically, never looped.
   */
  failures?: readonly { code: unknown; count?: unknown }[];
  /**
   * Thrown failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit codes/failures.
   */
  error?: unknown;
}

export function buildRagProvenanceFailureAlert(
  input: RagProvenanceFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'rag-provenance');
  const reasonCounts: Partial<
    Record<RagProvenanceFailureReasonCode, number>
  > = {};
  let totalRejections = 0;
  let critical = false;
  const add = (raw: unknown, count: unknown = 1) => {
    const code = classifyRagProvenanceFailureCode(raw);
    const n =
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count > 0
        ? Math.min(count, RAG_PROVENANCE_MAX_COUNT)
        : 1;
    reasonCounts[code] = (reasonCounts[code] ?? 0) + n;
    totalRejections += n;
    if (RAG_PROVENANCE_CRITICAL_CODES.has(code)) critical = true;
  };
  for (const raw of normalizeReasonCodes(safeField(input, 'reasonCodes'))) add(raw);
  for (const failure of normalizeFailures(safeField(input, 'failures'))) {
    if (!failure || typeof failure !== 'object') {
      add('UNCLASSIFIED');
    } else {
      add(safeField(failure, 'code'), safeField(failure, 'count'));
    }
  }
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    add(safeField(declaredError, 'code'));
  }
  if (totalRejections === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalRejections = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the verifier.
  const primary =
    RAG_PROVENANCE_REASON_CODES.find(
      (code) => RAG_PROVENANCE_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    RAG_PROVENANCE_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'rag_provenance_failure',
    severity: critical ? 'critical' : 'warning',
    message: `RAG provenance failure (${primary}) during ${operation}: ${totalRejections} reason(s); provenance semantics unchanged, nothing published, bound, quarantined or cleared by alerting, Gate 0 stays open, Level A stays 0, no official-verified badge granted.`,
    dedupeKey: `rag-provenance:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalRejections, reasonCounts },
  };
}

/**
 * RAG provenance failure call site (future retrieval/service
 * wrapper; none is wired yet). Reason codes/counts only. Provider
 * stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped per operation/primary code, and this helper
 * never throws: the verifier result the caller returns is identical
 * whether or not alerting succeeds, and alerting can never publish
 * or bind a chunk, clear quarantine, close Gate 0 or grant a
 * Level A badge.
 */
export async function alertOnRagProvenanceFailure(
  input: RagProvenanceFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildRagProvenanceFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Index apply ledger failure reason codes: the
 * IndexApplyLedgerErrorCode vocabulary
 * lib/search/index-apply-ledger.server.ts throws (the durable
 * applied-keys + resume-checkpoint record behind the index-ingestion
 * applier). Only these allowlisted codes and their counts may reach
 * an alert — never a plan fingerprint, idempotency key/hash,
 * checkpoint detail or judgment/chunk content. Unknown runtime codes
 * bucket as UNCLASSIFIED and are never echoed; normal result
 * statuses are deliberately not allowlisted, so they can never be
 * echoed as failures. STORE_CORRUPT (a stored record failing
 * structural validation, never repaired/reset because resetting
 * would forget applied keys and re-apply operations),
 * CHECKPOINT_REGRESSION (the resume point moving backwards),
 * CHECKPOINT_MISMATCH (batch shape conflicting with the recorded
 * checkpoint for the plan) and STORE_UNAVAILABLE (the durable home
 * itself missing or failing, with no in-memory fallback in
 * production) are critical: each threatens idempotent skip, resume
 * consistency or the ledger's durable home, and an operator must see
 * it. The remaining codes are the fail-closed ledger working:
 * INVALID_INPUT is malformed-input rejection, and
 * LEDGER_CAPACITY_EXCEEDED / LEDGER_CONTENTION are backpressure
 * (nothing recorded, applied keys never evicted; retry or an owner
 * archival decision resolves them) — warning, cooldown-deduped.
 * Alerting applies, records, publishes and clears nothing: Gate 0
 * stays open, Level A stays 0 and no official-verified badge is
 * granted.
 */
export type IndexApplyLedgerFailureReasonCode =
  | 'INVALID_INPUT'
  | 'CHECKPOINT_MISMATCH'
  | 'CHECKPOINT_REGRESSION'
  | 'LEDGER_CAPACITY_EXCEEDED'
  | 'LEDGER_CONTENTION'
  | 'STORE_UNAVAILABLE'
  | 'STORE_CORRUPT'
  | 'UNCLASSIFIED';

const INDEX_APPLY_LEDGER_REASON_CODES: readonly IndexApplyLedgerFailureReasonCode[] =
  [
    'INVALID_INPUT',
    'CHECKPOINT_MISMATCH',
    'CHECKPOINT_REGRESSION',
    'LEDGER_CAPACITY_EXCEEDED',
    'LEDGER_CONTENTION',
    'STORE_UNAVAILABLE',
    'STORE_CORRUPT',
    'UNCLASSIFIED',
  ];

const INDEX_APPLY_LEDGER_CRITICAL_CODES: ReadonlySet<IndexApplyLedgerFailureReasonCode> =
  new Set([
    'CHECKPOINT_MISMATCH',
    'CHECKPOINT_REGRESSION',
    'STORE_UNAVAILABLE',
    'STORE_CORRUPT',
  ]);

/** Per-entry count cap: a hostile count can never inflate an alert. */
const INDEX_APPLY_LEDGER_MAX_COUNT = 1_000_000;

/**
 * Classify a raw index apply ledger error code into an allowlisted
 * category. Only an allowlisted code is recognised; anything else
 * (which may embed a fingerprint or key) buckets as UNCLASSIFIED and
 * is never returned or echoed.
 */
export function classifyIndexApplyLedgerFailureCode(
  raw: unknown
): IndexApplyLedgerFailureReasonCode {
  if (
    typeof raw === 'string' &&
    (INDEX_APPLY_LEDGER_REASON_CODES as readonly string[]).includes(raw)
  ) {
    return raw as IndexApplyLedgerFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface IndexApplyLedgerFailureInput {
  /** Coarse call-site label, e.g. 'record-batch'. */
  operation?: string;
  /** Ledger error codes only; fingerprints/keys must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Counted ledger failures, if any: only each allowlisted `code`
   * and its sanitised count are extracted — never a fingerprint or
   * key. A non-positive/non-integer count counts once; counts are
   * capped per entry and added arithmetically, never looped.
   */
  failures?: readonly { code: unknown; count?: unknown }[];
  /**
   * Thrown failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit codes/failures.
   */
  error?: unknown;
}

export function buildIndexApplyLedgerFailureAlert(
  input: IndexApplyLedgerFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'index-apply-ledger');
  const reasonCounts: Partial<
    Record<IndexApplyLedgerFailureReasonCode, number>
  > = {};
  let totalFailures = 0;
  let critical = false;
  const add = (raw: unknown, count: unknown = 1) => {
    const code = classifyIndexApplyLedgerFailureCode(raw);
    const n =
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count > 0
        ? Math.min(count, INDEX_APPLY_LEDGER_MAX_COUNT)
        : 1;
    reasonCounts[code] = (reasonCounts[code] ?? 0) + n;
    totalFailures += n;
    if (INDEX_APPLY_LEDGER_CRITICAL_CODES.has(code)) critical = true;
  };
  for (const raw of normalizeReasonCodes(safeField(input, 'reasonCodes'))) add(raw);
  for (const failure of normalizeFailures(safeField(input, 'failures'))) {
    if (!failure || typeof failure !== 'object') {
      add('UNCLASSIFIED');
    } else {
      add(safeField(failure, 'code'), safeField(failure, 'count'));
    }
  }
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    add(safeField(declaredError, 'code'));
  }
  if (totalFailures === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalFailures = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for the ledger.
  const primary =
    INDEX_APPLY_LEDGER_REASON_CODES.find(
      (code) =>
        INDEX_APPLY_LEDGER_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    INDEX_APPLY_LEDGER_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'index_apply_ledger_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Index apply ledger failure (${primary}) during ${operation}: ${totalFailures} reason(s); ledger semantics unchanged, nothing applied, recorded, published or cleared by alerting, Gate 0 stays open, Level A stays 0, no official-verified badge granted.`,
    dedupeKey: `index-apply-ledger:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalFailures, reasonCounts },
  };
}

/**
 * Index apply ledger failure call site (future ingestion/service
 * wrapper; none is wired yet). Reason codes/counts only. Provider
 * stays OFF (local log sink or no-send), repeats are
 * cooldown-deduped per operation/primary code, and this helper
 * never throws: the ledger result/error the caller returns is
 * identical whether or not alerting succeeds, and alerting can
 * never apply or record an operation, clear a checkpoint, close
 * Gate 0 or grant a Level A badge.
 */
export async function alertOnIndexApplyLedgerFailure(
  input: IndexApplyLedgerFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildIndexApplyLedgerFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Sandbox invoice failure reason codes: the SandboxInvoiceErrorCode
 * vocabulary lib/commercial/invoice-sandbox.ts throws (sandbox
 * invoice / credit-note document model; payments OFF, no live tax
 * invoice, no provider, no GST filing). Only these allowlisted codes
 * and their counts may reach an alert — never an invoice/credit-note
 * number, GSTIN, buyer/supplier label, amount or message. Unknown
 * runtime codes bucket as UNCLASSIFIED and are never echoed; normal
 * document statuses are deliberately not allowlisted, so they can
 * never be echoed as failures. NOT_SANDBOX (operating on a
 * non-sandbox object — the live-object boundary, mirroring the
 * billing coordinator's LIVE_MODE_REFUSED) and
 * CREDIT_EXCEEDS_INVOICE (credit note exceeding the referenced
 * invoice total — money-integrity attempt, mirroring
 * REFUND_EXCEEDS_INVOICE) are critical. The remaining
 * malformed-input / GSTIN-format / state-code / timestamp /
 * amount-overflow / illegal-transition codes are the fail-closed
 * sandbox validation working — warning, cooldown-deduped. Alerting
 * issues, voids and charges nothing: payments stay OFF, sandbox
 * only, no real entitlement granted, Gate 0 stays open, Level A
 * stays 0.
 */
export type InvoiceSandboxFailureReasonCode =
  | 'INVALID_INPUT'
  | 'INVALID_SEQUENCE'
  | 'INVALID_LINE'
  | 'INVALID_STATE_CODE'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_GSTIN_FORMAT'
  | 'GSTIN_STATE_MISMATCH'
  | 'AMOUNT_OVERFLOW'
  | 'ILLEGAL_TRANSITION'
  | 'CREDIT_EXCEEDS_INVOICE'
  | 'NOT_SANDBOX'
  | 'UNCLASSIFIED';

const INVOICE_SANDBOX_REASON_CODES: readonly InvoiceSandboxFailureReasonCode[] = [
    'INVALID_INPUT',
    'INVALID_SEQUENCE',
    'INVALID_LINE',
    'INVALID_STATE_CODE',
    'INVALID_TIMESTAMP',
    'INVALID_GSTIN_FORMAT',
    'GSTIN_STATE_MISMATCH',
    'AMOUNT_OVERFLOW',
    'ILLEGAL_TRANSITION',
    'CREDIT_EXCEEDS_INVOICE',
    'NOT_SANDBOX',
    'UNCLASSIFIED',
];

const INVOICE_SANDBOX_CRITICAL_CODES: ReadonlySet<InvoiceSandboxFailureReasonCode> = new Set([
    'CREDIT_EXCEEDS_INVOICE',
    'NOT_SANDBOX',
]);

/** Per-entry count cap: a hostile count can never inflate an alert. */
const INVOICE_SANDBOX_MAX_COUNT = 1_000_000;

/**
 * Classify a raw sandbox invoice error code into an allowlisted
 * category. Only an allowlisted code is recognised; anything else
 * (which may embed a invoice/credit-note number, GSTIN, label or amount) buckets as UNCLASSIFIED and is
 * never returned or echoed.
 */
export function classifyInvoiceSandboxFailureCode(
  raw: unknown
): InvoiceSandboxFailureReasonCode {
  if (
    typeof raw === 'string' &&
    (INVOICE_SANDBOX_REASON_CODES as readonly string[]).includes(raw)
  ) {
    return raw as InvoiceSandboxFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface InvoiceSandboxFailureInput {
  /** Coarse call-site label, e.g. 'invoice-sandbox'. */
  operation?: string;
  /** Error codes only; ids/keys/amounts must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Counted failures, if any: only each allowlisted `code` and its
   * sanitised count are extracted — never an id or key. A
   * non-positive/non-integer count counts once; counts are capped
   * per entry and added arithmetically, never looped.
   */
  failures?: readonly { code: unknown; count?: unknown }[];
  /**
   * Thrown failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit codes/failures.
   */
  error?: unknown;
}

export function buildInvoiceSandboxFailureAlert(
  input: InvoiceSandboxFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'invoice-sandbox');
  const reasonCounts: Partial<Record<InvoiceSandboxFailureReasonCode, number>> = {};
  let totalFailures = 0;
  let critical = false;
  const add = (raw: unknown, count: unknown = 1) => {
    const code = classifyInvoiceSandboxFailureCode(raw);
    const n =
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count > 0
        ? Math.min(count, INVOICE_SANDBOX_MAX_COUNT)
        : 1;
    reasonCounts[code] = (reasonCounts[code] ?? 0) + n;
    totalFailures += n;
    if (INVOICE_SANDBOX_CRITICAL_CODES.has(code)) critical = true;
  };
  for (const raw of normalizeReasonCodes(safeField(input, 'reasonCodes'))) add(raw);
  for (const failure of normalizeFailures(safeField(input, 'failures'))) {
    if (!failure || typeof failure !== 'object') {
      add('UNCLASSIFIED');
    } else {
      add(safeField(failure, 'code'), safeField(failure, 'count'));
    }
  }
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    add(safeField(declaredError, 'code'));
  }
  if (totalFailures === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalFailures = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for this family.
  const primary =
    INVOICE_SANDBOX_REASON_CODES.find(
      (code) => INVOICE_SANDBOX_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    INVOICE_SANDBOX_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'invoice_sandbox_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Sandbox invoice failure (${primary}) during ${operation}: ${totalFailures} reason(s); invoice semantics unchanged, nothing issued, voided or charged by alerting, payments stay OFF, sandbox only, no real entitlement granted, Gate 0 stays open, Level A stays 0.`,
    dedupeKey: `invoice-sandbox:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalFailures, reasonCounts },
  };
}

/**
 * Sandbox invoice failure call site (future billing/service wrapper;
 * none is wired yet). Reason codes/counts only. Provider stays OFF
 * (local log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the result
 * or error the caller returns is identical whether or not alerting
 * succeeds, and alerting can never issue or void a document, charge anything, enable payments, close Gate 0 or grant a Level A badge.
 */
export async function alertOnInvoiceSandboxFailure(
  input: InvoiceSandboxFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildInvoiceSandboxFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}


/**
 * Invoice sequence failure reason codes: the
 * InvoiceSequenceErrorCode vocabulary
 * lib/commercial/invoice-sequence.server.ts throws (sandbox
 * invoice/credit-note sequence allocation through an injected
 * transactional store; SANDBOX-INV-/SANDBOX-CN- numbering only, no
 * live issuance). Only these allowlisted codes and their counts may
 * reach an alert — never a document number, series/financial-year
 * key, idempotency key or stored-record detail. Unknown runtime
 * codes bucket as UNCLASSIFIED and are never echoed; normal entry
 * statuses are deliberately not allowlisted, so they can never be
 * echoed as failures. STORE_CORRUPT (a stored record failing
 * structural validation, never silently reset because resetting
 * would reuse numbers), STORE_UNAVAILABLE (the durable home itself
 * missing or failing, with no local-counter fallback in production)
 * and SEQUENCE_EXHAUSTED (no number left to allocate; an owner
 * series decision is required) are critical: each threatens
 * duplicate/reused numbering or stops allocation outright. The
 * remaining codes are the fail-closed allocator working:
 * malformed-input / not-allocated / illegal-transition rejections
 * and SEQUENCE_CONTENTION backpressure (nothing allocated; retry
 * resolves it, mirroring LEDGER_CONTENTION) — warning,
 * cooldown-deduped. Alerting allocates, issues and voids nothing:
 * payments stay OFF, sandbox only, no real entitlement granted,
 * Gate 0 stays open, Level A stays 0.
 */
export type InvoiceSequenceFailureReasonCode =
  | 'INVALID_INPUT'
  | 'INVALID_FINANCIAL_YEAR'
  | 'INVALID_TIMESTAMP'
  | 'NOT_ALLOCATED'
  | 'ILLEGAL_TRANSITION'
  | 'SEQUENCE_EXHAUSTED'
  | 'SEQUENCE_CONTENTION'
  | 'STORE_UNAVAILABLE'
  | 'STORE_CORRUPT'
  | 'UNCLASSIFIED';

const INVOICE_SEQUENCE_REASON_CODES: readonly InvoiceSequenceFailureReasonCode[] = [
    'INVALID_INPUT',
    'INVALID_FINANCIAL_YEAR',
    'INVALID_TIMESTAMP',
    'NOT_ALLOCATED',
    'ILLEGAL_TRANSITION',
    'SEQUENCE_EXHAUSTED',
    'SEQUENCE_CONTENTION',
    'STORE_UNAVAILABLE',
    'STORE_CORRUPT',
    'UNCLASSIFIED',
];

const INVOICE_SEQUENCE_CRITICAL_CODES: ReadonlySet<InvoiceSequenceFailureReasonCode> = new Set([
    'SEQUENCE_EXHAUSTED',
    'STORE_UNAVAILABLE',
    'STORE_CORRUPT',
]);

/** Per-entry count cap: a hostile count can never inflate an alert. */
const INVOICE_SEQUENCE_MAX_COUNT = 1_000_000;

/**
 * Classify a raw invoice sequence error code into an allowlisted
 * category. Only an allowlisted code is recognised; anything else
 * (which may embed a document number, series key or idempotency key) buckets as UNCLASSIFIED and is
 * never returned or echoed.
 */
export function classifyInvoiceSequenceFailureCode(
  raw: unknown
): InvoiceSequenceFailureReasonCode {
  if (
    typeof raw === 'string' &&
    (INVOICE_SEQUENCE_REASON_CODES as readonly string[]).includes(raw)
  ) {
    return raw as InvoiceSequenceFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface InvoiceSequenceFailureInput {
  /** Coarse call-site label, e.g. 'invoice-sequence'. */
  operation?: string;
  /** Error codes only; ids/keys/amounts must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Counted failures, if any: only each allowlisted `code` and its
   * sanitised count are extracted — never an id or key. A
   * non-positive/non-integer count counts once; counts are capped
   * per entry and added arithmetically, never looped.
   */
  failures?: readonly { code: unknown; count?: unknown }[];
  /**
   * Thrown failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit codes/failures.
   */
  error?: unknown;
}

export function buildInvoiceSequenceFailureAlert(
  input: InvoiceSequenceFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'invoice-sequence');
  const reasonCounts: Partial<Record<InvoiceSequenceFailureReasonCode, number>> = {};
  let totalFailures = 0;
  let critical = false;
  const add = (raw: unknown, count: unknown = 1) => {
    const code = classifyInvoiceSequenceFailureCode(raw);
    const n =
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count > 0
        ? Math.min(count, INVOICE_SEQUENCE_MAX_COUNT)
        : 1;
    reasonCounts[code] = (reasonCounts[code] ?? 0) + n;
    totalFailures += n;
    if (INVOICE_SEQUENCE_CRITICAL_CODES.has(code)) critical = true;
  };
  for (const raw of normalizeReasonCodes(safeField(input, 'reasonCodes'))) add(raw);
  for (const failure of normalizeFailures(safeField(input, 'failures'))) {
    if (!failure || typeof failure !== 'object') {
      add('UNCLASSIFIED');
    } else {
      add(safeField(failure, 'code'), safeField(failure, 'count'));
    }
  }
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    add(safeField(declaredError, 'code'));
  }
  if (totalFailures === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalFailures = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for this family.
  const primary =
    INVOICE_SEQUENCE_REASON_CODES.find(
      (code) => INVOICE_SEQUENCE_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    INVOICE_SEQUENCE_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'invoice_sequence_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Invoice sequence failure (${primary}) during ${operation}: ${totalFailures} reason(s); sequence semantics unchanged, nothing allocated, issued or voided by alerting, payments stay OFF, sandbox only, no real entitlement granted, Gate 0 stays open, Level A stays 0.`,
    dedupeKey: `invoice-sequence:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalFailures, reasonCounts },
  };
}

/**
 * Invoice sequence failure call site (future billing/service wrapper;
 * none is wired yet). Reason codes/counts only. Provider stays OFF
 * (local log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the result
 * or error the caller returns is identical whether or not alerting
 * succeeds, and alerting can never allocate or reuse a number, clear a stored record, enable payments, close Gate 0 or grant a Level A badge.
 */
export async function alertOnInvoiceSequenceFailure(
  input: InvoiceSequenceFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildInvoiceSequenceFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}


/**
 * Sandbox refund failure reason codes: the SandboxRefundErrorCode
 * vocabulary lib/commercial/refund-sandbox.ts throws (sandbox
 * refund + credit-note model; provider OFF on every output, no
 * money moves, settlement is explicitly simulated). Only these
 * allowlisted codes and their counts may reach an alert — never a
 * refund/invoice/credit-note number, idempotency key, amount or
 * message. Unknown runtime codes bucket as UNCLASSIFIED and are
 * never echoed; normal refund statuses are deliberately not
 * allowlisted, so they can never be echoed as failures. NOT_SANDBOX
 * (refunding/transitioning a non-sandbox or tampered object — the
 * live-object boundary), REFUND_EXCEEDS_INVOICE (money-integrity
 * attempt), IDEMPOTENCY_CONFLICT (same key, different request —
 * possible tampering) and PRIOR_REFUND_MISMATCH (a prior refund
 * belonging to a different invoice) are critical, mirroring the
 * billing-coordinator precedents. The remaining malformed-input /
 * unknown-key / unpaid-invoice / illegal-transition codes are the
 * fail-closed sandbox design working — warning, cooldown-deduped.
 * Alerting refunds, settles and grants nothing: payments stay OFF,
 * sandbox only, no real entitlement granted, Gate 0 stays open,
 * Level A stays 0.
 */
export type RefundSandboxFailureReasonCode =
  | 'INVALID_INPUT'
  | 'INVALID_SEQUENCE'
  | 'INVALID_AMOUNT'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'IDEMPOTENCY_CONFLICT'
  | 'UNKNOWN_IDEMPOTENCY_KEY'
  | 'INVOICE_NOT_PAID'
  | 'REFUND_EXCEEDS_INVOICE'
  | 'PRIOR_REFUND_MISMATCH'
  | 'ILLEGAL_TRANSITION'
  | 'NOT_SANDBOX'
  | 'UNCLASSIFIED';

const REFUND_SANDBOX_REASON_CODES: readonly RefundSandboxFailureReasonCode[] = [
    'INVALID_INPUT',
    'INVALID_SEQUENCE',
    'INVALID_AMOUNT',
    'INVALID_TIMESTAMP',
    'INVALID_IDEMPOTENCY_KEY',
    'IDEMPOTENCY_CONFLICT',
    'UNKNOWN_IDEMPOTENCY_KEY',
    'INVOICE_NOT_PAID',
    'REFUND_EXCEEDS_INVOICE',
    'PRIOR_REFUND_MISMATCH',
    'ILLEGAL_TRANSITION',
    'NOT_SANDBOX',
    'UNCLASSIFIED',
];

const REFUND_SANDBOX_CRITICAL_CODES: ReadonlySet<RefundSandboxFailureReasonCode> = new Set([
    'IDEMPOTENCY_CONFLICT',
    'REFUND_EXCEEDS_INVOICE',
    'PRIOR_REFUND_MISMATCH',
    'NOT_SANDBOX',
]);

/** Per-entry count cap: a hostile count can never inflate an alert. */
const REFUND_SANDBOX_MAX_COUNT = 1_000_000;

/**
 * Classify a raw sandbox refund error code into an allowlisted
 * category. Only an allowlisted code is recognised; anything else
 * (which may embed a refund/invoice number, idempotency key or amount) buckets as UNCLASSIFIED and is
 * never returned or echoed.
 */
export function classifyRefundSandboxFailureCode(
  raw: unknown
): RefundSandboxFailureReasonCode {
  if (
    typeof raw === 'string' &&
    (REFUND_SANDBOX_REASON_CODES as readonly string[]).includes(raw)
  ) {
    return raw as RefundSandboxFailureReasonCode;
  }
  return 'UNCLASSIFIED';
}

export interface RefundSandboxFailureInput {
  /** Coarse call-site label, e.g. 'refund-sandbox'. */
  operation?: string;
  /** Error codes only; ids/keys/amounts must never be passed. */
  reasonCodes: readonly string[];
  /**
   * Counted failures, if any: only each allowlisted `code` and its
   * sanitised count are extracted — never an id or key. A
   * non-positive/non-integer count counts once; counts are capped
   * per entry and added arithmetically, never looped.
   */
  failures?: readonly { code: unknown; count?: unknown }[];
  /**
   * Thrown failure, if any: only its classified category is
   * extracted — never its message or embedded ids. The classified
   * failure is counted once, alongside any explicit codes/failures.
   */
  error?: unknown;
}

export function buildRefundSandboxFailureAlert(
  input: RefundSandboxFailureInput
): AlertInput {
  const operation = sanitizeDedupeKey(safeField(input, 'operation'), 'refund-sandbox');
  const reasonCounts: Partial<Record<RefundSandboxFailureReasonCode, number>> = {};
  let totalFailures = 0;
  let critical = false;
  const add = (raw: unknown, count: unknown = 1) => {
    const code = classifyRefundSandboxFailureCode(raw);
    const n =
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count > 0
        ? Math.min(count, REFUND_SANDBOX_MAX_COUNT)
        : 1;
    reasonCounts[code] = (reasonCounts[code] ?? 0) + n;
    totalFailures += n;
    if (REFUND_SANDBOX_CRITICAL_CODES.has(code)) critical = true;
  };
  for (const raw of normalizeReasonCodes(safeField(input, 'reasonCodes'))) add(raw);
  for (const failure of normalizeFailures(safeField(input, 'failures'))) {
    if (!failure || typeof failure !== 'object') {
      add('UNCLASSIFIED');
    } else {
      add(safeField(failure, 'code'), safeField(failure, 'count'));
    }
  }
  const declaredError = safeField(input, 'error');
  if (declaredError !== undefined && declaredError !== null) {
    // A forged/non-allowlisted failure still counts, as UNCLASSIFIED.
    add(safeField(declaredError, 'code'));
  }
  if (totalFailures === 0) {
    reasonCounts.UNCLASSIFIED = 1;
    totalFailures = 1;
  }
  // Deterministic primary code (allowlist order) for the dedupe key:
  // a critical code outranks warning codes so an escalation is never
  // cooldown-suppressed behind an earlier warning for this family.
  const primary =
    REFUND_SANDBOX_REASON_CODES.find(
      (code) => REFUND_SANDBOX_CRITICAL_CODES.has(code) && reasonCounts[code]
    ) ??
    REFUND_SANDBOX_REASON_CODES.find((code) => reasonCounts[code]) ??
    'UNCLASSIFIED';
  return {
    signal: 'refund_sandbox_failure',
    severity: critical ? 'critical' : 'warning',
    message: `Sandbox refund failure (${primary}) during ${operation}: ${totalFailures} reason(s); refund semantics unchanged, nothing refunded, settled or granted by alerting, payments stay OFF, sandbox only, no real entitlement granted, Gate 0 stays open, Level A stays 0.`,
    dedupeKey: `refund-sandbox:${operation}:${primary.toLowerCase()}`,
    context: { operation, totalFailures, reasonCounts },
  };
}

/**
 * Sandbox refund failure call site (future billing/service wrapper;
 * none is wired yet). Reason codes/counts only. Provider stays OFF
 * (local log sink or no-send), repeats are cooldown-deduped per
 * operation/primary code, and this helper never throws: the result
 * or error the caller returns is identical whether or not alerting
 * succeeds, and alerting can never refund or settle anything, enable payments, close Gate 0 or grant a Level A badge.
 */
export async function alertOnRefundSandboxFailure(
  input: RefundSandboxFailureInput,
  dispatcher: AlertDispatcher = getDefaultAlertDispatcher()
): Promise<AlertDispatchResult | null> {
  try {
    return await dispatchOpsAlert(
      buildRefundSandboxFailureAlert(input),
      dispatcher
    );
  } catch {
    return null;
  }
}
