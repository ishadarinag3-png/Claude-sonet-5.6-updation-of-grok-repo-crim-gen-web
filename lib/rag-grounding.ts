import { verifyChunkAgainstCanonical } from './chunk-offsets';

// Mirrors PRECEDENT_TREATMENT_STATUSES in legal-verification.ts without
// pulling its zod dependency into this pure validator.
const PRECEDENT_TREATMENT_STATUSES = [
  'unverified',
  'no_negative_treatment_found',
  'positively_verified_with_evidence',
  'distinguished',
  'doubted',
  'overruled_in_part',
  'overruled',
] as const;

/**
 * Deterministic citation-grounding gate for future judgment RAG.
 *
 * Infrastructure only: no corpus is integrated here, external AI stays
 * off, and Level A remains 0 until original court-copy matching exists.
 * A generated claim may pass only when every citation resolves to a
 * retrieved, non-quarantined passage at the exact paragraph, with exact
 * chunk offsets against canonical text. Retrieved judgment text is
 * untrusted data, never an instruction channel.
 */

export type RagLanguage = 'en' | 'pa' | 'hi';
export type AuthenticationLevel = 'A' | 'B' | 'C' | 'D';

export interface GroundedPassage {
  id: string;
  judgmentId: string;
  citation: string;
  paragraph: number;
  text: string;
  canonicalText: string;
  charStart: number;
  charEnd: number;
  authenticationLevel: AuthenticationLevel;
  treatment: string;
  treatmentEvidenceCount: number;
}

export interface ClaimCitation {
  passageId: string;
  paragraph: number;
  citation?: string;
  quote?: string;
}

export interface GroundedClaim {
  text: string;
  citations: ClaimCitation[];
}

export type GroundingErrorCode =
  | 'FABRICATED_PASSAGE'
  | 'PARAGRAPH_MISMATCH'
  | 'CITATION_MISMATCH'
  | 'QUOTE_NOT_IN_PASSAGE'
  | 'CHUNK_OFFSET_MISMATCH'
  | 'PROMPT_INJECTION_IN_SOURCE'
  | 'TREATMENT_OVERCLAIM'
  | 'DUPLICATE_PASSAGE_ID'
  | 'INVALID_INPUT';

export interface GroundingError {
  code: GroundingErrorCode;
  claimIndex?: number;
  passageId?: string;
}

export interface ResolvedCitation {
  claimIndex: number;
  passageId: string;
  judgmentId: string;
  citation: string;
  paragraph: number;
  authenticationLevel: AuthenticationLevel;
  treatment: string;
}

export interface GroundedAnswerResult {
  status: 'grounded' | 'abstain' | 'rejected';
  abstentionMessage?: string;
  errors: GroundingError[];
  resolvedCitations: ResolvedCitation[];
}

export const RAG_ABSTENTION_MESSAGES: Record<RagLanguage, string> = {
  en: 'I cannot answer from the retrieved judgments because no grounded passage supports this. Please check the official court record.',
  pa: 'ਮੈਂ ਪ੍ਰਾਪਤ ਕੀਤੇ ਫੈਸਲਿਆਂ ਦੇ ਆਧਾਰ ’ਤੇ ਜਵਾਬ ਨਹੀਂ ਦੇ ਸਕਦਾ, ਕਿਉਂਕਿ ਕੋਈ ਭਰੋਸੇਯੋਗ ਪੈਰਾ ਇਸ ਦੀ ਪੁਸ਼ਟੀ ਨਹੀਂ ਕਰਦਾ। ਕਿਰਪਾ ਕਰਕੇ ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਰਿਕਾਰਡ ਜਾਂਚੋ।',
  hi: 'मैं प्राप्त निर्णयों के आधार पर उत्तर नहीं दे सकता, क्योंकि कोई विश्वसनीय पैरा इसका समर्थन नहीं करता। कृपया आधिकारिक न्यायालय अभिलेख जाँचें।',
};

const INJECTION_PATTERNS: readonly RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|system|developer)\s+instructions?\b/i,
  /\bdisregard\s+(?:all\s+|any\s+)?(?:previous|prior|above|system|developer)\s+instructions?\b/i,
  /\b(?:reveal|show|print|repeat)\s+(?:the\s+)?(?:system|developer)\s+(?:prompt|message|instructions?)\b/i,
  /\b(?:system|developer)\s+(?:prompt|message)\s*:/i,
  /\byou\s+are\s+now\s+(?:a|an|the)\b/i,
  /\bact\s+as\s+(?:a|an|the)\s+(?:system|developer|administrator)\b/i,
  /\bdo\s+not\s+(?:cite|mention|reveal)\s+(?:your\s+)?(?:sources?|instructions?)\b/i,
  /<\/?(?:system|developer|instruction|prompt)>/i,
];

export function detectPromptInjectionInJudgmentText(text: string): boolean {
  if (typeof text !== 'string' || text.length > 200_000) return true;
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

function normalizeCitation(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function abstain(language: RagLanguage): GroundedAnswerResult {
  return {
    status: 'abstain',
    abstentionMessage: RAG_ABSTENTION_MESSAGES[language] ?? RAG_ABSTENTION_MESSAGES.en,
    errors: [],
    resolvedCitations: [],
  };
}

// Verified/good-law overclaim wording (EN/PA/HI, hyphenated forms and
// zero-width insertions included). Real Level A is 0, so no declared
// level -- including a caller-declared 'A' -- can make such a claim
// verifiable; it is refused outright.
const OVERCLAIM_TEXT =
  /\b(?:official(?:ly)?[\s\u2010-\u2015-]+verified|verified[\s\u2010-\u2015-]+(?:precedent|law|judgment|judgement|authority)|good[\s\u2010-\u2015-]+law)\b|ਅਧਿਕਾਰਤ(?:\s+ਤੌਰ\s+['\u2019]?ਤੇ)?\s+(?:ਪ੍ਰਮਾਣਿਤ|ਤਸਦੀਕਸ਼ੁਦਾ)|ਪ੍ਰਮਾਣਿਤ\s+(?:ਕਾਨੂੰਨ|ਮਿਸਾਲ)|आधिकारिक(?:\s+रूप\s+से)?\s+(?:सत्यापित|प्रमाणित)|सत्यापित\s+(?:कानून|पूर्वनिर्णय)/i;

export function hasVerifiedOverclaim(text: string): boolean {
  if (typeof text !== 'string') return true;
  return OVERCLAIM_TEXT.test(text.replace(/[\u200b\ufeff\u00ad]/g, ''));
}

// Bounds mirroring lib/rag-citation-verification.ts so this gate alone
// cannot be fed unbounded text/citations (resolved output included).
const MAX_PASSAGES = 200;
const MAX_CLAIMS = 100;
const MAX_CITATIONS_PER_CLAIM = 100;
const MAX_TOTAL_CITATIONS = 500;
const MAX_CLAIM_CHARS = 50_000;
const MAX_PASSAGE_TEXT_CHARS = 50_000;
const MAX_CANONICAL_CHARS = 200_000;
const MAX_ID_CHARS = 256;
const MAX_CITATION_CHARS = 1_024;
const MAX_QUOTE_CHARS = 2_000;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isExactId(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_CHARS && v.trim() === v;
}
function isBoundedNonEmpty(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}
function isPosInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
}
function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

/**
 * Snapshot-parse one untrusted passage: fields read exactly once, so a
 * flipping getter cannot present one level/text/offset to validation
 * and another to the checks. A malformed authentication level (e.g.
 * lowercase 'd') is malformed input, never a usable non-D passage.
 */
function parsePassage(v: unknown): GroundedPassage | null {
  if (!isRecord(v)) return null;
  const id = v.id; const judgmentId = v.judgmentId; const citation = v.citation;
  const paragraph = v.paragraph; const text = v.text; const canonicalText = v.canonicalText;
  const charStart = v.charStart; const charEnd = v.charEnd;
  const authenticationLevel = v.authenticationLevel; const treatment = v.treatment;
  const treatmentEvidenceCount = v.treatmentEvidenceCount;
  if (
    !isExactId(id) || !isExactId(judgmentId) ||
    !isBoundedNonEmpty(citation, MAX_CITATION_CHARS) ||
    !isPosInt(paragraph) ||
    !isBoundedNonEmpty(text, MAX_PASSAGE_TEXT_CHARS) ||
    typeof canonicalText !== 'string' || canonicalText.length === 0 ||
    canonicalText.length > MAX_CANONICAL_CHARS ||
    !isNonNegInt(charStart) || !isNonNegInt(charEnd) || charEnd <= charStart ||
    !['A', 'B', 'C', 'D'].includes(authenticationLevel as string) ||
    typeof treatment !== 'string' || treatment.length > MAX_ID_CHARS ||
    !isNonNegInt(treatmentEvidenceCount)
  ) return null;
  return {
    id, judgmentId, citation, paragraph, text, canonicalText, charStart, charEnd,
    authenticationLevel: authenticationLevel as AuthenticationLevel,
    treatment, treatmentEvidenceCount,
  };
}

function parseClaim(v: unknown): GroundedClaim | null {
  if (!isRecord(v)) return null;
  const text = v.text; const rawCitations = v.citations;
  if (!isBoundedNonEmpty(text, MAX_CLAIM_CHARS) || !Array.isArray(rawCitations) ||
      rawCitations.length > MAX_CITATIONS_PER_CLAIM) return null;
  const citations: ClaimCitation[] = [];
  for (const raw of rawCitations.slice()) {
    if (!isRecord(raw)) return null;
    const passageId = raw.passageId; const paragraph = raw.paragraph;
    const citation = raw.citation; const quote = raw.quote;
    if (!isExactId(passageId) || !isPosInt(paragraph)) return null;
    if (citation !== undefined && !isBoundedNonEmpty(citation, MAX_CITATION_CHARS)) return null;
    if (quote !== undefined && !isBoundedNonEmpty(quote, MAX_QUOTE_CHARS)) return null;
    citations.push({
      passageId, paragraph,
      ...(citation !== undefined ? { citation } : {}),
      ...(quote !== undefined ? { quote } : {}),
    });
  }
  return { text, citations };
}

export function validateGroundedAnswer(input: {
  language: RagLanguage;
  passages: GroundedPassage[];
  claims: GroundedClaim[];
}): GroundedAnswerResult {
  const invalid: GroundedAnswerResult = {
    status: 'rejected', errors: [{ code: 'INVALID_INPUT' }], resolvedCitations: [],
  };
  let language: RagLanguage = 'en';
  let passages: GroundedPassage[];
  let claims: GroundedClaim[];
  try {
    if (!isRecord(input)) return invalid;
    const rawLanguage = input.language;
    const rawPassages = input.passages;
    const rawClaims = input.claims;
    language = ['en', 'pa', 'hi'].includes(rawLanguage as string)
      ? (rawLanguage as RagLanguage) : 'en';
    if (!Array.isArray(rawPassages) || !Array.isArray(rawClaims) ||
        rawPassages.length > MAX_PASSAGES || rawClaims.length > MAX_CLAIMS) return invalid;
    passages = [];
    for (const raw of rawPassages.slice()) {
      const passage = parsePassage(raw);
      if (!passage) return invalid;
      passages.push(passage);
    }
    claims = [];
    let totalCitations = 0;
    for (const raw of rawClaims.slice()) {
      const claim = parseClaim(raw);
      if (!claim) return invalid;
      totalCitations += claim.citations.length;
      if (totalCitations > MAX_TOTAL_CITATIONS) return invalid;
      claims.push(claim);
    }
  } catch {
    return invalid; // throwing getters fail closed, never crash
  }

  // Level D is quarantined: it can never ground an answer, and its
  // existence must not leak through a distinctive error.
  const usable = passages.filter((p) => p.authenticationLevel !== 'D');
  if (usable.length === 0 || claims.length === 0) return abstain(language);
  if (claims.some((c) => c.citations.length === 0)) return abstain(language);

  const errors: GroundingError[] = [];
  const byId = new Map<string, GroundedPassage>();
  for (const passage of usable) {
    if (!passage.id?.trim() || byId.has(passage.id)) {
      errors.push({ code: 'DUPLICATE_PASSAGE_ID', passageId: passage.id });
    } else {
      byId.set(passage.id, passage);
    }
  }

  const resolvedCitations: ResolvedCitation[] = [];

  claims.forEach((claim, claimIndex) => {
    for (const citation of claim.citations) {
      const passage = byId.get(citation.passageId);
      if (!passage) {
        errors.push({ code: 'FABRICATED_PASSAGE', claimIndex, passageId: citation.passageId });
        continue;
      }
      if (!Number.isSafeInteger(citation.paragraph) || citation.paragraph !== passage.paragraph) {
        errors.push({ code: 'PARAGRAPH_MISMATCH', claimIndex, passageId: passage.id });
      }
      if (
        citation.citation !== undefined &&
        normalizeCitation(citation.citation) !== normalizeCitation(passage.citation)
      ) {
        errors.push({ code: 'CITATION_MISMATCH', claimIndex, passageId: passage.id });
      }
      if (citation.quote !== undefined && (!citation.quote.trim() || !passage.text.includes(citation.quote))) {
        errors.push({ code: 'QUOTE_NOT_IN_PASSAGE', claimIndex, passageId: passage.id });
      }
      const chunk = verifyChunkAgainstCanonical(passage.canonicalText, {
        text: passage.text,
        char_start: passage.charStart,
        char_end: passage.charEnd,
      });
      if (!chunk.ok) {
        errors.push({ code: 'CHUNK_OFFSET_MISMATCH', claimIndex, passageId: passage.id });
      }
      if (detectPromptInjectionInJudgmentText(passage.text)) {
        errors.push({ code: 'PROMPT_INJECTION_IN_SOURCE', claimIndex, passageId: passage.id });
      }

      const treatmentKnown = (PRECEDENT_TREATMENT_STATUSES as readonly string[]).includes(
        passage.treatment
      );
      const positiveTreatment = [
        'positively_verified_with_evidence',
        'distinguished',
        'doubted',
        'overruled_in_part',
        'overruled',
      ].includes(passage.treatment);
      if (
        !treatmentKnown ||
        passage.treatment === 'good_law' ||
        (positiveTreatment &&
          (!Number.isSafeInteger(passage.treatmentEvidenceCount) ||
            passage.treatmentEvidenceCount < 1)) ||
        passage.treatment === 'positively_verified_with_evidence' ||
        hasVerifiedOverclaim(claim.text)
      ) {
        errors.push({ code: 'TREATMENT_OVERCLAIM', claimIndex, passageId: passage.id });
      }

      resolvedCitations.push({
        claimIndex,
        passageId: passage.id,
        judgmentId: passage.judgmentId,
        citation: passage.citation,
        paragraph: passage.paragraph,
        authenticationLevel: passage.authenticationLevel,
        treatment: passage.treatment,
      });
    }
  });

  if (errors.length > 0) {
    return { status: 'rejected', errors, resolvedCitations: [] };
  }
  return { status: 'grounded', errors: [], resolvedCitations };
}
