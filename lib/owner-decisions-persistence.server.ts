import { createHash } from 'node:crypto';
import {
  OWNER_DECISION_CATALOGUE,
  createOwnerDecisionRegister,
  type OwnerDecisionEntry,
  type OwnerDecisionRegister,
  type OwnerDecisionStatus,
} from './owner-decisions.server';

/**
 * Durable CAS persistence interface for the owner decision register
 * (lib/owner-decisions.server.ts), mirroring
 * lib/privacy-disposition-persistence.server.ts: an injected backend
 * exposes `read` (raw unknown, never trusted) and `compareAndSwap`
 * (atomically write only if the current record version equals
 * `expectedVersion`, null = no record yet). A future owner-approved
 * durable adapter (e.g. a Firestore transaction) plugs in by
 * implementing OwnerDecisionCasBackend with kind 'durable' /
 * durable: true; callers that must not run on volatile state pass
 * `requireDurable: true`. No live backend, credential, environment
 * lookup, network, rules deployment, payment or external AI here;
 * Gate 0 stays open and Level A stays 0.
 *
 * One envelope record per register: { schema, schemaVersion, version
 * (CAS revision, +1 per save), registerId, entries, checksum }.
 * Entries are stored in catalogue order, so the canonical
 * serialisation — and therefore the SHA-256 checksum over every other
 * field — is deterministic regardless of input order. Checksum is
 * corruption detection, not a signature; it carries no secret.
 *
 * Seeded default: with no stored record, load returns the register
 * module's seeded register — all ten owed decisions `pending`, no
 * record — with version null. Persistence never fabricates an owner
 * decision: a decided/deferred entry can only round-trip if it was
 * recorded through the register module's rules (declared option,
 * owner reference id, real calendar date), which load and save both
 * re-validate in full.
 *
 * Fail closed: missing/malformed backend, kind/durable mismatch,
 * requireDurable with a non-durable backend, corrupt records (unknown
 * fields, wrong schema tag/version, register mismatch, bad checksum,
 * entries that are not exactly the ten catalogue decisions with
 * catalogue category/blockingRefs and a status/record pair the
 * register module could have produced), backend errors and stale
 * expected versions all throw OwnerDecisionPersistenceError. Error
 * messages carry reason codes only; stored values, references and
 * backend text are never echoed.
 *
 * Recorded decisions are preserved: save is monotonic — a decision
 * with a recorded outcome (decided or deferred) cannot revert to
 * pending, its supersededCount cannot decrease, and changing its
 * record requires a supersededCount increment (the register module's
 * supersede transition). There is no delete/remove method and
 * `deletionPerformed` is always false.
 *
 * `launchGateClosed` is always false in every output: persisting a
 * decision closes no launch gate. Save results and summaries are
 * counts only (no decision ids, no owner references). Every output
 * is deeply frozen.
 */

export const OWNER_DECISION_PERSISTENCE_SCHEMA = 'clpa-owner-decision-register' as const;
export const OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION = 1;
const REGISTER_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const HASH_PATTERN = /^[a-f0-9]{64}$/;
// Same shape the register module requires for an owner reference id.
const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type OwnerDecisionPersistenceErrorCode =
  | 'UNAVAILABLE'
  | 'VERSION_CONFLICT'
  | 'CORRUPT_RECORD'
  | 'INVALID_INPUT';

export class OwnerDecisionPersistenceError extends Error {
  readonly code: OwnerDecisionPersistenceErrorCode;
  constructor(code: OwnerDecisionPersistenceErrorCode, message: string) {
    super(message);
    this.name = 'OwnerDecisionPersistenceError';
    this.code = code;
  }
}

export interface OwnerDecisionEnvelope {
  schema: typeof OWNER_DECISION_PERSISTENCE_SCHEMA;
  schemaVersion: typeof OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION;
  /** CAS revision: 1 for the first save, +1 per save. */
  version: number;
  registerId: string;
  /** Validated entries, in catalogue order. */
  entries: readonly OwnerDecisionEntry[];
  /** SHA-256 hex over canonical JSON of every other field. */
  checksum: string;
}

export interface OwnerDecisionCasBackend {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: OwnerDecisionEnvelope,
  ): Promise<boolean>;
}

/** Counts only: no decision ids or owner references. */
export interface OwnerDecisionPersistenceSummary {
  total: number;
  byStatus: Readonly<Record<OwnerDecisionStatus, number>>;
  /** Always false: persistence records decisions, it closes no gate. */
  launchGateClosed: false;
}

export interface OwnerDecisionLoadedState {
  /** CAS version, or null when no record exists yet (seeded default). */
  version: number | null;
  register: OwnerDecisionRegister;
  summary: OwnerDecisionPersistenceSummary;
}

/** Counts/status only: no decision ids or owner references leave a save. */
export interface OwnerDecisionSaveResult {
  status: 'saved';
  version: number;
  summary: OwnerDecisionPersistenceSummary;
  launchGateClosed: false;
  deletionPerformed: false;
}

function fail(code: OwnerDecisionPersistenceErrorCode, message: string): never {
  throw new OwnerDecisionPersistenceError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(record: Record<string, unknown>, fields: ReadonlySet<string>): boolean {
  const keys = Object.keys(record);
  return keys.length === fields.size && keys.every((key) => fields.has(key));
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

function envelopeChecksum(fields: Omit<OwnerDecisionEnvelope, 'checksum'>): string {
  return createHash('sha256')
    .update(`clpa-owner-decision-envelope-v1\n${canonicalJson(fields)}`, 'utf8')
    .digest('hex');
}

export function ownerDecisionRegisterKey(registerId = 'default'): string {
  if (typeof registerId !== 'string' || !REGISTER_ID_PATTERN.test(registerId)) {
    fail('INVALID_INPUT', 'Owner decision registerId is invalid; refusing configuration.');
  }
  return `owner-decision-register:v${OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION}:register:${registerId}`;
}

function isRealCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const ENTRY_FIELDS: ReadonlySet<string> = new Set([
  'decisionId',
  'category',
  'status',
  'blockingRefs',
  'record',
  'supersededCount',
]);
const RECORD_FIELDS: ReadonlySet<string> = new Set([
  'optionId',
  'ownerReferenceId',
  'decidedOn',
]);

/**
 * Validate + canonicalise entries for storage: exactly the ten
 * catalogue decisions (no missing, duplicate, unknown or extra
 * entries), catalogue category/blockingRefs, exact field sets (so no
 * free-text or personal-data field can ride along), and a
 * status/record pair the register module could have produced —
 * pending has no record and no supersessions; decided/deferred carry
 * a declared option whose disposition matches the status, a valid
 * owner reference id and a real calendar date. Any breach is an
 * INVALID_INPUT on save and a CORRUPT_RECORD on load; the caller
 * picks the code. Returns frozen entries in catalogue order.
 */
function validatedEntries(
  rawEntries: unknown,
  code: 'INVALID_INPUT' | 'CORRUPT_RECORD',
): readonly OwnerDecisionEntry[] {
  const reject = (): never =>
    fail(
      code,
      'Owner decision entries failed register validation (exactly the catalogue decisions, declared options, owner reference and date only); failing closed.',
    );
  try { rawEntries = snapshotPlain(rawEntries); } catch { reject(); }
  if (!Array.isArray(rawEntries) || rawEntries.length !== OWNER_DECISION_CATALOGUE.length) {
    reject();
  }
  const byId = new Map<string, Record<string, unknown>>();
  for (const raw of rawEntries as unknown[]) {
    if (!isRecord(raw) || !hasExactKeys(raw, ENTRY_FIELDS)) reject();
    const entry = raw as Record<string, unknown>;
    if (typeof entry.decisionId !== 'string' || byId.has(entry.decisionId)) reject();
    byId.set(entry.decisionId as string, entry);
  }
  const entries = OWNER_DECISION_CATALOGUE.map((definition) => {
    const entry = byId.get(definition.id);
    if (entry === undefined) reject();
    const e = entry as Record<string, unknown>;
    if (e.category !== definition.category) reject();
    if (
      !Array.isArray(e.blockingRefs) ||
      e.blockingRefs.length !== definition.blockingRefs.length ||
      e.blockingRefs.some((ref, i) => ref !== definition.blockingRefs[i])
    ) {
      reject();
    }
    if (!Number.isSafeInteger(e.supersededCount) || (e.supersededCount as number) < 0) {
      reject();
    }
    const supersededCount = e.supersededCount as number;
    if (e.status === 'pending') {
      if (e.record !== null || supersededCount !== 0) reject();
      return Object.freeze({
        decisionId: definition.id,
        category: definition.category,
        status: 'pending' as const,
        blockingRefs: Object.freeze([...definition.blockingRefs]),
        record: null,
        supersededCount,
      });
    }
    if (e.status !== 'decided' && e.status !== 'deferred') reject();
    if (!isRecord(e.record) || !hasExactKeys(e.record, RECORD_FIELDS)) reject();
    const record = e.record as Record<string, unknown>;
    const chosen = definition.options.find((o) => o.id === record.optionId);
    if (chosen === undefined || chosen.disposition !== e.status) reject();
    if (
      typeof record.ownerReferenceId !== 'string' ||
      !REFERENCE_PATTERN.test(record.ownerReferenceId)
    ) {
      reject();
    }
    if (!isRealCalendarDate(record.decidedOn)) reject();
    return Object.freeze({
      decisionId: definition.id,
      category: definition.category,
      status: e.status as OwnerDecisionStatus,
      blockingRefs: Object.freeze([...definition.blockingRefs]),
      record: Object.freeze({
        optionId: chosen!.id,
        ownerReferenceId: record.ownerReferenceId as string,
        decidedOn: record.decidedOn as string,
      }),
      supersededCount,
    });
  });
  return Object.freeze(entries);
}

/**
 * Validate a register offered for save: exact field set and
 * `launchGateClosed` false — a register claiming a closed gate can
 * neither be saved nor loaded through this interface.
 */
function validatedRegister(
  raw: unknown,
  code: 'INVALID_INPUT' | 'CORRUPT_RECORD',
): OwnerDecisionRegister {
  try { raw = snapshotPlain(raw); } catch {
    fail(code, 'Owner decision register could not be read; failing closed.');
  }
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, new Set(['entries', 'launchGateClosed'])) ||
    raw.launchGateClosed !== false
  ) {
    fail(code, 'Owner decision register shape is invalid; failing closed.');
  }
  return Object.freeze({
    entries: validatedEntries((raw as Record<string, unknown>).entries, code),
    launchGateClosed: false as const,
  });
}

function summarizeEntries(
  entries: readonly OwnerDecisionEntry[],
): OwnerDecisionPersistenceSummary {
  const byStatus: Record<OwnerDecisionStatus, number> = {
    pending: 0,
    decided: 0,
    deferred: 0,
  };
  for (const entry of entries) byStatus[entry.status] += 1;
  return Object.freeze({
    total: entries.length,
    byStatus: Object.freeze(byStatus),
    launchGateClosed: false as const,
  });
}

export function buildOwnerDecisionEnvelope(
  registerId: string,
  version: number,
  entries: readonly OwnerDecisionEntry[],
): OwnerDecisionEnvelope {
  ownerDecisionRegisterKey(registerId); // validates registerId
  if (!Number.isSafeInteger(version) || version < 1) {
    fail('INVALID_INPUT', 'Owner decision envelope version is invalid; refusing to build.');
  }
  const fields: Omit<OwnerDecisionEnvelope, 'checksum'> = {
    schema: OWNER_DECISION_PERSISTENCE_SCHEMA,
    schemaVersion: OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION,
    version,
    registerId,
    entries: validatedEntries(entries, 'INVALID_INPUT'),
  };
  return Object.freeze({ ...fields, checksum: envelopeChecksum(fields) });
}

const ENVELOPE_FIELDS: ReadonlySet<string> = new Set([
  'schema',
  'schemaVersion',
  'version',
  'registerId',
  'entries',
  'checksum',
]);

/**
 * Validate an untrusted stored value into an envelope, fail-closed:
 * exact field set, schema tag/version, register identity, checksum
 * over the canonical serialisation, and full register validation of
 * every entry. Messages name only the fault — never stored values.
 */
export function parseOwnerDecisionEnvelope(
  raw: unknown,
  expectedRegisterId?: string,
): OwnerDecisionEnvelope {
  const corrupt = (message: string): never => fail('CORRUPT_RECORD', message);
  let snapshot: unknown;
  try { snapshot = snapshotPlain(raw); } catch {
    corrupt('Stored owner decision record could not be read; failing closed.');
  }
  if (!isRecord(snapshot)) corrupt('Stored owner decision record is corrupt; failing closed.');
  const record = snapshot as Record<string, unknown>;
  if (!hasExactKeys(record, ENVELOPE_FIELDS)) {
    corrupt('Stored owner decision record has unknown or missing fields; failing closed.');
  }
  if (record.schema !== OWNER_DECISION_PERSISTENCE_SCHEMA) {
    corrupt('Stored owner decision record has an unknown schema tag; failing closed.');
  }
  if (record.schemaVersion !== OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION) {
    corrupt('Stored owner decision record has an unsupported schema version; failing closed.');
  }
  if (typeof record.registerId !== 'string' || !REGISTER_ID_PATTERN.test(record.registerId)) {
    corrupt('Stored owner decision record identity is invalid; failing closed.');
  }
  if (expectedRegisterId !== undefined && record.registerId !== expectedRegisterId) {
    corrupt('Stored owner decision record does not match its key; failing closed.');
  }
  if (!Number.isSafeInteger(record.version) || (record.version as number) < 1) {
    corrupt('Stored owner decision record version is invalid; failing closed.');
  }
  if (typeof record.checksum !== 'string' || !HASH_PATTERN.test(record.checksum)) {
    corrupt('Stored owner decision record checksum is invalid; failing closed.');
  }
  const entries = validatedEntries(record.entries, 'CORRUPT_RECORD');
  const fields: Omit<OwnerDecisionEnvelope, 'checksum'> = {
    schema: OWNER_DECISION_PERSISTENCE_SCHEMA,
    schemaVersion: OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION,
    version: record.version as number,
    registerId: record.registerId as string,
    entries,
  };
  if (envelopeChecksum(fields) !== record.checksum) {
    corrupt('Stored owner decision record checksum does not match; failing closed.');
  }
  return Object.freeze({ ...fields, checksum: record.checksum as string });
}

/**
 * Development/test backend. CAS check-and-set is synchronous inside
 * the async method (atomic in-process). NOT durable, NOT shared;
 * callers that need durability pass requireDurable and this is
 * refused.
 */
export class InMemoryOwnerDecisionCasBackend implements OwnerDecisionCasBackend {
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
    next: OwnerDecisionEnvelope,
  ): Promise<boolean> {
    if (typeof key !== 'string' || !key
      || (expectedVersion !== null
        && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1))) {
      return false;
    }
    let validated: OwnerDecisionEnvelope;
    try { validated = parseOwnerDecisionEnvelope(next); } catch { return false; }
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

export interface CasOwnerDecisionRegisterOptions {
  /** Record identity for separate registers. Default 'default'. */
  registerId?: string;
  /** Refuse a non-durable backend (production callers). Default false. */
  requireDurable?: boolean;
}

/**
 * Async owner-decision register state over an injected CAS backend.
 * kind/durable delegate to the backend. There is no delete path and
 * saves are monotonic (see module header).
 */
export class CasOwnerDecisionRegister {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly backend: OwnerDecisionCasBackend;
  private readonly registerId: string;
  private readonly key: string;

  constructor(backend: OwnerDecisionCasBackend, options: CasOwnerDecisionRegisterOptions = {}) {
    const snap = snapshotCasBackend<OwnerDecisionCasBackend>(
      backend, options, new Set(['registerId', 'requireDurable']), 'Owner decision',
    );
    options = snap.options as typeof options;
    backend = snap.backend;
    this.registerId = options.registerId ?? 'default';
    this.key = ownerDecisionRegisterKey(this.registerId); // validates registerId
    this.backend = backend;
    this.kind = backend.kind;
    this.durable = backend.durable;
  }

  /** Load + verify the stored envelope; null when no record exists yet. */
  private async loadEnvelope(): Promise<OwnerDecisionEnvelope | null> {
    let raw: unknown | null;
    try {
      raw = await this.backend.read(this.key);
    } catch {
      fail('UNAVAILABLE', 'Owner decision store read failed; failing closed.');
    }
    if (raw === undefined) {
      fail('UNAVAILABLE', 'Store read returned no value; failing closed.');
    }
    if (raw === null) return null;
    return parseOwnerDecisionEnvelope(raw, this.registerId);
  }

  /**
   * Load the register. With no stored record this is the seeded
   * default — all ten decisions pending, version null — never a
   * fabricated decision. A corrupt record fails closed, never
   * silently reset to pending.
   */
  async loadState(): Promise<OwnerDecisionLoadedState> {
    const envelope = await this.loadEnvelope();
    if (envelope === null) {
      const register = createOwnerDecisionRegister();
      return Object.freeze({
        version: null,
        register,
        summary: summarizeEntries(register.entries),
      });
    }
    const register: OwnerDecisionRegister = Object.freeze({
      entries: envelope.entries,
      launchGateClosed: false as const,
    });
    return Object.freeze({
      version: envelope.version,
      register,
      summary: summarizeEntries(envelope.entries),
    });
  }

  /** Counts-only summary; a corrupt record fails closed, never zeroed. */
  async summary(): Promise<OwnerDecisionPersistenceSummary> {
    return (await this.loadState()).summary;
  }

  /**
   * Save the full register under version CAS. `expectedVersion` is
   * the version the caller loaded (null = no record yet); a stale
   * expectation, a lost CAS race, any entry failing register
   * validation, or a save that would revert a recorded decision to
   * pending, roll back its supersededCount, or change its record
   * without a supersession increment fails closed and writes nothing.
   */
  async save(
    register: OwnerDecisionRegister,
    expectedVersion: number | null,
  ): Promise<OwnerDecisionSaveResult> {
    if (expectedVersion !== null && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)) {
      fail('INVALID_INPUT', 'Owner decision expectedVersion must be null or a positive integer.');
    }
    const next = validatedRegister(register, 'INVALID_INPUT');
    const existing = await this.loadEnvelope();
    const currentVersion = existing === null ? null : existing.version;
    if (currentVersion !== expectedVersion) {
      fail(
        'VERSION_CONFLICT',
        'Owner decision register version conflict; re-load and retry. Nothing written.',
      );
    }
    if (existing !== null) {
      // Entries are catalogue-ordered on both sides, so index-aligned.
      for (let i = 0; i < existing.entries.length; i += 1) {
        const prior = existing.entries[i] as OwnerDecisionEntry;
        const entry = next.entries[i] as OwnerDecisionEntry;
        if (prior.record === null) continue;
        if (entry.record === null) {
          fail(
            'INVALID_INPUT',
            'Owner decision save would revert a recorded decision to pending; refusing.',
          );
        }
        if (entry.supersededCount < prior.supersededCount) {
          fail(
            'INVALID_INPUT',
            'Owner decision save would roll back a superseded count; refusing.',
          );
        }
        const recordChanged =
          entry.record.optionId !== prior.record.optionId ||
          entry.record.ownerReferenceId !== prior.record.ownerReferenceId ||
          entry.record.decidedOn !== prior.record.decidedOn;
        if (recordChanged && entry.supersededCount <= prior.supersededCount) {
          fail(
            'INVALID_INPUT',
            'Owner decision save would change a recorded decision without a supersession; refusing.',
          );
        }
      }
    }
    const envelope = buildOwnerDecisionEnvelope(
      this.registerId,
      (currentVersion ?? 0) + 1,
      next.entries,
    );
    let swapped: boolean;
    try {
      swapped = await this.backend.compareAndSwap(
        this.key,
        currentVersion,
        structuredClone(envelope),
      );
    } catch {
      fail('UNAVAILABLE', 'Owner decision store write failed; failing closed.');
    }
    if (swapped !== true) {
      fail(
        'VERSION_CONFLICT',
        'Owner decision register changed concurrently; re-load and retry. Nothing written.',
      );
    }
    return Object.freeze({
      status: 'saved' as const,
      version: envelope.version,
      summary: summarizeEntries(envelope.entries),
      launchGateClosed: false as const,
      deletionPerformed: false as const,
    });
  }
}
