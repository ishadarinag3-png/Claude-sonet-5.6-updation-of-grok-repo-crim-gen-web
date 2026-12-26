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
  /** Injectable timer for deterministic tests; defaults to setTimeout. */
  setTimeoutFn?: (callback: () => void, ms: number) => unknown;
  /** Cancels a handle returned by setTimeoutFn; defaults to clearTimeout. */
  clearTimeoutFn?: (handle: unknown) => void;
}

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
    signal.addEventListener('abort', onAbort, { once: true });
    shared.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

export function createCorpusEmbeddingCache(
  corpus: readonly CorpusDocInput[],
  embed: EmbedCorpusTexts,
  options: CorpusEmbeddingCacheOptions = {}
): CorpusEmbeddingCache {
  const timeoutMs = options.timeoutMs ?? DEFAULT_CORPUS_EMBEDDING_TIMEOUT_MS;
  // Upper bound is the largest delay setTimeout honours without
  // overflowing to ~1ms.
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
    throw new RangeError(
      `Corpus embedding timeoutMs must be a positive finite number, got ${timeoutMs}.`
    );
  }
  const setTimeoutFn =
    options.setTimeoutFn ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimeoutFn =
    options.clearTimeoutFn ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  let cached: EmbeddedCorpusDoc[] | null = null;
  let inFlight: Promise<EmbeddedCorpusDoc[]> | null = null;

  async function compute(signal: AbortSignal): Promise<EmbeddedCorpusDoc[]> {
    if (corpus.length === 0) return [];
    const embeddings = await embed(corpus.map((item) => item.text.slice(0, 1500)), signal);
    if (!embeddings || embeddings.length !== corpus.length) {
      throw new CorpusEmbeddingsIncompleteError(
        `Corpus embedding incomplete: expected ${corpus.length} vectors, got ${embeddings?.length ?? 0}.`
      );
    }
    let dimension = -1;
    const docs = corpus.map((item, idx) => {
      const vector = embeddings[idx];
      if (
        !vector ||
        vector.length === 0 ||
        (dimension !== -1 && vector.length !== dimension) ||
        !vector.every((value) => Number.isFinite(value))
      ) {
        throw new CorpusEmbeddingsIncompleteError(
          `Corpus embedding incomplete: missing or invalid vector at index ${idx}.`
        );
      }
      dimension = vector.length;
      return {
        id: item.id,
        type: item.type,
        title: item.title,
        titlePa: item.titlePa,
        subtitle: item.subtitle,
        href: item.href,
        vector: [...vector],
      };
    });
    return docs;
  }

  function startComputation(): Promise<EmbeddedCorpusDoc[]> {
    const controller = new AbortController();
    let settled = false;
    let timer: unknown;
    let computation!: Promise<EmbeddedCorpusDoc[]>;

    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeoutFn(() => {
        // Inert if the computation already settled (stale callback) or
        // was already abandoned: it must never abort a successor.
        if (settled) return;
        settled = true;
        const error = new CorpusEmbeddingsTimeoutError(timeoutMs);
        // Clear the slot synchronously so the next caller retries
        // fresh instead of joining this hung computation.
        if (inFlight === computation) inFlight = null;
        // Reject before aborting: aborting synchronously triggers the
        // provider's own rejection, which must not win over the typed
        // timeout for the waiters.
        reject(error);
        controller.abort(error);
      }, timeoutMs);
    });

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
        clearTimeoutFn(timer);
      },
      () => {
        settled = true;
        clearTimeoutFn(timer);
      }
    );
    return computation;
  }

  return {
    get(signal?: AbortSignal): Promise<EmbeddedCorpusDoc[]> {
      if (signal?.aborted) return Promise.reject(abortError(signal));
      if (cached) return Promise.resolve(cached);
      if (!inFlight) {
        const computation = startComputation();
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
      return waitWithAbort(inFlight, signal);
    },
  };
}
