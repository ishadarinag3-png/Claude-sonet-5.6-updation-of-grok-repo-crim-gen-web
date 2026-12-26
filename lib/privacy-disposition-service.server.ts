import {
  PrivacyDispositionError,
  createQuarantinedDisposition,
  dispositionEligibility,
  summarizePrivacyDispositions,
  transitionPrivacyDisposition,
  validatePrivacyDisposition,
  type PrivacyDispositionAction,
  type PrivacyDispositionEntry,
  type PrivacyDispositionState,
  type PrivacyDispositionSummary,
  type PrivacyDispositionTransition,
  type PrivacyQuarantineInput,
  type PrivacyReasonCode,
} from './privacy-disposition.server';
import {
  CasPrivacyDispositionRegister,
  PrivacyDispositionPersistenceError,
  type PrivacyDispositionCasBackend,
  type PrivacyDispositionLoadedState,
  type PrivacyDispositionSaveResult,
} from './privacy-disposition-persistence.server';

/**
 * Async privacy-disposition service (interface grade, fail-closed):
 * composes the disposition register (lib/privacy-disposition.server.ts)
 * with its CAS persistence
 * (lib/privacy-disposition-persistence.server.ts) behind injected
 * persistence. No live backend, network, route/UI wiring, payment or
 * external AI: a future owner-approved durable adapter plugs in as a
 * PrivacyDispositionCasBackend with kind 'durable' / durable: true, or
 * a pre-built persistence object is injected directly. Exactly one of
 * `backend` / `persistence` must be injected. Production refuses a
 * non-durable store outright (either path), and callers that must not
 * run on volatile state in any environment pass `requireDurable: true`,
 * matching the Gate 0 register / user-rights / consent-retention /
 * audit-log / session-revocation boundaries. There is deliberately no
 * default, live or fallback store, and no in-memory store is minted.
 *
 * Every mutation is load-modify-save: load the full register state,
 * apply exactly one register operation (quarantine intake or one
 * state-machine transition, four-eyes included), then save under the
 * loaded version. A VERSION_CONFLICT from persistence is retried from
 * a fresh load, bounded by the caller-injected `maxAttempts` (required,
 * 1..1000 — no default and never unbounded); exhausting it surfaces
 * CONFLICT_EXHAUSTED and writes nothing further. Non-conflict errors
 * are never retried. On a retry the operation is re-derived from the
 * fresh state, so a concurrent duplicate intake or a state that has
 * since become terminal fails closed instead of overwriting.
 *
 * Monotonic by construction: the service only appends a new entry or
 * extends one entry's history; it never removes or rolls back an item
 * (persistence enforces the same on save). There is no delete surface
 * and `deletionPerformed` is literally false on every result.
 *
 * Outputs are frozen counts/status/reason-codes only: no item id,
 * reviewer id or stored value is ever returned, and every error is
 * re-thrown as a sanitised PrivacyDispositionServiceError whose message
 * names only the fault (the register/persistence messages can echo ids,
 * field names or backend text, so they never propagate). Clearance caps
 * at Level B: `levelA` is false / 0 and `officialVerifiedBadge` is
 * false while Level A is 0, and Gate 0 stays open.
 */

export const PRIVACY_DISPOSITION_SERVICE_POLICY = Object.freeze({
  mode: 'interface-only',
  gate0: 'open',
  levelA: 0,
  officialVerifiedBadge: false,
  maxLevel: 'B',
  deletionEnabled: false,
  liveBackendWired: false,
  routeWired: false,
} as const);

const MAX_ATTEMPTS_LIMIT = 1000;
const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export type PrivacyDispositionServiceErrorCode =
  | 'INVALID_INPUT'
  | 'UNAVAILABLE'
  | 'CORRUPT_RECORD'
  | 'CONFLICT_EXHAUSTED'
  | 'DUPLICATE_ITEM'
  | 'UNKNOWN_ITEM'
  // Register reason codes, preserved as codes only (messages sanitised).
  | 'INVALID_ITEM_ID'
  | 'INVALID_REVIEWER_ID'
  | 'UNKNOWN_FIELD'
  | 'UNKNOWN_ACTION'
  | 'TERMINAL_STATE'
  | 'ILLEGAL_TRANSITION'
  | 'ROLE_NOT_PERMITTED'
  | 'REASON_NOT_PERMITTED'
  | 'FOUR_EYES_REQUIRED'
  | 'DUPLICATE_APPROVAL'
  | 'INVALID_TIMESTAMP'
  | 'MALFORMED_ENTRY';

export class PrivacyDispositionServiceError extends Error {
  readonly code: PrivacyDispositionServiceErrorCode;
  /** Attempts made; set only for CONFLICT_EXHAUSTED. Counts only. */
  readonly attempts?: number;
  constructor(
    code: PrivacyDispositionServiceErrorCode,
    message: string,
    attempts?: number,
  ) {
    super(message);
    this.name = 'PrivacyDispositionServiceError';
    this.code = code;
    if (attempts !== undefined) this.attempts = attempts;
  }
}

/**
 * Minimal async persistence the service composes;
 * CasPrivacyDispositionRegister satisfies it.
 */
export interface PrivacyDispositionServicePersistence {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;
  loadState(): Promise<PrivacyDispositionLoadedState | null>;
  save(
    entries: readonly PrivacyDispositionEntry[],
    expectedVersion: number | null,
  ): Promise<PrivacyDispositionSaveResult>;
}

export interface PrivacyDispositionServiceOptions {
  /** Injected CAS backend (wrapped in CasPrivacyDispositionRegister). */
  backend?: PrivacyDispositionCasBackend;
  /** Injected pre-built persistence; mutually exclusive with `backend`. */
  persistence?: PrivacyDispositionServicePersistence;
  /** Bounded CAS attempts per mutation. Required, 1..1000; no default. */
  maxAttempts: number;
  /** Refuse a non-durable store even outside production. Default false (production always refuses). */
  requireDurable?: boolean;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Backend path only: register identity. Default 'default'. */
  registerId?: string;
  /** Backend path only: entry cap, enforced by persistence. */
  maxEntries?: number;
}

export interface PrivacyDispositionMutationResult {
  outcome: 'quarantined' | 'transitioned';
  action: 'quarantine' | PrivacyDispositionAction;
  reasonCode: PrivacyReasonCode;
  state: PrivacyDispositionState;
  entryVersion: number;
  registerVersion: number;
  /** CAS attempts used (1 = no conflict). */
  attempts: number;
  eligible: boolean;
  maxLevel: 'B' | null;
  levelA: false;
  officialVerifiedBadge: false;
  gate0: 'open';
  deletionPerformed: false;
  summary: Readonly<PrivacyDispositionSummary>;
}

export interface PrivacyDispositionEligibilityResult {
  found: boolean;
  eligible: boolean;
  maxLevel: 'B' | null;
  levelA: false;
  officialVerifiedBadge: false;
  gate0: 'open';
  deletionPerformed: false;
}

export interface PrivacyDispositionStatusResult {
  found: boolean;
  state: PrivacyDispositionState | null;
  entryVersion: number;
  historyLength: number;
  clearanceApprovalCount: number;
  eligible: boolean;
  maxLevel: 'B' | null;
  levelA: false;
  officialVerifiedBadge: false;
  gate0: 'open';
  deletionPerformed: false;
}

function fail(
  code: PrivacyDispositionServiceErrorCode,
  message: string,
  attempts?: number,
): never {
  throw new PrivacyDispositionServiceError(code, message, attempts);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Map any register/persistence/unknown failure to a sanitised service
 * error: the reason code survives, ids/values/backend text never do.
 * Returns null only for a retryable persistence VERSION_CONFLICT.
 */
function sanitise(err: unknown): PrivacyDispositionServiceError | null {
  if (err instanceof PrivacyDispositionServiceError) return err;
  if (err instanceof PrivacyDispositionPersistenceError) {
    if (err.code === 'VERSION_CONFLICT') return null;
    if (err.code === 'CORRUPT_RECORD') {
      return new PrivacyDispositionServiceError(
        'CORRUPT_RECORD',
        'Stored privacy disposition record is corrupt; failing closed.',
      );
    }
    if (err.code === 'INVALID_INPUT') {
      return new PrivacyDispositionServiceError(
        'INVALID_INPUT',
        'Privacy disposition input was rejected by persistence; failing closed.',
      );
    }
    return new PrivacyDispositionServiceError(
      'UNAVAILABLE',
      'Privacy disposition store is unavailable; failing closed.',
    );
  }
  if (err instanceof PrivacyDispositionError) {
    if (err.code === 'DUPLICATE_ITEM_ID') {
      return new PrivacyDispositionServiceError(
        'DUPLICATE_ITEM',
        'Item already has a disposition record; failing closed.',
      );
    }
    if (err.code === 'UNKNOWN_ITEM') {
      return new PrivacyDispositionServiceError(
        'UNKNOWN_ITEM',
        'No disposition record exists for the item; failing closed.',
      );
    }
    if (err.code === 'VERSION_CONFLICT') return null;
    return new PrivacyDispositionServiceError(
      err.code,
      `Privacy disposition operation rejected (${err.code}); failing closed.`,
    );
  }
  return new PrivacyDispositionServiceError(
    'UNAVAILABLE',
    'Privacy disposition service failed; failing closed.',
  );
}

const OPTION_FIELDS: ReadonlySet<string> = new Set([
  'backend', 'persistence', 'maxAttempts', 'requireDurable', 'env', 'registerId', 'maxEntries',
]);

export class PrivacyDispositionService {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly persistence: PrivacyDispositionServicePersistence;
  private readonly maxAttempts: number;

  constructor(options: PrivacyDispositionServiceOptions) {
    if (!isRecord(options)) {
      fail('INVALID_INPUT', 'Privacy disposition service options are required; failing closed.');
    }
    for (const key of Object.keys(options)) {
      if (!OPTION_FIELDS.has(key)) {
        fail('INVALID_INPUT', 'Unknown privacy disposition service option; refusing configuration.');
      }
    }
    const { maxAttempts } = options;
    if (
      !Number.isSafeInteger(maxAttempts) ||
      maxAttempts < 1 ||
      maxAttempts > MAX_ATTEMPTS_LIMIT
    ) {
      fail(
        'INVALID_INPUT',
        'Privacy disposition maxAttempts must be injected as an integer in 1..1000; refusing unbounded or default retries.',
      );
    }
    if ((options.backend === undefined) === (options.persistence === undefined)) {
      fail(
        'INVALID_INPUT',
        'Exactly one of backend / persistence must be injected; no default store exists. Failing closed.',
      );
    }
    if (
      options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean'
    ) {
      fail(
        'UNAVAILABLE',
        'Privacy disposition store unavailable: requireDurable must be a boolean; failing closed.',
      );
    }
    if (
      options.env !== undefined &&
      (!isRecord(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))
    ) {
      fail(
        'UNAVAILABLE',
        'Privacy disposition store unavailable: env declaration is malformed; failing closed.',
      );
    }
    let persistence: PrivacyDispositionServicePersistence;
    try {
      persistence = options.persistence ?? new CasPrivacyDispositionRegister(options.backend!, {
        registerId: options.registerId,
        maxEntries: options.maxEntries,
        requireDurable: options.requireDurable,
      });
    } catch (err) {
      throw sanitise(err) ?? new PrivacyDispositionServiceError(
        'UNAVAILABLE',
        'Privacy disposition store configuration was refused; failing closed.',
      );
    }
    if (
      typeof persistence.loadState !== 'function' ||
      typeof persistence.save !== 'function' ||
      (persistence.kind !== 'durable' && persistence.kind !== 'in-memory') ||
      typeof persistence.durable !== 'boolean' ||
      (persistence.kind === 'durable') !== persistence.durable
    ) {
      fail('INVALID_INPUT', 'Injected privacy disposition persistence is malformed; failing closed.');
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    if (nodeEnv === 'production' && !persistence.durable) {
      fail(
        'UNAVAILABLE',
        'Durable privacy disposition store is not configured; privacy disposition fails closed in production rather than falling back to in-memory state.',
      );
    }
    if (options.requireDurable === true && !persistence.durable) {
      fail(
        'UNAVAILABLE',
        'Durable privacy disposition store is required but not configured; failing closed rather than falling back to in-memory state.',
      );
    }
    this.persistence = persistence;
    this.maxAttempts = maxAttempts;
    this.kind = persistence.kind;
    this.durable = persistence.durable;
  }

  /**
   * Load + fully validate register state. Injected persistence output
   * is never trusted: every entry must replay through the register and
   * ids must be unique, else CORRUPT_RECORD.
   */
  private async loadValidated(): Promise<{
    version: number | null;
    entries: PrivacyDispositionEntry[];
  }> {
    let loaded: PrivacyDispositionLoadedState | null;
    try {
      loaded = await this.persistence.loadState();
    } catch (err) {
      throw sanitise(err) ?? new PrivacyDispositionServiceError(
        'UNAVAILABLE',
        'Privacy disposition store read conflicted; failing closed.',
      );
    }
    if (loaded === null || loaded === undefined) return { version: null, entries: [] };
    if (
      !isRecord(loaded) ||
      !Number.isSafeInteger(loaded.version) ||
      (loaded.version as number) < 1 ||
      !Array.isArray(loaded.entries)
    ) {
      fail('CORRUPT_RECORD', 'Stored privacy disposition state is malformed; failing closed.');
    }
    try {
      const entries = (loaded.entries as unknown[]).map((entry) =>
        validatePrivacyDisposition(entry),
      );
      summarizePrivacyDispositions(entries); // duplicate ids fail here
      return { version: loaded.version, entries };
    } catch {
      fail('CORRUPT_RECORD', 'Stored privacy disposition entries failed validation; failing closed.');
    }
  }

  private frozenSummary(
    entries: readonly PrivacyDispositionEntry[],
  ): Readonly<PrivacyDispositionSummary> {
    return Object.freeze(summarizePrivacyDispositions(entries));
  }

  /** Counts-only summary; a corrupt record fails closed, never zeroed. */
  async summary(): Promise<Readonly<PrivacyDispositionSummary>> {
    const { entries } = await this.loadValidated();
    return this.frozenSummary(entries);
  }

  private async findEntry(itemId: unknown): Promise<PrivacyDispositionEntry | null> {
    const { entries } = await this.loadValidated();
    if (typeof itemId !== 'string' || !OPAQUE_ID.test(itemId)) return null;
    return entries.find((entry) => entry.itemId === itemId) ?? null;
  }

  /** Fail-closed: unknown/malformed items are never eligible. */
  async getEligibility(itemId: string): Promise<PrivacyDispositionEligibilityResult> {
    const entry = await this.findEntry(itemId);
    const eligibility = dispositionEligibility(entry);
    return Object.freeze({
      found: entry !== null,
      eligible: eligibility.eligible,
      maxLevel: eligibility.maxLevel,
      levelA: false,
      officialVerifiedBadge: false,
      gate0: 'open',
      deletionPerformed: false,
    });
  }

  /** Counts/status only for one item; no ids leave this method. */
  async getDispositionStatus(itemId: string): Promise<PrivacyDispositionStatusResult> {
    const entry = await this.findEntry(itemId);
    const eligibility = dispositionEligibility(entry);
    return Object.freeze({
      found: entry !== null,
      state: entry?.state ?? null,
      entryVersion: entry?.version ?? 0,
      historyLength: entry?.history.length ?? 0,
      clearanceApprovalCount: entry?.clearanceApprovals.length ?? 0,
      eligible: eligibility.eligible,
      maxLevel: eligibility.maxLevel,
      levelA: false,
      officialVerifiedBadge: false,
      gate0: 'open',
      deletionPerformed: false,
    });
  }

  /**
   * Load-modify-save with bounded CAS retry. `modify` re-derives the
   * next state from each fresh load and returns the changed entry;
   * deterministic register rejections surface immediately, only
   * VERSION_CONFLICT retries, and exhaustion fails closed.
   */
  private async mutate(
    outcome: 'quarantined' | 'transitioned',
    modify: (entries: PrivacyDispositionEntry[]) => {
      nextEntries: PrivacyDispositionEntry[];
      changed: PrivacyDispositionEntry;
    },
  ): Promise<PrivacyDispositionMutationResult> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const { version, entries } = await this.loadValidated();
      let nextEntries: PrivacyDispositionEntry[];
      let changed: PrivacyDispositionEntry;
      try {
        ({ nextEntries, changed } = modify(entries));
      } catch (err) {
        throw sanitise(err) ?? new PrivacyDispositionServiceError(
          'UNAVAILABLE',
          'Privacy disposition operation conflicted; failing closed.',
        );
      }
      let saved: PrivacyDispositionSaveResult;
      try {
        saved = await this.persistence.save(nextEntries, version);
      } catch (err) {
        const sanitised = sanitise(err);
        if (sanitised === null) {
          if (attempt === this.maxAttempts) {
            fail(
              'CONFLICT_EXHAUSTED',
              `Privacy disposition register kept changing concurrently; giving up after ${attempt} attempt(s), nothing further written.`,
              attempt,
            );
          }
          continue;
        }
        throw sanitised;
      }
      if (
        !isRecord(saved) ||
        saved.status !== 'saved' ||
        saved.version !== (version ?? 0) + 1 ||
        saved.deletionPerformed !== false
      ) {
        fail(
          'UNAVAILABLE',
          'Privacy disposition save result was malformed; failing closed.',
        );
      }
      const eligibility = dispositionEligibility(changed);
      const last = changed.history[changed.history.length - 1];
      return Object.freeze({
        outcome,
        action: last.action,
        reasonCode: last.reasonCode,
        state: changed.state,
        entryVersion: changed.version,
        registerVersion: saved.version,
        attempts: attempt,
        eligible: eligibility.eligible,
        maxLevel: eligibility.maxLevel,
        levelA: false,
        officialVerifiedBadge: false,
        gate0: 'open',
        deletionPerformed: false,
        summary: this.frozenSummary(nextEntries),
      });
    }
    // Unreachable: the loop returns or throws on its final attempt.
    fail('CONFLICT_EXHAUSTED', 'Privacy disposition CAS attempts exhausted; failing closed.', this.maxAttempts);
  }

  /** Quarantine intake for a new opaque item id. Duplicates fail closed. */
  async quarantine(input: PrivacyQuarantineInput): Promise<PrivacyDispositionMutationResult> {
    return this.mutate('quarantined', (entries) => {
      const created = createQuarantinedDisposition(input);
      if (entries.some((entry) => entry.itemId === created.itemId)) {
        fail('DUPLICATE_ITEM', 'Item already has a disposition record; failing closed.');
      }
      return { nextEntries: [...entries, created], changed: created };
    });
  }

  /** One state-machine transition for an existing item. */
  async transition(
    itemId: string,
    transition: PrivacyDispositionTransition,
  ): Promise<PrivacyDispositionMutationResult> {
    return this.mutate('transitioned', (entries) => {
      const current = typeof itemId === 'string'
        ? entries.find((entry) => entry.itemId === itemId)
        : undefined;
      if (current === undefined) {
        fail('UNKNOWN_ITEM', 'No disposition record exists for the item; failing closed.');
      }
      const changed = transitionPrivacyDisposition(current, transition);
      return {
        nextEntries: entries.map((entry) => (entry.itemId === itemId ? changed : entry)),
        changed,
      };
    });
  }
}

export function createPrivacyDispositionService(
  options: PrivacyDispositionServiceOptions,
): PrivacyDispositionService {
  return new PrivacyDispositionService(options);
}
