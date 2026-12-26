import {
  verifyAnswerCitations,
  type CitationErrorCode,
} from './rag-citation-verification';
import {
  RAG_ABSTENTION_MESSAGES,
  type GroundingErrorCode,
  type RagLanguage,
} from './rag-grounding';

/**
 * Deterministic RAG answer/abstain policy gate (infrastructure only).
 *
 * The grounding + citation-verification composition already exists
 * inside lib/rag-citation-verification.ts (which delegates chunk
 * offsets, prompt-injection and treatment/overclaim checks to
 * lib/rag-grounding.ts). This module is the single fail-closed
 * decision surface in front of it, filling the gaps that composition
 * leaves open:
 *
 * 1. Binary decision: `allow` only when retrieved chunks exist, every
 *    citation verifies against retrieved chunk offsets, and no cited
 *    or copied chunk is Level D / quarantined. Everything else is
 *    `abstain` with the localised abstention message — a refused
 *    answer is never partially presented.
 * 2. Language grounding: the verifier checks PA/HI quotes against
 *    source text but still verifies a PA/HI answer grounded only in
 *    English chunks. No translation verification exists in this
 *    platform, so every cited chunk must be in the answer language
 *    (missing chunk language metadata counts as English, matching
 *    the verifier); otherwise the gate abstains. A PA answer must
 *    also contain Gurmukhi and a HI answer Devanagari (inline cite
 *    markers stripped) — a Latin-script answer is not a PA/HI answer.
 * 3. Counts/reason-codes-only output: the verifier's result echoes
 *    chunk/judgment ids and citation strings; this decision never
 *    carries chunk text, answer text, ids or citation strings, so it
 *    is safe to log, alert on and return. Uncited Level D /
 *    quarantined chunks are invisible here — excluded from counts and
 *    unable to change the decision — so their existence cannot leak
 *    through aggregates (see lib/privacy-leak-oracle.server.ts);
 *    citing or copying one still abstains via the verifier.
 *
 * Provider OFF is hard-required: this gate performs no generation
 * and makes no external AI call. Gate 0 remains open, Level A
 * remains 0, and no coverage or verified-law claim is made.
 * Deterministic: no clock, no randomness, no I/O.
 */

export type RagAnswerReasonCode =
  | 'ANSWER_ALLOWED'
  | 'EMPTY_ANSWER'
  | 'NO_RETRIEVED_CHUNKS'
  | 'NO_CITATIONS'
  | 'NO_GROUNDED_PASSAGE'
  | 'LANGUAGE_GROUNDING_INSUFFICIENT'
  | 'ANSWER_SCRIPT_MISMATCH'
  | CitationErrorCode
  | GroundingErrorCode;

export interface RagAnswerDecision {
  decision: 'allow' | 'abstain';
  language: RagLanguage;
  /** Static localised message; present only when abstaining. */
  abstentionMessage?: string;
  reasonCodes: RagAnswerReasonCode[];
  counts: {
    /** Retrieved chunks excluding Level D / quarantined (invisible). */
    retrievedChunks: number;
    /** Distinct cited chunks that resolve to a usable retrieved chunk. */
    citedChunks: number;
    citations: number;
    /** Citations presented; non-zero only when the answer is allowed. */
    verifiedCitations: number;
  };
  provider: 'off';
  generationPerformed: false;
  /** Always false: no translation verification exists in this platform. */
  translationVerified: false;
  gate0: 'open';
  levelACount: 0;
  commercialClaimAllowed: false;
}

const MARKER_RE = /\[\[cite:[A-Za-z0-9._:-]+\]\]/g;
const SCRIPT_RE: Partial<Record<RagLanguage, RegExp>> = {
  pa: /[\u0a00-\u0a7f]/,
  hi: /[\u0900-\u097f]/,
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isLanguage(v: unknown): v is RagLanguage {
  return v === 'en' || v === 'pa' || v === 'hi';
}
/**
 * Usable = declared Level A/B/C and not quarantined. Level D,
 * quarantined, truthy-non-boolean quarantine flags and bogus levels
 * are all invisible here (excluded from counts); citing one still
 * abstains via the verifier's own malformed/quarantine checks.
 * Operates on snapshot copies only — every field was read once.
 */
function isUsableChunk(v: Record<string, unknown>): boolean {
  return (
    (v.authenticationLevel === 'A' ||
      v.authenticationLevel === 'B' ||
      v.authenticationLevel === 'C') &&
    (v.quarantined === false || v.quarantined === undefined)
  );
}

/** Bogus overclaim declarations: present-but-wrong fails closed. */
function hasBogusDeclaration(snap: Record<string, unknown>): boolean {
  return (
    (snap.verified !== undefined && snap.verified !== false) ||
    (snap.officialVerifiedBadge !== undefined &&
      snap.officialVerifiedBadge !== false) ||
    (snap.levelACount !== undefined && snap.levelACount !== 0) ||
    (snap.gate0 !== undefined && snap.gate0 !== 'open') ||
    (snap.commercialClaimAllowed !== undefined &&
      snap.commercialClaimAllowed !== false) ||
    (snap.translationVerified !== undefined &&
      snap.translationVerified !== false) ||
    (snap.generationPerformed !== undefined &&
      snap.generationPerformed !== false) ||
    // A caller-declared outcome is never accepted as evidence.
    snap.decision !== undefined ||
    snap.status !== undefined
  );
}

export function decideRagAnswer(input: unknown): RagAnswerDecision {
  try {
    return decideRagAnswerSnapshot(input);
  } catch {
    // Throwing getters / unreadable input fail closed as abstention.
    return {
      decision: 'abstain',
      language: 'en',
      abstentionMessage: RAG_ABSTENTION_MESSAGES.en,
      reasonCodes: ['INVALID_INPUT'],
      counts: { retrievedChunks: 0, citedChunks: 0, citations: 0, verifiedCitations: 0 },
      provider: 'off',
      generationPerformed: false,
      translationVerified: false,
      gate0: 'open',
      levelACount: 0,
      commercialClaimAllowed: false,
    };
  }
}

function decideRagAnswerSnapshot(input: unknown): RagAnswerDecision {
  // Snapshot every field exactly once into plain copies, so a
  // flipping getter cannot present one language/answer/citation set
  // to this gate and another to the verifier.
  const snap: Record<string, unknown> = isRecord(input) ? { ...input } : {};
  const language: RagLanguage = isLanguage(snap.language) ? snap.language : 'en';
  const answerText = snap.answerText;
  const provider = snap.provider;
  const rawChunks = Array.isArray(snap.chunks) ? snap.chunks.slice() : [];
  const rawCitations = Array.isArray(snap.citations) ? snap.citations.slice() : [];
  const chunks: Record<string, unknown>[] = rawChunks.map((c) =>
    isRecord(c) ? { ...c } : {},
  );
  const citations: Record<string, unknown>[] = rawCitations.map((c) =>
    isRecord(c) ? { ...c } : {},
  );
  const usableById = new Map<string, Record<string, unknown>>();
  for (const chunk of chunks) {
    if (isUsableChunk(chunk) && typeof chunk.chunkId === 'string' &&
        !usableById.has(chunk.chunkId)) {
      usableById.set(chunk.chunkId, chunk);
    }
  }
  const citedIds = new Set<string>();
  for (const citation of citations) {
    if (typeof citation.chunkId === 'string' && usableById.has(citation.chunkId)) {
      citedIds.add(citation.chunkId);
    }
  }
  const counts = {
    retrievedChunks: chunks.filter(isUsableChunk).length,
    citedChunks: citedIds.size,
    citations: citations.length,
    verifiedCitations: 0,
  };
  const abstain = (reasonCodes: RagAnswerReasonCode[]): RagAnswerDecision => ({
    decision: 'abstain',
    language,
    abstentionMessage: RAG_ABSTENTION_MESSAGES[language],
    reasonCodes,
    counts,
    provider: 'off',
    generationPerformed: false,
    translationVerified: false,
    gate0: 'open',
    levelACount: 0,
    commercialClaimAllowed: false,
  });

  if (!isRecord(input) || !isLanguage(snap.language) ||
      typeof answerText !== 'string' ||
      !Array.isArray(snap.chunks) || !Array.isArray(snap.citations) ||
      hasBogusDeclaration(snap) ||
      // Overclaim declarations on a visible (usable) chunk fail
      // closed; invisible Level D/quarantined chunks stay invisible.
      chunks.some((c) => isUsableChunk(c) && hasBogusDeclaration(c))) {
    return abstain(['INVALID_INPUT']);
  }
  // External AI stays OFF: no generation path may feed this gate.
  if (provider !== 'off') return abstain(['PROVIDER_NOT_OFF']);

  const missing: RagAnswerReasonCode[] = [];
  if (!answerText.trim()) missing.push('EMPTY_ANSWER');
  // Only-quarantined retrieval reports identically to no retrieval.
  if (counts.retrievedChunks === 0) missing.push('NO_RETRIEVED_CHUNKS');
  if (citations.length === 0) missing.push('NO_CITATIONS');
  if (missing.length > 0) return abstain(missing);

  const verification = verifyAnswerCitations({
    language,
    provider,
    answerText,
    citations,
    chunks,
    ...(snap.requireInlineMarkers !== undefined
      ? { requireInlineMarkers: snap.requireInlineMarkers }
      : {}),
  });
  if (verification.status === 'abstain') return abstain(['NO_GROUNDED_PASSAGE']);
  if (verification.status === 'refused') {
    const codes = new Set<RagAnswerReasonCode>();
    for (const error of verification.errors) {
      codes.add(error.code);
      if (error.groundingCode) codes.add(error.groundingCode as GroundingErrorCode);
    }
    if (codes.size === 0) codes.add('NO_GROUNDED_PASSAGE');
    return abstain([...codes].sort());
  }

  // Verified citations, but is the grounding in the answer language?
  // Every cited chunk must be: a single same-language chunk does not
  // verify the part of the answer supported by another language.
  const languageCodes: RagAnswerReasonCode[] = [];
  const citedLanguages = [...citedIds].map((id) => {
    const chunkLanguage = usableById.get(id)?.language;
    return isLanguage(chunkLanguage) ? chunkLanguage : 'en';
  });
  if (citedLanguages.some((chunkLanguage) => chunkLanguage !== language)) {
    languageCodes.push('LANGUAGE_GROUNDING_INSUFFICIENT');
  }
  const script = SCRIPT_RE[language];
  if (script && !script.test(answerText.replace(MARKER_RE, ' '))) {
    languageCodes.push('ANSWER_SCRIPT_MISMATCH');
  }
  if (languageCodes.length > 0) return abstain(languageCodes);

  return {
    decision: 'allow',
    language,
    reasonCodes: ['ANSWER_ALLOWED'],
    counts: { ...counts, verifiedCitations: verification.resolvedCitations.length },
    provider: 'off',
    generationPerformed: false,
    translationVerified: false,
    gate0: 'open',
    levelACount: 0,
    commercialClaimAllowed: false,
  };
}
