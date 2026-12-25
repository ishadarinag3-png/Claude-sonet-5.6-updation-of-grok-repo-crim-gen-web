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

const OVERCLAIM_TEXT =
  /\b(?:official(?:ly)?\s+verified|verified\s+precedent|good\s+law|still\s+good\s+law)\b/i;

export function validateGroundedAnswer(input: {
  language: RagLanguage;
  passages: GroundedPassage[];
  claims: GroundedClaim[];
}): GroundedAnswerResult {
  const language: RagLanguage = ['en', 'pa', 'hi'].includes(input.language)
    ? input.language
    : 'en';
  if (!Array.isArray(input.passages) || !Array.isArray(input.claims)) {
    return { status: 'rejected', errors: [{ code: 'INVALID_INPUT' }], resolvedCitations: [] };
  }
  if (input.passages.length > 200 || input.claims.length > 100) {
    return { status: 'rejected', errors: [{ code: 'INVALID_INPUT' }], resolvedCitations: [] };
  }

  // Level D is quarantined: it can never ground an answer, and its
  // existence must not leak through a distinctive error.
  const usable = input.passages.filter((p) => p.authenticationLevel !== 'D');
  if (usable.length === 0 || input.claims.length === 0) return abstain(language);
  if (input.claims.some((c) => !c.text?.trim() || !Array.isArray(c.citations) || c.citations.length === 0)) {
    return abstain(language);
  }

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

  input.claims.forEach((claim, claimIndex) => {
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
        (passage.treatment === 'positively_verified_with_evidence' &&
          passage.authenticationLevel !== 'A') ||
        (OVERCLAIM_TEXT.test(claim.text) && passage.authenticationLevel !== 'A')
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
