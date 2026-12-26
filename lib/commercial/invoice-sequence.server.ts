import {
  formatSandboxCreditNoteNumber,
  formatSandboxInvoiceNumber,
} from './invoice-sandbox';

/**
 * Sandbox invoice / credit-note SEQUENCE allocation (server-only).
 *
 * Queued follow-up to ./invoice-sandbox: that module formats documents from
 * a caller-supplied sequence; this module allocates the sequence itself,
 * monotonically per series + financial-year key, through an injected
 * transactional store interface (compare-and-swap on a versioned record),
 * mirroring the fail-closed contract of ./durable-store.server.
 *
 * Hard boundaries:
 *  - SANDBOX ONLY. Every result is stamped `sandboxOnly: true`,
 *    `liveIssuance: false`, `taxAdvice: false` and document numbers keep
 *    the `SANDBOX-INV-` / `SANDBOX-CN-` prefixes. Nothing here issues a
 *    live tax invoice, calls a provider, takes a payment or files GST.
 *    GST rates, HSN/SAC codes, e-invoicing/IRN, the final live numbering
 *    format and series design remain owner + CA decisions before any
 *    live use. Payments remain OFF.
 *  - No local-counter fallback. In production only an injected durable
 *    store (`kind: 'durable'`, `durable: true`) is accepted; resolving or
 *    constructing an allocator over the in-memory store in production
 *    throws. The in-memory implementation is development/test only:
 *    per-instance, lost on restart, never durable enforcement.
 *  - Fail closed. Malformed options/env declarations (an env object
 *    without NODE_ENV resolves against process.env, never as
 *    non-production), bogus kind/durable store declarations (kind is
 *    allowlisted, durable must be boolean and consistent), store
 *    read/write failure (including non-boolean CAS results and
 *    undefined reads), a structurally corrupt stored record,
 *    persistent CAS contention and sequence exhaustion all throw
 *    without allocating. A corrupt record is never silently reset (that
 *    would reuse numbers); gaps are reported, never backfilled, and
 *    voided numbers are never reused because `nextSequence` only moves
 *    forward and entries are retained.
 *
 * A future durable adapter must implement read + compareAndSwap atomically
 * (transaction / conditional write on `version`) so concurrent instances
 * cannot duplicate a number; the allocator retries CAS conflicts a bounded
 * number of times, re-reading state each attempt. An optional idempotency
 * key makes a caller retry replay the original allocation instead of
 * burning a fresh number (which would otherwise surface as a gap).
 */

export type InvoiceSequenceSeries = 'invoice' | 'credit-note';
export type InvoiceSequenceEntryStatus = 'allocated' | 'issued' | 'void';

export type InvoiceSequenceErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_FINANCIAL_YEAR'
  | 'INVALID_TIMESTAMP'
  | 'NOT_ALLOCATED'
  | 'ILLEGAL_TRANSITION'
  | 'SEQUENCE_EXHAUSTED'
  | 'SEQUENCE_CONTENTION'
  | 'STORE_UNAVAILABLE'
  | 'STORE_CORRUPT';

export class InvoiceSequenceError extends Error {
  readonly code: InvoiceSequenceErrorCode;
  /** 503 for store/contention/exhaustion failures, 400 for bad requests. */
  readonly status: number;

  constructor(code: InvoiceSequenceErrorCode, message: string) {
    super(message);
    this.name = 'InvoiceSequenceError';
    this.code = code;
    this.status =
      code === 'STORE_UNAVAILABLE' ||
      code === 'STORE_CORRUPT' ||
      code === 'SEQUENCE_CONTENTION' ||
      code === 'SEQUENCE_EXHAUSTED'
        ? 503
        : 400;
  }
}

function fail(code: InvoiceSequenceErrorCode, message: string): never {
  throw new InvoiceSequenceError(code, message);
}

/** Aligns with the sequence bound enforced by ./invoice-sandbox formatting. */
export const INVOICE_SEQUENCE_MAX = 999_999_999;
const DEFAULT_MAX_ATTEMPTS = 100;
const MAX_ATTEMPTS_LIMIT = 1_000;
const IDEMPOTENCY_KEY_MAX_LENGTH = 128;
/** Cap on listed missing numbers so a corrupt/huge record cannot hang reporting. */
export const INVOICE_SEQUENCE_GAP_REPORT_LIMIT = 10_000;
const FINANCIAL_YEAR_PATTERN = /^(\d{4})-(\d{2})$/;

export interface InvoiceSequenceEntry {
  sequence: number;
  status: InvoiceSequenceEntryStatus;
  allocatedAt: string;
  issuedAt: string | null;
  voidedAt: string | null;
  idempotencyKey: string | null;
}

/**
 * Versioned record held by the store, one per series + financial-year key.
 * `nextSequence` is the next number to allocate (maxSequence + 1 means the
 * series is exhausted); entries are retained forever so voided/unissued
 * numbers stay visible and are never reused or backfilled.
 */
export interface InvoiceSequenceRecord {
  version: number;
  key: string;
  series: InvoiceSequenceSeries;
  financialYear: string;
  nextSequence: number;
  entries: InvoiceSequenceEntry[];
}

/**
 * Transactional store boundary. `read` returns the raw stored value
 * (unknown, so corruption is detected by the allocator, not trusted) or
 * null when no record exists. `compareAndSwap` must atomically write
 * `next` only if the current record version equals `expectedVersion`
 * (null = no record yet), returning whether the write happened.
 */
export interface InvoiceSequenceStore {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: InvoiceSequenceRecord,
  ): Promise<boolean>;
}

interface SandboxMarkers {
  sandboxOnly: true;
  liveIssuance: false;
  taxAdvice: false;
}

const MARKERS: SandboxMarkers = { sandboxOnly: true, liveIssuance: false, taxAdvice: false };

export interface InvoiceSequenceAllocation extends SandboxMarkers {
  series: InvoiceSequenceSeries;
  financialYear: string;
  key: string;
  sequence: number;
  documentNumber: string;
  status: InvoiceSequenceEntryStatus;
  allocatedAt: string;
  /** True when an idempotency key replayed an earlier allocation. */
  replayed: boolean;
}

export interface InvoiceSequenceTransition extends SandboxMarkers {
  series: InvoiceSequenceSeries;
  financialYear: string;
  key: string;
  sequence: number;
  documentNumber: string;
  status: InvoiceSequenceEntryStatus;
  at: string;
}

export interface InvoiceSequenceGapReport extends SandboxMarkers {
  series: InvoiceSequenceSeries;
  financialYear: string;
  key: string;
  highestAllocated: number;
  nextSequence: number;
  allocatedCount: number;
  issuedCount: number;
  /** Allocated but never marked issued (and not void): unexplained gaps. */
  unissuedSequences: readonly number[];
  /** Numbers below nextSequence with no entry at all: lost/never recorded.
   *  Capped at INVOICE_SEQUENCE_GAP_REPORT_LIMIT entries; see missingCount. */
  missingSequences: readonly number[];
  missingCount: number;
  missingTruncated: boolean;
  /** Explained gaps; retained and never reused. */
  voidedSequences: readonly number[];
  /** True when unissued or missing numbers exist. Voided alone is explained. */
  hasGaps: boolean;
}

export interface AllocateInvoiceSequenceInput {
  series: InvoiceSequenceSeries;
  /** Indian financial year label, e.g. "2026-27" (Apr 2026 - Mar 2027). */
  financialYear: string;
  /** Caller-supplied ISO timestamp (no clock access in this module). */
  allocatedAt: string;
  idempotencyKey?: string;
}

export interface InvoiceSequenceTransitionInput {
  series: InvoiceSequenceSeries;
  financialYear: string;
  sequence: number;
  at: string;
}

export interface InvoiceSequenceAllocator {
  /**
   * Store declaration stamped by createInvoiceSequenceAllocator /
   * resolveInvoiceSequenceAllocator. Optional only so foreign
   * implementations type-check; production consumers (the billing
   * coordinator) refuse an allocator that does not declare
   * kind: 'durable', durable: true.
   */
  readonly kind?: 'durable' | 'in-memory';
  readonly durable?: boolean;
  allocate(input: AllocateInvoiceSequenceInput): Promise<InvoiceSequenceAllocation>;
  markIssued(input: InvoiceSequenceTransitionInput): Promise<InvoiceSequenceTransition>;
  markVoid(input: InvoiceSequenceTransitionInput): Promise<InvoiceSequenceTransition>;
  gapReport(input: {
    series: InvoiceSequenceSeries;
    financialYear: string;
  }): Promise<InvoiceSequenceGapReport>;
}

export interface InvoiceSequenceAllocatorOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Series bound, 1..INVOICE_SEQUENCE_MAX. Defaults to the format bound. */
  maxSequence?: number;
  /** Bounded CAS retry attempts per operation, 1..1000. */
  maxAttempts?: number;
}

function validateSeries(series: InvoiceSequenceSeries): InvoiceSequenceSeries {
  if (series !== 'invoice' && series !== 'credit-note') {
    fail('INVALID_INPUT', "series must be 'invoice' or 'credit-note'");
  }
  return series;
}

function validateFinancialYear(financialYear: string): string {
  const match =
    typeof financialYear === 'string' ? FINANCIAL_YEAR_PATTERN.exec(financialYear) : null;
  if (!match) {
    fail('INVALID_FINANCIAL_YEAR', 'financialYear must be a label like "2026-27"');
  }
  const startYear = Number(match[1]);
  const endSuffix = Number(match[2]);
  if (startYear < 2000 || startYear > 2099 || endSuffix !== (startYear + 1) % 100) {
    fail(
      'INVALID_FINANCIAL_YEAR',
      'financialYear must name consecutive years, e.g. "2026-27"',
    );
  }
  return financialYear;
}

function validateTimestamp(value: string, field: string): number {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(ms)) {
    fail('INVALID_TIMESTAMP', `${field} must be a parseable ISO timestamp`);
  }
  return ms;
}

export function invoiceSequenceKey(
  series: InvoiceSequenceSeries,
  financialYear: string,
): string {
  return `sandbox-sequence:${validateSeries(series)}:${validateFinancialYear(financialYear)}`;
}

/**
 * Indian financial year (1 April - 31 March) containing a timestamp,
 * evaluated in IST (UTC+05:30, no daylight saving) so the rollover
 * instant is exact regardless of the host timezone.
 */
export function financialYearForTimestamp(timestamp: string): string {
  const ms = validateTimestamp(timestamp, 'timestamp');
  const ist = new Date(ms + (5 * 60 + 30) * 60 * 1000);
  const year = ist.getUTCFullYear();
  const startYear = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

function documentNumber(series: InvoiceSequenceSeries, sequence: number): string {
  return series === 'invoice'
    ? formatSandboxInvoiceNumber(sequence)
    : formatSandboxCreditNoteNumber(sequence);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function corrupt(message: string): never {
  return fail('STORE_CORRUPT', `stored invoice sequence record is corrupt: ${message}`);
}

/**
 * Resolve the effective NODE_ENV fail-closed: malformed options/env
 * declarations refuse with STORE_UNAVAILABLE instead of masking a
 * production process env, and an env object without NODE_ENV resolves
 * against process.env, never as non-production.
 */
function resolveNodeEnv(options: InvoiceSequenceAllocatorOptions): string | undefined {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    fail('STORE_UNAVAILABLE', 'invoice sequence allocator options are malformed; failing closed');
  }
  if (
    options.env !== undefined &&
    (!isRecord(options.env) ||
      (options.env.NODE_ENV !== undefined && typeof options.env.NODE_ENV !== 'string'))
  ) {
    fail('STORE_UNAVAILABLE', 'invoice sequence env declaration is malformed; failing closed');
  }
  return options.env?.NODE_ENV ?? process.env.NODE_ENV;
}

/**
 * A store declaration must be exact in every environment: kind is
 * allowlisted, durable is boolean, and the two must agree. A truthy
 * non-boolean durable (e.g. 'yes') on a 'durable' kind previously
 * passed the production check.
 */
function assertStoreDeclaration(store: InvoiceSequenceStore): void {
  if (
    !store ||
    typeof store !== 'object' ||
    typeof store.read !== 'function' ||
    typeof store.compareAndSwap !== 'function'
  ) {
    fail('STORE_UNAVAILABLE', 'an invoice sequence store must be injected; no local fallback exists');
  }
  if (
    (store.kind !== 'durable' && store.kind !== 'in-memory') ||
    typeof store.durable !== 'boolean' ||
    (store.kind === 'durable') !== store.durable
  ) {
    fail(
      'STORE_UNAVAILABLE',
      'invoice sequence store kind/durable declaration is inconsistent; refusing it',
    );
  }
}

/**
 * Structural validation of a raw stored record. Anything unexpected fails
 * closed as STORE_CORRUPT; the record is never repaired or reset here.
 * Missing numbers below nextSequence are NOT corruption: they are gaps,
 * surfaced by gapReport and never backfilled.
 */
function validateRecord(
  raw: unknown,
  series: InvoiceSequenceSeries,
  financialYear: string,
  key: string,
  maxSequence: number,
): InvoiceSequenceRecord {
  if (!isRecord(raw)) corrupt('not an object');
  const { version, nextSequence, entries } = raw;
  if (!Number.isSafeInteger(version) || (version as number) < 1) {
    corrupt('version must be a positive integer');
  }
  if (raw.key !== key || raw.series !== series || raw.financialYear !== financialYear) {
    corrupt('key/series/financialYear do not match the requested series');
  }
  if (
    !Number.isSafeInteger(nextSequence) ||
    (nextSequence as number) < 1 ||
    (nextSequence as number) > maxSequence + 1
  ) {
    corrupt('nextSequence is outside the sequence bounds');
  }
  if (!Array.isArray(entries)) corrupt('entries must be an array');
  const seenSequences = new Set<number>();
  const seenIdempotencyKeys = new Set<string>();
  let previous = 0;
  const checkedEntries: InvoiceSequenceEntry[] = entries.map((entry, index) => {
    const where = `entries[${index}]`;
    if (!isRecord(entry)) corrupt(`${where} is not an object`);
    const { sequence, status, allocatedAt, issuedAt, voidedAt, idempotencyKey } = entry;
    if (
      !Number.isSafeInteger(sequence) ||
      (sequence as number) < 1 ||
      (sequence as number) > maxSequence ||
      (sequence as number) >= (nextSequence as number)
    ) {
      corrupt(`${where}.sequence is outside the allocated range`);
    }
    if (seenSequences.has(sequence as number)) corrupt(`duplicate sequence ${sequence}`);
    if ((sequence as number) <= previous) corrupt('entries are not in ascending order');
    seenSequences.add(sequence as number);
    previous = sequence as number;
    if (status !== 'allocated' && status !== 'issued' && status !== 'void') {
      corrupt(`${where}.status is unknown`);
    }
    if (typeof allocatedAt !== 'string' || !Number.isFinite(Date.parse(allocatedAt))) {
      corrupt(`${where}.allocatedAt is not a valid timestamp`);
    }
    for (const [field, value] of [
      ['issuedAt', issuedAt],
      ['voidedAt', voidedAt],
    ] as const) {
      if (value !== null && (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))) {
        corrupt(`${where}.${field} is not a valid timestamp`);
      }
    }
    if (status === 'allocated' && (issuedAt !== null || voidedAt !== null)) {
      corrupt(`${where} is allocated but carries issued/void timestamps`);
    }
    if (status === 'issued' && (issuedAt === null || voidedAt !== null)) {
      corrupt(`${where} is issued but its timestamps are inconsistent`);
    }
    if (status === 'void' && voidedAt === null) {
      corrupt(`${where} is void but has no voidedAt`);
    }
    if (
      idempotencyKey !== null &&
      (typeof idempotencyKey !== 'string' ||
        idempotencyKey.length === 0 ||
        idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH)
    ) {
      corrupt(`${where}.idempotencyKey is invalid`);
    }
    if (typeof idempotencyKey === 'string') {
      if (seenIdempotencyKeys.has(idempotencyKey)) {
        corrupt('duplicate idempotency key');
      }
      seenIdempotencyKeys.add(idempotencyKey);
    }
    return {
      sequence: sequence as number,
      status: status as InvoiceSequenceEntryStatus,
      allocatedAt: allocatedAt as string,
      issuedAt: issuedAt as string | null,
      voidedAt: voidedAt as string | null,
      idempotencyKey: idempotencyKey as string | null,
    };
  });
  return {
    version: version as number,
    key,
    series,
    financialYear,
    nextSequence: nextSequence as number,
    entries: checkedEntries,
  };
}

function cloneRecord(record: InvoiceSequenceRecord): InvoiceSequenceRecord {
  return { ...record, entries: record.entries.map((entry) => ({ ...entry })) };
}

/**
 * Development/test store. The CAS check-and-set runs synchronously inside
 * the async method (no await between check and write), so it is atomic
 * within this process; cross-instance safety comes from the allocator's
 * CAS retry loop. NOT durable, NOT shared, refused in production.
 */
export class InMemoryInvoiceSequenceStore implements InvoiceSequenceStore {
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
    next: InvoiceSequenceRecord,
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

export function createInvoiceSequenceAllocator(
  store: InvoiceSequenceStore,
  options: InvoiceSequenceAllocatorOptions = {},
): InvoiceSequenceAllocator {
  const nodeEnv = resolveNodeEnv(options);
  assertStoreDeclaration(store);
  if (nodeEnv === 'production' && !store.durable) {
    fail(
      'STORE_UNAVAILABLE',
      'Durable invoice sequence store is not configured; sandbox numbering fails closed in production rather than falling back to a local counter.',
    );
  }
  const maxSequence = options.maxSequence ?? INVOICE_SEQUENCE_MAX;
  if (
    !Number.isSafeInteger(maxSequence) ||
    maxSequence < 1 ||
    maxSequence > INVOICE_SEQUENCE_MAX
  ) {
    fail('INVALID_INPUT', `maxSequence must be an integer in 1..${INVOICE_SEQUENCE_MAX}`);
  }
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ATTEMPTS_LIMIT) {
    fail('INVALID_INPUT', `maxAttempts must be an integer in 1..${MAX_ATTEMPTS_LIMIT}`);
  }

  // Per-key in-process queue: reduces CAS contention between callers of
  // this instance. It holds no sequence state — the store record is the
  // only source of truth, and cross-instance safety is the CAS loop.
  const queues = new Map<string, Promise<unknown>>();
  function enqueue<T>(key: string, work: () => Promise<T>): Promise<T> {
    const prior = queues.get(key) ?? Promise.resolve();
    const run = prior.then(work, work);
    queues.set(
      key,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  async function readRecord(
    series: InvoiceSequenceSeries,
    financialYear: string,
    key: string,
  ): Promise<InvoiceSequenceRecord | null> {
    let raw: unknown | null;
    try {
      raw = await store.read(key);
    } catch {
      fail('STORE_UNAVAILABLE', 'invoice sequence store read failed; allocating nothing');
    }
    if (raw === undefined) {
      fail(
        'STORE_UNAVAILABLE',
        'invoice sequence store read returned undefined instead of a record or null; allocating nothing',
      );
    }
    if (raw === null) return null;
    return validateRecord(raw, series, financialYear, key, maxSequence);
  }

  async function compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: InvoiceSequenceRecord,
  ): Promise<boolean> {
    let swapped: boolean;
    try {
      swapped = await store.compareAndSwap(key, expectedVersion, cloneRecord(next));
    } catch {
      return fail(
        'STORE_UNAVAILABLE',
        'invoice sequence store write failed; allocating nothing',
      );
    }
    if (typeof swapped !== 'boolean') {
      fail(
        'STORE_UNAVAILABLE',
        'invoice sequence store compareAndSwap returned a non-boolean; allocating nothing',
      );
    }
    return swapped;
  }

  /**
   * Read-modify-CAS loop. `mutate` receives the current record (or a fresh
   * empty one) and returns the next record plus a result, or a replay
   * result with no write. Conflicts re-read and retry, bounded.
   */
  async function transact<T>(
    series: InvoiceSequenceSeries,
    financialYear: string,
    mutate: (record: InvoiceSequenceRecord) => { next: InvoiceSequenceRecord | null; result: T },
  ): Promise<T> {
    const key = invoiceSequenceKey(series, financialYear);
    return enqueue(key, async () => {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const existing = await readRecord(series, financialYear, key);
        const current: InvoiceSequenceRecord = existing ?? {
          version: 0,
          key,
          series,
          financialYear,
          nextSequence: 1,
          entries: [],
        };
        const { next, result } = mutate(cloneRecord(current));
        if (next === null) return result;
        next.version = current.version + 1;
        const swapped = await compareAndSwap(
          key,
          existing === null ? null : existing.version,
          next,
        );
        if (swapped) return result;
      }
      return fail(
        'SEQUENCE_CONTENTION',
        `invoice sequence allocation could not commit after ${maxAttempts} attempts; allocating nothing`,
      );
    });
  }

  return {
    kind: store.kind,
    durable: store.durable,
    async allocate(input) {
      const series = validateSeries(input?.series);
      const financialYear = validateFinancialYear(input?.financialYear);
      validateTimestamp(input?.allocatedAt, 'allocatedAt');
      const idempotencyKey = input.idempotencyKey ?? null;
      if (
        idempotencyKey !== null &&
        (typeof idempotencyKey !== 'string' ||
          idempotencyKey.length === 0 ||
          idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH)
      ) {
        fail('INVALID_INPUT', `idempotencyKey must be 1..${IDEMPOTENCY_KEY_MAX_LENGTH} characters`);
      }
      const key = invoiceSequenceKey(series, financialYear);
      return transact<InvoiceSequenceAllocation>(series, financialYear, (record) => {
        if (idempotencyKey !== null) {
          const existing = record.entries.find(
            (entry) => entry.idempotencyKey === idempotencyKey,
          );
          if (existing) {
            return {
              next: null,
              result: Object.freeze({
                ...MARKERS,
                series,
                financialYear,
                key,
                sequence: existing.sequence,
                documentNumber: documentNumber(series, existing.sequence),
                status: existing.status,
                allocatedAt: existing.allocatedAt,
                replayed: true,
              }),
            };
          }
        }
        if (record.nextSequence > maxSequence) {
          fail(
            'SEQUENCE_EXHAUSTED',
            `sandbox ${series} sequence for ${financialYear} is exhausted at ${maxSequence}; refusing to wrap or reuse`,
          );
        }
        const sequence = record.nextSequence;
        record.entries.push({
          sequence,
          status: 'allocated',
          allocatedAt: input.allocatedAt,
          issuedAt: null,
          voidedAt: null,
          idempotencyKey,
        });
        record.nextSequence = sequence + 1;
        return {
          next: record,
          result: Object.freeze({
            ...MARKERS,
            series,
            financialYear,
            key,
            sequence,
            documentNumber: documentNumber(series, sequence),
            status: 'allocated' as const,
            allocatedAt: input.allocatedAt,
            replayed: false,
          }),
        };
      });
    },

    async markIssued(input) {
      return transition(input, 'issued');
    },

    async markVoid(input) {
      return transition(input, 'void');
    },

    async gapReport(input) {
      const series = validateSeries(input?.series);
      const financialYear = validateFinancialYear(input?.financialYear);
      const key = invoiceSequenceKey(series, financialYear);
      const record = await enqueue(key, () => readRecord(series, financialYear, key));
      const entries = record?.entries ?? [];
      const nextSequence = record?.nextSequence ?? 1;
      // Missing numbers are the ranges between retained entries (plus the
      // tail below nextSequence). Count arithmetically and cap the listed
      // numbers so a huge/corrupt nextSequence cannot hang the report.
      const missingCount = nextSequence - 1 - entries.length;
      const missingSequences: number[] = [];
      let previous = 0;
      for (const entry of entries) {
        for (
          let sequence = previous + 1;
          sequence < entry.sequence &&
          missingSequences.length < INVOICE_SEQUENCE_GAP_REPORT_LIMIT;
          sequence += 1
        ) {
          missingSequences.push(sequence);
        }
        previous = entry.sequence;
      }
      for (
        let sequence = previous + 1;
        sequence < nextSequence &&
        missingSequences.length < INVOICE_SEQUENCE_GAP_REPORT_LIMIT;
        sequence += 1
      ) {
        missingSequences.push(sequence);
      }
      const unissuedSequences = entries
        .filter((entry) => entry.status === 'allocated')
        .map((entry) => entry.sequence);
      const voidedSequences = entries
        .filter((entry) => entry.status === 'void')
        .map((entry) => entry.sequence);
      return Object.freeze({
        ...MARKERS,
        series,
        financialYear,
        key,
        highestAllocated: nextSequence - 1,
        nextSequence,
        allocatedCount: entries.length,
        issuedCount: entries.filter((entry) => entry.status === 'issued').length,
        unissuedSequences: Object.freeze(unissuedSequences),
        missingSequences: Object.freeze(missingSequences),
        missingCount,
        missingTruncated: missingCount > missingSequences.length,
        voidedSequences: Object.freeze(voidedSequences),
        hasGaps: unissuedSequences.length > 0 || missingCount > 0,
      });
    },
  };

  async function transition(
    input: InvoiceSequenceTransitionInput,
    target: 'issued' | 'void',
  ): Promise<InvoiceSequenceTransition> {
    const series = validateSeries(input?.series);
    const financialYear = validateFinancialYear(input?.financialYear);
    const atMs = validateTimestamp(input?.at, 'at');
    if (
      !Number.isSafeInteger(input?.sequence) ||
      input.sequence < 1 ||
      input.sequence > maxSequence
    ) {
      fail('INVALID_INPUT', `sequence must be an integer in 1..${maxSequence}`);
    }
    const key = invoiceSequenceKey(series, financialYear);
    return transact<InvoiceSequenceTransition>(series, financialYear, (record) => {
      const entry = record.entries.find((candidate) => candidate.sequence === input.sequence);
      if (!entry) {
        fail(
          'NOT_ALLOCATED',
          `sandbox ${series} sequence ${input.sequence} for ${financialYear} was never allocated`,
        );
      }
      const allowed =
        target === 'issued'
          ? entry.status === 'allocated'
          : entry.status === 'allocated' || entry.status === 'issued';
      if (!allowed) {
        fail(
          'ILLEGAL_TRANSITION',
          `cannot mark a sandbox ${series} sequence '${entry.status}' as '${target}'`,
        );
      }
      if (atMs < Date.parse(entry.allocatedAt)) {
        fail('INVALID_TIMESTAMP', 'transition timestamp must not precede allocation');
      }
      if (entry.issuedAt !== null && atMs < Date.parse(entry.issuedAt)) {
        fail('INVALID_TIMESTAMP', 'transition timestamp must not precede issuance');
      }
      entry.status = target;
      if (target === 'issued') entry.issuedAt = input.at;
      else entry.voidedAt = input.at;
      return {
        next: record,
        result: Object.freeze({
          ...MARKERS,
          series,
          financialYear,
          key,
          sequence: entry.sequence,
          documentNumber: documentNumber(series, entry.sequence),
          status: target,
          at: input.at,
        }),
      };
    });
  }
}

export interface ResolveInvoiceSequenceAllocatorOptions extends InvoiceSequenceAllocatorOptions {
  /** Injected durable adapter. Must declare durable: true. */
  store?: InvoiceSequenceStore;
}

let sharedInMemoryStore: InMemoryInvoiceSequenceStore | null = null;

/**
 * Resolve the allocator for this process, mirroring
 * resolveEntitlementQuotaStore: production accepts only an injected durable
 * store and otherwise throws (env text naming a backend unlocks nothing);
 * development/test uses a shared in-memory store.
 */
export function resolveInvoiceSequenceAllocator(
  options: ResolveInvoiceSequenceAllocatorOptions = {},
): InvoiceSequenceAllocator {
  const nodeEnv = resolveNodeEnv(options);
  if (options.store !== undefined) {
    // A present-but-malformed store refuses; it never falls through to
    // the shared in-memory store.
    assertStoreDeclaration(options.store);
    if (nodeEnv === 'production' && !options.store.durable) {
      fail(
        'STORE_UNAVAILABLE',
        'Injected invoice sequence store is not a durable store; refusing it in production.',
      );
    }
    return createInvoiceSequenceAllocator(options.store, options);
  }
  if (nodeEnv === 'production') {
    fail(
      'STORE_UNAVAILABLE',
      'Durable invoice sequence store is not configured; sandbox numbering fails closed in production rather than falling back to a local counter.',
    );
  }
  if (!sharedInMemoryStore) {
    sharedInMemoryStore = new InMemoryInvoiceSequenceStore();
  }
  return createInvoiceSequenceAllocator(sharedInMemoryStore, options);
}

/** Test isolation: drop the shared dev/test in-memory store. */
export function resetInvoiceSequenceStoreForTests(): void {
  sharedInMemoryStore = null;
}
