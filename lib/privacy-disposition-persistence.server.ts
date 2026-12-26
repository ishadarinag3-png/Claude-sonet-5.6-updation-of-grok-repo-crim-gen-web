import { createHash } from 'node:crypto';
import {
  summarizePrivacyDispositions,
  validatePrivacyDisposition,
  type PrivacyDispositionEntry,
  type PrivacyDispositionSummary,
} from './privacy-disposition.server';

/**
 * Durable CAS persistence interface for the privacy hold-out disposition
 * register (lib/privacy-disposition.server.ts), following the
 * injected-store pattern of lib/consent-retention-persistence.server.ts:
 * an injected backend exposes `read` (raw unknown, never trusted) and
 * `compareAndSwap` (atomically write only if the current record version
 * equals `expectedVersion`, null = no record yet). A future
 * owner-approved durable adapter (e.g. a Firestore transaction) plugs in
 * by implementing PrivacyDispositionCasBackend with kind 'durable' /
 * durable: true; callers that must not run on volatile state pass
 * `requireDurable: true`. No live backend, credential, environment
 * lookup, network, rules deployment, payment or external AI here;
 * Gate 0 stays open and clearance still caps at Level B.
 *
 * One envelope record per register: { schema, schemaVersion, version
 * (CAS revision, +1 per save), registerId, entries, checksum }. Entries
 * are stored sorted by opaque item id, so the canonical serialisation —
 * and therefore the SHA-256 checksum over every other field — is
 * deterministic regardless of input order. Checksum is corruption
 * detection, not a signature; it carries no secret.
 *
 * Fail closed: missing/malformed backend, kind/durable mismatch,
 * requireDurable with a non-durable backend, corrupt records (unknown
 * fields, wrong schema tag/version, register mismatch, bad checksum,
 * entries failing the register's replay validation), backend errors and
 * stale expected versions all throw PrivacyDispositionPersistenceError.
 * Error messages never echo item ids, stored values or backend text.
 *
 * Opaque ids only: every entry is validated by the register module
 * (exact field set, opaque item/reviewer ids, fixed role/reason
 * vocabulary, history replay), so raw personal-data fields (name,
 * email, …) or a forged cleared state can neither be saved nor loaded.
 * Persistence never upgrades a disposition: states round-trip exactly,
 * summaries keep levelA/officialVerified at 0, and no Level A or
 * official-verified status can be produced here.
 *
 * No deletion by construction: there is no delete/remove method, and
 * save is monotonic — it must retain every existing item id with its
 * history as an exact prefix, so items cannot be removed or rolled
 * back through this interface. `deletionPerformed` is always false.
 * Save results and summaries are counts/status only (no ids).
 */

export const PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA =
  'clpa-privacy-disposition-register' as const;
export const PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION = 1;
export const PRIVACY_DISPOSITION_DEFAULT_MAX_ENTRIES = 10_000;
const MAX_ENTRIES_LIMIT = 100_000;
const REGISTER_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const HASH_PATTERN = /^[a-f0-9]{64}$/;

export type PrivacyDispositionPersistenceErrorCode =
  | 'UNAVAILABLE'
  | 'VERSION_CONFLICT'
  | 'CORRUPT_RECORD'
  | 'INVALID_INPUT';

export class PrivacyDispositionPersistenceError extends Error {
  readonly code: PrivacyDispositionPersistenceErrorCode;
  constructor(code: PrivacyDispositionPersistenceErrorCode, message: string) {
    super(message);
    this.name = 'PrivacyDispositionPersistenceError';
    this.code = code;
  }
}

export interface PrivacyDispositionEnvelope {
  schema: typeof PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA;
  schemaVersion: typeof PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION;
  /** CAS revision: 1 for the first save, +1 per save. */
  version: number;
  registerId: string;
  /** Validated entries, sorted by opaque item id. */
  entries: PrivacyDispositionEntry[];
  /** SHA-256 hex over canonical JSON of every other field. */
  checksum: string;
}

export interface PrivacyDispositionCasBackend {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: PrivacyDispositionEnvelope,
  ): Promise<boolean>;
}

export interface PrivacyDispositionLoadedState {
  version: number;
  entries: PrivacyDispositionEntry[];
  summary: PrivacyDispositionSummary;
}

/** Counts/status only: no item ids leave a save. */
export interface PrivacyDispositionSaveResult {
  status: 'saved';
  version: number;
  summary: PrivacyDispositionSummary;
  deletionPerformed: false;
}

function fail(code: PrivacyDispositionPersistenceErrorCode, message: string): never {
  throw new PrivacyDispositionPersistenceError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Deep-snapshot plain data exactly once (each field read a single time),
 * so flipping getters cannot present one status/record to validation
 * and another to storage. Non-plain objects pass through untouched for
 * the validators to reject; cycles and throwing getters throw.
 */
function snapshotPlain(value: unknown, seen = new WeakSet<object>()): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new Error('cyclic value');
    seen.add(value);
    const out = value.map((item) => snapshotPlain(item, seen));
    seen.delete(value);
    return out;
  }
  if (isRecord(value)) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    if (seen.has(value)) throw new Error('cyclic value');
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = snapshotPlain(item, seen);
    seen.delete(value);
    return out;
  }
  return value;
}

/**
 * Snapshot + strictly validate an injected CAS backend and options
 * exactly once. Bogus kind, non-boolean/truthy-string durable or
 * requireDurable, unknown option fields and flipping getters are
 * refused; the returned backend calls the captured methods with the
 * original receiver, so later mutation cannot swap them.
 */
function snapshotCasBackend<B extends { kind: string; durable: boolean; read: unknown; compareAndSwap: unknown }>(
  backend: B,
  options: unknown,
  optionFields: ReadonlySet<string>,
  label: string,
): { backend: B; options: Record<string, unknown> } {
  let kind: unknown; let durable: unknown; let read: unknown; let compareAndSwap: unknown;
  let opts: Record<string, unknown>;
  try {
    if (!backend || (typeof backend !== 'object' && typeof backend !== 'function')) {
      fail('UNAVAILABLE', `A ${label} CAS backend must be injected; no local fallback exists. Failing closed.`);
    }
    const b = backend as Record<string, unknown>;
    kind = b.kind; durable = b.durable; read = b.read; compareAndSwap = b.compareAndSwap;
    if (options === undefined) opts = {};
    else if (!isRecord(options)) {
      fail('INVALID_INPUT', `${label} options are invalid; refusing configuration.`);
    } else opts = { ...options };
  } catch (e) {
    if (e instanceof Error && e.name.endsWith('PersistenceError')) throw e;
    fail('UNAVAILABLE', `${label} backend/options could not be read; failing closed.`);
  }
  if (typeof read !== 'function' || typeof compareAndSwap !== 'function') {
    fail('UNAVAILABLE', `A ${label} CAS backend must be injected; no local fallback exists. Failing closed.`);
  }
  if ((kind !== 'durable' && kind !== 'in-memory') || typeof durable !== 'boolean') {
    fail('INVALID_INPUT', `${label} backend kind/durable declaration is malformed; refusing it.`);
  }
  if ((kind === 'durable') !== durable) {
    fail('UNAVAILABLE', `${label} backend kind/durable declaration is inconsistent; refusing it.`);
  }
  for (const key of Object.keys(opts!)) {
    if (!optionFields.has(key)) {
      fail('INVALID_INPUT', `${label} options have unknown fields; refusing configuration.`);
    }
  }
  if (opts!.requireDurable !== undefined && typeof opts!.requireDurable !== 'boolean') {
    fail('INVALID_INPUT', `${label} requireDurable must be a boolean; refusing configuration.`);
  }
  if (opts!.requireDurable === true && durable !== true) {
    fail('UNAVAILABLE', `Durable ${label} store is required but not configured; failing closed rather than falling back to in-memory state.`);
  }
  const captured = {
    kind, durable,
    read: (key: string) => (read as Function).call(backend, key),
    compareAndSwap: (key: string, expected: number | null, next: unknown) =>
      (compareAndSwap as Function).call(backend, key, expected, next),
  };
  return { backend: captured as B, options: opts! };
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

function envelopeChecksum(fields: Omit<PrivacyDispositionEnvelope, 'checksum'>): string {
  return createHash('sha256')
    .update(`clpa-privacy-disposition-envelope-v1\n${canonicalJson(fields)}`, 'utf8')
    .digest('hex');
}

export function privacyDispositionRegisterKey(registerId = 'default'): string {
  if (typeof registerId !== 'string' || !REGISTER_ID_PATTERN.test(registerId)) {
    fail('INVALID_INPUT', 'Privacy disposition registerId is invalid; refusing configuration.');
  }
  return `privacy-disposition-register:v${PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION}:register:${registerId}`;
}

/**
 * Validate + canonicalise entries for storage. Any register-rule breach
 * (unknown/personal-data field, non-opaque id, duplicate item, history
 * that does not replay) is an INVALID_INPUT on save and a
 * CORRUPT_RECORD on load; the caller picks the code.
 */
function validatedSortedEntries(
  rawEntries: unknown,
  code: 'INVALID_INPUT' | 'CORRUPT_RECORD',
): PrivacyDispositionEntry[] {
  try { rawEntries = snapshotPlain(rawEntries); } catch {
    fail(code, 'Privacy disposition entries could not be read; failing closed.');
  }
  if (!Array.isArray(rawEntries)) {
    fail(code, 'Privacy disposition entries must be an array; failing closed.');
  }
  let entries: PrivacyDispositionEntry[];
  try {
    entries = (rawEntries as unknown[]).map((entry) => validatePrivacyDisposition(entry));
    summarizePrivacyDispositions(entries); // duplicate item ids fail here
  } catch {
    fail(
      code,
      'Privacy disposition entries failed register validation (opaque ids, fixed vocabulary, replayable history only); failing closed.',
    );
  }
  return entries!.sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
}

export function buildPrivacyDispositionEnvelope(
  registerId: string,
  version: number,
  entries: readonly PrivacyDispositionEntry[],
): PrivacyDispositionEnvelope {
  privacyDispositionRegisterKey(registerId); // validates registerId
  if (!Number.isSafeInteger(version) || version < 1) {
    fail('INVALID_INPUT', 'Privacy disposition envelope version is invalid; refusing to build.');
  }
  const fields: Omit<PrivacyDispositionEnvelope, 'checksum'> = {
    schema: PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA,
    schemaVersion: PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION,
    version,
    registerId,
    entries: validatedSortedEntries(entries, 'INVALID_INPUT'),
  };
  return { ...fields, checksum: envelopeChecksum(fields) };
}

const ENVELOPE_FIELDS: ReadonlySet<string> = new Set([
  'schema', 'schemaVersion', 'version', 'registerId', 'entries', 'checksum',
]);

/**
 * Validate an untrusted stored value into an envelope, fail-closed:
 * exact field set, schema tag/version, register identity, checksum over
 * the canonical serialisation, and full register replay validation of
 * every entry. Messages name only the fault — never stored values.
 */
export function parsePrivacyDispositionEnvelope(
  raw: unknown,
  expectedRegisterId?: string,
): PrivacyDispositionEnvelope {
  const corrupt = (message: string): never => fail('CORRUPT_RECORD', message);
  let snapshot: unknown;
  try { snapshot = snapshotPlain(raw); } catch {
    corrupt('Stored privacy disposition record could not be read; failing closed.');
  }
  if (!isRecord(snapshot)) corrupt('Stored privacy disposition record is corrupt; failing closed.');
  const record = snapshot as Record<string, unknown>;
  if (Object.keys(record).length !== ENVELOPE_FIELDS.size) {
    corrupt('Stored privacy disposition record has unknown or missing fields; failing closed.');
  }
  for (const field of Object.keys(record)) {
    if (!ENVELOPE_FIELDS.has(field)) {
      corrupt('Stored privacy disposition record has unknown fields; failing closed.');
    }
  }
  if (record.schema !== PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA) {
    corrupt('Stored privacy disposition record has an unknown schema tag; failing closed.');
  }
  if (record.schemaVersion !== PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION) {
    corrupt('Stored privacy disposition record has an unsupported schema version; failing closed.');
  }
  if (typeof record.registerId !== 'string' || !REGISTER_ID_PATTERN.test(record.registerId)) {
    corrupt('Stored privacy disposition record identity is invalid; failing closed.');
  }
  if (expectedRegisterId !== undefined && record.registerId !== expectedRegisterId) {
    corrupt('Stored privacy disposition record does not match its key; failing closed.');
  }
  if (!Number.isSafeInteger(record.version) || (record.version as number) < 1) {
    corrupt('Stored privacy disposition record version is invalid; failing closed.');
  }
  if (typeof record.checksum !== 'string' || !HASH_PATTERN.test(record.checksum)) {
    corrupt('Stored privacy disposition record checksum is invalid; failing closed.');
  }
  const entries = validatedSortedEntries(record.entries, 'CORRUPT_RECORD');
  const fields: Omit<PrivacyDispositionEnvelope, 'checksum'> = {
    schema: PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA,
    schemaVersion: PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION,
    version: record.version as number,
    registerId: record.registerId as string,
    entries,
  };
  if (envelopeChecksum(fields) !== record.checksum) {
    corrupt('Stored privacy disposition record checksum does not match; failing closed.');
  }
  return { ...fields, checksum: record.checksum as string };
}

/**
 * Development/test backend. CAS check-and-set is synchronous inside the
 * async method (atomic in-process). NOT durable, NOT shared; callers
 * that need durability pass requireDurable and this is refused.
 */
export class InMemoryPrivacyDispositionCasBackend implements PrivacyDispositionCasBackend {
  readonly kind = 'in-memory' as const;
  readonly durable = false;
  private readonly records = new Map<string, unknown>();

  /** Dev/test seeding of a raw stored value (including corrupt fixtures). */
  seedRawForTests(key: string, raw: unknown): void {
    if (typeof key !== 'string' || !key) fail('INVALID_INPUT', 'Store key is invalid; refusing.');
    this.records.set(key, structuredClone(raw));
  }

  async read(key: string): Promise<unknown | null> {
    if (typeof key !== 'string' || !key) fail('INVALID_INPUT', 'Store key is invalid; refusing.');
    const raw = this.records.get(key);
    return raw === undefined ? null : structuredClone(raw);
  }

  async compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: PrivacyDispositionEnvelope,
  ): Promise<boolean> {
    if (typeof key !== 'string' || !key
      || (expectedVersion !== null
        && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1))) {
      return false;
    }
    let validated: PrivacyDispositionEnvelope;
    try { validated = parsePrivacyDispositionEnvelope(next); } catch { return false; }
    if (validated.version !== (expectedVersion ?? 0) + 1) return false;
    const current = this.records.get(key);
    const currentVersion =
      isRecord(current) && Number.isSafeInteger(current.version)
        ? (current.version as number)
        : null;
    if (current === undefined ? expectedVersion !== null : currentVersion !== expectedVersion) {
      return false;
    }
    this.records.set(key, structuredClone(validated));
    return true;
  }
}

export interface CasPrivacyDispositionRegisterOptions {
  /** Record identity for separate registers. Default 'default'. */
  registerId?: string;
  /** Entry cap; saves/loads fail closed beyond it. Default 10,000. */
  maxEntries?: number;
  /** Refuse a non-durable backend (production callers). Default false. */
  requireDurable?: boolean;
}

/**
 * Async privacy-disposition register state over an injected CAS
 * backend. kind/durable delegate to the backend. There is no delete
 * path and saves are monotonic (see module header).
 */
export class CasPrivacyDispositionRegister {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly backend: PrivacyDispositionCasBackend;
  private readonly registerId: string;
  private readonly key: string;
  private readonly maxEntries: number;

  constructor(
    backend: PrivacyDispositionCasBackend,
    options: CasPrivacyDispositionRegisterOptions = {},
  ) {
    const snap = snapshotCasBackend<PrivacyDispositionCasBackend>(
      backend, options, new Set(['registerId', 'maxEntries', 'requireDurable']), 'Privacy disposition',
    );
    options = snap.options as typeof options;
    backend = snap.backend;
    const maxEntries = options.maxEntries ?? PRIVACY_DISPOSITION_DEFAULT_MAX_ENTRIES;
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > MAX_ENTRIES_LIMIT) {
      fail('INVALID_INPUT', 'Privacy disposition maxEntries is out of bounds; refusing configuration.');
    }
    this.registerId = options.registerId ?? 'default';
    this.key = privacyDispositionRegisterKey(this.registerId); // validates registerId
    this.backend = backend;
    this.kind = backend.kind;
    this.durable = backend.durable;
    this.maxEntries = maxEntries;
  }

  /** Load + verify the stored envelope; null when no record exists yet. */
  private async loadEnvelope(): Promise<PrivacyDispositionEnvelope | null> {
    let raw: unknown | null;
    try {
      raw = await this.backend.read(this.key);
    } catch {
      fail('UNAVAILABLE', 'Privacy disposition store read failed; failing closed.');
    }
    if (raw === undefined) {
      fail('UNAVAILABLE', 'Store read returned no value; failing closed.');
    }
    if (raw === null) return null;
    const envelope = parsePrivacyDispositionEnvelope(raw, this.registerId);
    if (envelope.entries.length > this.maxEntries) {
      fail('CORRUPT_RECORD', 'Stored privacy disposition register exceeds the configured cap; failing closed.');
    }
    return envelope;
  }

  async loadState(): Promise<PrivacyDispositionLoadedState | null> {
    const envelope = await this.loadEnvelope();
    if (envelope === null) return null;
    return {
      version: envelope.version,
      entries: structuredClone(envelope.entries),
      summary: summarizePrivacyDispositions(envelope.entries),
    };
  }

  /** Counts-only summary; a corrupt record fails closed, never zeroed. */
  async summary(): Promise<PrivacyDispositionSummary> {
    const envelope = await this.loadEnvelope();
    return summarizePrivacyDispositions(envelope?.entries ?? []);
  }

  /**
   * Save the full register state under version CAS. `expectedVersion`
   * is the version the caller loaded (null = no record yet); a stale
   * expectation, a lost CAS race, any entry failing register
   * validation, or a save that would remove/roll back an existing item
   * fails closed and writes nothing.
   */
  async save(
    entries: readonly PrivacyDispositionEntry[],
    expectedVersion: number | null,
  ): Promise<PrivacyDispositionSaveResult> {
    if (
      expectedVersion !== null &&
      (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    ) {
      fail('INVALID_INPUT', 'Privacy disposition expectedVersion must be null or a positive integer.');
    }
    const nextEntries = validatedSortedEntries(entries, 'INVALID_INPUT');
    if (nextEntries.length > this.maxEntries) {
      fail('INVALID_INPUT', 'Privacy disposition register is at its configured cap; refusing save.');
    }
    const existing = await this.loadEnvelope();
    const currentVersion = existing === null ? null : existing.version;
    if (currentVersion !== expectedVersion) {
      fail('VERSION_CONFLICT', 'Privacy disposition register version conflict; re-load and retry. Nothing written.');
    }
    if (existing !== null) {
      const nextById = new Map(nextEntries.map((entry) => [entry.itemId, entry]));
      for (const prior of existing.entries) {
        const next = nextById.get(prior.itemId);
        if (next === undefined) {
          fail('INVALID_INPUT', 'Privacy disposition save would remove an existing item; deletion is not permitted through this interface.');
        }
        const prefix = next.history.slice(0, prior.history.length);
        if (
          next.version < prior.version ||
          JSON.stringify(prefix) !== JSON.stringify(prior.history)
        ) {
          fail('INVALID_INPUT', 'Privacy disposition save would roll back an existing item history; refusing.');
        }
      }
    }
    const envelope = buildPrivacyDispositionEnvelope(
      this.registerId,
      (currentVersion ?? 0) + 1,
      nextEntries,
    );
    let swapped: boolean;
    try {
      swapped = await this.backend.compareAndSwap(
        this.key,
        currentVersion,
        structuredClone(envelope),
      );
    } catch {
      fail('UNAVAILABLE', 'Privacy disposition store write failed; failing closed.');
    }
    if (swapped !== true) {
      fail('VERSION_CONFLICT', 'Privacy disposition register changed concurrently; re-load and retry. Nothing written.');
    }
    return {
      status: 'saved',
      version: envelope.version,
      summary: summarizePrivacyDispositions(envelope.entries),
      deletionPerformed: false,
    };
  }
}
