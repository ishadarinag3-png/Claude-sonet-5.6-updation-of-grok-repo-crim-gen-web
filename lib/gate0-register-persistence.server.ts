import { createHash } from 'node:crypto';
import {
  GATE0_CLEARED_STATUS,
  GATE0_SOURCE_STATUSES,
  validateGate0Register,
  type Gate0PermittedMethod,
  type Gate0RegisterSummary,
  type Gate0SourceStatus,
} from './gate0-register.server';

/**
 * Durable CAS persistence interface for the Gate 0 source register
 * (lib/gate0-register.server.ts), mirroring
 * lib/owner-decisions-persistence.server.ts and
 * lib/privacy-disposition-persistence.server.ts: an injected backend
 * exposes `read` (raw unknown, never trusted) and `compareAndSwap`
 * (atomically write only if the current record version equals
 * `expectedVersion`, null = no record yet). A future owner-approved
 * durable adapter (e.g. a Firestore transaction) plugs in by
 * implementing Gate0RegisterCasBackend with kind 'durable' /
 * durable: true; callers that must not run on volatile state pass
 * `requireDurable: true`. There is no live store, default or fallback
 * backend, credential, environment lookup, network, rules deployment,
 * payment or external AI here.
 *
 * One envelope record per register: { schema, schemaVersion, version
 * (CAS revision, +1 per save), registerId, sources, checksum }.
 * Sources are stored sorted by opaque source id, so the canonical
 * serialisation — and therefore the SHA-256 checksum over every other
 * field, verified on every load — is deterministic regardless of
 * input order. Checksum is corruption detection, not a signature; it
 * carries no secret.
 *
 * Persistence creates no clearance and clears no source. Every save
 * and load re-runs the register validator in full: a `Cleared` claim
 * can only round-trip with complete evidence plus counsel and
 * owner/Sim sign-off references, exactly as the validator requires,
 * and even then it remains a claim whose authenticity sits with
 * counsel and the owner outside this code. `gate0Closed` and
 * `launchReady` are literally `false` in every output: Gate 0 stays
 * open and Level A stays 0 until a separate owner/counsel decision
 * recorded elsewhere. With no stored record, load returns null and
 * the summary is zero counts — no register is fabricated.
 *
 * Fail closed: missing/malformed backend, kind/durable mismatch,
 * requireDurable with a non-durable backend, corrupt records (unknown
 * fields, wrong schema tag/version, register mismatch, bad checksum,
 * sources failing register validation), backend errors and stale
 * expected versions all throw Gate0RegisterPersistenceError. Error
 * messages carry reason text only; source ids, evidence references,
 * hashes, stored values and backend text are never echoed.
 *
 * Monotonic preservation: there is no delete/remove method and
 * `deletionPerformed` is always false. A save must retain every
 * existing source id; a `Cleared`-claimed entry cannot regress to a
 * non-cleared status; and recorded evidence or sign-off references,
 * once present on any entry, cannot be dropped or silently swapped —
 * progression (adding evidence/sign-offs, adding a source, a status
 * change short of regressing a `Cleared` claim) is the only direction
 * this interface allows. Refreshing recorded evidence therefore needs
 * a future explicit supersede mechanism, not a silent overwrite.
 *
 * Save results and summaries are counts/status only (no source ids,
 * references or hashes). Every output is deeply frozen, and stored
 * sources are canonical copies, so mutating a caller's input after
 * save cannot alter the register.
 */

export const GATE0_REGISTER_PERSISTENCE_SCHEMA = 'clpa-gate0-source-register' as const;
export const GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION = 1;
const REGISTER_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const HASH_PATTERN = /^[a-f0-9]{64}$/;

export type Gate0RegisterPersistenceErrorCode =
  | 'UNAVAILABLE'
  | 'VERSION_CONFLICT'
  | 'CORRUPT_RECORD'
  | 'INVALID_INPUT';

export class Gate0RegisterPersistenceError extends Error {
  readonly code: Gate0RegisterPersistenceErrorCode;
  constructor(code: Gate0RegisterPersistenceErrorCode, message: string) {
    super(message);
    this.name = 'Gate0RegisterPersistenceError';
    this.code = code;
  }
}

/** Evidence shape exactly as the register validator requires it. */
export interface Gate0SourceEvidence {
  termsCaptureRef: string;
  termsSha256: string;
  robotsTxtPosition: string;
  capturedAt: string;
  capturedByRef: string;
  simReviewRef: string;
  permittedMethod: Gate0PermittedMethod;
  rateLimit: string;
  redistributionPosition: string;
  privacyDuties: string;
  writtenPermission: { required: boolean; reference?: string };
}

export interface Gate0SourceEntry {
  sourceId: string;
  status: Gate0SourceStatus;
  evidence?: Gate0SourceEvidence;
  counselSignOffRef?: string;
  ownerSignOffRef?: string;
}

export interface Gate0RegisterRecord {
  sources: readonly Gate0SourceEntry[];
}

export interface Gate0RegisterEnvelope {
  schema: typeof GATE0_REGISTER_PERSISTENCE_SCHEMA;
  schemaVersion: typeof GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION;
  /** CAS revision: 1 for the first save, +1 per save. */
  version: number;
  registerId: string;
  /** Validated sources, sorted by opaque source id. */
  sources: readonly Gate0SourceEntry[];
  /** SHA-256 hex over canonical JSON of every other field. */
  checksum: string;
}

export interface Gate0RegisterCasBackend {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: Gate0RegisterEnvelope,
  ): Promise<boolean>;
}

/** Counts/status only: no source ids, references or hashes. */
export interface Gate0RegisterPersistenceSummary extends Gate0RegisterSummary {
  /** Always false: persistence clears no source and closes no gate. */
  gate0Closed: false;
  launchReady: false;
}

export interface Gate0RegisterLoadedState {
  /** CAS version of the stored record. */
  version: number;
  record: Gate0RegisterRecord;
  summary: Gate0RegisterPersistenceSummary;
  gate0Closed: false;
  launchReady: false;
}

/** Counts/status only: no source ids or references leave a save. */
export interface Gate0RegisterSaveResult {
  status: 'saved';
  version: number;
  summary: Gate0RegisterPersistenceSummary;
  gate0Closed: false;
  launchReady: false;
  deletionPerformed: false;
}

function fail(code: Gate0RegisterPersistenceErrorCode, message: string): never {
  throw new Gate0RegisterPersistenceError(code, message);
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

function envelopeChecksum(fields: Omit<Gate0RegisterEnvelope, 'checksum'>): string {
  return createHash('sha256')
    .update(`clpa-gate0-register-envelope-v1\n${canonicalJson(fields)}`, 'utf8')
    .digest('hex');
}

export function gate0RegisterKey(registerId = 'default'): string {
  if (typeof registerId !== 'string' || !REGISTER_ID_PATTERN.test(registerId)) {
    fail('INVALID_INPUT', 'Gate 0 registerId is invalid; refusing configuration.');
  }
  return `gate0-source-register:v${GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION}:register:${registerId}`;
}

const EVIDENCE_TEXT_FIELDS = [
  'termsCaptureRef',
  'termsSha256',
  'robotsTxtPosition',
  'capturedAt',
  'capturedByRef',
  'simReviewRef',
  'permittedMethod',
  'rateLimit',
  'redistributionPosition',
  'privacyDuties',
] as const;

/**
 * Validate + canonicalise sources for storage: the register validator
 * must accept them in full (exact status vocabulary, complete-or-absent
 * evidence, sign-off rules, no unknown fields, no duplicates), then
 * each source is rebuilt as a frozen copy of only its recorded fields
 * and the list is sorted by source id. Any breach is an INVALID_INPUT
 * on save and a CORRUPT_RECORD on load; the caller picks the code.
 * Validator reasons are deliberately not echoed.
 */
function validatedSources(
  rawSources: unknown,
  code: 'INVALID_INPUT' | 'CORRUPT_RECORD',
): readonly Gate0SourceEntry[] {
  let snapshot: unknown;
  try { snapshot = snapshotPlain(rawSources); } catch {
    fail(code, 'Gate 0 sources could not be read; failing closed.');
  }
  rawSources = snapshot;
  if (!validateGate0Register({ sources: rawSources }).valid) {
    fail(
      code,
      'Gate 0 sources failed register validation (status vocabulary, complete evidence and sign-off rules only); failing closed.',
    );
  }
  const sources = (rawSources as Record<string, unknown>[]).map((source) => {
    const entry: Record<string, unknown> = {
      sourceId: source.sourceId,
      status: source.status,
    };
    if (source.evidence !== undefined) {
      const rawEvidence = source.evidence as Record<string, unknown>;
      const evidence: Record<string, unknown> = {};
      for (const field of EVIDENCE_TEXT_FIELDS) evidence[field] = rawEvidence[field];
      const permission = rawEvidence.writtenPermission as Record<string, unknown>;
      evidence.writtenPermission = Object.freeze(
        permission.reference === undefined
          ? { required: permission.required }
          : { required: permission.required, reference: permission.reference },
      );
      entry.evidence = Object.freeze(evidence);
    }
    if (source.counselSignOffRef !== undefined) {
      entry.counselSignOffRef = source.counselSignOffRef;
    }
    if (source.ownerSignOffRef !== undefined) {
      entry.ownerSignOffRef = source.ownerSignOffRef;
    }
    return Object.freeze(entry) as unknown as Gate0SourceEntry;
  });
  sources.sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0));
  return Object.freeze(sources);
}

function summarizeSources(
  sources: readonly Gate0SourceEntry[] | null,
): Gate0RegisterPersistenceSummary {
  if (sources === null) {
    const byStatus = {} as Record<Gate0SourceStatus, number>;
    for (const status of GATE0_SOURCE_STATUSES) byStatus[status] = 0;
    return Object.freeze({
      total: 0,
      byStatus: Object.freeze(byStatus),
      clearedClaimed: 0,
      withCompleteEvidence: 0,
      withCounselSignOff: 0,
      gate0Closed: false as const,
      launchReady: false as const,
    });
  }
  const { summary } = validateGate0Register({ sources });
  return Object.freeze({
    ...summary,
    byStatus: Object.freeze({ ...summary.byStatus }),
    gate0Closed: false as const,
    launchReady: false as const,
  });
}

export function buildGate0RegisterEnvelope(
  registerId: string,
  version: number,
  sources: readonly Gate0SourceEntry[],
): Gate0RegisterEnvelope {
  gate0RegisterKey(registerId); // validates registerId
  if (!Number.isSafeInteger(version) || version < 1) {
    fail('INVALID_INPUT', 'Gate 0 envelope version is invalid; refusing to build.');
  }
  const fields: Omit<Gate0RegisterEnvelope, 'checksum'> = {
    schema: GATE0_REGISTER_PERSISTENCE_SCHEMA,
    schemaVersion: GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION,
    version,
    registerId,
    sources: validatedSources(sources, 'INVALID_INPUT'),
  };
  return Object.freeze({ ...fields, checksum: envelopeChecksum(fields) });
}

const ENVELOPE_FIELDS: ReadonlySet<string> = new Set([
  'schema',
  'schemaVersion',
  'version',
  'registerId',
  'sources',
  'checksum',
]);

/**
 * Validate an untrusted stored value into an envelope, fail-closed:
 * exact field set, schema tag/version, register identity, SHA-256
 * checksum over the canonical serialisation, and full register
 * validation of every source. Messages name only the fault — never
 * stored values.
 */
export function parseGate0RegisterEnvelope(
  raw: unknown,
  expectedRegisterId?: string,
): Gate0RegisterEnvelope {
  const corrupt = (message: string): never => fail('CORRUPT_RECORD', message);
  let snapshot: unknown;
  try { snapshot = snapshotPlain(raw); } catch {
    corrupt('Stored Gate 0 register record could not be read; failing closed.');
  }
  if (!isRecord(snapshot)) corrupt('Stored Gate 0 register record is corrupt; failing closed.');
  const record = snapshot as Record<string, unknown>;
  if (!hasExactKeys(record, ENVELOPE_FIELDS)) {
    corrupt('Stored Gate 0 register record has unknown or missing fields; failing closed.');
  }
  if (record.schema !== GATE0_REGISTER_PERSISTENCE_SCHEMA) {
    corrupt('Stored Gate 0 register record has an unknown schema tag; failing closed.');
  }
  if (record.schemaVersion !== GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION) {
    corrupt('Stored Gate 0 register record has an unsupported schema version; failing closed.');
  }
  if (typeof record.registerId !== 'string' || !REGISTER_ID_PATTERN.test(record.registerId)) {
    corrupt('Stored Gate 0 register record identity is invalid; failing closed.');
  }
  if (expectedRegisterId !== undefined && record.registerId !== expectedRegisterId) {
    corrupt('Stored Gate 0 register record does not match its key; failing closed.');
  }
  if (!Number.isSafeInteger(record.version) || (record.version as number) < 1) {
    corrupt('Stored Gate 0 register record version is invalid; failing closed.');
  }
  if (typeof record.checksum !== 'string' || !HASH_PATTERN.test(record.checksum)) {
    corrupt('Stored Gate 0 register record checksum is invalid; failing closed.');
  }
  const sources = validatedSources(record.sources, 'CORRUPT_RECORD');
  const fields: Omit<Gate0RegisterEnvelope, 'checksum'> = {
    schema: GATE0_REGISTER_PERSISTENCE_SCHEMA,
    schemaVersion: GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION,
    version: record.version as number,
    registerId: record.registerId as string,
    sources,
  };
  if (envelopeChecksum(fields) !== record.checksum) {
    corrupt('Stored Gate 0 register record checksum does not match; failing closed.');
  }
  return Object.freeze({ ...fields, checksum: record.checksum as string });
}

/**
 * Development/test backend. CAS check-and-set is synchronous inside
 * the async method (atomic in-process). NOT durable, NOT shared;
 * callers that need durability pass requireDurable and this is
 * refused.
 */
export class InMemoryGate0RegisterCasBackend implements Gate0RegisterCasBackend {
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
    next: Gate0RegisterEnvelope,
  ): Promise<boolean> {
    if (typeof key !== 'string' || !key
      || (expectedVersion !== null
        && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1))) {
      return false;
    }
    let validated: Gate0RegisterEnvelope;
    try { validated = parseGate0RegisterEnvelope(next); } catch { return false; }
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

export interface CasGate0RegisterOptions {
  /** Record identity for separate registers. Default 'default'. */
  registerId?: string;
  /** Refuse a non-durable backend (production callers). Default false. */
  requireDurable?: boolean;
}

/**
 * Async Gate 0 register state over an injected CAS backend.
 * kind/durable delegate to the backend. There is no delete path and
 * saves are monotonic (see module header).
 */
export class CasGate0Register {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly backend: Gate0RegisterCasBackend;
  private readonly registerId: string;
  private readonly key: string;

  constructor(backend: Gate0RegisterCasBackend, options: CasGate0RegisterOptions = {}) {
    const snap = snapshotCasBackend<Gate0RegisterCasBackend>(
      backend, options, new Set(['registerId', 'requireDurable']), 'Gate 0 register',
    );
    options = snap.options as typeof options;
    backend = snap.backend;
    this.registerId = options.registerId ?? 'default';
    this.key = gate0RegisterKey(this.registerId); // validates registerId
    this.backend = backend;
    this.kind = backend.kind;
    this.durable = backend.durable;
  }

  /** Load + verify the stored envelope; null when no record exists yet. */
  private async loadEnvelope(): Promise<Gate0RegisterEnvelope | null> {
    let raw: unknown | null;
    try {
      raw = await this.backend.read(this.key);
    } catch {
      fail('UNAVAILABLE', 'Gate 0 register store read failed; failing closed.');
    }
    if (raw === undefined) {
      fail('UNAVAILABLE', 'Store read returned no value; failing closed.');
    }
    if (raw === null) return null;
    return parseGate0RegisterEnvelope(raw, this.registerId);
  }

  /**
   * Load the register, checksum-verified and re-validated. With no
   * stored record this is null — no register is fabricated and no
   * source is cleared. A corrupt record fails closed, never silently
   * reset to empty.
   */
  async loadState(): Promise<Gate0RegisterLoadedState | null> {
    const envelope = await this.loadEnvelope();
    if (envelope === null) return null;
    return Object.freeze({
      version: envelope.version,
      record: Object.freeze({ sources: envelope.sources }),
      summary: summarizeSources(envelope.sources),
      gate0Closed: false as const,
      launchReady: false as const,
    });
  }

  /** Counts/status-only summary; a corrupt record fails closed, never zeroed. */
  async summary(): Promise<Gate0RegisterPersistenceSummary> {
    const envelope = await this.loadEnvelope();
    return summarizeSources(envelope === null ? null : envelope.sources);
  }

  /**
   * Save the full register under version CAS. `expectedVersion` is
   * the version the caller loaded (null = no record yet); a stale
   * expectation, a lost CAS race, any source failing register
   * validation, or a save that would delete an existing source,
   * regress a `Cleared`-claimed entry, or drop/swap recorded
   * evidence or sign-off references fails closed and writes nothing.
   */
  async save(
    record: Gate0RegisterRecord,
    expectedVersion: number | null,
  ): Promise<Gate0RegisterSaveResult> {
    if (
      expectedVersion !== null &&
      (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    ) {
      fail('INVALID_INPUT', 'Gate 0 register expectedVersion must be null or a positive integer.');
    }
    let recordSnap: unknown;
    try { recordSnap = snapshotPlain(record); } catch {
      fail('INVALID_INPUT', 'Gate 0 register record could not be read; failing closed.');
    }
    record = recordSnap as Gate0RegisterRecord;
    if (!isRecord(record) || !hasExactKeys(record, new Set(['sources']))) {
      fail('INVALID_INPUT', 'Gate 0 register record shape is invalid; failing closed.');
    }
    const nextSources = validatedSources(record.sources, 'INVALID_INPUT');
    const existing = await this.loadEnvelope();
    const currentVersion = existing === null ? null : existing.version;
    if (currentVersion !== expectedVersion) {
      fail(
        'VERSION_CONFLICT',
        'Gate 0 register version conflict; re-load and retry. Nothing written.',
      );
    }
    if (existing !== null) {
      const nextById = new Map(nextSources.map((source) => [source.sourceId, source]));
      for (const prior of existing.sources) {
        const next = nextById.get(prior.sourceId);
        if (next === undefined) {
          fail(
            'INVALID_INPUT',
            'Gate 0 register save would delete an existing source; deletion is not permitted through this interface.',
          );
        }
        if (prior.status === GATE0_CLEARED_STATUS && next.status !== GATE0_CLEARED_STATUS) {
          fail(
            'INVALID_INPUT',
            'Gate 0 register save would regress a Cleared-claimed source; refusing.',
          );
        }
        if (
          prior.evidence !== undefined &&
          canonicalJson(next.evidence) !== canonicalJson(prior.evidence)
        ) {
          fail(
            'INVALID_INPUT',
            'Gate 0 register save would drop or swap recorded evidence; refusing.',
          );
        }
        if (
          (prior.counselSignOffRef !== undefined &&
            next.counselSignOffRef !== prior.counselSignOffRef) ||
          (prior.ownerSignOffRef !== undefined &&
            next.ownerSignOffRef !== prior.ownerSignOffRef)
        ) {
          fail(
            'INVALID_INPUT',
            'Gate 0 register save would drop or swap a recorded sign-off; refusing.',
          );
        }
      }
    }
    const envelope = buildGate0RegisterEnvelope(
      this.registerId,
      (currentVersion ?? 0) + 1,
      nextSources,
    );
    let swapped: boolean;
    try {
      swapped = await this.backend.compareAndSwap(
        this.key,
        currentVersion,
        structuredClone(envelope),
      );
    } catch {
      fail('UNAVAILABLE', 'Gate 0 register store write failed; failing closed.');
    }
    if (swapped !== true) {
      fail(
        'VERSION_CONFLICT',
        'Gate 0 register changed concurrently; re-load and retry. Nothing written.',
      );
    }
    return Object.freeze({
      status: 'saved' as const,
      version: envelope.version,
      summary: summarizeSources(envelope.sources),
      gate0Closed: false as const,
      launchReady: false as const,
      deletionPerformed: false as const,
    });
  }
}
