import {
  AuditLogUnavailableError,
  verifyAuditChain,
  type AuditLogEntry,
  type AuditLogEntryInput,
  type AuditLogStore,
  type AuditOutcome,
} from './audit-log.server';
import {
  CasAuditLogStore,
  type AuditLogCasBackend,
  type CasAuditLogStoreOptions,
} from './audit-log-persistence.server';

/**
 * Async audit-log service (interface grade, fail-closed): composes
 * the tamper-evident hash chain (lib/audit-log.server.ts) with its
 * CAS persistence (lib/audit-log-persistence.server.ts) behind an
 * injected backend/store, following lib/consent-service.server.ts /
 * lib/owner-decisions-service.server.ts.
 *
 * Injection is required: there is no live backend, environment
 * lookup or preview fallback here (lib/audit-wire.server.ts already
 * owns the dev/test preview chain for governance call sites, and a
 * second silent chain would fork the record). A future
 * owner-approved durable adapter plugs in as an AuditLogCasBackend
 * (or pre-built AuditLogStore) declaring kind 'durable'. Production
 * refuses a non-durable store outright (either path), and callers
 * that must not run on volatile state in any environment pass
 * `requireDurable: true`, matching the session-revocation / privacy-
 * disposition boundaries. There is deliberately no default, live or
 * fallback store, and no in-memory store is minted.
 *
 * Bounded CAS retry lives in CasAuditLogStore.append (re-read,
 * re-verify, re-append on the new head; persistent contention throws
 * AuditLogUnavailableError). This service adds output validation:
 * the stored chain is loaded and hash-verified before any summary,
 * verification or append is reported, and an append result is only
 * accepted if it actually appears in the verified chain afterwards —
 * a fabricating or corrupt injected store fails closed, never
 * fabricates a recorded event. Caller-input errors (duplicate
 * eventId, backdating, invalid fields) propagate unchanged from the
 * chain module and write nothing.
 *
 * Outputs are counts/status only, deeply frozen: no actor reference
 * or fingerprint, eventId, entityId, summary, metadata or hash is
 * ever returned. There is no delete/truncate path and no checkpoint
 * anchoring: AUDIT_LOG_POLICY retention/anchoring stays preview and
 * unapproved, Gate 0 remains open, Level A remains 0,
 * payments/external AI remain OFF and rules remain undeployed. No
 * route/call-site wiring is added by this slice.
 */

export const AUDIT_LOG_SERVICE_POLICY = Object.freeze({
  mode: 'preview',
  ownerApproved: false,
  externalAnchoringEnabled: false,
  liveBackendWired: false,
  routeWired: false,
  deletionEnabled: false,
} as const);

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const OUTCOMES: ReadonlySet<string> = new Set(['success', 'denied', 'failure']);

export interface AuditLogServiceOptions {
  /** Injected CAS backend (wrapped in CasAuditLogStore). */
  backend?: AuditLogCasBackend;
  /** Injected pre-built store. Mutually exclusive with `backend`. */
  store?: AuditLogStore;
  /** CAS tuning; only valid together with `backend`. */
  maxAttempts?: CasAuditLogStoreOptions['maxAttempts'];
  maxEntries?: CasAuditLogStoreOptions['maxEntries'];
  chainId?: CasAuditLogStoreOptions['chainId'];
  /** Refuse a non-durable backend/store even outside production. Default false (production always refuses). */
  requireDurable?: boolean;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
}

/** Counts only: no ids, fingerprints, summaries or hashes. */
export interface AuditLogServiceSummary {
  eventCount: number;
  byOutcome: Readonly<Record<AuditOutcome, number>>;
  chainOk: true;
  deletionPerformed: false;
}

export interface AuditLogRecordResult {
  outcome: 'recorded';
  /** Chain sequence of the appended entry. */
  seq: number;
  eventOutcome: AuditOutcome;
  eventCount: number;
  chainOk: true;
  deletionPerformed: false;
}

export interface AuditLogVerifyResult {
  ok: true;
  eventCount: number;
  /** Always 0: an invalid chain throws instead of being reported. */
  failureCount: 0;
  deletionPerformed: false;
}

function unavailable(message: string): never {
  throw new AuditLogUnavailableError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class AuditLogService {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly store: AuditLogStore;

  constructor(options: AuditLogServiceOptions = {}) {
    if (options.backend && options.store) {
      unavailable('Ambiguous audit log configuration: inject backend or store, not both.');
    }
    const tuning =
      options.maxAttempts !== undefined ||
      options.maxEntries !== undefined ||
      options.chainId !== undefined;
    if (tuning && !options.backend) {
      unavailable('Audit log CAS tuning without a backend is not a configuration; refusing it.');
    }
    if (
      options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean'
    ) {
      unavailable(
        'Audit log store unavailable: requireDurable must be a boolean; failing closed.',
      );
    }
    if (
      options.env !== undefined &&
      (!isRecord(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))
    ) {
      unavailable(
        'Audit log store unavailable: env declaration is malformed; failing closed.',
      );
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    if (options.backend) {
      const backend = options.backend;
      if (
        (backend.kind !== 'durable' && backend.kind !== 'in-memory') ||
        typeof backend.durable !== 'boolean' ||
        (backend.kind === 'durable') !== backend.durable
      ) {
        unavailable('Injected audit log backend is malformed; failing closed.');
      }
      if (nodeEnv === 'production' && !backend.durable) {
        unavailable(
          'Durable audit log store is not configured; audit log fails closed in production rather than falling back to in-memory state.',
        );
      }
      // Constructor refuses malformed/inconsistent backends, out-of-bounds
      // tuning and any non-durable backend in production. The resolved
      // NODE_ENV is passed through so an env object without NODE_ENV
      // cannot bypass its production check either.
      this.store = new CasAuditLogStore(backend, {
        maxAttempts: options.maxAttempts,
        maxEntries: options.maxEntries,
        chainId: options.chainId,
        env: { NODE_ENV: nodeEnv },
      });
    } else if (options.store) {
      const store = options.store;
      if (
        typeof store.append !== 'function' ||
        typeof store.list !== 'function' ||
        typeof store.headHash !== 'function' ||
        (store.kind !== 'durable' && store.kind !== 'in-memory') ||
        typeof store.durable !== 'boolean' ||
        (store.kind === 'durable') !== store.durable
      ) {
        unavailable('Injected audit log store is malformed; failing closed.');
      }
      if (nodeEnv === 'production' && !store.durable) {
        unavailable(
          'Durable audit log store is not configured; audit log fails closed in production rather than falling back to in-memory state.',
        );
      }
      this.store = store;
    } else {
      unavailable(
        'An audit log backend or store must be injected; no live or preview fallback exists. Failing closed.',
      );
    }
    if (options.requireDurable === true && !this.store.durable) {
      unavailable(
        'Durable audit log store is required but not configured; failing closed rather than falling back to in-memory state.',
      );
    }
    this.kind = this.store.kind;
    this.durable = this.store.durable;
  }

  /**
   * Load the stored chain and hash-verify it before trusting it.
   * Corrupt/unavailable persistence and tampered chains throw 503;
   * failure detail is never echoed (it can contain event ids).
   */
  private async loadVerified(): Promise<AuditLogEntry[]> {
    const entries = await this.store.list();
    if (!Array.isArray(entries) || !verifyAuditChain(entries).ok) {
      unavailable('Stored audit log chain verification failed (possible tampering); failing closed.');
    }
    return entries;
  }

  /** Counts-only summary over the verified stored chain. */
  async summary(): Promise<Readonly<AuditLogServiceSummary>> {
    const entries = await this.loadVerified();
    const byOutcome: Record<AuditOutcome, number> = { success: 0, denied: 0, failure: 0 };
    for (const entry of entries) {
      if (!OUTCOMES.has(entry.outcome)) {
        unavailable('Stored audit log entry outcome is invalid; failing closed.');
      }
      byOutcome[entry.outcome] += 1;
    }
    return Object.freeze({
      eventCount: entries.length,
      byOutcome: Object.freeze(byOutcome),
      chainOk: true as const,
      deletionPerformed: false as const,
    });
  }

  /** Verify the stored chain; an invalid chain throws, never reports ok. */
  async verifyChain(): Promise<Readonly<AuditLogVerifyResult>> {
    const entries = await this.loadVerified();
    return Object.freeze({
      ok: true as const,
      eventCount: entries.length,
      failureCount: 0 as const,
      deletionPerformed: false as const,
    });
  }

  /**
   * Append one explicit caller-supplied event through CAS persistence
   * (bounded retry in the store). The result is accepted only if the
   * appended entry is present in the re-loaded, verified chain, so a
   * store that claims success without writing fails closed.
   */
  async recordEvent(input: AuditLogEntryInput): Promise<Readonly<AuditLogRecordResult>> {
    // Snapshot before any await so caller mutation mid-flight cannot
    // change what gets recorded.
    const snapshot: AuditLogEntryInput =
      input && typeof input === 'object' ? Object.freeze({ ...input }) : input;
    const before = await this.loadVerified();
    const appended = await this.store.append(snapshot);
    if (
      !appended ||
      !Number.isSafeInteger(appended.seq) ||
      appended.seq < before.length ||
      !OUTCOMES.has(appended.outcome) ||
      typeof appended.entryHash !== 'string' ||
      !HASH_PATTERN.test(appended.entryHash)
    ) {
      unavailable('Audit log store returned an invalid append result; failing closed.');
    }
    const after = await this.loadVerified();
    const stored = after[appended.seq];
    if (!stored || stored.entryHash !== appended.entryHash || after.length <= before.length) {
      unavailable('Audit log append could not be confirmed in the stored chain; failing closed.');
    }
    return Object.freeze({
      outcome: 'recorded' as const,
      seq: appended.seq,
      eventOutcome: appended.outcome,
      eventCount: after.length,
      chainOk: true as const,
      deletionPerformed: false as const,
    });
  }
}

export function createAuditLogService(options: AuditLogServiceOptions = {}): AuditLogService {
  return new AuditLogService(options);
}
