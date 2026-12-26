import { createHash } from 'node:crypto';
import {
  SESSION_MAX_CLOCK_SKEW_SECONDS,
  SessionRevocationUnavailableError,
  registerSessionRevocationStore,
  type SessionRevocationStore,
} from './session-revocation.server';

/**
 * Durable session-revocation watermark persistence (server-only).
 *
 * Implements the SessionRevocationStore boundary from
 * ./session-revocation.server over an injected transactional backend,
 * mirroring the invoice-sequence / billing-state CAS pattern
 * (lib/commercial/invoice-sequence.server.ts,
 * lib/commercial/billing-state-persistence.server.ts): `read` returns the
 * raw stored value (unknown, so corruption is detected here, never
 * trusted) and `compareAndSwap` must atomically write only if the current
 * record version equals `expectedVersion` (null = no record yet). A future
 * durable adapter (Firestore transaction / Admin SDK, injected by the
 * owner-approved server process) plugs in by implementing
 * SessionRevocationCasBackend with kind 'durable' / durable: true. There
 * is no live Firebase call, credential, rules deployment, payment or
 * external-AI enablement here.
 *
 * Records: one per uid plus one global record. The effective watermark
 * for a uid is max(per-uid, global), so a global revocation (suspected
 * key compromise, mass incident) invalidates every existing session
 * without enumerating users. Watermarks are monotonic: a revoke at or
 * below the stored watermark is a no-op that returns the stored value,
 * and CAS conflicts re-read and retry (bounded), so a concurrent higher
 * watermark is observed, never overwritten downwards.
 *
 * Privacy: keys and records carry only SHA-256(uid), never the raw uid,
 * and error messages never echo uids, stored values or backend error
 * text. Envelope: { schemaVersion, version (CAS revision), scope,
 * uidHash, revokedBeforeSeconds, updatedAtSeconds, checksum } where the
 * checksum is SHA-256 over the canonical (key-sorted) JSON of every other
 * field — tamper/corruption detection, not a signature; it carries no
 * secret. Unknown fields are refused so nothing can be smuggled into a
 * record.
 *
 * Fail closed: missing/malformed backend, kind/durable mismatch,
 * production with a non-durable backend, corrupt or mismatched records,
 * backend read/write errors and persistent CAS contention all throw
 * SessionRevocationUnavailableError (503) before any session is allowed.
 * Far-future watermarks are refused at write time: a millisecond
 * timestamp passed as seconds would otherwise brick an account forever,
 * because the watermark can never move backwards.
 */

export const SESSION_REVOCATION_SCHEMA_VERSION = 1;
export const SESSION_REVOCATION_CAS_DEFAULT_MAX_ATTEMPTS = 32;
const SESSION_REVOCATION_CAS_MAX_ATTEMPTS_LIMIT = 1_000;
const UID_MAX_LENGTH = 128;
const UID_HASH_PATTERN = /^[0-9a-f]{64}$/;
const CHECKSUM_PATTERN = /^[0-9a-f]{64}$/;

export type SessionRevocationScope = 'uid' | 'global';

export interface SessionRevocationEnvelope {
  schemaVersion: typeof SESSION_REVOCATION_SCHEMA_VERSION;
  /** CAS revision: 1 for the first write, +1 per successful write. */
  version: number;
  scope: SessionRevocationScope;
  /** SHA-256 hex of the uid for scope 'uid'; null for the global record. */
  uidHash: string | null;
  /** Sessions authenticated/issued before this epoch second are revoked. */
  revokedBeforeSeconds: number;
  updatedAtSeconds: number;
  /** SHA-256 hex over canonical JSON of every other field. */
  checksum: string;
}

/**
 * Transactional backend boundary, same contract as InvoiceSequenceStore /
 * BillingStateStore. `compareAndSwap` writes `next` only if the current
 * record version equals `expectedVersion` (null = no record yet),
 * returning whether the write happened.
 */
export interface SessionRevocationCasBackend {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: SessionRevocationEnvelope,
  ): Promise<boolean>;
}

function unavailable(message: string): never {
  throw new SessionRevocationUnavailableError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEpochSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** SHA-256 hex of the uid; the only uid-derived value ever stored/logged. */
export function sessionRevocationUidHash(uid: string): string {
  return createHash('sha256').update(uid, 'utf8').digest('hex');
}

export function sessionRevocationUidKey(uid: string): string {
  return `session-revocation:v${SESSION_REVOCATION_SCHEMA_VERSION}:uid:${sessionRevocationUidHash(uid)}`;
}

export function sessionRevocationGlobalKey(): string {
  return `session-revocation:v${SESSION_REVOCATION_SCHEMA_VERSION}:global`;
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

function envelopeChecksum(fields: Omit<SessionRevocationEnvelope, 'checksum'>): string {
  return createHash('sha256').update(canonicalJson(fields), 'utf8').digest('hex');
}

export function buildSessionRevocationEnvelope(input: {
  scope: SessionRevocationScope;
  uidHash: string | null;
  revokedBeforeSeconds: number;
  version: number;
  updatedAtSeconds: number;
}): SessionRevocationEnvelope {
  const fields: Omit<SessionRevocationEnvelope, 'checksum'> = {
    schemaVersion: SESSION_REVOCATION_SCHEMA_VERSION,
    version: input.version,
    scope: input.scope,
    uidHash: input.uidHash,
    revokedBeforeSeconds: input.revokedBeforeSeconds,
    updatedAtSeconds: input.updatedAtSeconds,
  };
  return { ...fields, checksum: envelopeChecksum(fields) };
}

const ENVELOPE_FIELDS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'version',
  'scope',
  'uidHash',
  'revokedBeforeSeconds',
  'updatedAtSeconds',
  'checksum',
]);

/**
 * Validate an untrusted stored value into an envelope, fail-closed.
 * Messages name only the field at fault — never stored values.
 */
export function parseSessionRevocationEnvelope(raw: unknown): SessionRevocationEnvelope {
  if (!isRecord(raw)) unavailable('Stored session revocation record is corrupt; failing closed.');
  for (const field of Object.keys(raw)) {
    if (!ENVELOPE_FIELDS.has(field)) {
      unavailable('Stored session revocation record has unknown fields; failing closed.');
    }
  }
  if (raw.schemaVersion !== SESSION_REVOCATION_SCHEMA_VERSION) {
    unavailable('Stored session revocation record has an unsupported schema version; failing closed.');
  }
  if (!Number.isSafeInteger(raw.version) || (raw.version as number) < 1) {
    unavailable('Stored session revocation record version is invalid; failing closed.');
  }
  if (raw.scope !== 'uid' && raw.scope !== 'global') {
    unavailable('Stored session revocation record scope is invalid; failing closed.');
  }
  if (raw.scope === 'uid') {
    if (typeof raw.uidHash !== 'string' || !UID_HASH_PATTERN.test(raw.uidHash)) {
      unavailable('Stored session revocation record identity is invalid; failing closed.');
    }
  } else if (raw.uidHash !== null) {
    unavailable('Stored global session revocation record identity is invalid; failing closed.');
  }
  if (!isEpochSeconds(raw.revokedBeforeSeconds) || !isEpochSeconds(raw.updatedAtSeconds)) {
    unavailable('Stored session revocation record timestamp is invalid; failing closed.');
  }
  if (typeof raw.checksum !== 'string' || !CHECKSUM_PATTERN.test(raw.checksum)) {
    unavailable('Stored session revocation record checksum is invalid; failing closed.');
  }
  const fields: Omit<SessionRevocationEnvelope, 'checksum'> = {
    schemaVersion: SESSION_REVOCATION_SCHEMA_VERSION,
    version: raw.version as number,
    scope: raw.scope,
    uidHash: raw.uidHash as string | null,
    revokedBeforeSeconds: raw.revokedBeforeSeconds,
    updatedAtSeconds: raw.updatedAtSeconds,
  };
  if (envelopeChecksum(fields) !== raw.checksum) {
    unavailable('Stored session revocation record checksum does not match; failing closed.');
  }
  return { ...fields, checksum: raw.checksum };
}

/**
 * Development/test backend. CAS check-and-set is synchronous inside the
 * async method (atomic in-process). NOT durable, NOT shared, refused in
 * production by CasSessionRevocationStore.
 */
export class InMemorySessionRevocationCasBackend implements SessionRevocationCasBackend {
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
    next: SessionRevocationEnvelope,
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

export interface CasSessionRevocationStoreOptions {
  /** Bounded CAS retries per revoke. Default 32, range 1..1000. */
  maxAttempts?: number;
  /** Fixed epoch seconds or clock, for updatedAt/future-watermark guard. */
  nowSeconds?: number | (() => number);
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
}

/**
 * SessionRevocationStore over an injected CAS backend. `kind`/`durable`
 * delegate to the backend, so checkSessionRevocation's production guard
 * (required + production + non-durable = 503) keeps working unchanged and
 * the in-memory default elsewhere is untouched.
 */
export class CasSessionRevocationStore implements SessionRevocationStore {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly backend: SessionRevocationCasBackend;
  private readonly maxAttempts: number;
  private readonly nowSeconds: () => number;

  constructor(
    backend: SessionRevocationCasBackend,
    options: CasSessionRevocationStoreOptions = {},
  ) {
    if (
      !backend ||
      typeof backend.read !== 'function' ||
      typeof backend.compareAndSwap !== 'function'
    ) {
      unavailable(
        'A session revocation CAS backend must be injected; no local fallback exists. Failing closed.',
      );
    }
    if (
      (backend.kind !== 'durable' && backend.kind !== 'in-memory') ||
      typeof backend.durable !== 'boolean' ||
      (backend.kind === 'durable') !== backend.durable
    ) {
      unavailable('Session revocation backend kind/durable declaration is inconsistent; refusing it.');
    }
    if (
      typeof options !== 'object' ||
      options === null ||
      Array.isArray(options) ||
      (options.env !== undefined &&
        (!isRecord(options.env) ||
          (options.env.NODE_ENV !== undefined &&
            typeof options.env.NODE_ENV !== 'string')))
    ) {
      unavailable(
        'Session revocation store unavailable: env declaration is malformed; failing closed.',
      );
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    if (nodeEnv === 'production' && !backend.durable) {
      unavailable(
        'Durable session revocation store is not configured; revocation fails closed in production rather than falling back to in-memory state.',
      );
    }
    const maxAttempts = options.maxAttempts ?? SESSION_REVOCATION_CAS_DEFAULT_MAX_ATTEMPTS;
    if (
      !Number.isSafeInteger(maxAttempts) ||
      maxAttempts < 1 ||
      maxAttempts > SESSION_REVOCATION_CAS_MAX_ATTEMPTS_LIMIT
    ) {
      unavailable('Session revocation CAS maxAttempts is out of bounds; refusing configuration.');
    }
    this.backend = backend;
    this.kind = backend.kind;
    this.durable = backend.durable;
    this.maxAttempts = maxAttempts;
    const now = options.nowSeconds;
    this.nowSeconds =
      typeof now === 'function' ? now : () => now ?? Math.floor(Date.now() / 1000);
  }

  private assertUid(uid: string): void {
    if (!uid || uid.length > UID_MAX_LENGTH) {
      unavailable('A bounded uid is required.');
    }
  }

  /** Validated clock: a broken injected clock must never write a record
   * that later reads would refuse as corrupt. */
  private now(): number {
    const value = this.nowSeconds();
    if (!isEpochSeconds(value)) {
      unavailable('Session revocation clock is invalid; failing closed.');
    }
    return value;
  }

  private assertRevokedBefore(revokedBeforeSeconds: number): void {
    if (!isEpochSeconds(revokedBeforeSeconds)) {
      unavailable('A valid revocation timestamp is required.');
    }
    if (revokedBeforeSeconds > this.now() + SESSION_MAX_CLOCK_SKEW_SECONDS) {
      unavailable('Revocation timestamp is implausibly far in the future; refusing it.');
    }
  }

  private async readRecord(
    key: string,
    scope: SessionRevocationScope,
    uidHash: string | null,
  ): Promise<SessionRevocationEnvelope | null> {
    let raw: unknown | null;
    try {
      raw = await this.backend.read(key);
    } catch {
      unavailable('Session revocation store read failed; failing closed.');
    }
    if (raw === null || raw === undefined) return null;
    const envelope = parseSessionRevocationEnvelope(raw);
    if (envelope.scope !== scope || envelope.uidHash !== uidHash) {
      unavailable('Stored session revocation record does not match its key; failing closed.');
    }
    return envelope;
  }

  /**
   * Monotonic CAS write for one record. Returns the effective stored
   * watermark for that record: the requested value, or the higher
   * existing/concurrent value when the request would move it backwards.
   */
  private async revokeRecord(
    key: string,
    scope: SessionRevocationScope,
    uidHash: string | null,
    revokedBeforeSeconds: number,
  ): Promise<number> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const existing = await this.readRecord(key, scope, uidHash);
      if (existing && existing.revokedBeforeSeconds >= revokedBeforeSeconds) {
        return existing.revokedBeforeSeconds;
      }
      if (existing && existing.version >= Number.MAX_SAFE_INTEGER) {
        unavailable('Session revocation record version exhausted; failing closed.');
      }
      const next = buildSessionRevocationEnvelope({
        scope,
        uidHash,
        revokedBeforeSeconds,
        version: (existing?.version ?? 0) + 1,
        updatedAtSeconds: this.now(),
      });
      let swapped: boolean;
      try {
        swapped = await this.backend.compareAndSwap(
          key,
          existing === null ? null : existing.version,
          structuredClone(next),
        );
      } catch {
        unavailable('Session revocation store write failed; failing closed.');
      }
      if (swapped === true) return revokedBeforeSeconds;
      // Conflict: a concurrent writer committed first. Re-read and retry;
      // the monotonic check above then observes their watermark.
    }
    unavailable('Session revocation store contention persisted; failing closed without writing.');
  }

  async getGlobalRevokedBeforeSeconds(): Promise<number | null> {
    const global = await this.readRecord(sessionRevocationGlobalKey(), 'global', null);
    return global?.revokedBeforeSeconds ?? null;
  }

  async getRevokedBeforeSeconds(uid: string): Promise<number | null> {
    this.assertUid(uid);
    const uidHash = sessionRevocationUidHash(uid);
    const [perUid, global] = await Promise.all([
      this.readRecord(sessionRevocationUidKey(uid), 'uid', uidHash),
      this.readRecord(sessionRevocationGlobalKey(), 'global', null),
    ]);
    const watermarks = [perUid?.revokedBeforeSeconds, global?.revokedBeforeSeconds].filter(
      (value): value is number => value !== undefined,
    );
    return watermarks.length === 0 ? null : Math.max(...watermarks);
  }

  async revokeSessionsIssuedBefore(uid: string, revokedBeforeSeconds: number): Promise<number> {
    this.assertUid(uid);
    this.assertRevokedBefore(revokedBeforeSeconds);
    const perUid = await this.revokeRecord(
      sessionRevocationUidKey(uid),
      'uid',
      sessionRevocationUidHash(uid),
      revokedBeforeSeconds,
    );
    // Effective watermark includes the global floor, matching reads. If
    // the global record is corrupt this throws after the per-uid write —
    // fail-closed reporting; the write itself is monotonic and a retry is
    // a no-op.
    const global = await this.getGlobalRevokedBeforeSeconds();
    return Math.max(perUid, global ?? 0);
  }

  /** Revoke every existing session for the uid, including this second's. */
  async revokeAllSessions(uid: string, nowSeconds: number): Promise<number> {
    if (!isEpochSeconds(nowSeconds)) {
      unavailable('A valid revocation timestamp is required.');
    }
    return this.revokeSessionsIssuedBefore(uid, nowSeconds + 1);
  }

  /** Revoke every existing session for every uid (global watermark). */
  async revokeAllUsersSessionsIssuedBefore(revokedBeforeSeconds: number): Promise<number> {
    this.assertRevokedBefore(revokedBeforeSeconds);
    return this.revokeRecord(sessionRevocationGlobalKey(), 'global', null, revokedBeforeSeconds);
  }

  /** Global variant of revokeAllSessions: kills this second's tokens too. */
  async revokeAllUsersSessions(nowSeconds: number): Promise<number> {
    if (!isEpochSeconds(nowSeconds)) {
      unavailable('A valid revocation timestamp is required.');
    }
    return this.revokeAllUsersSessionsIssuedBefore(nowSeconds + 1);
  }
}

/**
 * Wire a CAS-backed store into the session-revocation registry used by
 * checkSessionRevocation/entitlement gates. Construction happens before
 * registration, so a refused backend leaves the registry untouched and
 * the existing preview/in-memory defaults unchanged.
 */
export function registerCasSessionRevocationStore(
  backend: SessionRevocationCasBackend,
  options: CasSessionRevocationStoreOptions = {},
): CasSessionRevocationStore {
  const store = new CasSessionRevocationStore(backend, options);
  registerSessionRevocationStore(store);
  return store;
}
