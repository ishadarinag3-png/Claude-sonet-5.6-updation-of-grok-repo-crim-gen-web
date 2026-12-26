import {
  RAG_ABSTENTION_MESSAGES,
  hasVerifiedOverclaim,
  validateGroundedAnswer,
  type AuthenticationLevel,
  type GroundedPassage,
  type RagLanguage,
} from './rag-grounding';
import { sliceByCodePointOffsets } from './chunk-offsets';

/**
 * Citation verification for a generated RAG answer (infrastructure only).
 *
 * Sits in front of lib/rag-grounding.ts and adds what that gate does not
 * cover: judgment-id and page verification, an explicit quarantine flag,
 * normalised exact-quote containment, inline-marker coverage of the
 * answer text, quote canonical offsets, a provider-OFF gate, and
 * runtime validation of untrusted (unknown) generator output.
 *
 * Hard limits honoured here: external AI/provider must be OFF, no corpus
 * is integrated, Level A remains 0, Level D / quarantined chunks can
 * never ground an answer, and a PA/HI answer's citations are verified
 * against the source-language chunk text only — translation is never
 * claimed verified (`translationVerified` is always false). Any
 * unsupported or fabricated citation refuses the whole answer
 * (fail-closed); nothing is partially presented.
 *
 * Inline citation markers in `answerText` use `[[cite:<chunkId>]]`.
 * Every marker must resolve to a citation entry and, unless the caller
 * explicitly passes `requireInlineMarkers: false`, every citation entry
 * must be anchored by a marker.
 */

export interface RetrievedChunk {
  chunkId: string;
  judgmentId: string;
  citation: string;
  paragraph: number;
  /** Single page, or inclusive page range via pageStart/pageEnd. */
  page?: number;
  pageStart?: number;
  pageEnd?: number;
  language?: RagLanguage;
  text: string;
  canonicalText: string;
  charStart: number;
  charEnd: number;
  authenticationLevel: AuthenticationLevel;
  quarantined?: boolean;
  treatment?: string;
  treatmentEvidenceCount?: number;
}

export interface AnswerCitation {
  chunkId: string;
  judgmentId: string;
  paragraph: number;
  page?: number;
  citation?: string;
  /** Exact quote from the source-language chunk text (normalised match). */
  quote?: string;
  quoteLanguage?: RagLanguage;
  /** Canonical code-point offsets of the quote, within the chunk range. */
  quoteCharStart?: number;
  quoteCharEnd?: number;
}

export type CitationErrorCode =
  | 'INVALID_INPUT'
  | 'PROVIDER_NOT_OFF'
  | 'DUPLICATE_CHUNK_ID'
  | 'UNSUPPORTED_CITATION'
  | 'JUDGMENT_MISMATCH'
  | 'PARAGRAPH_MISMATCH'
  | 'PAGE_MISMATCH'
  | 'PAGE_UNVERIFIABLE'
  | 'CITATION_MISMATCH'
  | 'QUOTE_NOT_IN_CHUNK'
  | 'QUOTE_OFFSET_MISMATCH'
  | 'TRANSLATED_QUOTE_NOT_VERIFIABLE'
  | 'QUARANTINED_CHUNK'
  | 'UNRESOLVED_CITATION_MARKER'
  | 'CITATION_NOT_ANCHORED'
  | 'MALFORMED_CITATION_MARKER'
  | 'GROUNDING_REJECTED';

export interface CitationError {
  code: CitationErrorCode;
  citationIndex?: number;
  chunkId?: string;
  /** Underlying rag-grounding code when code is GROUNDING_REJECTED. */
  groundingCode?: string;
}

export interface VerifiedCitation {
  chunkId: string;
  judgmentId: string;
  citation: string;
  paragraph: number;
  page?: number;
  authenticationLevel: AuthenticationLevel;
}

export interface CitationVerificationResult {
  status: 'verified' | 'abstain' | 'refused';
  /** Generic, localised; never leaks which check failed to the reader. */
  abstentionMessage?: string;
  errors: CitationError[];
  resolvedCitations: VerifiedCitation[];
  /** Always false: no translation verification exists in this platform. */
  translationVerified: false;
}

const MAX_CHUNKS = 200;
const MAX_CITATIONS = 100;
const MAX_ANSWER_CHARS = 50_000;
const MAX_QUOTE_CHARS = 2_000;
// Mirror the provenance caps (lib/rag-provenance.server.ts) so this
// verifier alone cannot be fed unbounded chunk/canonical text, and
// the service/provenance exact-id bound.
const MAX_CHUNK_TEXT_CHARS = 50_000;
const MAX_CANONICAL_CHARS = 200_000;
const MAX_ID_CHARS = 256;
const MAX_CITATION_CHARS = 1_024;
const MARKER_RE = /\[\[cite:([A-Za-z0-9._:-]+)\]\]/g;
/**
 * Normalise a quote for exact containment: NFC, NBSP variants to space,
 * smart quotes to straight, en/em dashes to hyphen, zero-width space /
 * BOM / soft hyphen removed, whitespace collapsed. Case is preserved —
 * a differently-cased quote is not an exact quote. ZWJ/ZWNJ are kept:
 * they are significant in Gurmukhi/Devanagari text.
 */
export function normalizeQuoteText(value: string): string {
  // Runtime fail-closed: untrusted non-string input normalises to
  // empty (which can never match a quote) instead of throwing.
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u2018\u2019\u201a\u201b]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, '-')
    .replace(/[\u200b\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}
function isPosInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
}
function isLanguage(v: unknown): v is RagLanguage {
  return v === 'en' || v === 'pa' || v === 'hi';
}
/** Exact identifier: non-empty, no surrounding whitespace, bounded. */
function isExactId(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= MAX_ID_CHARS &&
    v.trim() === v
  );
}
function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

/**
 * Snapshot-parse one untrusted chunk: every field is read exactly
 * once into a fresh object, so a flipping getter cannot present one
 * level/text/offset to validation and another to the checks (or to
 * the resolved-citation output). Bogus declarations (truthy-string
 * quarantined, NaN/fractional offsets, inconsistent page ranges,
 * padded/oversized ids, unbounded text) fail closed as malformed.
 */
function parseChunk(v: unknown): RetrievedChunk | null {
  if (!isRecord(v)) return null;
  const chunkId = v.chunkId;
  const judgmentId = v.judgmentId;
  const citation = v.citation;
  const paragraph = v.paragraph;
  const page = v.page;
  const pageStart = v.pageStart;
  const pageEnd = v.pageEnd;
  const language = v.language;
  const text = v.text;
  const canonicalText = v.canonicalText;
  const charStart = v.charStart;
  const charEnd = v.charEnd;
  const authenticationLevel = v.authenticationLevel;
  const quarantined = v.quarantined;
  const treatment = v.treatment;
  const treatmentEvidenceCount = v.treatmentEvidenceCount;
  if (
    !isExactId(chunkId) || !isExactId(judgmentId) ||
    !isNonEmptyString(citation) || citation.length > MAX_CITATION_CHARS ||
    !isPosInt(paragraph) ||
    !isNonEmptyString(text) || text.length > MAX_CHUNK_TEXT_CHARS ||
    typeof canonicalText !== 'string' || canonicalText.length === 0 ||
    canonicalText.length > MAX_CANONICAL_CHARS ||
    !isNonNegInt(charStart) || !isNonNegInt(charEnd) || charEnd <= charStart ||
    !['A', 'B', 'C', 'D'].includes(authenticationLevel as string)
  ) return null;
  if (page !== undefined && !isPosInt(page)) return null;
  if ((pageStart === undefined) !== (pageEnd === undefined)) return null;
  if (pageStart !== undefined &&
      (!isPosInt(pageStart) || !isPosInt(pageEnd) || pageEnd < pageStart)) return null;
  // A single page and a page range must agree; contradictory page
  // declarations are malformed, never resolved in the caller's favour.
  if (page !== undefined && pageStart !== undefined &&
      (page < pageStart || page > (pageEnd as number))) return null;
  if (language !== undefined && !isLanguage(language)) return null;
  if (quarantined !== undefined && typeof quarantined !== 'boolean') return null;
  if (treatment !== undefined && typeof treatment !== 'string') return null;
  if (treatmentEvidenceCount !== undefined &&
      !isNonNegInt(treatmentEvidenceCount)) return null;
  return {
    chunkId,
    judgmentId,
    citation,
    paragraph,
    ...(page !== undefined ? { page } : {}),
    ...(pageStart !== undefined ? { pageStart, pageEnd: pageEnd as number } : {}),
    ...(language !== undefined ? { language } : {}),
    text,
    canonicalText,
    charStart,
    charEnd,
    authenticationLevel: authenticationLevel as AuthenticationLevel,
    ...(quarantined !== undefined ? { quarantined } : {}),
    ...(treatment !== undefined ? { treatment } : {}),
    ...(treatmentEvidenceCount !== undefined ? { treatmentEvidenceCount } : {}),
  };
}

/** Snapshot-parse one untrusted citation (see parseChunk). */
function parseCitation(v: unknown): AnswerCitation | null {
  if (!isRecord(v)) return null;
  const chunkId = v.chunkId;
  const judgmentId = v.judgmentId;
  const paragraph = v.paragraph;
  const page = v.page;
  const citation = v.citation;
  const quote = v.quote;
  const quoteLanguage = v.quoteLanguage;
  const quoteCharStart = v.quoteCharStart;
  const quoteCharEnd = v.quoteCharEnd;
  if (!isExactId(chunkId) || !isExactId(judgmentId) || !isPosInt(paragraph)) {
    return null;
  }
  if (page !== undefined && !isPosInt(page)) return null;
  if (citation !== undefined &&
      (!isNonEmptyString(citation) || citation.length > MAX_CITATION_CHARS)) return null;
  if (quote !== undefined &&
      (!isNonEmptyString(quote) || quote.length > MAX_QUOTE_CHARS)) return null;
  if (quoteLanguage !== undefined && !isLanguage(quoteLanguage)) return null;
  const hasStart = quoteCharStart !== undefined;
  const hasEnd = quoteCharEnd !== undefined;
  if (hasStart !== hasEnd) return null;
  // NaN/Infinity/fractional/negative quote offsets are malformed:
  // every NaN comparison is false, so they must never reach the
  // range checks below as if they were in range.
  if (hasStart && (quote === undefined ||
      !isNonNegInt(quoteCharStart) || !isNonNegInt(quoteCharEnd))) return null;
  return {
    chunkId,
    judgmentId,
    paragraph,
    ...(page !== undefined ? { page } : {}),
    ...(citation !== undefined ? { citation } : {}),
    ...(quote !== undefined ? { quote } : {}),
    ...(quoteLanguage !== undefined ? { quoteLanguage } : {}),
    ...(hasStart ? { quoteCharStart: quoteCharStart as number, quoteCharEnd: quoteCharEnd as number } : {}),
  };
}

/**
 * Privacy guard: a generated answer must not copy quarantined/Level D
 * material while citing a visible chunk. Detects the quarantined
 * chunk's identifiers/citation, distinctive identifier-like tokens
 * (>=16 chars), the whole passage when short, and any distinctive
 * 4-word shingle of its text/canonical text appearing in the
 * answer — excluding anything also present in a visible chunk, so
 * shared boilerplate cannot false-positive. Inline markers are
 * stripped first: citing a quarantined chunk is refused separately
 * and the marker itself is generator-supplied, not a disclosure.
 */
function answerLeaksQuarantinedContent(
  answerText: string,
  chunks: RetrievedChunk[],
): boolean {
  const isQuarantined = (c: RetrievedChunk) =>
    c.authenticationLevel === 'D' || c.quarantined === true;
  const quarantined = chunks.filter(isQuarantined);
  if (quarantined.length === 0) return false;
  const visible = chunks.filter((c) => !isQuarantined(c));
  // Punctuation-insensitive word sequence: inserting commas/periods
  // between copied words must not defeat the shingle comparison.
  const wordSequence = (value: string) =>
    normalizeQuoteText(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const visibleText = wordSequence(
    visible.map((c) => `${c.text} ${c.canonicalText}`).join(' '),
  );
  const visibleIdentifiers = new Set(
    visible.flatMap((c) => [c.chunkId, c.judgmentId, c.citation]),
  );
  const answer = wordSequence(answerText.replace(MARKER_RE, ' '));
  const rawAnswer = normalizeQuoteText(answerText.replace(MARKER_RE, ' ')).toLowerCase();
  for (const chunk of quarantined) {
    for (const identifier of [chunk.chunkId, chunk.judgmentId, chunk.citation]) {
      if (
        identifier.length >= 8 &&
        !visibleIdentifiers.has(identifier) &&
        (rawAnswer.includes(identifier.toLowerCase()) ||
          (wordSequence(identifier).length >= 8 &&
            answer.includes(wordSequence(identifier))))
      ) {
        return true;
      }
    }
    // Both the chunk text and its canonical text: a short quarantined
    // passage copied whole, or any distinctive 4-word run of it, is a
    // leak even when it is too short for a 6-word shingle.
    for (const rawText of [chunk.text, chunk.canonicalText]) {
      const chunkText = wordSequence(rawText);
      if (
        chunkText.length >= 12 &&
        !visibleText.includes(chunkText) &&
        answer.includes(chunkText)
      ) {
        return true;
      }
      for (const token of chunkText.match(/[\p{L}\p{N}][\p{L}\p{N}._-]{15,}/gu) ?? []) {
        if (!visibleText.includes(token) && answer.includes(token)) return true;
      }
      const words = chunkText.split(' ').filter(Boolean);
      // 4-word shingles, plus distinctive 3-word copies (>=18 chars:
      // a short copied name/phrase is still quarantined content).
      for (const [size, minChars] of [[4, 24], [3, 18]] as const) {
        for (let i = 0; i + size <= words.length; i += 1) {
          const shingle = words.slice(i, i + size).join(' ');
          if (
            shingle.length >= minChars &&
            !visibleText.includes(shingle) &&
            answer.includes(shingle)
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

function chunkPageRange(chunk: RetrievedChunk): [number, number] | null {
  if (chunk.page !== undefined) return [chunk.page, chunk.page];
  if (chunk.pageStart !== undefined && chunk.pageEnd !== undefined &&
      chunk.pageEnd >= chunk.pageStart) return [chunk.pageStart, chunk.pageEnd];
  return null;
}

export function verifyAnswerCitations(input: unknown): CitationVerificationResult {
  const refused = (language: RagLanguage, errors: CitationError[]): CitationVerificationResult => ({
    status: 'refused',
    abstentionMessage: RAG_ABSTENTION_MESSAGES[language],
    errors,
    resolvedCitations: [],
    translationVerified: false,
  });
  try {
    return verifyAnswerCitationsSnapshot(input, refused);
  } catch {
    // Untrusted input (e.g. throwing getters) fails closed.
    return refused('en', [{ code: 'INVALID_INPUT' }]);
  }
}

function verifyAnswerCitationsSnapshot(
  input: unknown,
  refused: (language: RagLanguage, errors: CitationError[]) => CitationVerificationResult,
): CitationVerificationResult {
  if (!isRecord(input)) return refused('en', [{ code: 'INVALID_INPUT' }]);
  // Snapshot every top-level field exactly once: a flipping getter
  // cannot present one answer/citation set to validation and another
  // to the checks below. Declared decision/status/verified/grounded
  // flags are never read and can never manufacture a verification.
  const rawLanguage = input.language;
  const answerText = input.answerText;
  const rawCitations = input.citations;
  const rawChunks = input.chunks;
  const requireInlineMarkers = input.requireInlineMarkers;
  const provider = input.provider;
  const language: RagLanguage = isLanguage(rawLanguage) ? rawLanguage : 'en';
  if (!isLanguage(rawLanguage) || typeof answerText !== 'string' ||
      answerText.length > MAX_ANSWER_CHARS ||
      !Array.isArray(rawCitations) || !Array.isArray(rawChunks) ||
      rawCitations.length > MAX_CITATIONS || rawChunks.length > MAX_CHUNKS ||
      (requireInlineMarkers !== undefined &&
        typeof requireInlineMarkers !== 'boolean')) {
    return refused(language, [{ code: 'INVALID_INPUT' }]);
  }
  // External AI stays OFF: this verifier only ever sees an answer whose
  // generation path is declared off; anything else is refused outright.
  if (provider !== 'off') return refused(language, [{ code: 'PROVIDER_NOT_OFF' }]);

  // Copy the arrays once (bounded above, re-checked after the copy)
  // so index/length getters cannot swap elements mid-verification.
  const chunkItems = rawChunks.slice();
  const citationItems = rawCitations.slice();
  if (chunkItems.length > MAX_CHUNKS || citationItems.length > MAX_CITATIONS) {
    return refused(language, [{ code: 'INVALID_INPUT' }]);
  }
  const chunks: RetrievedChunk[] = [];
  for (const raw of chunkItems) {
    const chunk = parseChunk(raw);
    if (!chunk) return refused(language, [{ code: 'INVALID_INPUT' }]);
    chunks.push(chunk);
  }
  const citations: AnswerCitation[] = [];
  for (const raw of citationItems) {
    const citation = parseCitation(raw);
    if (!citation) return refused(language, [{ code: 'INVALID_INPUT' }]);
    citations.push(citation);
  }

  if (!answerText.trim() || citations.length === 0 || chunks.length === 0) {
    return {
      status: 'abstain',
      abstentionMessage: RAG_ABSTENTION_MESSAGES[language],
      errors: [],
      resolvedCitations: [],
      translationVerified: false,
    };
  }

  // Refuse before any other check can echo identifiers: copied
  // quarantined content is never presented, even under a valid citation.
  if (answerLeaksQuarantinedContent(answerText, chunks)) {
    return refused(language, [{ code: 'QUARANTINED_CHUNK' }]);
  }

  // No verified/good-law claim can pass while real Level A is 0,
  // whatever level a chunk declares (see hasVerifiedOverclaim).
  if (hasVerifiedOverclaim(answerText)) {
    return refused(language, [{
      code: 'GROUNDING_REJECTED', groundingCode: 'TREATMENT_OVERCLAIM',
    }]);
  }

  const errors: CitationError[] = [];
  // Error surfaces never echo a quarantined chunk id (existence/identity).
  const quarantinedChunkIds = new Set(
    chunks
      .filter((c) => c.authenticationLevel === 'D' || c.quarantined === true)
      .map((c) => c.chunkId),
  );
  const safeChunkId = (id: string) =>
    quarantinedChunkIds.has(id) ? {} : { chunkId: id };
  const byChunkId = new Map<string, RetrievedChunk>();
  for (const chunk of chunks) {
    if (byChunkId.has(chunk.chunkId)) {
      errors.push({ code: 'DUPLICATE_CHUNK_ID', ...safeChunkId(chunk.chunkId) });
    } else {
      byChunkId.set(chunk.chunkId, chunk);
    }
  }

  // Inline marker coverage: every marker resolves, every citation anchored.
  const markerIds = [...answerText.matchAll(MARKER_RE)].map((m) => m[1]);
  const markerCount = (answerText.match(/\[\[cite:/g) ?? []).length;
  if (markerCount !== markerIds.length) errors.push({ code: 'MALFORMED_CITATION_MARKER' });
  const citedIds = new Set(citations.map((c) => c.chunkId));
  for (const id of markerIds) {
    if (!citedIds.has(id)) errors.push({ code: 'UNRESOLVED_CITATION_MARKER', ...safeChunkId(id) });
  }
  if (requireInlineMarkers !== false) {
    const anchored = new Set(markerIds);
    citations.forEach((c, citationIndex) => {
      if (!anchored.has(c.chunkId)) {
        errors.push({ code: 'CITATION_NOT_ANCHORED', citationIndex, ...safeChunkId(c.chunkId) });
      }
    });
  }

  const resolved: VerifiedCitation[] = [];
  citations.forEach((citation, citationIndex) => {
    const chunk = byChunkId.get(citation.chunkId);
    if (!chunk) {
      errors.push({ code: 'UNSUPPORTED_CITATION', citationIndex, chunkId: citation.chunkId });
      return;
    }
    if (chunk.authenticationLevel === 'D' || chunk.quarantined === true) {
      // Never echo the quarantined chunk id: the error surface must not
      // confirm the existence or identity of a quarantined record.
      errors.push({ code: 'QUARANTINED_CHUNK', citationIndex });
      return;
    }
    if (chunk.treatment === 'positively_verified_with_evidence') {
      // Positively-verified treatment requires real Level A evidence;
      // real Level A is 0, so a declared level cannot support it.
      errors.push({
        code: 'GROUNDING_REJECTED',
        groundingCode: 'TREATMENT_OVERCLAIM',
        citationIndex,
        chunkId: chunk.chunkId,
      });
    }
    if (citation.judgmentId !== chunk.judgmentId) {
      errors.push({ code: 'JUDGMENT_MISMATCH', citationIndex, chunkId: chunk.chunkId });
    }
    if (citation.paragraph !== chunk.paragraph) {
      errors.push({ code: 'PARAGRAPH_MISMATCH', citationIndex, chunkId: chunk.chunkId });
    }
    const range = chunkPageRange(chunk);
    if (citation.page !== undefined) {
      if (!range) {
        errors.push({ code: 'PAGE_UNVERIFIABLE', citationIndex, chunkId: chunk.chunkId });
      } else if (citation.page < range[0] || citation.page > range[1]) {
        errors.push({ code: 'PAGE_MISMATCH', citationIndex, chunkId: chunk.chunkId });
      }
    }
    if (citation.citation !== undefined &&
        normalizeQuoteText(citation.citation).toLowerCase() !==
          normalizeQuoteText(chunk.citation).toLowerCase()) {
      errors.push({ code: 'CITATION_MISMATCH', citationIndex, chunkId: chunk.chunkId });
    }
    if (citation.quote !== undefined) {
      const chunkLanguage = chunk.language ?? 'en';
      if (citation.quoteLanguage !== undefined && citation.quoteLanguage !== chunkLanguage) {
        // A translated quote cannot be verified against source text, and
        // no translation verification exists: refuse rather than imply it.
        errors.push({
          code: 'TRANSLATED_QUOTE_NOT_VERIFIABLE', citationIndex, chunkId: chunk.chunkId,
        });
      } else if (!normalizeQuoteText(chunk.text).includes(normalizeQuoteText(citation.quote))) {
        errors.push({ code: 'QUOTE_NOT_IN_CHUNK', citationIndex, chunkId: chunk.chunkId });
      }
      if (citation.quoteCharStart !== undefined && citation.quoteCharEnd !== undefined) {
        const slice = sliceByCodePointOffsets(
          chunk.canonicalText, citation.quoteCharStart, citation.quoteCharEnd
        );
        if (citation.quoteCharStart < chunk.charStart ||
            citation.quoteCharEnd > chunk.charEnd || slice === null ||
            normalizeQuoteText(slice) !== normalizeQuoteText(citation.quote)) {
          errors.push({ code: 'QUOTE_OFFSET_MISMATCH', citationIndex, chunkId: chunk.chunkId });
        }
      }
    }
    resolved.push({
      chunkId: chunk.chunkId,
      judgmentId: chunk.judgmentId,
      citation: chunk.citation,
      paragraph: chunk.paragraph,
      ...(citation.page !== undefined ? { page: citation.page }
        : range ? { page: range[0] } : {}),
      authenticationLevel: chunk.authenticationLevel,
    });
  });

  if (errors.length > 0) return refused(language, errors);

  // Delegate chunk-offset, prompt-injection and treatment/overclaim
  // gates to rag-grounding so those rules live in exactly one place.
  // Quote is omitted there: normalised containment was checked above.
  const passages: GroundedPassage[] = chunks
    .filter((c) => citedIds.has(c.chunkId))
    .map((c) => ({
      id: c.chunkId,
      judgmentId: c.judgmentId,
      citation: c.citation,
      paragraph: c.paragraph,
      text: c.text,
      canonicalText: c.canonicalText,
      charStart: c.charStart,
      charEnd: c.charEnd,
      authenticationLevel: c.authenticationLevel,
      treatment: c.treatment ?? 'unverified',
      treatmentEvidenceCount: c.treatmentEvidenceCount ?? 0,
    }));
  const grounding = validateGroundedAnswer({
    language,
    passages,
    claims: [{
      text: answerText,
      citations: citations.map((c) => ({
        passageId: c.chunkId,
        paragraph: c.paragraph,
        ...(c.citation !== undefined ? { citation: c.citation } : {}),
      })),
    }],
  });
  if (grounding.status !== 'grounded') {
    return refused(language, grounding.errors.length > 0
      ? grounding.errors.map((e) => ({
          code: 'GROUNDING_REJECTED' as const,
          chunkId: e.passageId,
          groundingCode: e.code,
        }))
      : [{ code: 'GROUNDING_REJECTED' }]);
  }

  return { status: 'verified', errors: [], resolvedCitations: resolved, translationVerified: false };
}
