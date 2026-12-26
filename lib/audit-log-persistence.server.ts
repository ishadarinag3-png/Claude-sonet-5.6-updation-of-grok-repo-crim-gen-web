import { createHash } from 'node:crypto';
import {
  AUDIT_LOG_GENESIS_HASH,
  AuditLogUnavailableError,
  appendAuditEntry,
  verifyAuditChain,
  type AuditLogEntry,
  type AuditLogEntryInput,
  type AuditLogStore,
} from './audit-log.server';

/**
 * Durable CAS persistence for the tamper-evident audit hash chain
 * (lib/audit-log.server.ts), following the injected-store pattern of
 * session-revocation / billing-state persistence: an injected backend
 * exposes `read` (raw unknown, never trusted) and `compareAndSwap`
 * (atomically write only if the current record version equals
 * `expectedVersion`, null = no record yet). A future owner-approved
 * durable adapter (e.g. a Firestore transaction) plugs in by
 * implementing AuditLogCasBackend with kind 'durable' / durable: true
 * and is then accepted by resolveAuditLogStore in production. No live
 * backend, credential, rules deployment, payment or external AI here.
 *
 * One envelope record per chain: { schemaVersion, version (CAS
 * revision, == entries.length), chainId, headHash, entries, checksum }.
 * A single record makes append atomic under one CAS — the head check
 * is the version/headHash read before the swap, so concurrent writers
 * cannot fork the chain: the loser gets a conflict, re-reads, verifies
 * and re-appends on the new head (bounded retries). Trade-off: the
 * whole chain is rewritten per append, so maxEntries caps a chain and
 * appends fail closed at the cap rather than truncating history;
 * segmenting/checkpoint rotation is a later owner-policy decision
 * (AUDIT_LOG_POLICY retention/anchoring is still preview, unapproved).
 *
 * Fail closed: missing/malformed backend, kind/durable mismatch,
 * production with a non-durable backend, corrupt records (unknown
 * fields anywhere, bad checksum, version/headHash/length mismatch,
 * entries failing verifyAuditChain on load), backend errors and
 * persistent CAS contention all throw AuditLogUnavailableError (503).
 * Checksum is SHA-256 over canonical JSON of every other field —
 * corruption detection, not a signature; it carries no secret.
 *
 * Privacy: entries are built only via appendAuditEntry, so the raw
 * actorRef is never stored (fingerprint only) and summary/metadata are
 * redacted before hashing/storage. Error messages never echo stored
 * values, actor refs or backend error text.
 */

export const AUDIT_LOG_PERSISTENCE_SCHEMA_VERSION = 1;
export const AUDIT_LOG_CAS_DEFAULT_MAX_ATTEMPTS = 32;
export const AUDIT_LOG_DEFAULT_MAX_ENTRIES = 10_000;
const MAX_ATTEMPTS_LIMIT = 1_000;
const MAX_ENTRIES_LIMIT = 100_000;
const CHAIN_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const HASH_PATTERN = /^[a-f0-9]{64}$/;

export interface AuditLogEnvelope {
  schemaVersion: typeof AUDIT_LOG_PERSISTENCE_SCHEMA_VERSION;
  /** CAS revision: 1 for the first append, +1 per append (== entries.length). */
  version: number;
  chainId: string;
  headHash: string;
  entries: AuditLogEntry[];
  /** SHA-256 hex over canonical JSON of every other field. */
  checksum: string;
}

export interface AuditLogCasBackend {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: AuditLogEnvelope,
  ): Promise<boolean>;
}

function unavailable(message: string): never {
  throw new AuditLogUnavailableError(message);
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

function envelopeChecksum(fields: Omit<AuditLogEnvelope, 'checksum'>): string {
  return createHash('sha256')
    .update(`clpa-audit-envelope-v1\n${canonicalJson(fields)}`, 'utf8')
    .digest('hex');
}

export function auditLogChainKey(chainId = 'default'): string {
  if (!CHAIN_ID_PATTERN.test(chainId)) {
    unavailable('Audit log chainId is invalid; refusing configuration.');
  }
  return `audit-log:v${AUDIT_LOG_PERSISTENCE_SCHEMA_VERSION}:chain:${chainId}`;
}

export function buildAuditLogEnvelope(chainId: string, entries: AuditLogEntry[]): AuditLogEnvelope {
  const fields: Omit<AuditLogEnvelope, 'checksum'> = {
    schemaVersion: AUDIT_LOG_PERSISTENCE_SCHEMA_VERSION,
    version: entries.length,
    chainId,
    headHash: entries.length ? entries[entries.length - 1].entryHash : AUDIT_LOG_GENESIS_HASH,
    entries,
  };
  return { ...fields, checksum: envelopeChecksum(fields) };
}

const ENVELOPE_FIELDS: ReadonlySet<string> = new Set([
  'schemaVersion', 'version', 'chainId', 'headHash', 'entries', 'checksum',
]);
const ENTRY_FIELDS: ReadonlySet<string> = new Set([
  'version', 'seq', 'eventId', 'occurredAt', 'actorFingerprint', 'action',
  'entityType', 'entityId', 'outcome', 'summary', 'metadata', 'prevHash', 'entryHash',
]);

function parseEntry(raw: unknown): AuditLogEntry {
  if (!isRecord(raw)) unavailable('Stored audit log entry is corrupt; failing closed.');
  for (const field of Object.keys(raw)) {
    if (!ENTRY_FIELDS.has(field)) {
      unavailable('Stored audit log entry has unknown fields; failing closed.');
    }
  }
  const strings = ['eventId', 'occurredAt', 'actorFingerprint', 'action', 'entityType', 'entityId', 'summary', 'prevHash', 'entryHash'] as const;
  if (
    raw.version !== 1 ||
    !Number.isSafeInteger(raw.seq) ||
    strings.some((f) => typeof raw[f] !== 'string') ||
    !HASH_PATTERN.test(raw.actorFingerprint as string) ||
    (raw.outcome !== 'success' && raw.outcome !== 'denied' && raw.outcome !== 'failure') ||
    Number.isNaN(Date.parse(raw.occurredAt as string))
  ) {
    unavailable('Stored audit log entry is malformed; failing closed.');
  }
  return raw as unknown as AuditLogEntry;
}

/**
 * Validate an untrusted stored value into an envelope, fail-closed,
 * including full hash-chain verification. Messages name only the
 * fault — never stored values.
 */
export function parseAuditLogEnvelope(raw: unknown, expectedChainId?: string): AuditLogEnvelope {
  if (!isRecord(raw)) unavailable('Stored audit log record is corrupt; failing closed.');
  for (const field of Object.keys(raw)) {
    if (!ENVELOPE_FIELDS.has(field)) {
      unavailable('Stored audit log record has unknown fields; failing closed.');
    }
  }
  if (raw.schemaVersion !== AUDIT_LOG_PERSISTENCE_SCHEMA_VERSION) {
    unavailable('Stored audit log record has an unsupported schema version; failing closed.');
  }
  if (typeof raw.chainId !== 'string' || !CHAIN_ID_PATTERN.test(raw.chainId)) {
    unavailable('Stored audit log record chain identity is invalid; failing closed.');
  }
  if (expectedChainId !== undefined && raw.chainId !== expectedChainId) {
    unavailable('Stored audit log record does not match its key; failing closed.');
  }
  if (!Array.isArray(raw.entries)) {
    unavailable('Stored audit log record entries are corrupt; failing closed.');
  }
  if (!Number.isSafeInteger(raw.version) || raw.version !== raw.entries.length || raw.version < 1) {
    unavailable('Stored audit log record version does not match its length; failing closed.');
  }
  if (typeof raw.headHash !== 'string' || !HASH_PATTERN.test(raw.headHash)) {
    unavailable('Stored audit log record head hash is invalid; failing closed.');
  }
  if (typeof raw.checksum !== 'string' || !HASH_PATTERN.test(raw.checksum)) {
    unavailable('Stored audit log record checksum is invalid; failing closed.');
  }
  const entries = raw.entries.map(parseEntry);
  const fields: Omit<AuditLogEnvelope, 'checksum'> = {
    schemaVersion: AUDIT_LOG_PERSISTENCE_SCHEMA_VERSION,
    version: raw.version,
    chainId: raw.chainId,
    headHash: raw.headHash,
    entries,
  };
  if (envelopeChecksum(fields) !== raw.checksum) {
    unavailable('Stored audit log record checksum does not match; failing closed.');
  }
  const verification = verifyAuditChain(entries, {
    expectedHeadHash: raw.headHash,
    expectedLength: entries.length,
  });
  if (!verification.ok) {
    unavailable('Stored audit log chain verification failed (possible tampering); failing closed.');
  }
  return { ...fields, checksum: raw.checksum };
}

/**
 * Development/test backend. CAS check-and-set is synchronous inside the
 * async method (atomic in-process). NOT durable, NOT shared, refused in
 * production by CasAuditLogStore.
 */
export class InMemoryAuditLogCasBackend implements AuditLogCasBackend {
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
    next: AuditLogEnvelope,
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

export interface CasAuditLogStoreOptions {
  /** Bounded CAS retries per append. Default 32, range 1..1000. */
  maxAttempts?: number;
  /** Chain length cap; appends fail closed at the cap. Default 10000. */
  maxEntries?: number;
  /** Record identity for separate chains. Default 'default'. */
  chainId?: string;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
}

/**
 * AuditLogStore over an injected CAS backend. kind/durable delegate to
 * the backend, so resolveAuditLogStore's production guard works
 * unchanged: only a genuinely durable-declaring adapter is accepted.
 */
export class CasAuditLogStore implements AuditLogStore {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly backend: AuditLogCasBackend;
  private readonly maxAttempts: number;
  private readonly maxEntries: number;
  private readonly chainId: string;
  private readonly key: string;

  constructor(backend: AuditLogCasBackend, options: CasAuditLogStoreOptions = {}) {
    if (!backend || typeof backend.read !== 'function' || typeof backend.compareAndSwap !== 'function') {
      unavailable('An audit log CAS backend must be injected; no local fallback exists. Failing closed.');
    }
    if (
      (backend.kind !== 'durable' && backend.kind !== 'in-memory') ||
      typeof backend.durable !== 'boolean' ||
      (backend.kind === 'durable') !== backend.durable
    ) {
      unavailable('Audit log backend kind/durable declaration is inconsistent; refusing it.');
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
    if (nodeEnv === 'production' && !backend.durable) {
      unavailable(
        'Durable audit log store is not configured; audit log fails closed in production rather than falling back to in-memory state.',
      );
    }
    const maxAttempts = options.maxAttempts ?? AUDIT_LOG_CAS_DEFAULT_MAX_ATTEMPTS;
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ATTEMPTS_LIMIT) {
      unavailable('Audit log CAS maxAttempts is out of bounds; refusing configuration.');
    }
    const maxEntries = options.maxEntries ?? AUDIT_LOG_DEFAULT_MAX_ENTRIES;
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > MAX_ENTRIES_LIMIT) {
      unavailable('Audit log maxEntries is out of bounds; refusing configuration.');
    }
    this.chainId = options.chainId ?? 'default';
    this.key = auditLogChainKey(this.chainId); // validates chainId
    this.backend = backend;
    this.kind = backend.kind;
    this.durable = backend.durable;
    this.maxAttempts = maxAttempts;
    this.maxEntries = maxEntries;
  }

  /** Load + verify the stored chain; null when no record exists yet. */
  private async load(): Promise<AuditLogEnvelope | null> {
    let raw: unknown | null;
    try {
      raw = await this.backend.read(this.key);
    } catch {
      unavailable('Audit log store read failed; failing closed.');
    }
    if (raw === null || raw === undefined) return null;
    const envelope = parseAuditLogEnvelope(raw, this.chainId);
    if (envelope.entries.length > this.maxEntries) {
      unavailable('Stored audit log chain exceeds the configured cap; failing closed.');
    }
    return envelope;
  }

  async append(input: AuditLogEntryInput): Promise<AuditLogEntry> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const existing = await this.load();
      const chain = existing?.entries ?? [];
      if (chain.length >= this.maxEntries) {
        unavailable('Audit log chain is at its configured cap; refusing append rather than truncating history.');
      }
      // Validates input, redacts, fingerprints the actor and refuses to
      // extend an invalid chain. Duplicate/backdated/invalid inputs throw
      // as in the in-memory store (caller error, not store unavailability).
      const entry = appendAuditEntry(chain, input);
      const next = buildAuditLogEnvelope(this.chainId, [...chain, entry]);
      let swapped: boolean;
      try {
        swapped = await this.backend.compareAndSwap(
          this.key,
          existing === null ? null : existing.version,
          structuredClone(next),
        );
      } catch {
        unavailable('Audit log store write failed; failing closed.');
      }
      if (swapped === true) return structuredClone(entry);
      // CAS head conflict: a concurrent writer appended first. Re-read,
      // re-verify and re-append on the new head; never fork or overwrite.
    }
    unavailable('Audit log store contention persisted; failing closed without writing.');
  }

  async list(): Promise<AuditLogEntry[]> {
    const envelope = await this.load();
    return envelope ? structuredClone(envelope.entries) : [];
  }

  async headHash(): Promise<string> {
    const envelope = await this.load();
    return envelope ? envelope.headHash : AUDIT_LOG_GENESIS_HASH;
  }
}
