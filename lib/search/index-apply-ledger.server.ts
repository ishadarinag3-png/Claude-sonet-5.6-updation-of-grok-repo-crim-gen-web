import {
  MAX_APPLY_BATCH_SIZE,
  MAX_PLAN_OPERATIONS,
  type IndexApplyCheckpoint,
  type IndexApplyLedger,
} from './index-ingest-applier.server';

/**
 * Durable ledger/checkpoint store for the index-ingestion applier
 * (server-only, injected CAS store only).
 *
 * The applier (./index-ingest-applier.server) accepts an optional
 * IndexApplyLedger plus caller-carried checkpoint tokens. This module
 * is the durable home for both: one versioned record per plan
 * fingerprint holding the applied operation idempotency keys AND the
 * resume checkpoint, written together in a single compare-and-swap so
 * the checkpoint can never advance past keys that were not recorded,
 * and recorded keys can never be separated from the checkpoint that
 * covers them. There is NO live index, NO network, NO pilot-corpus
 * integration and NO bulk ingestion here: which durable backend ever
 * sits behind the store interface, and whether ingestion may run at
 * all, remain owner decisions behind Gate 0 (source legality /
 * privacy register + counsel review, still open). The real Level A
 * count remains 0; payments and external AI remain OFF.
 *
 * Contract (mirrors ./../commercial/invoice-sequence.server):
 * - Injected transactional store only. `read` returns the raw stored
 *   value (unknown, so corruption is detected here, not trusted);
 *   `compareAndSwap` must atomically write only if the current record
 *   version equals the expected version (null = no record yet).
 * - Production NEVER uses the in-memory store and has no fallback:
 *   constructing/resolving without an injected durable store
 *   (`kind: 'durable'`, `durable: true`) throws STORE_UNAVAILABLE.
 *   The in-memory implementation is development/test only. An env
 *   object without NODE_ENV never bypasses the production check
 *   (NODE_ENV falls back to process.env), and a bogus kind/durable
 *   declaration (unknown kind, non-boolean durable, durable:true
 *   on an in-memory store, missing methods) is refused, never read
 *   as a durable store.
 * - Fail closed. Store read/write failure, a structurally corrupt
 *   record, persistent CAS contention (bounded retries, re-reading
 *   each attempt), checkpoint regression/mismatch and capacity
 *   exhaustion all throw without writing. A corrupt record is never
 *   repaired or reset — resetting would forget applied keys and
 *   re-apply operations as if new.
 * - Checkpoint consistency: batchSize/totalBatches are immutable for
 *   a plan once recorded and nextBatchIndex never moves backwards, so
 *   `resumeCheckpoint` always returns a checkpoint consistent with
 *   the recorded keys in the same record. Replaying the same batch
 *   (same keys, same checkpoint) is idempotent and writes nothing.
 * - Bounded growth: one record per plan fingerprint; applied keys
 *   per plan are capped at MAX_APPLIED_KEYS_PER_PLAN (the applier's
 *   MAX_PLAN_OPERATIONS, so one lawful plan always fits) and keys per
 *   recordBatch call at MAX_APPLY_BATCH_SIZE (one applier batch).
 *   Exceeding the cap throws LEDGER_CAPACITY_EXCEEDED and writes
 *   nothing — applied keys are NEVER silently evicted, because
 *   eviction would break idempotent skip. Completed-plan records are
 *   retained; archival/deletion of old plan records is an explicit
 *   owner/operator decision outside this module (no deletion here).
 * - No content: records hold only the plan fingerprint, operation
 *   idempotency keys (sha256 hex), counts and checkpoint numbers.
 *   Judgment/chunk ids and text are never accepted or stored; key
 *   validation (64-char hex) makes content unrepresentable.
 */

export type IndexApplyLedgerErrorCode =
  | 'INVALID_INPUT'
  | 'CHECKPOINT_MISMATCH'
  | 'CHECKPOINT_REGRESSION'
  | 'LEDGER_CAPACITY_EXCEEDED'
  | 'LEDGER_CONTENTION'
  | 'STORE_UNAVAILABLE'
  | 'STORE_CORRUPT';

export class IndexApplyLedgerError extends Error {
  readonly code: IndexApplyLedgerErrorCode;
  /** 503 for store/contention/capacity failures, 400 for bad requests. */
  readonly status: number;

  constructor(code: IndexApplyLedgerErrorCode, message: string) {
    super(message);
    this.name = 'IndexApplyLedgerError';
    this.code = code;
    this.status =
      code === 'STORE_UNAVAILABLE' ||
      code === 'STORE_CORRUPT' ||
      code === 'LEDGER_CONTENTION' ||
      code === 'LEDGER_CAPACITY_EXCEEDED'
        ? 503
        : 400;
  }
}

function fail(code: IndexApplyLedgerErrorCode, message: string): never {
  throw new IndexApplyLedgerError(code, message);
}

/** One lawful plan (<= MAX_PLAN_OPERATIONS ops) always fits one record. */
export const MAX_APPLIED_KEYS_PER_PLAN = MAX_PLAN_OPERATIONS;
const MAX_APPLIED_KEYS_LIMIT = 100_000;
const DEFAULT_MAX_ATTEMPTS = 100;
const MAX_ATTEMPTS_LIMIT = 1_000;
const HEX64_PATTERN = /^[0-9a-f]{64}$/;

/** Checkpoint numbers as stored (fingerprint is the record's own). */
export interface StoredIndexApplyCheckpoint {
  batchSize: number;
  nextBatchIndex: number;
  totalBatches: number;
}

/**
 * Versioned record held by the store, one per plan fingerprint.
 * `appliedKeys` is sorted ascending, duplicate-free, and
 * `appliedCount` always equals its length. Keys/hashes/counts only.
 */
export interface IndexApplyLedgerRecord {
  version: number;
  key: string;
  planFingerprint: string;
  appliedKeys: string[];
  appliedCount: number;
  checkpoint: StoredIndexApplyCheckpoint | null;
}

/**
 * Transactional store boundary. A future durable adapter must
 * implement read + compareAndSwap atomically (transaction /
 * conditional write on `version`) so concurrent appliers cannot lose
 * recorded keys or fork the checkpoint.
 */
export interface IndexApplyLedgerStore {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: IndexApplyLedgerRecord,
  ): Promise<boolean>;
}

export interface RecordIndexApplyBatchInput {
  planFingerprint: string;
  /** Operation idempotency keys from one applier batch. */
  idempotencyKeys: readonly string[];
  /** Checkpoint after this batch; stored atomically with the keys. */
  checkpoint: StoredIndexApplyCheckpoint;
}

export interface RecordIndexApplyBatchResult {
  appliedCount: number;
  newlyRecorded: number;
  alreadyRecorded: number;
  checkpoint: IndexApplyCheckpoint;
}

export interface IndexApplyLedgerSummary {
  exists: boolean;
  appliedCount: number;
  maxAppliedKeysPerPlan: number;
  checkpoint: IndexApplyCheckpoint | null;
}

export interface DurableIndexApplyLedger {
  hasApplied(planFingerprint: string, idempotencyKey: string): Promise<boolean>;
  recordBatch(input: RecordIndexApplyBatchInput): Promise<RecordIndexApplyBatchResult>;
  /** Checkpoint consistent with the recorded keys, or null if none. */
  resumeCheckpoint(planFingerprint: string): Promise<IndexApplyCheckpoint | null>;
  summary(planFingerprint: string): Promise<IndexApplyLedgerSummary>;
  /**
   * Adapter for the applier's IndexApplyLedger interface. Recording
   * through it preserves the stored checkpoint as-is (it cannot
   * advance one); prefer recordBatch so keys and checkpoint commit
   * atomically together.
   */
  forPlan(planFingerprint: string): IndexApplyLedger;
}

export interface DurableIndexApplyLedgerOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Applied-key cap per plan, 1..100000. Defaults to MAX_APPLIED_KEYS_PER_PLAN. */
  maxAppliedKeysPerPlan?: number;
  /** Bounded CAS retry attempts per write, 1..1000. */
  maxAttempts?: number;
}

function validateFingerprint(planFingerprint: string): string {
  if (typeof planFingerprint !== 'string' || !HEX64_PATTERN.test(planFingerprint)) {
    fail('INVALID_INPUT', 'planFingerprint must be a 64-character hex hash');
  }
  return planFingerprint;
}

function validateIdempotencyKeys(
  idempotencyKeys: readonly string[],
): readonly string[] {
  if (!Array.isArray(idempotencyKeys) || idempotencyKeys.length > MAX_APPLY_BATCH_SIZE) {
    fail(
      'INVALID_INPUT',
      `idempotencyKeys must be an array of at most ${MAX_APPLY_BATCH_SIZE} keys (one applier batch)`,
    );
  }
  const seen = new Set<string>();
  for (const idempotencyKey of idempotencyKeys) {
    if (typeof idempotencyKey !== 'string' || !HEX64_PATTERN.test(idempotencyKey)) {
      fail('INVALID_INPUT', 'idempotency keys must be 64-character hex hashes');
    }
    if (seen.has(idempotencyKey)) {
      fail('INVALID_INPUT', 'idempotencyKeys contains a duplicate key');
    }
    seen.add(idempotencyKey);
  }
  return idempotencyKeys;
}

function isValidCheckpointShape(value: unknown): value is StoredIndexApplyCheckpoint {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { batchSize, nextBatchIndex, totalBatches } = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(batchSize) &&
    (batchSize as number) >= 1 &&
    (batchSize as number) <= MAX_APPLY_BATCH_SIZE &&
    Number.isSafeInteger(totalBatches) &&
    (totalBatches as number) >= 0 &&
    (totalBatches as number) <= MAX_PLAN_OPERATIONS &&
    Number.isSafeInteger(nextBatchIndex) &&
    (nextBatchIndex as number) >= 0 &&
    (nextBatchIndex as number) <= (totalBatches as number)
  );
}

function validateCheckpoint(
  checkpoint: StoredIndexApplyCheckpoint,
): StoredIndexApplyCheckpoint {
  if (!isValidCheckpointShape(checkpoint)) {
    fail(
      'INVALID_INPUT',
      'checkpoint must carry batchSize 1..100 and 0 <= nextBatchIndex <= totalBatches',
    );
  }
  return {
    batchSize: checkpoint.batchSize,
    nextBatchIndex: checkpoint.nextBatchIndex,
    totalBatches: checkpoint.totalBatches,
  };
}

export function indexApplyLedgerKey(planFingerprint: string): string {
  return `index-apply-ledger:${validateFingerprint(planFingerprint)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Effective NODE_ENV. Falls back to process.env when the injected env
 * omits it: env:{} in a production process must never read as
 * non-production and accept/mint in-memory ledger state. An explicit
 * NODE_ENV declaration still wins, preserving dev/test behaviour.
 * Malformed env refuses STORE_UNAVAILABLE instead of masking the
 * process environment.
 */
function effectiveNodeEnv(
  env: DurableIndexApplyLedgerOptions['env'],
): string | undefined {
  if (env === undefined) return process.env.NODE_ENV;
  if (
    !isRecord(env) ||
    (env.NODE_ENV !== undefined && typeof env.NODE_ENV !== 'string')
  ) {
    fail('STORE_UNAVAILABLE', 'index apply ledger env declaration is malformed; failing closed');
  }
  return env.NODE_ENV ?? process.env.NODE_ENV;
}

/**
 * A store declaration is only trusted when kind/durable agree exactly
 * and the store methods exist (kind may be omitted only with a
 * boolean durable, preserving existing injected fakes): a bogus kind
 * ('volatile') or a non-boolean durable ('yes', 1) must never read
 * as durable, and durable:true on an in-memory store is refused in
 * every environment, not only production.
 */
function assertStoreDeclaration(
  store: unknown,
): asserts store is IndexApplyLedgerStore {
  if (
    !isRecord(store) ||
    typeof store.read !== 'function' ||
    typeof store.compareAndSwap !== 'function' ||
    typeof store.durable !== 'boolean' ||
    (store.kind !== undefined &&
      store.kind !== 'durable' &&
      store.kind !== 'in-memory') ||
    (store.kind !== undefined && store.durable !== (store.kind === 'durable'))
  ) {
    fail(
      'STORE_UNAVAILABLE',
      'index apply ledger store declaration is inconsistent; refusing it',
    );
  }
}

function assertLedgerOptions(
  options: DurableIndexApplyLedgerOptions,
): string | undefined {
  if (!isRecord(options as unknown)) {
    fail('STORE_UNAVAILABLE', 'index apply ledger options declaration is malformed; failing closed');
  }
  return effectiveNodeEnv(options.env);
}

function corrupt(message: string): never {
  return fail('STORE_CORRUPT', `stored index apply ledger record is corrupt: ${message}`);
}

/**
 * Structural validation of a raw stored record. Anything unexpected
 * fails closed as STORE_CORRUPT; the record is never repaired/reset.
 */
function validateRecord(
  raw: unknown,
  planFingerprint: string,
  key: string,
  maxAppliedKeysPerPlan: number,
): IndexApplyLedgerRecord {
  if (!isRecord(raw)) corrupt('not an object');
  const { version, appliedKeys, appliedCount, checkpoint } = raw;
  if (!Number.isSafeInteger(version) || (version as number) < 1) {
    corrupt('version must be a positive integer');
  }
  if (raw.key !== key || raw.planFingerprint !== planFingerprint) {
    corrupt('key/planFingerprint do not match the requested plan');
  }
  if (!Array.isArray(appliedKeys)) corrupt('appliedKeys must be an array');
  if (appliedKeys.length > maxAppliedKeysPerPlan) {
    corrupt('appliedKeys exceeds the per-plan cap');
  }
  let previous = '';
  for (const appliedKey of appliedKeys) {
    if (typeof appliedKey !== 'string' || !HEX64_PATTERN.test(appliedKey)) {
      corrupt('appliedKeys contains a non-hash entry');
    }
    if (appliedKey <= previous) corrupt('appliedKeys is not sorted duplicate-free');
    previous = appliedKey;
  }
  if (appliedCount !== appliedKeys.length) {
    corrupt('appliedCount does not match appliedKeys');
  }
  if (checkpoint !== null && !isValidCheckpointShape(checkpoint)) {
    corrupt('checkpoint is malformed');
  }
  return {
    version: version as number,
    key,
    planFingerprint,
    appliedKeys: [...(appliedKeys as string[])],
    appliedCount: appliedCount as number,
    checkpoint:
      checkpoint === null
        ? null
        : {
            batchSize: (checkpoint as StoredIndexApplyCheckpoint).batchSize,
            nextBatchIndex: (checkpoint as StoredIndexApplyCheckpoint).nextBatchIndex,
            totalBatches: (checkpoint as StoredIndexApplyCheckpoint).totalBatches,
          },
  };
}

function cloneRecord(record: IndexApplyLedgerRecord): IndexApplyLedgerRecord {
  return {
    ...record,
    appliedKeys: [...record.appliedKeys],
    checkpoint: record.checkpoint ? { ...record.checkpoint } : null,
  };
}

/**
 * Development/test store. The CAS check-and-set runs synchronously
 * inside the async method (no await between check and write), so it
 * is atomic within this process; cross-instance safety comes from
 * the ledger's CAS retry loop. NOT durable, NOT shared, refused in
 * production.
 */
export class InMemoryIndexApplyLedgerStore implements IndexApplyLedgerStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;

  private readonly records = new Map<string, unknown>();

  /** Dev/test seeding of a raw stored value (including corrupt fixtures). */
  seedRawForTests(key: string, raw: unknown): void {
    if (typeof key !== 'string' || !key) {
      fail('INVALID_INPUT', 'a ledger record key is required');
    }
    this.records.set(key, structuredClone(raw));
  }

  async read(key: string): Promise<unknown | null> {
    if (typeof key !== 'string' || !key) {
      fail('INVALID_INPUT', 'a ledger record key is required');
    }
    const raw = this.records.get(key);
    return raw === undefined ? null : structuredClone(raw);
  }

  async compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: IndexApplyLedgerRecord,
  ): Promise<boolean> {
    // A malformed write (null record, wrong key/fingerprint, version
    // not exactly expected+1) is refused, never stored: storing it
    // would read back as no record and forget applied keys.
    if (typeof key !== 'string' || !key) {
      fail('INVALID_INPUT', 'a ledger record key is required');
    }
    if (
      expectedVersion !== null &&
      (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    ) {
      fail('INVALID_INPUT', 'expectedVersion must be null or a positive integer');
    }
    if (!isRecord(next as unknown)) {
      fail('INVALID_INPUT', 'a ledger record is required');
    }
    let validated: IndexApplyLedgerRecord;
    try {
      if (key !== indexApplyLedgerKey(next.planFingerprint)) {
        fail('INVALID_INPUT', 'ledger record key does not match its plan fingerprint');
      }
      validated = validateRecord(
        next,
        next.planFingerprint,
        key,
        MAX_APPLIED_KEYS_LIMIT,
      );
    } catch {
      fail('INVALID_INPUT', 'ledger record to write is malformed; writing nothing');
    }
    if (validated.version !== (expectedVersion ?? 0) + 1) {
      fail('INVALID_INPUT', 'ledger record version must be expectedVersion + 1; writing nothing');
    }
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

export function createDurableIndexApplyLedger(
  store: IndexApplyLedgerStore,
  options: DurableIndexApplyLedgerOptions = {},
): DurableIndexApplyLedger {
  assertStoreDeclaration(store);
  const nodeEnv = assertLedgerOptions(options);
  if (nodeEnv === 'production' && store.durable !== true) {
    fail(
      'STORE_UNAVAILABLE',
      'Durable index apply ledger store is not configured; index ingestion fails closed in production rather than falling back to in-memory ledger state.',
    );
  }
  const maxAppliedKeysPerPlan =
    options.maxAppliedKeysPerPlan ?? MAX_APPLIED_KEYS_PER_PLAN;
  if (
    !Number.isSafeInteger(maxAppliedKeysPerPlan) ||
    maxAppliedKeysPerPlan < 1 ||
    maxAppliedKeysPerPlan > MAX_APPLIED_KEYS_LIMIT
  ) {
    fail('INVALID_INPUT', `maxAppliedKeysPerPlan must be an integer in 1..${MAX_APPLIED_KEYS_LIMIT}`);
  }
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ATTEMPTS_LIMIT) {
    fail('INVALID_INPUT', `maxAttempts must be an integer in 1..${MAX_ATTEMPTS_LIMIT}`);
  }

  // Per-plan in-process queue: reduces CAS contention between callers
  // of this instance. It holds no ledger state — the store record is
  // the only source of truth, cross-instance safety is the CAS loop.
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
    planFingerprint: string,
  ): Promise<IndexApplyLedgerRecord | null> {
    const key = indexApplyLedgerKey(planFingerprint);
    let raw: unknown | null;
    try {
      raw = await store.read(key);
    } catch {
      fail('STORE_UNAVAILABLE', 'index apply ledger store read failed; recording nothing');
    }
    if (raw === null || raw === undefined) return null;
    return validateRecord(raw, planFingerprint, key, maxAppliedKeysPerPlan);
  }

  /**
   * Read-modify-CAS loop. `mutate` receives the current record (or a
   * fresh empty one) and returns the next record plus a result, or a
   * replay result with no write. Conflicts re-read and retry, bounded;
   * persistent contention fails closed having written nothing itself.
   */
  async function transact<T>(
    planFingerprint: string,
    mutate: (record: IndexApplyLedgerRecord) => {
      next: IndexApplyLedgerRecord | null;
      result: T;
    },
  ): Promise<T> {
    const key = indexApplyLedgerKey(planFingerprint);
    return enqueue(key, async () => {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const existing = await readRecord(planFingerprint);
        const current: IndexApplyLedgerRecord = existing ?? {
          version: 0,
          key,
          planFingerprint,
          appliedKeys: [],
          appliedCount: 0,
          checkpoint: null,
        };
        const { next, result } = mutate(cloneRecord(current));
        if (next === null) return result;
        next.version = current.version + 1;
        let swapped: boolean;
        try {
          swapped = await store.compareAndSwap(
            key,
            existing === null ? null : existing.version,
            cloneRecord(next),
          );
        } catch {
          fail('STORE_UNAVAILABLE', 'index apply ledger store write failed; recording nothing');
        }
        if (typeof swapped !== 'boolean') {
          // A truthy non-boolean must not read as a committed write.
          fail(
            'STORE_UNAVAILABLE',
            'index apply ledger store compareAndSwap returned a non-boolean; recording nothing',
          );
        }
        if (swapped) return result;
      }
      return fail(
        'LEDGER_CONTENTION',
        `index apply ledger could not commit after ${maxAttempts} attempts; recording nothing`,
      );
    });
  }

  function mergeKeys(
    record: IndexApplyLedgerRecord,
    idempotencyKeys: readonly string[],
  ): { newlyRecorded: number; alreadyRecorded: number } {
    const existing = new Set(record.appliedKeys);
    const fresh = idempotencyKeys.filter((idempotencyKey) => !existing.has(idempotencyKey));
    if (record.appliedKeys.length + fresh.length > maxAppliedKeysPerPlan) {
      fail(
        'LEDGER_CAPACITY_EXCEEDED',
        `index apply ledger for this plan is at its ${maxAppliedKeysPerPlan}-key cap; refusing to evict applied keys or record partially`,
      );
    }
    if (fresh.length > 0) {
      record.appliedKeys = [...record.appliedKeys, ...fresh].sort();
      record.appliedCount = record.appliedKeys.length;
    }
    return {
      newlyRecorded: fresh.length,
      alreadyRecorded: idempotencyKeys.length - fresh.length,
    };
  }

  const api: DurableIndexApplyLedger = {
    async hasApplied(planFingerprint, idempotencyKey) {
      validateFingerprint(planFingerprint);
      validateIdempotencyKeys([idempotencyKey]);
      const record = await readRecord(planFingerprint);
      return record?.appliedKeys.includes(idempotencyKey) ?? false;
    },

    async recordBatch(input) {
      const planFingerprint = validateFingerprint(input?.planFingerprint);
      const idempotencyKeys = validateIdempotencyKeys(input?.idempotencyKeys);
      const checkpoint = validateCheckpoint(input?.checkpoint);
      return transact<RecordIndexApplyBatchResult>(planFingerprint, (record) => {
        const stored = record.checkpoint;
        if (stored) {
          if (
            stored.batchSize !== checkpoint.batchSize ||
            stored.totalBatches !== checkpoint.totalBatches
          ) {
            fail(
              'CHECKPOINT_MISMATCH',
              'checkpoint batchSize/totalBatches differ from the recorded checkpoint for this plan; refusing to write',
            );
          }
          if (checkpoint.nextBatchIndex < stored.nextBatchIndex) {
            fail(
              'CHECKPOINT_REGRESSION',
              'checkpoint nextBatchIndex moves backwards for this plan; refusing to write',
            );
          }
        }
        const { newlyRecorded, alreadyRecorded } = mergeKeys(record, idempotencyKeys);
        const checkpointUnchanged =
          stored !== null && stored.nextBatchIndex === checkpoint.nextBatchIndex;
        record.checkpoint = checkpoint;
        return {
          // Pure replay (no new keys, same checkpoint) writes nothing.
          next: newlyRecorded === 0 && checkpointUnchanged ? null : record,
          result: {
            appliedCount: record.appliedCount,
            newlyRecorded,
            alreadyRecorded,
            checkpoint: { planFingerprint, ...checkpoint },
          },
        };
      });
    },

    async resumeCheckpoint(planFingerprint) {
      validateFingerprint(planFingerprint);
      const record = await readRecord(planFingerprint);
      if (!record?.checkpoint) return null;
      return { planFingerprint, ...record.checkpoint };
    },

    async summary(planFingerprint) {
      validateFingerprint(planFingerprint);
      const record = await readRecord(planFingerprint);
      return {
        exists: record !== null,
        appliedCount: record?.appliedCount ?? 0,
        maxAppliedKeysPerPlan,
        checkpoint: record?.checkpoint
          ? { planFingerprint, ...record.checkpoint }
          : null,
      };
    },

    forPlan(planFingerprint) {
      validateFingerprint(planFingerprint);
      return {
        has: (idempotencyKey) => api.hasApplied(planFingerprint, idempotencyKey),
        record: async (idempotencyKeys) => {
          const keys = validateIdempotencyKeys(idempotencyKeys);
          await transact<void>(planFingerprint, (record) => {
            const { newlyRecorded } = mergeKeys(record, keys);
            return { next: newlyRecorded === 0 ? null : record, result: undefined };
          });
        },
      };
    },
  };
  return api;
}

export interface ResolveDurableIndexApplyLedgerOptions
  extends DurableIndexApplyLedgerOptions {
  /** Injected durable adapter. Must declare durable: true. */
  store?: IndexApplyLedgerStore;
}

let sharedInMemoryStore: InMemoryIndexApplyLedgerStore | null = null;

/**
 * Resolve the ledger for this process, mirroring
 * resolveEntitlementQuotaStore: production accepts only an injected
 * durable store and otherwise throws (env text naming a backend
 * unlocks nothing); development/test uses a shared in-memory store.
 */
export function resolveDurableIndexApplyLedger(
  options: ResolveDurableIndexApplyLedgerOptions = {},
): DurableIndexApplyLedger {
  const nodeEnv = assertLedgerOptions(options);
  if (options.store !== undefined) {
    // Explicitly injected stores are never replaced by the in-memory
    // fallback: null/malformed/bogus declarations refuse.
    assertStoreDeclaration(options.store);
    if (nodeEnv === 'production' && options.store.durable !== true) {
      fail(
        'STORE_UNAVAILABLE',
        'Injected index apply ledger store is not a durable store; refusing it in production.',
      );
    }
    return createDurableIndexApplyLedger(options.store, options);
  }
  if (nodeEnv === 'production') {
    fail(
      'STORE_UNAVAILABLE',
      'Durable index apply ledger store is not configured; index ingestion fails closed in production rather than falling back to in-memory ledger state.',
    );
  }
  if (!sharedInMemoryStore) {
    sharedInMemoryStore = new InMemoryIndexApplyLedgerStore();
  }
  return createDurableIndexApplyLedger(sharedInMemoryStore, options);
}

/** Test isolation: drop the shared dev/test in-memory store. */
export function resetIndexApplyLedgerStoreForTests(): void {
  sharedInMemoryStore = null;
}
