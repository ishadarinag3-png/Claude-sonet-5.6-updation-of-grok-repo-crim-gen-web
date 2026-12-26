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

/** Embeds every text, returning one vector per text, in order. */
export type EmbedCorpusTexts = (
  texts: readonly string[]
) => Promise<ReadonlyArray<ReadonlyArray<number> | null | undefined>>;

export class CorpusEmbeddingsIncompleteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorpusEmbeddingsIncompleteError';
  }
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
  embed: EmbedCorpusTexts
): CorpusEmbeddingCache {
  let cached: EmbeddedCorpusDoc[] | null = null;
  let inFlight: Promise<EmbeddedCorpusDoc[]> | null = null;

  async function compute(): Promise<EmbeddedCorpusDoc[]> {
    if (corpus.length === 0) return [];
    const embeddings = await embed(corpus.map((item) => item.text.slice(0, 1500)));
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

  return {
    get(signal?: AbortSignal): Promise<EmbeddedCorpusDoc[]> {
      if (signal?.aborted) return Promise.reject(abortError(signal));
      if (cached) return Promise.resolve(cached);
      if (!inFlight) {
        const computation = compute();
        inFlight = computation;
        // Cache only complete successes; always clear the in-flight slot
        // so failures/incomplete results are retried by the next caller.
        // Both branches handled here, so a shared rejection is never
        // unhandled even if every waiter already aborted.
        computation.then(
          (docs) => {
            cached = docs;
            if (inFlight === computation) inFlight = null;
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
