import {
  OWNER_DECISION_CATALOGUE,
  recordOwnerDecision,
  type OwnerDecisionRegister,
  type OwnerDecisionStatus,
  type RecordOwnerDecisionInput,
} from './owner-decisions.server';
import {
  OwnerDecisionPersistenceError,
  type OwnerDecisionLoadedState,
  type OwnerDecisionSaveResult,
} from './owner-decisions-persistence.server';

/**
 * Async owner-decisions service (interface only, fail-closed):
 * composes the owner decision register
 * (lib/owner-decisions.server.ts) with its CAS persistence
 * (lib/owner-decisions-persistence.server.ts) behind an injected
 * persistence object, mirroring lib/consent-service.server.ts.
 *
 * No live backend, network or route wiring here: persistence must be
 * injected (a future owner-approved durable adapter plugs in as a
 * CasOwnerDecisionRegister over a durable backend). Production
 * refuses a non-durable persistence outright, and callers that must
 * not run on volatile state in any environment pass
 * `requireDurable: true`, matching the Gate 0 register / user-rights /
 * consent-retention / audit-log / session-revocation boundaries.
 * There is deliberately no default, live or fallback store, and no
 * in-memory persistence is minted.
 *
 * This service never fabricates or infers an owner decision. The
 * only write path, `recordDecision`, passes an explicit
 * caller-supplied record input through the register module's own
 * validation (declared decision/option, owner reference id, real
 * calendar date, supersession rules) unchanged; invalid input is
 * rejected with reason codes and writes nothing. Recording a
 * decision closes nothing: `launchGateClosed` is always `false`,
 * Gate 0 remains open, Level A remains 0, payments/external AI
 * remain OFF and Firestore rules remain undeployed.
 *
 * Concurrency: load-modify-save with bounded CAS retry. On a
 * VERSION_CONFLICT the register is re-loaded and the same explicit
 * input re-applied, so a concurrent write is preserved and a
 * concurrent record of the same decision wins (the retry is then
 * rejected as a duplicate, never overwritten). Exhausted attempts
 * fail closed with a `version-conflict` reason code, claiming
 * nothing recorded. Corrupt/unavailable persistence errors
 * propagate unchanged. A recorded decision cannot revert to
 * pending: the register has no such transition and persistence
 * saves are monotonic. There is no delete/remove path and
 * `deletionPerformed` is always `false`.
 *
 * Outputs carry counts, status and reason codes only: owner
 * references, decision/option ids and dates are never echoed.
 * Every output is deeply frozen.
 */

export const OWNER_DECISIONS_SERVICE_POLICY = Object.freeze({
  mode: 'interface',
  liveBackendWired: false,
  routeWired: false,
  deletionEnabled: false,
  /** Always false: recording a decision closes no launch gate. */
  launchGateClosed: false,
} as const);

const DEFAULT_MAX_ATTEMPTS = 3;
const MAX_MAX_ATTEMPTS = 10;

/** Minimal async persistence the service composes; CasOwnerDecisionRegister satisfies it. */
export interface OwnerDecisionsServicePersistence {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;
  loadState(): Promise<OwnerDecisionLoadedState>;
  save(
    register: OwnerDecisionRegister,
    expectedVersion: number | null,
  ): Promise<OwnerDecisionSaveResult>;
}

export interface OwnerDecisionsServiceOptions {
  /** Injected CAS persistence. Required: no live/default fallback exists. */
  persistence: OwnerDecisionsServicePersistence;
  /** Bounded load-modify-save attempts on CAS conflict. Default 3, max 10. */
  maxAttempts?: number;
  /** Refuse a non-durable persistence even outside production. Default false (production always refuses). */
  requireDurable?: boolean;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
}

/** Counts only: no decision ids, owner references or dates. */
export interface OwnerDecisionsServiceSummary {
  total: number;
  byStatus: Readonly<Record<OwnerDecisionStatus, number>>;
  /** CAS version, or null when no record exists yet (seeded default). */
  version: number | null;
  launchGateClosed: false;
  deletionPerformed: false;
}

export type RecordDecisionServiceResult =
  | {
      ok: true;
      outcome: 'recorded';
      /** Disposition the register module recorded: decided or deferred. */
      status: 'decided' | 'deferred';
      version: number;
      attempts: number;
      summary: OwnerDecisionsServiceSummary;
      launchGateClosed: false;
      deletionPerformed: false;
    }
  | {
      ok: false;
      outcome: 'rejected';
      /** Reason codes only; input values are never echoed. */
      reasons: readonly string[];
      attempts: number;
      summary: OwnerDecisionsServiceSummary;
      launchGateClosed: false;
      deletionPerformed: false;
    };

function fail(
  code: 'UNAVAILABLE' | 'CORRUPT_RECORD' | 'INVALID_INPUT',
  message: string,
): never {
  throw new OwnerDecisionPersistenceError(code, message);
}

const STATUSES: ReadonlySet<string> = new Set(['pending', 'decided', 'deferred']);

/**
 * Validate the shape an injected persistence returned before trusting
 * it: a register claiming a closed gate, a non-catalogue entry set or
 * an unknown status fails closed rather than being summarised or
 * written back.
 */
function validatedLoadedState(raw: unknown): OwnerDecisionLoadedState {
  const corrupt = (): never =>
    fail(
      'CORRUPT_RECORD',
      'Loaded owner decision state failed validation; failing closed.',
    );
  if (!raw || typeof raw !== 'object') corrupt();
  const loaded = raw as Record<string, unknown>;
  if (
    loaded.version !== null &&
    (!Number.isSafeInteger(loaded.version) || (loaded.version as number) < 1)
  ) {
    corrupt();
  }
  const register = loaded.register as Record<string, unknown> | null;
  if (
    !register ||
    typeof register !== 'object' ||
    register.launchGateClosed !== false ||
    !Array.isArray(register.entries) ||
    register.entries.length !== OWNER_DECISION_CATALOGUE.length ||
    register.entries.some(
      (entry) =>
        !entry ||
        typeof entry !== 'object' ||
        !STATUSES.has((entry as Record<string, unknown>).status as string),
    )
  ) {
    corrupt();
  }
  return raw as OwnerDecisionLoadedState;
}

function summarize(
  register: OwnerDecisionRegister,
  version: number | null,
): OwnerDecisionsServiceSummary {
  const byStatus: Record<OwnerDecisionStatus, number> = {
    pending: 0,
    decided: 0,
    deferred: 0,
  };
  for (const entry of register.entries) byStatus[entry.status] += 1;
  return Object.freeze({
    total: register.entries.length,
    byStatus: Object.freeze(byStatus),
    version,
    launchGateClosed: false as const,
    deletionPerformed: false as const,
  });
}

export class OwnerDecisionsService {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;
  readonly maxAttempts: number;

  private readonly persistence: OwnerDecisionsServicePersistence;

  constructor(options: OwnerDecisionsServiceOptions) {
    const persistence = options?.persistence;
    if (
      !persistence ||
      typeof persistence.loadState !== 'function' ||
      typeof persistence.save !== 'function'
    ) {
      fail(
        'UNAVAILABLE',
        'Owner decision persistence must be injected; no live or local fallback exists. Failing closed.',
      );
    }
    if (
      (persistence.kind !== 'durable' && persistence.kind !== 'in-memory') ||
      typeof persistence.durable !== 'boolean' ||
      (persistence.kind === 'durable') !== persistence.durable
    ) {
      fail(
        'UNAVAILABLE',
        'Owner decision persistence kind/durable declaration is inconsistent; refusing it.',
      );
    }
    if (
      options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean'
    ) {
      fail(
        'UNAVAILABLE',
        'Owner decision store unavailable: requireDurable must be a boolean; failing closed.',
      );
    }
    if (
      options.env !== undefined &&
      (typeof options.env !== 'object' ||
        options.env === null ||
        Array.isArray(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))
    ) {
      fail(
        'UNAVAILABLE',
        'Owner decision store unavailable: env declaration is malformed; failing closed.',
      );
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    if (nodeEnv === 'production' && !persistence.durable) {
      fail(
        'UNAVAILABLE',
        'Durable owner decision store is not configured; owner decisions fail closed in production rather than falling back to in-memory state.',
      );
    }
    if (options.requireDurable === true && !persistence.durable) {
      fail(
        'UNAVAILABLE',
        'Durable owner decision store is required but not configured; failing closed rather than falling back to in-memory state.',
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
        'Owner decisions service maxAttempts must be an integer between 1 and 10.',
      );
    }
    this.persistence = persistence;
    this.kind = persistence.kind;
    this.durable = persistence.durable;
    this.maxAttempts = maxAttempts;
  }

  /** Counts-only summary of the stored register (seeded: ten pending). */
  async summary(): Promise<OwnerDecisionsServiceSummary> {
    const loaded = validatedLoadedState(await this.persistence.loadState());
    return summarize(loaded.register, loaded.version);
  }

  /**
   * Record one explicit caller-supplied owner decision input through
   * the register module's validation, persisted under version CAS
   * with bounded retry. Invalid input and exhausted conflicts return
   * a frozen rejection with reason codes only and write nothing;
   * corrupt/unavailable persistence throws, failing closed.
   */
  async recordDecision(
    input: RecordOwnerDecisionInput,
  ): Promise<RecordDecisionServiceResult> {
    // Snapshot before any await so caller mutation mid-flight cannot
    // change what gets recorded; extra fields ride along so the
    // register module still rejects them as unexpected.
    const snapshot: RecordOwnerDecisionInput =
      input && typeof input === 'object'
        ? Object.freeze({ ...input })
        : input;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const loaded = validatedLoadedState(await this.persistence.loadState());
      const applied = recordOwnerDecision(loaded.register, snapshot);
      if (!applied.ok) {
        return Object.freeze({
          ok: false as const,
          outcome: 'rejected' as const,
          reasons: Object.freeze([...applied.reasons]),
          attempts: attempt,
          summary: summarize(loaded.register, loaded.version),
          launchGateClosed: false as const,
          deletionPerformed: false as const,
        });
      }
      let saved: OwnerDecisionSaveResult;
      try {
        saved = await this.persistence.save(applied.register, loaded.version);
      } catch (err) {
        if (
          err instanceof OwnerDecisionPersistenceError &&
          err.code === 'VERSION_CONFLICT'
        ) {
          if (attempt < this.maxAttempts) continue;
          return Object.freeze({
            ok: false as const,
            outcome: 'rejected' as const,
            reasons: Object.freeze(['version-conflict']),
            attempts: attempt,
            summary: summarize(loaded.register, loaded.version),
            launchGateClosed: false as const,
            deletionPerformed: false as const,
          });
        }
        throw err;
      }
      if (
        !saved ||
        saved.status !== 'saved' ||
        !Number.isSafeInteger(saved.version) ||
        saved.version < 1 ||
        saved.launchGateClosed !== false ||
        saved.deletionPerformed !== false
      ) {
        fail(
          'UNAVAILABLE',
          'Owner decision persistence returned an invalid save result; failing closed.',
        );
      }
      const entry = applied.register.entries.find(
        (e) => e.decisionId === snapshot.decisionId,
      );
      return Object.freeze({
        ok: true as const,
        outcome: 'recorded' as const,
        status: entry?.status === 'deferred' ? ('deferred' as const) : ('decided' as const),
        version: saved.version,
        attempts: attempt,
        summary: summarize(applied.register, saved.version),
        launchGateClosed: false as const,
        deletionPerformed: false as const,
      });
    }
    // Unreachable: the loop always returns on its final attempt.
    return fail('UNAVAILABLE', 'Owner decisions service exhausted attempts; failing closed.');
  }
}

export function createOwnerDecisionsService(
  options: OwnerDecisionsServiceOptions,
): OwnerDecisionsService {
  return new OwnerDecisionsService(options);
}
