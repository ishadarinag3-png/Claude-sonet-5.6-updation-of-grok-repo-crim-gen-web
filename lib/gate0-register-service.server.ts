import {
  GATE0_SOURCE_STATUSES,
  validateGate0Register,
  type Gate0RegisterSummary,
  type Gate0SourceStatus,
} from './gate0-register.server';
import {
  Gate0RegisterPersistenceError,
  type Gate0RegisterLoadedState,
  type Gate0RegisterRecord,
  type Gate0RegisterSaveResult,
  type Gate0SourceEntry,
} from './gate0-register-persistence.server';

/**
 * Async Gate 0 register service (interface only, fail-closed):
 * composes the Gate 0 source-register validator
 * (lib/gate0-register.server.ts) with its CAS persistence
 * (lib/gate0-register-persistence.server.ts) behind an injected
 * persistence object, mirroring lib/owner-decisions-service.server.ts.
 *
 * No live backend, network or route wiring here: persistence must be
 * injected (a future owner-approved durable adapter plugs in as a
 * CasGate0Register over a durable backend). Production refuses a
 * non-durable persistence outright, and callers that must not run on
 * volatile state in any environment pass `requireDurable: true`,
 * matching the user-rights / consent-retention / audit-log /
 * session-revocation boundaries. There is deliberately no default,
 * live or fallback store, and no in-memory persistence is minted.
 *
 * This service creates no clearance and clears no source. The only
 * write path, `recordSource`, merges one explicit caller-supplied
 * source entry into the loaded register and passes the result
 * through the register validator in full (exact status vocabulary,
 * complete-or-absent evidence, counsel plus owner/Sim sign-off
 * references before any `Cleared` claim) and the persistence
 * layer's monotonic-preservation rules (no deleted source, no
 * regressed `Cleared` claim, no dropped/swapped evidence or
 * sign-off). Even a recorded `Cleared` entry is only a claim whose
 * authenticity sits with counsel and the owner outside this code:
 * `gate0Closed` and `launchReady` are literally `false` in every
 * output, Gate 0 stays open, Level A stays 0, payments/external AI
 * stay OFF and Firestore rules stay undeployed. An absent record
 * summarises as zero counts; no register is fabricated. There is no
 * delete/remove path and `deletionPerformed` is always `false`.
 *
 * Concurrency: load-merge-save with bounded CAS retry on version
 * conflict only. On a conflict the register is re-loaded and the
 * same explicit entry re-merged, so a concurrent source is
 * preserved and a concurrent monotonic state still wins (the retry
 * is then rejected, never overwritten). Exhausted attempts return a
 * `version-conflict` rejection claiming nothing recorded. Every
 * other backend failure is wrapped in a
 * Gate0RegisterPersistenceError with a generic message (persistence
 * error codes are preserved) and never retried: backend text,
 * source ids, evidence references and hashes never leak through an
 * error. A loaded state claiming a closed gate, an invalid version
 * or sources failing register validation fails closed as corrupt
 * rather than being summarised or written back.
 *
 * Outputs carry counts, status and reason codes only: source ids,
 * evidence/sign-off references, hashes and position text are never
 * echoed (validator reasons are stripped of their source-id label).
 * Every output is deeply frozen.
 */

export const GATE0_REGISTER_SERVICE_POLICY = Object.freeze({
  mode: 'interface',
  liveBackendWired: false,
  routeWired: false,
  deletionEnabled: false,
  /** Always false: recording a source closes no gate. */
  gate0Closed: false,
  launchReady: false,
} as const);

const DEFAULT_MAX_ATTEMPTS = 3;
const MAX_MAX_ATTEMPTS = 10;

/** Minimal async persistence the service composes; CasGate0Register satisfies it. */
export interface Gate0RegisterServicePersistence {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;
  /** Null when no record exists yet; never a fabricated register. */
  loadState(): Promise<Gate0RegisterLoadedState | null>;
  save(
    record: Gate0RegisterRecord,
    expectedVersion: number | null,
  ): Promise<Gate0RegisterSaveResult>;
}

export interface Gate0RegisterServiceOptions {
  /** Injected CAS persistence. Required: no live/default fallback exists. */
  persistence: Gate0RegisterServicePersistence;
  /** Bounded load-merge-save attempts on CAS conflict. Default 3, max 10. */
  maxAttempts?: number;
  /** Refuse a non-durable persistence even outside production. Default false (production always refuses). */
  requireDurable?: boolean;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
}

/** Counts/status only: no source ids, references or hashes. */
export interface Gate0RegisterServiceSummary extends Gate0RegisterSummary {
  /** False when no record exists yet (zero counts, nothing fabricated). */
  present: boolean;
  /** CAS version, or null when no record exists yet. */
  version: number | null;
  gate0Closed: false;
  launchReady: false;
  deletionPerformed: false;
}

export type RecordSourceServiceResult =
  | {
      ok: true;
      outcome: 'recorded';
      version: number;
      attempts: number;
      summary: Gate0RegisterServiceSummary;
      gate0Closed: false;
      launchReady: false;
      deletionPerformed: false;
    }
  | {
      ok: false;
      outcome: 'rejected';
      /** Reason codes only; ids and input values are never echoed. */
      reasons: readonly string[];
      attempts: number;
      summary: Gate0RegisterServiceSummary;
      gate0Closed: false;
      launchReady: false;
      deletionPerformed: false;
    };

function fail(
  code: 'UNAVAILABLE' | 'CORRUPT_RECORD' | 'INVALID_INPUT',
  message: string,
): never {
  throw new Gate0RegisterPersistenceError(code, message);
}

/**
 * Wrap any backend failure in a sanitised persistence error: the
 * code survives when the backend raised a persistence error, the
 * message never does — backend text may carry source ids, evidence
 * references or hashes and must not leak through this service.
 */
function wrappedBackendError(err: unknown): Gate0RegisterPersistenceError {
  if (err instanceof Gate0RegisterPersistenceError) {
    return new Gate0RegisterPersistenceError(
      err.code,
      'Gate 0 register store operation failed; failing closed.',
    );
  }
  return new Gate0RegisterPersistenceError(
    'UNAVAILABLE',
    'Gate 0 register store operation failed; failing closed.',
  );
}

interface ValidatedLoaded {
  version: number | null;
  sources: readonly Gate0SourceEntry[];
  summary: Gate0RegisterServiceSummary;
}

function summarize(
  version: number | null,
  counts: Gate0RegisterSummary,
): Gate0RegisterServiceSummary {
  return Object.freeze({
    total: counts.total,
    byStatus: Object.freeze({ ...counts.byStatus }),
    clearedClaimed: counts.clearedClaimed,
    withCompleteEvidence: counts.withCompleteEvidence,
    withCounselSignOff: counts.withCounselSignOff,
    present: version !== null,
    version,
    gate0Closed: false as const,
    launchReady: false as const,
    deletionPerformed: false as const,
  });
}

function zeroSummary(): Gate0RegisterServiceSummary {
  const byStatus = {} as Record<Gate0SourceStatus, number>;
  for (const status of GATE0_SOURCE_STATUSES) byStatus[status] = 0;
  return summarize(null, {
    total: 0,
    byStatus,
    clearedClaimed: 0,
    withCompleteEvidence: 0,
    withCounselSignOff: 0,
  });
}

/**
 * Validate the shape an injected persistence returned before trusting
 * it: null is the honest absent record (zero counts); anything else
 * must carry a valid CAS version, literally-false gate flags and
 * sources passing the register validator in full, or it fails
 * closed as corrupt. Counts are recomputed here, never trusted.
 */
function validatedLoadedState(raw: unknown): ValidatedLoaded {
  if (raw === null || raw === undefined) {
    return { version: null, sources: Object.freeze([]), summary: zeroSummary() };
  }
  const corrupt = (): never =>
    fail('CORRUPT_RECORD', 'Loaded Gate 0 register state failed validation; failing closed.');
  if (typeof raw !== 'object') corrupt();
  const loaded = raw as Record<string, unknown>;
  if (!Number.isSafeInteger(loaded.version) || (loaded.version as number) < 1) corrupt();
  if (loaded.gate0Closed !== false || loaded.launchReady !== false) corrupt();
  const record = loaded.record as Record<string, unknown> | null;
  if (!record || typeof record !== 'object' || !Array.isArray(record.sources)) corrupt();
  const verdict = validateGate0Register({ sources: (record as Record<string, unknown>).sources });
  if (!verdict.valid) corrupt();
  const version = loaded.version as number;
  return {
    version,
    sources: (record as unknown as Gate0RegisterRecord).sources,
    summary: summarize(version, verdict.summary),
  };
}

/** Validator reasons carry a source-id label; strip it to the code. */
function reasonCodes(reasons: readonly string[]): readonly string[] {
  return Object.freeze([...new Set(reasons.map((reason) => reason.split(':')[0]))]);
}

export class Gate0RegisterService {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;
  readonly maxAttempts: number;

  private readonly persistence: Gate0RegisterServicePersistence;

  constructor(options: Gate0RegisterServiceOptions) {
    const persistence = options?.persistence;
    if (
      !persistence ||
      typeof persistence.loadState !== 'function' ||
      typeof persistence.save !== 'function'
    ) {
      fail(
        'UNAVAILABLE',
        'Gate 0 register persistence must be injected; no live or local fallback exists. Failing closed.',
      );
    }
    if (
      (persistence.kind !== 'durable' && persistence.kind !== 'in-memory') ||
      (persistence.kind === 'durable') !== (persistence.durable === true)
    ) {
      fail(
        'UNAVAILABLE',
        'Gate 0 register persistence kind/durable declaration is inconsistent; refusing it.',
      );
    }
    if (
      options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean'
    ) {
      fail(
        'UNAVAILABLE',
        'Gate 0 register store unavailable: requireDurable must be a boolean; failing closed.',
      );
    }
    if (
      options.env !== undefined &&
      (typeof options.env !== 'object' ||
        options.env === null ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))
    ) {
      fail(
        'UNAVAILABLE',
        'Gate 0 register store unavailable: env declaration is malformed; failing closed.',
      );
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    if (nodeEnv === 'production' && !persistence.durable) {
      fail(
        'UNAVAILABLE',
        'Durable Gate 0 register store is not configured; Gate 0 register fails closed in production rather than falling back to in-memory state.',
      );
    }
    if (options.requireDurable === true && !persistence.durable) {
      fail(
        'UNAVAILABLE',
        'Durable Gate 0 register store is required but not configured; failing closed rather than falling back to in-memory state.',
      );
    }
    const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    if (
      !Number.isSafeInteger(maxAttempts) ||
      maxAttempts < 1 ||
      maxAttempts > MAX_MAX_ATTEMPTS
    ) {
      fail(
        'INVALID_INPUT',
        'Gate 0 register service maxAttempts must be an integer between 1 and 10.',
      );
    }
    this.persistence = persistence;
    this.kind = persistence.kind;
    this.durable = persistence.durable;
    this.maxAttempts = maxAttempts;
  }

  private async load(): Promise<ValidatedLoaded> {
    let raw: Gate0RegisterLoadedState | null;
    try {
      raw = await this.persistence.loadState();
    } catch (err) {
      throw wrappedBackendError(err);
    }
    return validatedLoadedState(raw);
  }

  /** Counts/status-only summary; absent record is zero counts. */
  async summary(): Promise<Gate0RegisterServiceSummary> {
    return (await this.load()).summary;
  }

  private rejected(
    reasons: readonly string[],
    attempts: number,
    summary: Gate0RegisterServiceSummary,
  ): RecordSourceServiceResult {
    return Object.freeze({
      ok: false as const,
      outcome: 'rejected' as const,
      reasons: Object.freeze([...reasons]),
      attempts,
      summary,
      gate0Closed: false as const,
      launchReady: false as const,
      deletionPerformed: false as const,
    });
  }

  /**
   * Record one explicit caller-supplied source entry: merged into
   * the loaded register (replacing the same source id, preserving
   * every other source), validated in full, and persisted under
   * version CAS with bounded retry on version conflict only.
   * Invalid entries, monotonic-preservation breaches and exhausted
   * conflicts return a frozen rejection with reason codes only and
   * write nothing; corrupt/unavailable persistence throws wrapped,
   * failing closed. Recording creates no clearance.
   */
  async recordSource(entry: Gate0SourceEntry): Promise<RecordSourceServiceResult> {
    // Snapshot before any await so caller mutation mid-flight cannot
    // change what gets recorded; extra fields ride along so the
    // register validator still rejects them as unknown.
    let snapshot: unknown;
    let snapshotOk = true;
    try {
      snapshot = structuredClone(entry);
    } catch {
      snapshotOk = false;
    }

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const loaded = await this.load();
      if (!snapshotOk) {
        return this.rejected(['source-malformed'], attempt, loaded.summary);
      }
      const entryId =
        snapshot !== null &&
        typeof snapshot === 'object' &&
        typeof (snapshot as Record<string, unknown>).sourceId === 'string'
          ? ((snapshot as Record<string, unknown>).sourceId as string)
          : null;
      const merged: unknown[] = [];
      let replaced = false;
      for (const existing of loaded.sources) {
        if (entryId !== null && existing.sourceId === entryId) {
          merged.push(snapshot);
          replaced = true;
        } else {
          merged.push(existing);
        }
      }
      if (!replaced) merged.push(snapshot);

      const verdict = validateGate0Register({ sources: merged });
      if (!verdict.valid) {
        return this.rejected(reasonCodes(verdict.reasons), attempt, loaded.summary);
      }

      let saved: Gate0RegisterSaveResult;
      try {
        saved = await this.persistence.save(
          { sources: merged as Gate0SourceEntry[] },
          loaded.version,
        );
      } catch (err) {
        if (
          err instanceof Gate0RegisterPersistenceError &&
          err.code === 'VERSION_CONFLICT'
        ) {
          if (attempt < this.maxAttempts) continue;
          return this.rejected(['version-conflict'], attempt, loaded.summary);
        }
        if (
          err instanceof Gate0RegisterPersistenceError &&
          err.code === 'INVALID_INPUT'
        ) {
          // The merged register already validated, so an input
          // refusal from persistence is its monotonic-preservation
          // rule (regressed Cleared claim, dropped/swapped evidence
          // or sign-off): reject, write nothing, echo nothing.
          return this.rejected(['monotonic-preservation'], attempt, loaded.summary);
        }
        throw wrappedBackendError(err);
      }
      if (
        !saved ||
        saved.status !== 'saved' ||
        saved.version !== (loaded.version ?? 0) + 1 ||
        saved.gate0Closed !== false ||
        saved.launchReady !== false ||
        saved.deletionPerformed !== false
      ) {
        fail(
          'UNAVAILABLE',
          'Gate 0 register persistence returned an invalid save result; failing closed.',
        );
      }
      return Object.freeze({
        ok: true as const,
        outcome: 'recorded' as const,
        version: saved.version,
        attempts: attempt,
        summary: summarize(saved.version, verdict.summary),
        gate0Closed: false as const,
        launchReady: false as const,
        deletionPerformed: false as const,
      });
    }
    // Unreachable: the loop always returns on its final attempt.
    return fail('UNAVAILABLE', 'Gate 0 register service exhausted attempts; failing closed.');
  }
}

export function createGate0RegisterService(
  options: Gate0RegisterServiceOptions,
): Gate0RegisterService {
  return new Gate0RegisterService(options);
}
