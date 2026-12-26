import { MAX_CORPUS_EMBEDDING_DIMENSION } from '@/lib/corpus-embeddings.server';

/**
 * Semantic-search embedding configuration and fail-closed parsing for
 * /api/ai/semantic-search.
 *
 * Dimension source (audited 2026-12-26): no embedding dimension is
 * documented anywhere in this codebase — the model name was a bare
 * literal repeated in the route, no outputDimensionality is requested
 * from the provider, and test fixtures use toy vectors. Inventing a
 * dimension (e.g. assuming a provider default) could reject every
 * real vector or bless a wrong one, so none is hardcoded here.
 * Instead:
 *
 * - The model is the single named constant below, used for the corpus
 *   embed, the query embed and the response's modelUsed, so the three
 *   can never drift apart.
 * - The owner may DECLARE the expected dimension via
 *   CLPA_SEMANTIC_SEARCH_EMBEDDING_DIMENSION once it is verified
 *   against the live provider. Parsing is strict (plain decimal, no
 *   sign/space/leading zeros/decimal point/exponent, 1..cap): a bogus
 *   declared value is a configuration error and the route fails
 *   closed before reserving usage or touching the provider — it is
 *   never silently ignored, because ignoring it would quietly drop
 *   the very check the owner asked for. Unset/empty means undeclared.
 * - Declared or not, dimensions must be CONSISTENT: the corpus cache
 *   enforces one dimension across corpus vectors (and the declared
 *   dimension when wired in), and ranking refuses a query vector
 *   whose dimension differs from the corpus/declared dimension
 *   instead of silently scoring every doc 0 or NaN.
 *
 * The config is resolved once at route-module load, matching the
 * process-lifetime corpus cache: the declared dimension cannot change
 * mid-process under an already-cached corpus.
 */

/** The one embedding model for corpus + query + modelUsed. */
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';

/** Env var declaring the expected embedding dimension (see header). */
export const SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV =
  'CLPA_SEMANTIC_SEARCH_EMBEDDING_DIMENSION';

export class SemanticSearchEmbeddingConfigError extends Error {
  constructor() {
    // The declared value is never echoed.
    super(
      `${SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV} must be a plain decimal integer in 1..${MAX_CORPUS_EMBEDDING_DIMENSION}, or unset.`
    );
    this.name = 'SemanticSearchEmbeddingConfigError';
  }
}

/**
 * The declared expected dimension, or undefined when undeclared
 * (unset/empty). Throws SemanticSearchEmbeddingConfigError on any
 * bogus declaration, including non-string values and throwing
 * getters; the env value is read exactly once.
 */
export function resolveDeclaredEmbeddingDimension(
  env: Record<string, string | undefined> = process.env
): number | undefined {
  let raw: unknown;
  try {
    raw = env[SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV];
  } catch {
    throw new SemanticSearchEmbeddingConfigError();
  }
  if (raw === undefined || raw === '') return undefined;
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,9}$/.test(raw)) {
    throw new SemanticSearchEmbeddingConfigError();
  }
  const dimension = Number(raw);
  if (!Number.isSafeInteger(dimension) || dimension > MAX_CORPUS_EMBEDDING_DIMENSION) {
    throw new SemanticSearchEmbeddingConfigError();
  }
  return dimension;
}

export interface SemanticSearchEmbeddingConfig {
  expectedDimension: number | undefined;
  configError: SemanticSearchEmbeddingConfigError | null;
}

/**
 * Non-throwing resolution for route-module construction: a bogus
 * declaration is carried as configError so the route can fail closed
 * per request (after kill switch/auth, before usage/provider) instead
 * of dying at import time. The corpus cache is only ever used when
 * configError is null.
 */
export function resolveSemanticSearchEmbeddingConfig(
  env: Record<string, string | undefined> = process.env
): SemanticSearchEmbeddingConfig {
  try {
    return { expectedDimension: resolveDeclaredEmbeddingDimension(env), configError: null };
  } catch (error) {
    return {
      expectedDimension: undefined,
      configError:
        error instanceof SemanticSearchEmbeddingConfigError
          ? error
          : new SemanticSearchEmbeddingConfigError(),
    };
  }
}

export interface SemanticSearchRequest {
  query: string;
  topK: number;
}

const DEFAULT_TOP_K = 8;
const MAX_RANK_CORPUS_DOCS = 20_000;
const MAX_RANK_DOC_FIELD_CHARS = 2_048;
const MAX_TOP_K = 15;
// C0/C1 controls and DEL: a search query is one line of text; embedded
// controls are malformed declarations, not search terms.
// C0/C1, DEL, bidi embedding/override/isolate controls (display
// spoofing in PA/HI/EN mixed text) and lone surrogates (corrupt
// encoding) are malformed declarations, not search terms. ZWJ/ZWNJ
// stay allowed: they are significant in Gurmukhi/Devanagari.
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/;
function hasLoneSurrogate(value: string): boolean {
  for (const ch of value) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0xd800 && cp <= 0xdfff) return true;
  }
  return false;
}

/**
 * Strict request parsing. Only { query, topK? } is accepted — bogus
 * mode/threshold/limit or any unknown field rejects instead of being
 * silently stripped, so a client asking for behaviour this route does
 * not implement hears so. Query is trimmed and must be 2..500 chars
 * with no control characters; topK defaults to 8 and must be a safe
 * integer 1..15 (NaN/string/float/bool/null reject). Fields are read
 * exactly once; throwing getters reject. Returns null on any
 * malformation.
 */
export function parseSemanticSearchRequest(body: unknown): SemanticSearchRequest | null {
  try {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
    const record = body as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.some((key) => key !== 'query' && key !== 'topK')) return null;
    if (Object.getOwnPropertySymbols(record).length > 0) return null;
    const rawQuery: unknown = record.query;
    const rawTopK: unknown = record.topK;
    if (typeof rawQuery !== 'string' || CONTROL_CHARS.test(rawQuery) || hasLoneSurrogate(rawQuery)) return null;
    const query = rawQuery.trim();
    if (query.length < 2 || query.length > 500) return null;
    if (rawTopK === undefined) return { query, topK: DEFAULT_TOP_K };
    if (
      typeof rawTopK !== 'number' ||
      !Number.isSafeInteger(rawTopK) ||
      rawTopK < 1 ||
      rawTopK > MAX_TOP_K
    ) {
      return null;
    }
    return { query, topK: rawTopK };
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Snapshot a provider embedContent response into raw vectors, one per
 * embedding entry, reading embeddings/values exactly once so flipping
 * getters cannot swap vectors between extraction and validation.
 * Malformed payloads yield [] and malformed entries yield undefined
 * holes — the corpus cache then reports incomplete (count/shape)
 * instead of this throwing. Vector contents are validated by the
 * cache (corpus) or extractQueryEmbeddingVector (query).
 */
export function extractEmbeddingVectors(
  response: unknown
): Array<ReadonlyArray<number> | undefined> {
  try {
    if (!isRecord(response)) return [];
    const embeddings: unknown = response.embeddings;
    if (!Array.isArray(embeddings)) return [];
    return embeddings.slice().map((entry: unknown) => {
      try {
        // Unvalidated here by design; the cache/query validator
        // rejects anything that is not a finite number vector.
        return isRecord(entry)
          ? (entry.values as ReadonlyArray<number> | undefined)
          : undefined;
      } catch {
        return undefined;
      }
    });
  } catch {
    return [];
  }
}

/** Copy + validate one vector; null on any malformation. */
function validatedVector(
  raw: unknown,
  expectedDimension: number | undefined
): number[] | null {
  const isTypedArray = ArrayBuffer.isView(raw) && !(raw instanceof DataView);
  if (!Array.isArray(raw) && !isTypedArray) return null;
  // Copy first, validate the copy: flipping index getters cannot pass
  // validation with one value and be used with another.
  const vector = Array.from(raw as ArrayLike<unknown>);
  if (
    vector.length === 0 ||
    vector.length > MAX_CORPUS_EMBEDDING_DIMENSION ||
    (expectedDimension !== undefined && vector.length !== expectedDimension) ||
    !vector.every((value) => typeof value === 'number' && Number.isFinite(value))
  ) {
    return null;
  }
  return vector as number[];
}

function validExpectedDimension(expectedDimension: unknown): expectedDimension is number | undefined {
  return (
    expectedDimension === undefined ||
    (typeof expectedDimension === 'number' &&
      Number.isSafeInteger(expectedDimension) &&
      expectedDimension >= 1 &&
      expectedDimension <= MAX_CORPUS_EMBEDDING_DIMENSION)
  );
}

/**
 * The single query vector from a provider response, or null when the
 * payload is not exactly one finite vector of the declared dimension
 * (when declared). Null is the route's empty/unusable-provider 502.
 */
export function extractQueryEmbeddingVector(
  response: unknown,
  expectedDimension?: number
): number[] | null {
  if (!validExpectedDimension(expectedDimension)) return null;
  const vectors = extractEmbeddingVectors(response);
  if (vectors.length !== 1) return null;
  try {
    return validatedVector(vectors[0], expectedDimension);
  } catch {
    return null;
  }
}

export interface SemanticMatch {
  id: string;
  type: string;
  title: string;
  titlePa: string;
  subtitle: string;
  href: string;
  score: number;
}

interface RankableDoc {
  id: string;
  type: string;
  title: string;
  titlePa: string;
  subtitle: string;
  href: string;
  vector: number[];
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0 || !Number.isFinite(denom)) return 0;
  const score = dot / denom;
  return Number.isFinite(score) ? Math.min(1, Math.max(-1, score)) : 0;
}

/**
 * Rank corpus docs against the query vector, or null to fail closed:
 * bogus topK/declared dimension, non-finite vectors, or any dimension
 * inconsistency between query, corpus and the declared dimension.
 * (Previously a mismatched query vector silently scored every doc 0
 * and a NaN component produced NaN scores.) Doc fields are snapshotted
 * exactly once.
 */
export function rankSemanticMatches(
  corpus: readonly RankableDoc[],
  queryVector: readonly number[],
  topK: number,
  expectedDimension?: number
): SemanticMatch[] | null {
  try {
    if (
      !validExpectedDimension(expectedDimension) ||
      typeof topK !== 'number' ||
      !Number.isSafeInteger(topK) ||
      topK < 1 ||
      topK > MAX_TOP_K ||
      !Array.isArray(corpus) ||
      corpus.length > MAX_RANK_CORPUS_DOCS
    ) {
      return null;
    }
    const query = validatedVector(queryVector, expectedDimension);
    if (!query) return null;
    const matches: SemanticMatch[] = [];
    for (const doc of corpus.slice()) {
      if (!isRecord(doc)) return null;
      const snapshot = {
        id: doc.id,
        type: doc.type,
        title: doc.title,
        titlePa: doc.titlePa,
        subtitle: doc.subtitle,
        href: doc.href,
      };
      if (Object.values(snapshot).some(
        (value) => typeof value !== 'string' || value.length > MAX_RANK_DOC_FIELD_CHARS,
      )) return null;
      const vector = validatedVector(doc.vector, query.length);
      if (!vector) return null;
      matches.push({
        ...(snapshot as Omit<SemanticMatch, 'score'>),
        score: Number(cosineSimilarity(query, vector).toFixed(4)),
      });
    }
    // Weak/no evidence is not a match: zero (incl. zero vectors) and
    // negative similarity must not be presented as retrieved results.
    return matches
      .filter((match) => match.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  } catch {
    return null;
  }
}
