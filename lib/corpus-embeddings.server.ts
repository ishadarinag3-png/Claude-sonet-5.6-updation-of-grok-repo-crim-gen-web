/**
 * Shared corpus-embedding cache for /api/ai/semantic-search
 * (BUG-002/003 residual).
 *
 * The corpus embedding is one expensive provider call shared by every
 * request, so it cannot be tied to any single request's AbortSignal:
 * aborting it when one caller times out or disconnects would fail every
 * other caller waiting on it. Semantics instead:
 *
 * - Concurrent first callers share ONE in-flight computation.
 * - A caller's AbortSignal only stops that caller waiting (it rejects
 *   with an AbortError); the shared computation is never cancelled or
 *   poisoned, and if it succeeds the result is still cached. Even if
 *   every current caller aborts, the already-started computation runs to
 *   completion to warm the cache — the provider cost is already incurred
 *   and it is bounded to a single call.
 * - Provider failures and incomplete results (embedding count mismatch,
 *   empty/missing/non-finite vectors, inconsistent dimensions) are NOT
 *   cached; the next caller retries the computation.
 * - The shared computation itself is bounded by an internal timeout
 *   (default 30s, aligned with the semantic-search route time budget —
 *   SEMANTIC_SEARCH_QUOTA.timeoutMs in the route, which also passes it
 *   explicitly). Without it a hung provider call would hold the
 *   in-flight slot forever and every later caller would keep joining
 *   the hung computation. On timeout every waiter rejects with
 *   CorpusEmbeddingsTimeoutError, the slot is cleared so the next
 *   caller retries fresh, and the internal AbortSignal passed to the
 *   embed function is aborted so the provider call itself is cancelled
 *   where the provider honours it. A provider that ignores the signal
 *   and settles late can neither populate the cache nor displace a
 *   retry already in flight, and its late rejection is always handled.
 *   (A retry may therefore briefly overlap a still-hung predecessor
 *   that ignored the abort; that is bounded to one extra call.)
 * - A complete successful result is cached for the process lifetime
 *   (per-instance, like the quota stores; the corpus is static content).
 *
 * The embed function is injected so this is unit-testable without a
 * provider, and so the route controls client construction (external AI
 * OFF / missing key must surface at call time, not import time).
 */

export interface CorpusDocInput {
  id: string;
  type: string;
  title: string;
  titlePa: string;
  subtitle: string;
  href: string;
  text: string;
}

export interface EmbeddedCorpusDoc {
  id: string;
  type: string;
  title: string;
  titlePa: string;
  subtitle: string;
  href: string;
  vector: number[];
}

/**
 * Embeds every text, returning one vector per text, in order. The
 * signal is the cache-internal timeout signal (never a per-request
 * signal): it aborts only when the shared computation exceeds its
 * time budget, so implementations should forward it to the provider.
 */
export type EmbedCorpusTexts = (
  texts: readonly string[],
  signal: AbortSignal
) => Promise<ReadonlyArray<ReadonlyArray<number> | null | undefined>>;

export class CorpusEmbeddingsIncompleteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorpusEmbeddingsIncompleteError';
  }
}

/**
 * Default shared-computation budget. Aligned with the semantic-search
 * route time budget (SEMANTIC_SEARCH_QUOTA.timeoutMs = 30_000 in
 * app/api/ai/semantic-search/route.ts, which passes it explicitly so
 * the two cannot drift): a corpus computation that cannot finish
 * within one route budget is treated as hung rather than joined
 * forever.
 */
export const DEFAULT_CORPUS_EMBEDDING_TIMEOUT_MS = 30_000;

export class CorpusEmbeddingsTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`Corpus embedding timed out after ${timeoutMs}ms; the shared computation was abandoned and the next caller will retry.`);
    this.name = 'CorpusEmbeddingsTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export interface CorpusEmbeddingCacheOptions {
  /** Shared-computation budget in ms. Default DEFAULT_CORPUS_EMBEDDING_TIMEOUT_MS. */
  timeoutMs?: number;
  /**
   * Expected vector dimension. When declared, a provider returning a
   * consistently wrong dimension is incomplete (never cached)
   * instead of silently poisoning downstream similarity maths.
   */
  expectedDimension?: number;
  /** Injectable timer for deterministic tests; defaults to setTimeout. */
  setTimeoutFn?: (callback: () => void, ms: number) => unknown;
  /** Cancels a handle returned by setTimeoutFn; defaults to clearTimeout. */
  clearTimeoutFn?: (handle: unknown) => void;
}

/** Hard cap on one embedding vector's dimension (memory bound). */
export const MAX_CORPUS_EMBEDDING_DIMENSION = 16_384;

export interface CorpusEmbeddingCache {
  get(signal?: AbortSignal): Promise<EmbeddedCorpusDoc[]>;
}

function abortError(signal: AbortSignal): unknown {
  // Prefer the signal's own reason (an AbortError DOMException by
  // default); fall back for runtimes that do not populate it.
  if (signal.reason !== undefined) return signal.reason;
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function waitWithAbort<T>(shared: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return shared;
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    try {
      signal.addEventListener('abort', onAbort, { once: true });
    } catch (error) {
      reject(error);
      return;
    }
    shared.then(
      (value) => {
        try { signal.removeEventListener('abort', onAbort); } catch { /* inert */ }
        resolve(value);
      },
      (error) => {
        try { signal.removeEventListener('abort', onAbort); } catch { /* inert */ }
        reject(error);
      }
    );
  });
}

/**
 * A caller signal must actually look like an AbortSignal. Bogus
 * declarations (truthy-string aborted, missing listener methods,
 * throwing getters) reject the call instead of throwing
 * synchronously or being treated as a live signal.
 */
function validateSignal(signal: unknown): AbortSignal | undefined {
  if (signal === undefined || signal === null) return undefined;
  const candidate = signal as Partial<AbortSignal>;
  if (
    typeof candidate !== 'object' ||
    typeof candidate.aborted !== 'boolean' ||
    typeof candidate.addEventListener !== 'function' ||
    typeof candidate.removeEventListener !== 'function'
  ) {
    throw new TypeError('Corpus embedding signal must be an AbortSignal.');
  }
  return signal as AbortSignal;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function createCorpusEmbeddingCache(
  corpus: readonly CorpusDocInput[],
  embed: EmbedCorpusTexts,
  options: CorpusEmbeddingCacheOptions = {}
): CorpusEmbeddingCache {
  // Bogus construction declarations fail fast here, not as a
  // per-request TypeError: non-array corpus, non-function embed,
  // null/non-record options, non-function timers, and a NaN/string/
  // unbounded timeout (a NaN timeout would silently unbound the
  // shared computation).
  if (!Array.isArray(corpus)) {
    throw new TypeError('Corpus embedding corpus must be an array.');
  }
  if (typeof embed !== 'function') {
    throw new TypeError('Corpus embedding embed must be a function.');
  }
  if (!isRecord(options)) {
    throw new TypeError('Corpus embedding options must be a record.');
  }
  const timeoutMs: unknown = options.timeoutMs ?? DEFAULT_CORPUS_EMBEDDING_TIMEOUT_MS;
  // Upper bound is the largest delay setTimeout honours without
  // overflowing to ~1ms.
  if (
    typeof timeoutMs !== 'number' ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new RangeError(
      `Corpus embedding timeoutMs must be a positive finite number, got ${String(timeoutMs)}.`
    );
  }
  const expectedDimension: unknown = options.expectedDimension;
  if (
    expectedDimension !== undefined &&
    (typeof expectedDimension !== 'number' ||
      !Number.isSafeInteger(expectedDimension) ||
      expectedDimension < 1 ||
      expectedDimension > MAX_CORPUS_EMBEDDING_DIMENSION)
  ) {
    throw new RangeError(
      `Corpus embedding expectedDimension must be an integer in 1..${MAX_CORPUS_EMBEDDING_DIMENSION}.`
    );
  }
  if (options.setTimeoutFn !== undefined && typeof options.setTimeoutFn !== 'function') {
    throw new TypeError('Corpus embedding setTimeoutFn must be a function.');
  }
  if (options.clearTimeoutFn !== undefined && typeof options.clearTimeoutFn !== 'function') {
    throw new TypeError('Corpus embedding clearTimeoutFn must be a function.');
  }
  const setTimeoutFn =
    options.setTimeoutFn ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimeoutFn =
    options.clearTimeoutFn ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  // Snapshot the corpus at construction: fields are read exactly
  // once and validated, so later mutation (including during the
  // embed await) cannot relabel a doc with another doc's vector.
  const seenIds = new Set<string>();
  const docsSnapshot: CorpusDocInput[] = corpus.slice().map((item, idx) => {
    if (!isRecord(item)) {
      throw new TypeError(`Corpus embedding doc at index ${idx} must be a record.`);
    }
    const snapshot: CorpusDocInput = {
      id: item.id as string,
      type: item.type as string,
      title: item.title as string,
      titlePa: item.titlePa as string,
      subtitle: item.subtitle as string,
      href: item.href as string,
      text: item.text as string,
    };
    for (const [field, value] of Object.entries(snapshot)) {
      if (typeof value !== 'string' || (field === 'id' && value.length === 0)) {
        throw new TypeError(
          `Corpus embedding doc at index ${idx} has a malformed ${field}.`
        );
      }
    }
    if (seenIds.has(snapshot.id)) {
      throw new TypeError(`Corpus embedding doc id duplicated: ${snapshot.id}.`);
    }
    seenIds.add(snapshot.id);
    return Object.freeze(snapshot);
  });

  let cached: EmbeddedCorpusDoc[] | null = null;
  let inFlight: Promise<EmbeddedCorpusDoc[]> | null = null;

  async function compute(signal: AbortSignal): Promise<EmbeddedCorpusDoc[]> {
    if (docsSnapshot.length === 0) {
      return Object.freeze([]) as unknown as EmbeddedCorpusDoc[];
    }
    const embeddings = await embed(
      docsSnapshot.map((item) => item.text.slice(0, 1500)),
      signal,
    );
    if (!Array.isArray(embeddings) || embeddings.length !== docsSnapshot.length) {
      throw new CorpusEmbeddingsIncompleteError(
        `Corpus embedding incomplete: expected ${docsSnapshot.length} vectors, got ${
          Array.isArray(embeddings) ? embeddings.length : 0
        }.`
      );
    }
    // Copy the outer array once so index getters cannot swap vectors
    // between the count check and validation.
    const vectorItems = embeddings.slice();
    let dimension = (expectedDimension as number | undefined) ?? -1;
    const docs = docsSnapshot.map((item, idx) => {
      const rawVector: unknown = vectorItems[idx];
      // Only a real array or typed array is a vector: strings and
      // array-like objects are incomplete, never a TypeError.
      const isTypedArray =
        ArrayBuffer.isView(rawVector) && !(rawVector instanceof DataView);
      if (!Array.isArray(rawVector) && !isTypedArray) {
        throw new CorpusEmbeddingsIncompleteError(
          `Corpus embedding incomplete: missing or invalid vector at index ${idx}.`
        );
      }
      // Copy first, then validate the copy: a flipping index getter
      // cannot pass validation with one value and cache another.
      const vector = Array.from(rawVector as ArrayLike<unknown>);
      if (
        vector.length === 0 ||
        vector.length > MAX_CORPUS_EMBEDDING_DIMENSION ||
        (dimension !== -1 && vector.length !== dimension) ||
        !vector.every(
          (value) => typeof value === 'number' && Number.isFinite(value),
        )
      ) {
        throw new CorpusEmbeddingsIncompleteError(
          `Corpus embedding incomplete: missing or invalid vector at index ${idx}.`
        );
      }
      dimension = vector.length;
      return Object.freeze({
        id: item.id,
        type: item.type,
        title: item.title,
        titlePa: item.titlePa,
        subtitle: item.subtitle,
        href: item.href,
        vector: Object.freeze(vector as number[]) as unknown as number[],
      });
    });
    // Frozen: the cached array is shared by every caller, so caller
    // mutation must not poison it for everyone else.
    return Object.freeze(docs) as unknown as EmbeddedCorpusDoc[];
  }

  function startComputation(): Promise<EmbeddedCorpusDoc[]> {
    const controller = new AbortController();
    let settled = false;
    let timer: unknown;
    let computation!: Promise<EmbeddedCorpusDoc[]>;

    let timerError: unknown;
    const timeout = new Promise<never>((_resolve, reject) => {
      try {
        timer = setTimeoutFn(() => {
          // Inert if the computation already settled (stale callback) or
          // was already abandoned: it must never abort a successor.
          if (settled) return;
          settled = true;
          const error = new CorpusEmbeddingsTimeoutError(timeoutMs as number);
          // Clear the slot synchronously so the next caller retries
          // fresh instead of joining this hung computation.
          if (inFlight === computation) inFlight = null;
          // Reject before aborting: aborting synchronously triggers the
          // provider's own rejection, which must not win over the typed
          // timeout for the waiters.
          reject(error);
          controller.abort(error);
        }, timeoutMs as number);
      } catch (error) {
        timerError = error;
        reject(error);
      }
    });
    if (timerError !== undefined) {
      // Timer could not be scheduled: never start unbounded work.
      timeout.catch(() => {});
      return Promise.reject(timerError);
    }

    // compute() is async, so a synchronous embed throw is a rejection.
    const raw = compute(controller.signal);
    // The race below subscribes to raw, but handle it explicitly too:
    // a provider that ignores the abort and rejects late must never
    // surface as an unhandled rejection.
    raw.then(
      () => {},
      () => {}
    );
    computation = Promise.race([raw, timeout]);
    computation.then(
      () => {
        settled = true;
        // A throwing clearTimeoutFn must not become an unhandled
        // rejection or mask the computation outcome.
        try { clearTimeoutFn(timer); } catch { /* inert */ }
      },
      () => {
        settled = true;
        try { clearTimeoutFn(timer); } catch { /* inert */ }
      }
    );
    return computation;
  }

  return {
    get(signal?: AbortSignal): Promise<EmbeddedCorpusDoc[]> {
      let validSignal: AbortSignal | undefined;
      try {
        validSignal = validateSignal(signal);
        if (validSignal?.aborted) return Promise.reject(abortError(validSignal));
      } catch (error) {
        return Promise.reject(error);
      }
      if (cached) return Promise.resolve(cached);
      if (!inFlight) {
        let computation: Promise<EmbeddedCorpusDoc[]>;
        try {
          computation = startComputation();
        } catch (error) {
          // e.g. a setTimeoutFn that throws when called: reject this
          // call, leave no poisoned in-flight slot behind.
          return Promise.reject(error);
        }
        inFlight = computation;
        // Cache only complete successes from the computation still
        // holding the slot; always clear the slot so failures,
        // incomplete results and timeouts are retried by the next
        // caller. A timed-out computation that settles late no longer
        // holds the slot (cleared at timeout, possibly replaced by a
        // retry), so it can neither populate the cache nor clear the
        // retry's slot. Both branches handled here, so a shared
        // rejection is never unhandled even if every waiter aborted.
        computation.then(
          (docs) => {
            if (inFlight === computation) {
              cached = docs;
              inFlight = null;
            }
          },
          () => {
            if (inFlight === computation) inFlight = null;
          }
        );
      }
      return waitWithAbort(inFlight, validSignal);
    },
  };
}
