import { createHash } from 'node:crypto';
import type { LifecyclePolicyOverrides } from './subscription-lifecycle';
import type {
  SandboxRenewalState,
  SandboxRenewalSubscription,
} from './subscription-renewal-executor';
import {
  runRenewalSchedulerDryRun,
  type RenewalSchedulerResult,
  type RenewalSchedulerSummary,
} from './subscription-renewal-scheduler';

/**
 * Renewal scheduler tick: audit + durable checkpoint wiring
 * (server-only, PREVIEW, DRY-RUN ONLY — payments OFF, provider 'off',
 * live false on every record and result; no provider calls, no dunning
 * messages, no clock/network access of its own).
 *
 * Wraps one runRenewalSchedulerDryRun tick with the bookkeeping a real
 * scheduler needs before its result may be persisted by a caller:
 *
 * 1. Replay guard: the tick window {start, end} + mode derive a SHA-256
 *    idempotency key. A valid checkpoint already stored under that key
 *    means this tick committed before — the scheduler is NOT re-run, the
 *    input state is returned unchanged and the stored counts-only
 *    summary is reported as `replayed`, so a retried tick cannot
 *    double-apply.
 * 2. Counts-only audit: one audit record per executed tick goes to the
 *    injected audit sink. It carries the idempotency key, window and the
 *    scheduler's counts-only summary — no uid, plan key or other PII.
 *    The idempotency key lets the sink dedupe a retry after a
 *    checkpoint failure.
 * 3. CAS checkpoint: after the audit write, a checkpoint envelope
 *    (schemaVersion, version 1, window, mode, sandbox markers, SHA-256
 *    checksum over the canonical payload, counts-only summary) is
 *    written through the injected CAS store — the read/compareAndSwap
 *    contract of billing-state-persistence / audit-log-persistence:
 *    `read` returns the raw stored value (never trusted; corruption and
 *    live/payments markers are refused) and `compareAndSwap` writes
 *    only if the current version equals `expectedVersion` (null = no
 *    record yet). A future owner-approved durable adapter plugs in by
 *    implementing RenewalTickCheckpointStore with durable: true.
 *
 * Fail closed, no partial success claim: the scheduler's new state is
 * released to the caller ONLY when both the audit write and the
 * checkpoint CAS succeed (`committed`). Audit-sink failure, CAS
 * conflict/failure, corrupt checkpoint, live/unknown mode, invalid
 * window, missing/mismatched deps, or a non-durable store in production
 * all return `not-committed` with the INPUT state (same reference), so
 * the caller cannot persist a half-bookkept tick and a retry re-runs
 * from the same state. A scheduler-`refused` tick (nothing applied) is
 * audited but deliberately NOT checkpointed, so a corrected batch can
 * retry inside the same window; a `partial` tick IS checkpointed (its
 * applied items must not re-apply) with refused counts visible in the
 * audit/checkpoint summary.
 *
 * Ordering note: audit precedes the checkpoint CAS, so a CAS failure
 * leaves an audit record for an uncommitted tick (identifiable and
 * dedupable by idempotency key) rather than a checkpoint claiming a
 * tick whose audit was never delivered. Concurrent ticks for one
 * window race on the CAS: exactly one commits, the loser is
 * `not-committed`/`checkpoint-conflict` with its state withheld, and
 * its retry resolves through the replay guard.
 *
 * Dunning/grace policy is NOT decided here: policy overrides pass
 * through to the scheduler untouched and no defaults are invented —
 * that remains an owner decision. Nothing here is wired to a live
 * scheduler, cron or provider; owner approval is outstanding.
 */

export const RENEWAL_TICK_POLICY = {
  mode: 'preview',
  ownerApproved: false,
  paymentsOff: true,
  dryRunOnly: true,
  chargeAttempted: false,
} as const;

export const RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION = 1;

export type RenewalTickMode = 'dry-run' | 'sandbox';

export interface RenewalTickWindow {
  /** Inclusive window start, ISO instant. */
  start: string;
  /** Exclusive window end, ISO instant; must be after start. */
  end: string;
}

export interface RenewalTickAuditRecord {
  kind: 'renewal-scheduler-tick';
  schemaVersion: typeof RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION;
  /** SHA-256 of window+mode; contains no uid/PII. Sink dedupe key. */
  idempotencyKey: string;
  windowStart: string;
  windowEnd: string;
  recordedAt: string;
  mode: RenewalTickMode;
  schedulerOutcome: 'completed' | 'partial' | 'refused';
  /** Counts-only scheduler summary; no uid/plan key/PII. */
  summary: RenewalSchedulerSummary;
  dryRun: true;
  chargeAttempted: false;
  provider: 'off';
  live: false;
  paymentsEnabled: false;
}

export type RenewalTickAuditSink = (
  record: RenewalTickAuditRecord
) => void | Promise<void>;

export interface RenewalTickCheckpointEnvelope {
  schemaVersion: typeof RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION;
  /** CAS revision; one record per tick window, so always 1. */
  version: 1;
  idempotencyKey: string;
  windowStart: string;
  windowEnd: string;
  savedAt: string;
  mode: RenewalTickMode;
  sandboxOnly: true;
  live: false;
  paymentsEnabled: false;
  provider: 'off';
  /** SHA-256 hex over canonical JSON of every other field. */
  checksum: string;
  /** Counts-only scheduler summary; no uid/plan key/PII. */
  summary: RenewalSchedulerSummary;
}

/**
 * Transactional checkpoint boundary, same contract as
 * BillingStateStore / AuditLogCasBackend. `compareAndSwap` writes
 * `next` only if the current record version equals `expectedVersion`
 * (null = no record yet).
 */
export interface RenewalTickCheckpointStore {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: RenewalTickCheckpointEnvelope
  ): Promise<boolean>;
}

/**
 * Development/test store. CAS check-and-set is synchronous inside the
 * async method (atomic in-process). NOT durable, NOT shared, refused
 * in production by runRenewalSchedulerTick.
 */
export class InMemoryRenewalTickCheckpointStore implements RenewalTickCheckpointStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;
  private readonly records = new Map<string, unknown>();

  /** Dev/test seeding of a raw stored value (including corrupt fixtures). */
  seedRawForTests(key: string, raw: unknown): void {
    this.records.set(key, structuredClone(raw));
  }

  async read(key: string): Promise<unknown | null> {
    const raw = this.records.get(key);
    return raw === undefined ? null : structuredClone(raw);
  }

  async compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: RenewalTickCheckpointEnvelope
  ): Promise<boolean> {
    const current = this.records.get(key);
    const currentVersion =
      isRecord(current) && Number.isSafeInteger(current.version)
        ? (current.version as number)
        : null;
    if (current === undefined ? expectedVersion !== null : currentVersion !== expectedVersion) {
      return false;
    }
    this.records.set(key, structuredClone(next));
    return true;
  }
}

export type RenewalTickOutcome = 'committed' | 'replayed' | 'not-committed';

export type RenewalTickRefusalReason =
  | 'live-mode-refused'
  | 'unknown-mode'
  | 'invalid-window'
  | 'audit-sink-unavailable'
  | 'checkpoint-store-unavailable'
  | 'checkpoint-corrupt'
  | 'checkpoint-store-failed'
  | 'audit-sink-failed'
  | 'checkpoint-conflict'
  | 'scheduler-refused';

export interface RenewalTickOptions {
  /** Explicit evaluation instant inside the window; never read from a clock. */
  now: string | Date;
  window: RenewalTickWindow;
  mode?: RenewalTickMode | 'live';
  checkpointStore: RenewalTickCheckpointStore;
  auditSink: RenewalTickAuditSink;
  /** Passed through to the scheduler untouched; no defaults invented. */
  policyOverrides?: LifecyclePolicyOverrides;
  renewalLeadDays?: number;
  dunningScheduleDays?: readonly number[];
  maxBatchSize?: number;
  env?: Record<string, string | undefined>;
}

export interface RenewalTickResult {
  outcome: RenewalTickOutcome;
  /** True only when audit + checkpoint both succeeded (or replayed). */
  committed: boolean;
  replayed: boolean;
  reason: RenewalTickRefusalReason | null;
  idempotencyKey: string;
  /**
   * The scheduler's new state when committed; the INPUT state (same
   * reference) otherwise, so an uncommitted tick cannot be persisted.
   */
  state: SandboxRenewalState;
  /** Null when the scheduler never ran (refused deps/window, replay). */
  scheduler: RenewalSchedulerResult | null;
  summary: RenewalSchedulerSummary | null;
  auditWritten: boolean;
  checkpointWritten: boolean;
  dryRun: true;
  chargeAttempted: false;
  provider: 'off';
  live: false;
  paymentsEnabled: false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Canonical JSON: object keys sorted recursively, so checksums are stable. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Deterministic idempotency key for one tick window + mode. Derived
 * only from the window instants, so it carries no uid/PII. Window
 * instants are normalised through Date so equivalent ISO spellings of
 * the same window map to one key.
 */
export function renewalTickIdempotencyKey(
  window: RenewalTickWindow,
  mode: RenewalTickMode
): string {
  const start = new Date(window.start).toISOString();
  const end = new Date(window.end).toISOString();
  return sha256(`clpa-renewal-tick:v1\n${mode}\n${start}\n${end}`);
}

export function renewalTickCheckpointKey(idempotencyKey: string): string {
  return `renewal-tick:v${RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION}:${idempotencyKey}`;
}

function envelopeChecksum(fields: Omit<RenewalTickCheckpointEnvelope, 'checksum'>): string {
  return sha256(`clpa-renewal-tick-checkpoint-v1\n${canonicalJson(fields)}`);
}

function buildCheckpointEnvelope(input: {
  idempotencyKey: string;
  window: RenewalTickWindow;
  savedAt: string;
  mode: RenewalTickMode;
  summary: RenewalSchedulerSummary;
}): RenewalTickCheckpointEnvelope {
  const fields: Omit<RenewalTickCheckpointEnvelope, 'checksum'> = {
    schemaVersion: RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION,
    version: 1,
    idempotencyKey: input.idempotencyKey,
    windowStart: input.window.start,
    windowEnd: input.window.end,
    savedAt: input.savedAt,
    mode: input.mode,
    sandboxOnly: true,
    live: false,
    paymentsEnabled: false,
    provider: 'off',
    summary: structuredClone(input.summary),
  };
  return { ...fields, checksum: envelopeChecksum(fields) };
}

const SUMMARY_ACTIONS = [
  'none',
  'renewal-due',
  'grace-period',
  'expire',
  'already-terminal',
  'refused',
] as const;

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/** Structural validation of a stored counts-only summary; null if invalid. */
function parseSummary(value: unknown): RenewalSchedulerSummary | null {
  if (!isRecord(value)) return null;
  if (typeof value.runKey !== 'string' || value.runKey.length === 0) return null;
  for (const field of ['total', 'applied', 'replays', 'refused'] as const) {
    if (!isCount(value[field])) return null;
  }
  const total = value.total as number;
  if (total !== (value.applied as number) + (value.replays as number) + (value.refused as number)) {
    return null;
  }
  if (typeof value.partial !== 'boolean') return null;
  if (!isRecord(value.byAction) || !isRecord(value.byRefusalReason)) return null;
  for (const action of SUMMARY_ACTIONS) {
    if (!isCount(value.byAction[action])) return null;
  }
  for (const count of Object.values(value.byRefusalReason)) {
    if (!isCount(count)) return null;
  }
  if (value.nextRunAt !== null && typeof value.nextRunAt !== 'string') return null;
  if (
    value.dryRun !== true ||
    value.chargeAttempted !== false ||
    value.provider !== 'off' ||
    value.live !== false
  ) {
    return null;
  }
  return value as unknown as RenewalSchedulerSummary;
}

/**
 * Validate an untrusted stored checkpoint for this exact tick.
 * Live/payments markers, checksum mismatch, window/key mismatch or a
 * malformed summary all return null (caller fails closed).
 */
function parseCheckpointEnvelope(
  raw: unknown,
  expected: { idempotencyKey: string; window: RenewalTickWindow; mode: RenewalTickMode }
): RenewalTickCheckpointEnvelope | null {
  if (!isRecord(raw)) return null;
  if (raw.schemaVersion !== RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION) return null;
  if (raw.version !== 1) return null;
  if (
    raw.mode === 'live' ||
    raw.sandboxOnly !== true ||
    raw.live !== false ||
    raw.paymentsEnabled !== false ||
    raw.provider !== 'off'
  ) {
    return null;
  }
  if (raw.mode !== expected.mode) return null;
  if (raw.idempotencyKey !== expected.idempotencyKey) return null;
  if (raw.windowStart !== expected.window.start || raw.windowEnd !== expected.window.end) {
    return null;
  }
  if (typeof raw.savedAt !== 'string' || Number.isNaN(Date.parse(raw.savedAt))) return null;
  if (typeof raw.checksum !== 'string' || !/^[0-9a-f]{64}$/.test(raw.checksum)) return null;
  const summary = parseSummary(raw.summary);
  if (!summary) return null;
  const fields: Omit<RenewalTickCheckpointEnvelope, 'checksum'> = {
    schemaVersion: RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION,
    version: 1,
    idempotencyKey: expected.idempotencyKey,
    windowStart: expected.window.start,
    windowEnd: expected.window.end,
    savedAt: raw.savedAt,
    mode: expected.mode,
    sandboxOnly: true,
    live: false,
    paymentsEnabled: false,
    provider: 'off',
    summary,
  };
  if (envelopeChecksum(fields) !== raw.checksum) return null;
  return { ...fields, checksum: raw.checksum };
}

function resultBase(
  state: SandboxRenewalState,
  idempotencyKey: string
): Omit<RenewalTickResult, 'outcome' | 'committed' | 'replayed' | 'reason'> {
  return {
    idempotencyKey,
    state,
    scheduler: null,
    summary: null,
    auditWritten: false,
    checkpointWritten: false,
    dryRun: true,
    chargeAttempted: false,
    provider: 'off',
    live: false,
    paymentsEnabled: false,
  };
}

function notCommitted(
  state: SandboxRenewalState,
  idempotencyKey: string,
  reason: RenewalTickRefusalReason,
  extra: Partial<RenewalTickResult> = {}
): RenewalTickResult {
  return {
    ...resultBase(state, idempotencyKey),
    outcome: 'not-committed',
    committed: false,
    replayed: false,
    reason,
    ...extra,
    state, // input state always; an uncommitted tick releases nothing
  };
}

/**
 * Run one dry-run renewal scheduler tick with audit + CAS checkpoint.
 * Never throws for operational failures: every failure path returns
 * `not-committed` with the input state. See module doc for semantics.
 */
export async function runRenewalSchedulerTick(
  state: SandboxRenewalState,
  batch: readonly SandboxRenewalSubscription[],
  options: RenewalTickOptions
): Promise<RenewalTickResult> {
  const mode = options.mode ?? 'dry-run';
  // Key derivation needs a parseable window; fall back to raw text so
  // refusal results still carry a stable, PII-free key.
  const rawWindow = options.window ?? { start: '', end: '' };
  const windowValidShape =
    typeof rawWindow.start === 'string' &&
    typeof rawWindow.end === 'string' &&
    !Number.isNaN(Date.parse(rawWindow.start)) &&
    !Number.isNaN(Date.parse(rawWindow.end));
  const window: RenewalTickWindow = windowValidShape
    ? {
        start: new Date(rawWindow.start).toISOString(),
        end: new Date(rawWindow.end).toISOString(),
      }
    : { start: String(rawWindow.start ?? ''), end: String(rawWindow.end ?? '') };
  const keyMode: RenewalTickMode = mode === 'sandbox' ? 'sandbox' : 'dry-run';
  const idempotencyKey = windowValidShape
    ? renewalTickIdempotencyKey(window, keyMode)
    : sha256(`clpa-renewal-tick:v1\n${keyMode}\n${window.start}\n${window.end}`);

  if (mode === 'live') return notCommitted(state, idempotencyKey, 'live-mode-refused');
  if (mode !== 'dry-run' && mode !== 'sandbox') {
    return notCommitted(state, idempotencyKey, 'unknown-mode');
  }
  const nowMs =
    options.now instanceof Date ? options.now.getTime() : Date.parse(String(options.now));
  if (
    !windowValidShape ||
    Date.parse(window.end) <= Date.parse(window.start) ||
    Number.isNaN(nowMs) ||
    nowMs < Date.parse(window.start) ||
    nowMs >= Date.parse(window.end)
  ) {
    return notCommitted(state, idempotencyKey, 'invalid-window');
  }
  const nowIso = new Date(nowMs).toISOString();

  const store = options.checkpointStore;
  const env = options.env ?? process.env;
  if (
    !store ||
    typeof store.read !== 'function' ||
    typeof store.compareAndSwap !== 'function' ||
    (store.kind === 'durable') !== (store.durable === true) ||
    (env.NODE_ENV === 'production' && !store.durable)
  ) {
    return notCommitted(state, idempotencyKey, 'checkpoint-store-unavailable');
  }
  if (typeof options.auditSink !== 'function') {
    return notCommitted(state, idempotencyKey, 'audit-sink-unavailable');
  }

  const checkpointKey = renewalTickCheckpointKey(idempotencyKey);
  let existing: unknown;
  try {
    existing = await store.read(checkpointKey);
  } catch {
    return notCommitted(state, idempotencyKey, 'checkpoint-store-failed');
  }
  if (existing !== null && existing !== undefined) {
    const envelope = parseCheckpointEnvelope(existing, { idempotencyKey, window, mode });
    if (!envelope) return notCommitted(state, idempotencyKey, 'checkpoint-corrupt');
    return {
      ...resultBase(state, idempotencyKey),
      outcome: 'replayed',
      committed: true,
      replayed: true,
      reason: null,
      summary: envelope.summary,
    };
  }

  const scheduler = runRenewalSchedulerDryRun(state, batch, {
    now: nowIso,
    mode,
    policyOverrides: options.policyOverrides,
    renewalLeadDays: options.renewalLeadDays,
    dunningScheduleDays: options.dunningScheduleDays,
    maxBatchSize: options.maxBatchSize,
    // Wrapper owns audit; scheduler audit/alert seams stay unset so a
    // seam error can never masquerade as tick bookkeeping.
  });

  const auditRecord: RenewalTickAuditRecord = {
    kind: 'renewal-scheduler-tick',
    schemaVersion: RENEWAL_TICK_CHECKPOINT_SCHEMA_VERSION,
    idempotencyKey,
    windowStart: window.start,
    windowEnd: window.end,
    recordedAt: nowIso,
    mode,
    schedulerOutcome: scheduler.outcome,
    summary: structuredClone(scheduler.summary),
    dryRun: true,
    chargeAttempted: false,
    provider: 'off',
    live: false,
    paymentsEnabled: false,
  };
  try {
    await options.auditSink(auditRecord);
  } catch {
    return notCommitted(state, idempotencyKey, 'audit-sink-failed', {
      scheduler,
      summary: scheduler.summary,
    });
  }

  if (scheduler.outcome === 'refused') {
    // Nothing applied: audited above, but no checkpoint, so a corrected
    // batch may retry inside this window.
    return notCommitted(state, idempotencyKey, 'scheduler-refused', {
      scheduler,
      summary: scheduler.summary,
      auditWritten: true,
    });
  }

  const envelope = buildCheckpointEnvelope({
    idempotencyKey,
    window,
    savedAt: nowIso,
    mode,
    summary: scheduler.summary,
  });
  let swapped: boolean;
  try {
    swapped = await store.compareAndSwap(checkpointKey, null, envelope);
  } catch {
    return notCommitted(state, idempotencyKey, 'checkpoint-store-failed', {
      scheduler,
      summary: scheduler.summary,
      auditWritten: true,
    });
  }
  if (!swapped) {
    return notCommitted(state, idempotencyKey, 'checkpoint-conflict', {
      scheduler,
      summary: scheduler.summary,
      auditWritten: true,
    });
  }

  return {
    ...resultBase(scheduler.state, idempotencyKey),
    outcome: 'committed',
    committed: true,
    replayed: false,
    reason: null,
    scheduler,
    summary: scheduler.summary,
    auditWritten: true,
    checkpointWritten: true,
  };
}
