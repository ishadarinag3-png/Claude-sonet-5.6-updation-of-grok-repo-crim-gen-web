import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  alertOnQuotaStoreFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';

/**
 * Shared quota / concurrency lease store boundary (server-only).
 *
 * This is the seam where a durable shared adapter (Firestore transactions,
 * Redis/Valkey with atomic scripts, or an equivalent shared store) will
 * plug in to close the per-instance quota multiplication in BUG-002: today
 * lib/ai-route-guard.server.ts keeps quota buckets and concurrency leases
 * in per-process Maps, so N instances multiply every limit by N.
 *
 * No commercial durable adapter is wired yet: there is no Admin SDK
 * credential, no live Firebase/Redis access and no rules deployment in
 * this repo, and payments / external AI remain OFF. Production external
 * AI is already refused at startup (lib/env.ts) until the durable stores
 * land. The one exception is the single-host file-backed store below,
 * resolvable only for the local production-integration harness with every
 * opt-in present (allow flag + temp-dir state file + loopback bind).
 *
 * Fail-closed contract (mirrors ./durable-store.server.ts):
 * - Production NEVER uses the in-memory store. Resolving a store in
 *   production without an injected durable adapter throws
 *   SharedQuotaStoreUnavailableError (503), whatever
 *   CLPA_SHARED_QUOTA_STORE says — naming a backend in env is not an
 *   implementation.
 * - The in-memory implementation exists for development/test only. It is
 *   per-instance, loses state on restart and must never be presented as
 *   shared quota enforcement.
 * - A future adapter must set `durable: true` and apply acquire/release
 *   atomically (transaction / compare-and-swap / Lua) with the same
 *   semantics as the in-memory implementation: window buckets for uid and
 *   IP, per-uid concurrency slots, lease-identity-scoped release, TTL
 *   expiry, bounded keys with NO eviction of unexpired state (eviction
 *   would hand an attacker a quota reset by flooding distinct keys).
 */

export interface SharedQuotaAcquireRequest {
  routeKey: string;
  uid: string;
  /** Trusted client IP, or 'unknown'/omitted for no IP bucket. */
  ip?: string;
  maxRequestsPerWindow: number;
  windowMs: number;
  maxConcurrentPerUser: number;
  /** Concurrency lease TTL; default 10 minutes, bounded 1s–30m. */
  concurrencyTtlMs?: number;
  nowMs?: number;
  /** Pre-aborted signals are refused (499) before any state is created. */
  signal?: AbortSignal;
}

export interface SharedQuotaLeaseHandle {
  /** Unique lease identity; release only ever frees this lease's slot. */
  readonly leaseId: string;
  readonly expiresAtMs: number;
  /** Idempotent. A no-op once deferUntilSettled has taken ownership. */
  release(): Promise<void>;
  /**
   * Transfer release ownership to background work: release() becomes a
   * no-op and the slot is freed only when `work` settles, or after
   * `graceMs` (default 60s) if it never settles despite an abort signal.
   */
  deferUntilSettled(work: Promise<unknown>, graceMs?: number): void;
}

export interface SharedQuotaStore {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, atomic backend. */
  readonly durable: boolean;
  acquire(request: SharedQuotaAcquireRequest): Promise<SharedQuotaLeaseHandle>;
  /** Identity-scoped release; unknown/expired lease ids are a no-op. */
  release(leaseId: string): Promise<void>;
}

export class SharedQuotaStoreUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'SHARED_QUOTA_STORE_UNAVAILABLE';

  constructor(message: string) {
    super(message);
    this.name = 'SharedQuotaStoreUnavailableError';
  }
}

export class SharedQuotaLimitError extends Error {
  readonly status = 429;
  readonly code = 'SHARED_QUOTA_LIMIT';
  readonly retryAfterSeconds?: number;

  constructor(message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'SharedQuotaLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class SharedQuotaRequestError extends Error {
  readonly status: number;
  readonly code = 'INVALID_SHARED_QUOTA_REQUEST';

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'SharedQuotaRequestError';
    this.status = status;
  }
}

export const SHARED_QUOTA_STORE_MAX_KEYS = 10_000;
export const SHARED_QUOTA_DEFAULT_CONCURRENCY_TTL_MS = 10 * 60_000;

const ROUTE_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const UID_MAX_LENGTH = 128;
const MIN_TTL_MS = 1_000;
const MAX_TTL_MS = 30 * 60_000;
const MAX_WINDOW_MS = 24 * 60 * 60_000;
const MAX_LIMIT = 100_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertBoundedInt(value: number, label: string, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new SharedQuotaRequestError(`${label} must be an integer between ${min} and ${max}.`);
  }
}

function validateRequest(request: SharedQuotaAcquireRequest): {
  ipKey: string | null;
  concurrencyTtlMs: number;
  nowMs: number;
} {
  if (!isRecord(request)) {
    throw new SharedQuotaRequestError('A shared quota acquire request is required.');
  }
  if (
    request.signal !== undefined &&
    (!isRecord(request.signal) ||
      (request.signal.aborted !== undefined &&
        typeof request.signal.aborted !== 'boolean'))
  ) {
    throw new SharedQuotaRequestError('signal declaration is malformed.');
  }
  if (request.signal?.aborted) {
    throw new SharedQuotaRequestError('Client disconnected before the AI request started.', 499);
  }
  if (typeof request.routeKey !== 'string' || !ROUTE_KEY_PATTERN.test(request.routeKey)) {
    throw new SharedQuotaRequestError('A bounded routeKey is required.');
  }
  if (
    typeof request.uid !== 'string' ||
    !request.uid ||
    request.uid.length > UID_MAX_LENGTH
  ) {
    throw new SharedQuotaRequestError('A bounded uid is required.');
  }
  assertBoundedInt(request.maxRequestsPerWindow, 'maxRequestsPerWindow', 1, MAX_LIMIT);
  assertBoundedInt(request.windowMs, 'windowMs', 1_000, MAX_WINDOW_MS);
  assertBoundedInt(request.maxConcurrentPerUser, 'maxConcurrentPerUser', 1, MAX_LIMIT);
  if (request.concurrencyTtlMs !== undefined) {
    assertBoundedInt(request.concurrencyTtlMs, 'concurrencyTtlMs', MIN_TTL_MS, MAX_TTL_MS);
  }
  const concurrencyTtlMs =
    request.concurrencyTtlMs ?? SHARED_QUOTA_DEFAULT_CONCURRENCY_TTL_MS;
  if (request.nowMs !== undefined && typeof request.nowMs !== 'number') {
    throw new SharedQuotaRequestError('nowMs must be a finite non-negative timestamp.');
  }
  const nowMs = request.nowMs ?? Date.now();
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new SharedQuotaRequestError('nowMs must be a finite non-negative timestamp.');
  }
  if (request.ip !== undefined && typeof request.ip !== 'string') {
    throw new SharedQuotaRequestError('ip must be a valid IP address or unknown.');
  }
  let ipKey: string | null = null;
  if (request.ip && request.ip !== 'unknown') {
    if (!net.isIP(request.ip)) {
      throw new SharedQuotaRequestError('ip must be a valid IP address or unknown.');
    }
    ipKey = `${request.routeKey}:ip:${request.ip.slice(0, 64)}`;
  }
  return { ipKey, concurrencyTtlMs, nowMs };
}

/**
 * Lease handle shared by both store implementations. Bogus
 * deferUntilSettled arguments (non-thenable work, NaN/negative grace)
 * throw instead of silently freeing the concurrency slot early, and the
 * throw happens before ownership transfers so release() still works.
 */
function makeLeaseHandle(
  leaseId: string,
  expiresAtMs: number,
  releaseLease: (leaseId: string) => Promise<void>
): SharedQuotaLeaseHandle {
  let released = false;
  let deferred = false;
  const doRelease = async (): Promise<void> => {
    if (released) return;
    released = true;
    await releaseLease(leaseId);
  };
  return {
    leaseId,
    expiresAtMs,
    release: async () => {
      if (!deferred) await doRelease();
    },
    deferUntilSettled: (work, graceMs = 60_000) => {
      if (released || deferred) return;
      if (
        !work ||
        (typeof work !== 'object' && typeof work !== 'function') ||
        typeof (work as Promise<unknown>).then !== 'function' ||
        !Number.isFinite(graceMs) ||
        graceMs < 0 ||
        graceMs > MAX_TTL_MS
      ) {
        throw new SharedQuotaRequestError(
          'deferUntilSettled requires promise work and a bounded graceMs.'
        );
      }
      deferred = true;
      const graceTimer = setTimeout(() => void doRelease(), graceMs);
      graceTimer.unref?.();
      const settle = () => {
        clearTimeout(graceTimer);
        void doRelease();
      };
      work.then(settle, settle);
    },
  };
}

interface QuotaBucket { timestamps: number[]; expiresAt: number }
interface ConcurrencyEntry { leaseIds: Set<string>; expiresAt: number }

export interface InMemorySharedQuotaStoreOptions {
  /** Fail-closed caps: new keys beyond these are refused, never evicted. */
  maxQuotaKeys?: number;
  maxConcurrencyKeys?: number;
}

/**
 * Development/test store. Same acquire/release semantics a durable adapter
 * must implement atomically, but per-instance and non-persistent. Refused
 * in production by resolveSharedQuotaStore.
 */
export class InMemorySharedQuotaStore implements SharedQuotaStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;

  private readonly quotaStore = new Map<string, QuotaBucket>();
  private readonly concurrencyStore = new Map<string, ConcurrencyEntry>();
  /** leaseId -> concurrency key, so release is identity-scoped. */
  private readonly leaseIndex = new Map<string, string>();
  private readonly maxQuotaKeys: number;
  private readonly maxConcurrencyKeys: number;
  private lastQuotaSweepMs = 0;

  constructor(options: InMemorySharedQuotaStoreOptions = {}) {
    const rawOptions: unknown = options;
    if (!isRecord(rawOptions)) {
      throw new SharedQuotaStoreUnavailableError(
        'In-memory shared quota store options are malformed; failing closed.'
      );
    }
    // A NaN/string/Infinity cap would silently disable the fail-closed
    // key bound (every comparison false), so caps must be bounded ints.
    const caps: unknown[] = [options.maxQuotaKeys, options.maxConcurrencyKeys];
    for (const cap of caps) {
      if (
        cap !== undefined &&
        (typeof cap !== 'number' ||
          !Number.isInteger(cap) ||
          cap < 1 ||
          cap > 1_000_000)
      ) {
        throw new SharedQuotaStoreUnavailableError(
          'In-memory shared quota store caps must be bounded integers; failing closed.'
        );
      }
    }
    this.maxQuotaKeys = options.maxQuotaKeys ?? SHARED_QUOTA_STORE_MAX_KEYS;
    this.maxConcurrencyKeys = options.maxConcurrencyKeys ?? SHARED_QUOTA_STORE_MAX_KEYS;
  }

  sizesForTests(): { quota: number; concurrency: number } {
    return { quota: this.quotaStore.size, concurrency: this.concurrencyStore.size };
  }

  private sweepExpired<V extends { expiresAt: number }>(
    store: Map<string, V>,
    nowMs: number
  ): void {
    for (const [key, value] of store) {
      if (value.expiresAt <= nowMs) store.delete(key);
    }
  }

  private ensureCapacity<V extends { expiresAt: number }>(
    store: Map<string, V>,
    maxKeys: number,
    nowMs: number,
    newKeys = 1
  ): void {
    if (store.size + newKeys <= maxKeys) return;
    this.sweepExpired(store, nowMs);
    // Fail closed: never evict unexpired quota/concurrency state.
    if (store.size + newKeys > maxKeys) {
      throw new SharedQuotaLimitError(
        'AI request capacity is temporarily full. Please retry shortly.',
        30
      );
    }
  }

  private checkBucket(
    key: string,
    max: number,
    windowMs: number,
    nowMs: number
  ): { allowed: boolean; retryAfterSeconds: number } {
    const bucket = this.quotaStore.get(key);
    if (!bucket) return { allowed: true, retryAfterSeconds: 0 };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > nowMs - windowMs);
    if (bucket.timestamps.length === 0) {
      this.quotaStore.delete(key);
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (bucket.timestamps.length >= max) {
      const retryMs = Math.max(1000, (bucket.timestamps[0] ?? nowMs) + windowMs - nowMs);
      return { allowed: false, retryAfterSeconds: Math.ceil(retryMs / 1000) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private commitBucket(key: string, windowMs: number, nowMs: number): void {
    let bucket = this.quotaStore.get(key);
    if (bucket) this.quotaStore.delete(key); // refresh position
    else {
      this.ensureCapacity(this.quotaStore, this.maxQuotaKeys, nowMs);
      bucket = { timestamps: [], expiresAt: 0 };
    }
    bucket.timestamps.push(nowMs);
    bucket.expiresAt = nowMs + windowMs;
    this.quotaStore.set(key, bucket);
  }

  async acquire(request: SharedQuotaAcquireRequest): Promise<SharedQuotaLeaseHandle> {
    const { ipKey, concurrencyTtlMs, nowMs } = validateRequest(request);
    this.sweepExpired(this.concurrencyStore, nowMs);
    if (nowMs - this.lastQuotaSweepMs >= 60_000) {
      this.sweepExpired(this.quotaStore, nowMs);
      this.lastQuotaSweepMs = nowMs;
    }
    const concKey = `${request.routeKey}:conc:${request.uid}`;
    const current = this.concurrencyStore.get(concKey);
    if ((current?.leaseIds.size ?? 0) >= request.maxConcurrentPerUser) {
      throw new SharedQuotaLimitError(
        'You already have an active AI request in progress for this tool. Please wait for it to finish.',
        5
      );
    }
    const uidKey = `${request.routeKey}:uid:${request.uid}`;
    const uidCheck = this.checkBucket(
      uidKey, request.maxRequestsPerWindow, request.windowMs, nowMs
    );
    if (!uidCheck.allowed) {
      throw new SharedQuotaLimitError(
        `Rate limit reached for this AI tool. Please wait ${uidCheck.retryAfterSeconds}s before retrying.`,
        uidCheck.retryAfterSeconds
      );
    }
    if (ipKey) {
      const ipLimit = Math.max(
        request.maxRequestsPerWindow * 3,
        request.maxRequestsPerWindow + 5
      );
      const ipCheck = this.checkBucket(ipKey, ipLimit, request.windowMs, nowMs);
      if (!ipCheck.allowed) {
        throw new SharedQuotaLimitError(
          `Network rate limit reached for this AI tool. Please wait ${ipCheck.retryAfterSeconds}s.`,
          ipCheck.retryAfterSeconds
        );
      }
    }

    const newQuotaKeys =
      (this.quotaStore.has(uidKey) ? 0 : 1) + (ipKey && !this.quotaStore.has(ipKey) ? 1 : 0);
    this.ensureCapacity(this.quotaStore, this.maxQuotaKeys, nowMs, newQuotaKeys);
    if (!current) {
      this.ensureCapacity(this.concurrencyStore, this.maxConcurrencyKeys, nowMs);
    }
    this.commitBucket(uidKey, request.windowMs, nowMs);
    if (ipKey) this.commitBucket(ipKey, request.windowMs, nowMs);

    const leaseId = crypto.randomUUID();
    const expiresAtMs = nowMs + concurrencyTtlMs;
    if (current) {
      current.leaseIds.add(leaseId);
      current.expiresAt = Math.max(current.expiresAt, expiresAtMs);
    } else {
      this.concurrencyStore.set(concKey, {
        leaseIds: new Set([leaseId]),
        expiresAt: expiresAtMs,
      });
    }
    this.leaseIndex.set(leaseId, concKey);

    return makeLeaseHandle(leaseId, expiresAtMs, (id) => this.release(id));
  }

  async release(leaseId: string): Promise<void> {
    const concKey = this.leaseIndex.get(leaseId);
    if (!concKey) return; // unknown or already released: no-op
    this.leaseIndex.delete(leaseId);
    const active = this.concurrencyStore.get(concKey);
    if (!active) return;
    // Remove only this lease's identity: a stale release after TTL expiry
    // and re-acquisition must not free a newer lease's slot.
    active.leaseIds.delete(leaseId);
    if (active.leaseIds.size === 0) this.concurrencyStore.delete(concKey);
  }
}

/**
 * File-backed durable shared quota store — LOCAL INTEGRATION HARNESS ONLY.
 *
 * Why it exists: production integration tests run the real production build,
 * whose fail-closed guard requires a durable shared store. This store is
 * genuinely durable on one host (state persisted to a JSON file with
 * fsync + atomic rename, serialised by an in-process queue and a
 * cross-process lock directory, quota/lease semantics identical to the
 * in-memory store, corrupt state fails closed 503 and never resets quota).
 * It is NOT a commercial production backend: it does not span hosts, so
 * multi-instance deployment still requires Firestore/Redis. Resolution
 * therefore demands every integration opt-in at once (see
 * resolveFileStoreForIntegration): explicit allow flag, state file under
 * the OS temp dir, and a loopback bind hostname. Missing any one, the
 * production 503 stands — the guard is not weakened for real deployments.
 */
interface FileQuotaState {
  version: 1;
  quota: Record<string, { timestamps: number[]; expiresAt: number }>;
  concurrency: Record<string, { leaseIds: string[]; expiresAt: number }>;
  leases: Record<string, string>;
}

const fileStoreQueues = new Map<string, Promise<unknown>>();
const fileStoreInstances = new Map<string, FileSharedQuotaStore>();

export class FileSharedQuotaStore implements SharedQuotaStore {
  readonly kind = 'durable' as const;
  readonly durable = true;
  private readonly file: string;
  private readonly alertDispatcher?: AlertDispatcher;

  constructor(file: string, options: { alertDispatcher?: AlertDispatcher } = {}) {
    const rawOptions: unknown = options;
    if (!isRecord(rawOptions)) {
      throw new SharedQuotaStoreUnavailableError(
        'File shared quota store options are malformed; failing closed.'
      );
    }
    if (typeof file !== 'string' || !path.isAbsolute(file)) {
      throw new SharedQuotaStoreUnavailableError(
        'File shared quota store requires an absolute state file path.'
      );
    }
    this.file = file;
    this.alertDispatcher = options.alertDispatcher;
  }

  private async withLock<T>(work: () => T): Promise<T> {
    const previous = fileStoreQueues.get(this.file) ?? Promise.resolve();
    let releaseQueue!: () => void;
    const gate = new Promise<void>((resolve) => { releaseQueue = resolve; });
    fileStoreQueues.set(this.file, previous.then(() => gate));
    await previous.catch(() => {});
    const lockDir = `${this.file}.lock`;
    const deadline = Date.now() + 5_000;
    for (;;) {
      try {
        fs.mkdirSync(lockDir);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw unavailable();
        try {
          if (Date.now() - fs.statSync(lockDir).mtimeMs > 30_000) {
            fs.rmdirSync(lockDir);
            continue;
          }
        } catch { /* lock vanished; retry */ }
        if (Date.now() > deadline) throw unavailable();
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }
    try {
      return work();
    } finally {
      try { fs.rmdirSync(lockDir); } catch { /* already gone */ }
      releaseQueue();
    }
  }

  private load(): FileQuotaState {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { version: 1, quota: {}, concurrency: {}, leases: {} };
      }
      throw unavailable();
    }
    try {
      const parsed = JSON.parse(raw) as FileQuotaState;
      if (
        parsed.version !== 1 ||
        typeof parsed.quota !== 'object' || parsed.quota === null ||
        typeof parsed.concurrency !== 'object' || parsed.concurrency === null ||
        typeof parsed.leases !== 'object' || parsed.leases === null
      ) throw new Error('shape');
      return parsed;
    } catch {
      // Corrupt durable state must never silently reset quota.
      throw unavailable();
    }
  }

  private persist(state: FileQuotaState): void {
    const tmp = `${this.file}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      const fd = fs.openSync(tmp, 'w', 0o600);
      try {
        fs.writeFileSync(fd, JSON.stringify(state));
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, this.file);
      const dirFd = fs.openSync(path.dirname(this.file), 'r');
      try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    } catch {
      try { fs.unlinkSync(tmp); } catch { /* absent */ }
      throw unavailable();
    }
  }

  async acquire(request: SharedQuotaAcquireRequest): Promise<SharedQuotaLeaseHandle> {
    try {
      return await this.acquireInner(request);
    } catch (error) {
      // Store-unavailable only: limit (429) and request (400/499) errors
      // are business/client outcomes, not store failures.
      if (error instanceof SharedQuotaStoreUnavailableError) {
        await alertOnQuotaStoreFailure(
          { operation: 'shared-quota-acquire', error },
          this.alertDispatcher
        );
      }
      throw error;
    }
  }

  private async acquireInner(
    request: SharedQuotaAcquireRequest
  ): Promise<SharedQuotaLeaseHandle> {
    const { ipKey, concurrencyTtlMs, nowMs } = validateRequest(request);
    return this.withLock(() => {
      const state = this.load();
      for (const [key, entry] of Object.entries(state.concurrency)) {
        if (entry.expiresAt <= nowMs) {
          for (const id of entry.leaseIds) delete state.leases[id];
          delete state.concurrency[key];
        }
      }
      const concKey = `${request.routeKey}:conc:${request.uid}`;
      const current = state.concurrency[concKey];
      if ((current?.leaseIds.length ?? 0) >= request.maxConcurrentPerUser) {
        throw new SharedQuotaLimitError(
          'You already have an active AI request in progress for this tool. Please wait for it to finish.',
          5
        );
      }
      const check = (key: string, max: number): number => {
        const bucket = state.quota[key];
        if (!bucket) return 0;
        bucket.timestamps = bucket.timestamps.filter((ts) => ts > nowMs - request.windowMs);
        if (bucket.timestamps.length === 0) { delete state.quota[key]; return 0; }
        return bucket.timestamps.length >= max
          ? Math.ceil(Math.max(1000, (bucket.timestamps[0] ?? nowMs) + request.windowMs - nowMs) / 1000)
          : 0;
      };
      const uidKey = `${request.routeKey}:uid:${request.uid}`;
      const uidRetry = check(uidKey, request.maxRequestsPerWindow);
      if (uidRetry) {
        throw new SharedQuotaLimitError(
          `Rate limit reached for this AI tool. Please wait ${uidRetry}s before retrying.`,
          uidRetry
        );
      }
      if (ipKey) {
        const ipLimit = Math.max(request.maxRequestsPerWindow * 3, request.maxRequestsPerWindow + 5);
        const ipRetry = check(ipKey, ipLimit);
        if (ipRetry) {
          throw new SharedQuotaLimitError(
            `Network rate limit reached for this AI tool. Please wait ${ipRetry}s.`,
            ipRetry
          );
        }
      }
      const newQuotaKeys = (state.quota[uidKey] ? 0 : 1) + (ipKey && !state.quota[ipKey] ? 1 : 0);
      if (Object.keys(state.quota).length + newQuotaKeys > SHARED_QUOTA_STORE_MAX_KEYS ||
          (!current && Object.keys(state.concurrency).length + 1 > SHARED_QUOTA_STORE_MAX_KEYS)) {
        throw new SharedQuotaLimitError(
          'AI request capacity is temporarily full. Please retry shortly.', 30
        );
      }
      const commit = (key: string) => {
        const bucket = state.quota[key] ?? { timestamps: [], expiresAt: 0 };
        bucket.timestamps.push(nowMs);
        bucket.expiresAt = nowMs + request.windowMs;
        state.quota[key] = bucket;
      };
      commit(uidKey);
      if (ipKey) commit(ipKey);
      const leaseId = crypto.randomUUID();
      const expiresAtMs = nowMs + concurrencyTtlMs;
      if (current) {
        current.leaseIds.push(leaseId);
        current.expiresAt = Math.max(current.expiresAt, expiresAtMs);
      } else {
        state.concurrency[concKey] = { leaseIds: [leaseId], expiresAt: expiresAtMs };
      }
      state.leases[leaseId] = concKey;
      this.persist(state);

      return makeLeaseHandle(leaseId, expiresAtMs, (id) => this.release(id));
    });
  }

  async release(leaseId: string): Promise<void> {
    try {
      await this.releaseInner(leaseId);
    } catch (error) {
      if (error instanceof SharedQuotaStoreUnavailableError) {
        await alertOnQuotaStoreFailure(
          { operation: 'shared-quota-release', error },
          this.alertDispatcher
        );
      }
      throw error;
    }
  }

  private async releaseInner(leaseId: string): Promise<void> {
    await this.withLock(() => {
      const state = this.load();
      const concKey = state.leases[leaseId];
      if (!concKey) return;
      delete state.leases[leaseId];
      const active = state.concurrency[concKey];
      if (active) {
        active.leaseIds = active.leaseIds.filter((id) => id !== leaseId);
        if (active.leaseIds.length === 0) delete state.concurrency[concKey];
      }
      this.persist(state);
    });
  }
}

function unavailable(): SharedQuotaStoreUnavailableError {
  return new SharedQuotaStoreUnavailableError(
    'File shared quota store state is unavailable or corrupt; failing closed.'
  );
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

/**
 * Resolve the file store only for the local production-integration harness.
 * Returns null when CLPA_SHARED_QUOTA_STORE does not name 'file'; throws
 * 503 when it does but any integration opt-in is missing, so a partial
 * configuration can never silently fall back to in-memory state.
 */
function resolveFileStoreForIntegration(
  env: Record<string, string | undefined>,
  alertDispatcher?: AlertDispatcher
): SharedQuotaStore | null {
  if (env.CLPA_SHARED_QUOTA_STORE !== 'file') return null;
  const file = env.CLPA_SHARED_QUOTA_STORE_FILE ?? '';
  const host = env.CLPA_HOST ?? env.HOSTNAME ?? '';
  let underTmp = false;
  if (path.isAbsolute(file)) {
    try {
      const tmp = fs.realpathSync(os.tmpdir());
      const dir = fs.realpathSync(path.dirname(file));
      underTmp = dir === tmp || dir.startsWith(`${tmp}${path.sep}`);
    } catch { underTmp = false; }
  }
  if (
    env.CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION !== 'true' ||
    !underTmp ||
    !LOOPBACK_HOSTS.has(host)
  ) {
    throw new SharedQuotaStoreUnavailableError(
      'File shared quota store is integration-harness only: it requires ' +
      'CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION=true, a state file under ' +
      'the OS temp directory, and a loopback bind hostname. Refusing it.'
    );
  }
  let instance = fileStoreInstances.get(file);
  if (!instance) {
    instance = new FileSharedQuotaStore(file, { alertDispatcher });
    fileStoreInstances.set(file, instance);
  }
  return instance;
}

export interface ResolveSharedQuotaStoreOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Injected durable adapter. Must declare durable: true. */
  durableStore?: SharedQuotaStore;
  /** Ops-alert dispatcher for store-unavailable failures (provider OFF). */
  alertDispatcher?: AlertDispatcher;
}

let sharedInMemoryStore: InMemorySharedQuotaStore | null = null;

/**
 * Resolve the shared quota/lease store for this process.
 *
 * Production: only an injected durable adapter is accepted. Without one
 * this throws SharedQuotaStoreUnavailableError — including when
 * CLPA_SHARED_QUOTA_STORE names a backend ('redis', 'firestore', ...)
 * because no adapter is wired yet and env text must not unlock AI paths
 * with per-instance quota state.
 * Development/test: a shared in-memory store.
 */
export function resolveSharedQuotaStore(
  options: ResolveSharedQuotaStoreOptions = {}
): SharedQuotaStore {
  const rawOptions: unknown = options;
  if (!isRecord(rawOptions)) {
    throw new SharedQuotaStoreUnavailableError(
      'Shared quota store options are malformed; failing closed rather than falling back to in-memory state.'
    );
  }
  try {
    return resolveSharedQuotaStoreInner(options);
  } catch (error) {
    if (error instanceof SharedQuotaStoreUnavailableError) {
      // Fire-and-forget: this resolver is synchronous, the helper never
      // throws, and the 503 below is unchanged. Cooldown dedupes repeats.
      void alertOnQuotaStoreFailure(
        { operation: 'shared-quota-resolve', error },
        options.alertDispatcher
      );
    }
    throw error;
  }
}

const KNOWN_ENV_KEYS = [
  'NODE_ENV',
  'CLPA_SHARED_QUOTA_STORE',
  'CLPA_SHARED_QUOTA_STORE_FILE',
  'CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION',
  'CLPA_HOST',
  'HOSTNAME',
] as const;

function resolveSharedQuotaStoreInner(
  options: ResolveSharedQuotaStoreOptions
): SharedQuotaStore {
  if (
    options.env !== undefined &&
    (!isRecord(options.env) ||
      KNOWN_ENV_KEYS.some(
        (key) =>
          options.env?.[key] !== undefined &&
          typeof options.env[key] !== 'string'
      ))
  ) {
    throw new SharedQuotaStoreUnavailableError(
      'Shared quota store env declaration is malformed; failing closed.'
    );
  }
  const env = options.env ?? process.env;
  // NODE_ENV resolves against process.env: env:{} must not mask a
  // production process and unlock the in-memory store.
  const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
  if (options.durableStore !== undefined) {
    const store: unknown = options.durableStore;
    if (
      !isRecord(store) ||
      store.kind !== 'durable' ||
      store.durable !== true ||
      typeof store.acquire !== 'function' ||
      typeof store.release !== 'function'
    ) {
      throw new SharedQuotaStoreUnavailableError(
        'Injected shared quota store is not a durable store; refusing it.'
      );
    }
    return options.durableStore;
  }
  const fileStore = resolveFileStoreForIntegration(env, options.alertDispatcher);
  if (fileStore) return fileStore;
  if (nodeEnv === 'production') {
    throw new SharedQuotaStoreUnavailableError(
      'Durable shared quota/concurrency lease store is not configured; AI quota paths fail closed in production. In-memory quota state is development/test only.'
    );
  }
  if (!sharedInMemoryStore) {
    sharedInMemoryStore = new InMemorySharedQuotaStore();
  }
  return sharedInMemoryStore;
}

/** Test isolation: drop the shared dev/test in-memory store. */
export function resetSharedQuotaStoreForTests(): void {
  sharedInMemoryStore = null;
}
