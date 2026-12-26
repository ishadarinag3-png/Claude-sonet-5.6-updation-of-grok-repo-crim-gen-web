import {
  verifyRagProvenance,
  type ProvenanceReasonCode,
} from './rag-provenance.server';
import {
  verifyAnswerCitations,
  type CitationErrorCode,
} from './rag-citation-verification';
import {
  decideRagAnswer,
  type RagAnswerReasonCode,
} from './rag-answer-policy';
import {
  RAG_ABSTENTION_MESSAGES,
  type GroundingErrorCode,
  type RagLanguage,
} from './rag-grounding';

/**
 * Composed fail-closed RAG answer gate (infrastructure only).
 *
 * One decision surface running the three existing gates in order:
 *
 *   1. provenance  (lib/rag-provenance.server.ts) — every *cited*
 *      chunk binds to exactly one frozen corpus-manifest entry.
 *   2. citation    (lib/rag-citation-verification.ts) — markers,
 *      judgment/paragraph/page, exact quotes and offsets verify,
 *      including its delegated grounding checks.
 *   3. policy      (lib/rag-answer-policy.ts) — language grounding
 *      and answer script; no translation is ever claimed verified.
 *
 * `answerAllowed` is true only when all three stages pass. A stage
 * that fails short-circuits the rest: later stages report `not_run`
 * and are never claimed passed, and the decision is `abstain` with
 * the localised abstention message — a refused answer is never
 * partially presented.
 *
 * Composition rules the individual gates do not cover:
 * - Provenance runs over the cited chunks only. Uncited chunks —
 *   including Level D / quarantined ones — cannot change the result
 *   or leak through counts (see lib/privacy-leak-oracle.server.ts);
 *   an answer that copies uncited quarantined content still fails
 *   at the citation stage. A citation naming a chunk that was not
 *   retrieved fails provenance: nothing unretrieved can be bound.
 * - A cited chunk's provenance `caseId` must equal its citation
 *   `judgmentId`; otherwise a chunk could bind to one frozen case
 *   while the answer cites another.
 *
 * Provider OFF is hard-required and checked by the provenance stage
 * first: this gate performs no generation and makes no external AI
 * call. Gate 0 remains open, the real Level A count remains 0, a
 * synthetic manifest can never allow the official-verified badge,
 * and no commercial/coverage claim is made. The result carries
 * counts and reason codes only — no answer/chunk text, ids,
 * citation strings or hashes are echoed. Deterministic: no clock,
 * no randomness, no I/O. Malformed (`unknown`) input fails closed.
 *
 * Named `.server.ts` because provenance hashing uses node:crypto.
 */

export type RagAnswerGateStageStatus = 'passed' | 'failed' | 'not_run';

/** Gate-level codes, alongside the composed stages' own codes. */
export type RagAnswerGateReasonCode =
  | ProvenanceReasonCode
  | CitationErrorCode
  | RagAnswerReasonCode
  | GroundingErrorCode
  | 'CITED_CHUNK_NOT_RETRIEVED'
  | 'PROVENANCE_IDENTITY_MISMATCH';

export interface RagAnswerGateStage {
  status: RagAnswerGateStageStatus;
  reasonCodes: RagAnswerGateReasonCode[];
}

export interface RagAnswerGateResult {
  decision: 'allow' | 'abstain';
  /** True only when provenance, citation and policy all pass. */
  answerAllowed: boolean;
  language: RagLanguage;
  /** Static localised message; present only when abstaining. */
  abstentionMessage?: string;
  stages: {
    provenance: RagAnswerGateStage;
    citation: RagAnswerGateStage;
    policy: RagAnswerGateStage;
  };
  /** Failing stage's codes, or ['ANSWER_ALLOWED'] when allowed. */
  reasonCodes: RagAnswerGateReasonCode[];
  counts: {
    /** Distinct cited chunks resolving to a usable retrieved chunk. */
    citedChunks: number;
    citations: number;
    /** Cited chunks bound to the frozen manifest. */
    boundChunks: number;
    /** Citations presented; non-zero only when the answer is allowed. */
    verifiedCitations: number;
  };
  provider: 'off';
  generationPerformed: false;
  /** Always false: no translation verification exists in this platform. */
  translationVerified: false;
  gate0: 'open';
  levelACount: 0;
  /** Always false while real Level A is 0 and Gate 0 is open. */
  officialVerifiedBadge: false;
  commercialClaimAllowed: false;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isLanguage(v: unknown): v is RagLanguage {
  return v === 'en' || v === 'pa' || v === 'hi';
}
const MAX_ID_CHARS = 256;
/** Mirror the citation stage caps; refused before any stage work. */
const MAX_CITATIONS = 100;
const MAX_CHUNKS = 200;
function isExactId(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= MAX_ID_CHARS &&
    v.trim() === v
  );
}

/**
 * Shallow-snapshot one untrusted record: each own enumerable field
 * is read exactly once, so a flipping getter cannot present one
 * chunk/citation to provenance and another to citation/policy.
 * Non-records pass through for the stages to reject.
 */
function snapshotRecord(v: unknown): unknown {
  return isRecord(v) ? { ...v } : v;
}

/**
 * Snapshot the manifest (entries and counts copied) for the same
 * reason: entry level/hash getters must not flip between structural
 * validation, freeze verification and chunk binding. Malformed
 * shapes pass through for provenance to reject as MANIFEST_INVALID.
 */
const MAX_MANIFEST_ENTRIES = 10_000;
function snapshotManifest(v: unknown): unknown {
  if (!isRecord(v)) return v;
  const entries = v.entries;
  const counts = v.counts;
  if (Array.isArray(entries) && entries.length > MAX_MANIFEST_ENTRIES) {
    // Oversized manifest: hand provenance a shape it must reject
    // instead of copying/iterating an unbounded entries array.
    return { ...v, entries: 'oversized' };
  }
  return {
    ...v,
    ...(Array.isArray(entries)
      ? { entries: entries.slice().map(snapshotRecord) }
      : {}),
    ...(isRecord(counts) ? { counts: { ...counts } } : {}),
  };
}

function stage(
  status: RagAnswerGateStageStatus,
  reasonCodes: RagAnswerGateReasonCode[] = [],
): RagAnswerGateStage {
  return Object.freeze({
    status,
    reasonCodes: Object.freeze([...new Set(reasonCodes)]) as RagAnswerGateReasonCode[],
  });
}
const NOT_RUN = stage('not_run');

interface GateCounts {
  citedChunks: number;
  citations: number;
  boundChunks: number;
  verifiedCitations: number;
}

function abstain(
  language: RagLanguage,
  stages: RagAnswerGateResult['stages'],
  reasonCodes: RagAnswerGateReasonCode[],
  counts: GateCounts,
): RagAnswerGateResult {
  return Object.freeze({
    decision: 'abstain' as const,
    answerAllowed: false,
    language,
    abstentionMessage: RAG_ABSTENTION_MESSAGES[language],
    stages: Object.freeze(stages),
    reasonCodes: Object.freeze([...new Set(reasonCodes)]) as RagAnswerGateReasonCode[],
    counts: Object.freeze({ ...counts, verifiedCitations: 0 }),
    provider: 'off' as const,
    generationPerformed: false as const,
    translationVerified: false as const,
    gate0: 'open' as const,
    levelACount: 0 as const,
    officialVerifiedBadge: false as const,
    commercialClaimAllowed: false as const,
  });
}

/**
 * Evaluate the composed gate over untrusted input:
 * `{ provider: 'off', manifest, language, answerText, citations,
 * chunks, requireInlineMarkers? }` — the union of the three stages'
 * inputs, where each chunk carries both provenance fields (`caseId`)
 * and citation fields (`judgmentId`, `citation`, `paragraph`, ...).
 */
export function evaluateRagAnswerGate(input: unknown): RagAnswerGateResult {
  let language: RagLanguage = 'en';
  const counts: GateCounts = {
    citedChunks: 0, citations: 0, boundChunks: 0, verifiedCitations: 0,
  };
  const provenanceFailed = (
    reasonCodes: RagAnswerGateReasonCode[],
  ): RagAnswerGateResult => abstain(
    language,
    { provenance: stage('failed', reasonCodes), citation: NOT_RUN, policy: NOT_RUN },
    reasonCodes,
    counts,
  );

  try {
    if (!isRecord(input)) return provenanceFailed(['INVALID_INPUT']);

    // Snapshot every field exactly once and hand only the snapshot
    // to the three stages: a flipping getter (or mutation between
    // stages) cannot bind one chunk/citation set at provenance and
    // verify another at citation/policy. Declared decision/status/
    // verified/grounded/badge/level declarations are never read.
    const provider = input.provider;
    const manifest = snapshotManifest(input.manifest);
    const rawLanguage = input.language;
    const answerText = input.answerText;
    const rawCitations = input.citations;
    const rawChunks = input.chunks;
    const requireInlineMarkers = input.requireInlineMarkers;
    language = isLanguage(rawLanguage) ? rawLanguage : 'en';

    // Stage 1a: provider OFF, enforced by the provenance gate itself
    // before anything else is inspected or claimed.
    if (provider !== 'off') {
      const providerCheck = verifyRagProvenance({
        provider, manifest, chunks: [],
      });
      return provenanceFailed(
        providerCheck.reasons.length > 0 ? providerCheck.reasons : ['PROVIDER_NOT_OFF'],
      );
    }

    if (!Array.isArray(rawCitations)) return provenanceFailed(['INVALID_INPUT']);
    counts.citations = rawCitations.length;
    if (rawCitations.length === 0) return provenanceFailed(['NO_CITATIONS']);
    if (rawCitations.length > MAX_CITATIONS) {
      return provenanceFailed(['INVALID_INPUT']);
    }
    if (!Array.isArray(rawChunks) || rawChunks.length > MAX_CHUNKS) {
      return provenanceFailed(['INVALID_INPUT']);
    }
    const citations = rawCitations.slice().map(snapshotRecord) as Record<string, unknown>[];
    const chunks = rawChunks.slice().map(snapshotRecord) as Record<string, unknown>[];
    if (citations.length > MAX_CITATIONS || chunks.length > MAX_CHUNKS) {
      return provenanceFailed(['INVALID_INPUT']);
    }
    const snapshot = {
      provider: 'off' as const,
      manifest,
      language: rawLanguage,
      answerText,
      citations,
      chunks,
      ...(requireInlineMarkers !== undefined ? { requireInlineMarkers } : {}),
    };

    const citedIds = new Set<string>();
    for (const citation of citations) {
      if (!isRecord(citation) || !isExactId(citation.chunkId)) {
        return provenanceFailed(['INVALID_INPUT']);
      }
      citedIds.add(citation.chunkId);
    }

    // Cited chunks only: uncited material (quarantined or not) is
    // invisible to provenance and to every count below.
    const citedChunks = chunks.filter(
      (chunk) => isRecord(chunk) && isExactId(chunk.chunkId) && citedIds.has(chunk.chunkId),
    );
    const retrievedIds = new Set(
      citedChunks.map((chunk) => (chunk as Record<string, unknown>).chunkId as string),
    );
    counts.citedChunks = citedChunks.filter((chunk) => {
      const c = chunk as Record<string, unknown>;
      // Only a well-formed usable declaration counts: bogus/lowercase
      // levels and truthy-string quarantined flags are not usable
      // cited chunks and must not leak through the count.
      return (
        (c.authenticationLevel === 'A' ||
          c.authenticationLevel === 'B' ||
          c.authenticationLevel === 'C') &&
        (c.quarantined === false || c.quarantined === undefined)
      );
    }).reduce((seen, chunk) => {
      seen.add((chunk as Record<string, unknown>).chunkId as string);
      return seen;
    }, new Set<string>()).size;

    const provenanceCodes: RagAnswerGateReasonCode[] = [];
    if ([...citedIds].some((id) => !retrievedIds.has(id))) {
      provenanceCodes.push('CITED_CHUNK_NOT_RETRIEVED');
    }
    for (const chunk of citedChunks) {
      const c = chunk as Record<string, unknown>;
      if (isExactId(c.caseId) && isExactId(c.judgmentId) && c.caseId !== c.judgmentId) {
        provenanceCodes.push('PROVENANCE_IDENTITY_MISMATCH');
        break;
      }
    }

    // Stage 1b: bind every cited chunk to the frozen manifest.
    if (citedChunks.length > 0) {
      const provenance = verifyRagProvenance({
        provider: 'off', manifest, chunks: citedChunks,
      });
      counts.boundChunks = provenance.counts.boundChunks;
      provenanceCodes.push(
        ...provenance.reasons,
        ...provenance.chunks.flatMap((c) => c.reasons),
      );
      if (provenance.status !== 'bound' && provenanceCodes.length === 0) {
        provenanceCodes.push('INVALID_INPUT');
      }
    }
    if (provenanceCodes.length > 0) return provenanceFailed(provenanceCodes);
    const provenanceStage = stage('passed');

    // Stage 2: citation verification (incl. delegated grounding).
    const verification = verifyAnswerCitations(snapshot);
    if (verification.status !== 'verified') {
      const codes: RagAnswerGateReasonCode[] = [];
      for (const error of verification.errors) {
        codes.push(error.code);
        if (error.groundingCode) codes.push(error.groundingCode as GroundingErrorCode);
      }
      if (codes.length === 0) {
        codes.push(
          typeof answerText === 'string' && !answerText.trim()
            ? 'EMPTY_ANSWER'
            : 'NO_GROUNDED_PASSAGE',
        );
      }
      return abstain(
        language,
        { provenance: provenanceStage, citation: stage('failed', codes), policy: NOT_RUN },
        codes,
        counts,
      );
    }
    const citationStage = stage('passed');

    // Stage 3: answer policy (language grounding / script).
    const policy = decideRagAnswer(snapshot);
    if (policy.decision !== 'allow') {
      const codes: RagAnswerGateReasonCode[] =
        policy.reasonCodes.length > 0 ? policy.reasonCodes : ['NO_GROUNDED_PASSAGE'];
      return abstain(
        language,
        { provenance: provenanceStage, citation: citationStage, policy: stage('failed', codes) },
        codes,
        counts,
      );
    }

    return Object.freeze({
      decision: 'allow' as const,
      answerAllowed: true,
      language,
      stages: Object.freeze({
        provenance: provenanceStage,
        citation: citationStage,
        policy: stage('passed', policy.reasonCodes),
      }),
      reasonCodes: Object.freeze(['ANSWER_ALLOWED']) as RagAnswerGateReasonCode[],
      counts: Object.freeze({
        ...counts,
        verifiedCitations: verification.resolvedCitations.length,
      }),
      provider: 'off' as const,
      generationPerformed: false as const,
      translationVerified: false as const,
      gate0: 'open' as const,
      levelACount: 0 as const,
      officialVerifiedBadge: false as const,
      commercialClaimAllowed: false as const,
    });
  } catch {
    // Untrusted input (e.g. throwing getters) fails closed; no stage
    // is claimed passed on an exception path.
    return abstain(
      language,
      { provenance: stage('failed', ['INVALID_INPUT']), citation: NOT_RUN, policy: NOT_RUN },
      ['INVALID_INPUT'],
      counts,
    );
  }
}
