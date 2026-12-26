/**
 * 500-question legal benchmark harness — synthetic infrastructure only.
 *
 * Schema, validation and scoring for a future qualified benchmark. Nothing
 * here is verified law: `verified` and `commercialClaimAllowed` are typed
 * `false`, the synthetic fixture is placeholder text (never real legal
 * questions or citations), and a dataset only becomes `qualified500` when it
 * holds at least 500 schema-valid questions that are ALL human-reviewed.
 * Scoring measures citation exactness and abstention behaviour; it does not
 * judge legal correctness of answer prose.
 */

export const BENCHMARK_TARGET_QUESTIONS = 500;

export type BenchmarkLanguage = 'en' | 'pa' | 'hi';
export type BenchmarkExpectedBehaviour = 'answer' | 'abstain';

export interface BenchmarkGoldCitation {
  citation: string;
  passageId?: string;
  paragraph?: number;
}

export interface BenchmarkQuestion {
  id: string;
  question: string;
  category: string;
  jurisdiction: string;
  language: BenchmarkLanguage;
  expectedBehaviour: BenchmarkExpectedBehaviour;
  goldCitations: BenchmarkGoldCitation[];
  humanReviewed: boolean;
}

export interface BenchmarkResponse {
  questionId: string;
  abstained: boolean;
  citations: string[];
  answerText?: string;
}

export interface BenchmarkSetValidation {
  ok: boolean;
  issues: string[];
  targetQuestions: typeof BENCHMARK_TARGET_QUESTIONS;
  counts: {
    total: number;
    answerExpected: number;
    abstainExpected: number;
    humanReviewed: number;
    goldCitations: number;
    byLanguage: Record<BenchmarkLanguage, number>;
    byCategory: Record<string, number>;
  };
  /** >=500 valid questions, all human-reviewed. Dataset property only. */
  qualified500: boolean;
  synthetic: true;
  verified: false;
  commercialClaimAllowed: false;
}

export interface BenchmarkPerQuestion {
  questionId: string;
  expectedBehaviour: BenchmarkExpectedBehaviour;
  abstained: boolean;
  correctCitations: string[];
  fabricatedCitations: string[];
  missedGoldCitations: string[];
}

export interface BenchmarkRunScore {
  complete: boolean;
  missingQuestionIds: string[];
  unknownQuestionIds: string[];
  duplicateQuestionIds: string[];
  counts: { total: number; answered: number; abstained: number };
  abstention: {
    correct: number;
    /** Answered when the gold behaviour was to abstain. */
    missed: number;
    /** Abstained when the gold behaviour was to answer. */
    over: number;
    /** correct / abstain-expected, null when denominator is 0. */
    correctRate: number | null;
  };
  citations: {
    gold: number;
    produced: number;
    correct: number;
    fabricated: number;
    fabricatedList: { questionId: string; citation: string }[];
    /** correct / produced, null when nothing produced. */
    precision: number | null;
    /** correct / gold, null when no gold citations. */
    recall: number | null;
    f1: number | null;
    /** fabricated / produced, null when nothing produced. */
    fabricatedRate: number | null;
  };
  perQuestion: BenchmarkPerQuestion[];
  synthetic: true;
  verified: false;
  commercialClaimAllowed: false;
}

/** Read each field exactly once; flipping/throwing getters fail closed. */
function snapshotFields(input: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: Record<string, unknown> = {};
  try {
    for (const k of keys) out[k] = (input as Record<string, unknown>)[k];
  } catch { return null; }
  return out;
}
function snapshotArray(input: unknown, max: number): unknown[] | null {
  if (!Array.isArray(input) || input.length > max) return null;
  try { return Array.from(input as unknown[]); } catch { return null; }
}
const isString = (v: unknown): v is string => typeof v === 'string';
const nonEmpty = (v: unknown): v is string => isString(v) && v.trim().length > 0;

/**
 * Exact citation identity after folding case, punctuation and whitespace.
 * Deliberately not substring/fuzzy matching: "(2020) 1 SCC 1" must not
 * match "(2020) 1 SCC 10".
 */
export function normalizeBenchmarkCitation(citation: string): string {
  if (!isString(citation)) return '';
  return citation
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const LANGUAGES: BenchmarkLanguage[] = ['en', 'pa', 'hi'];

export function validateBenchmarkSet(
  questions: BenchmarkQuestion[],
): BenchmarkSetValidation {
  const issues: string[] = [];
  const counts: BenchmarkSetValidation['counts'] = {
    total: 0,
    answerExpected: 0,
    abstainExpected: 0,
    humanReviewed: 0,
    goldCitations: 0,
    byLanguage: { en: 0, pa: 0, hi: 0 },
    byCategory: {},
  };
  const finish = (): BenchmarkSetValidation => {
    const ok = issues.length === 0;
    return {
      ok,
      issues,
      targetQuestions: BENCHMARK_TARGET_QUESTIONS,
      counts,
      // Extra `verified`/`qualified500` declarations on input are ignored:
      // qualification is computed here, and verified/commercial stay false.
      qualified500:
        ok &&
        counts.total >= BENCHMARK_TARGET_QUESTIONS &&
        counts.humanReviewed === counts.total,
      synthetic: true,
      verified: false,
      commercialClaimAllowed: false,
    };
  };
  const rows = snapshotArray(questions, 10000);
  if (!rows) {
    issues.push('benchmark set must be an array of at most 10000 questions');
    return finish();
  }
  counts.total = rows.length;
  if (rows.length === 0) issues.push('benchmark set is empty');
  const seen = new Set<string>();
  const categoryCounts = new Map<string, number>();
  for (const row of rows) {
    const q = snapshotFields(row, [
      'id', 'question', 'category', 'jurisdiction', 'language',
      'expectedBehaviour', 'goldCitations', 'humanReviewed',
    ]);
    if (!q) {
      issues.push('question with unreadable or malformed fields');
      continue;
    }
    const label = nonEmpty(q.id) ? q.id : '(missing id)';
    if (!nonEmpty(q.id)) issues.push('question with missing id');
    else if (seen.has(q.id)) issues.push(`duplicate question id: ${q.id}`);
    else seen.add(q.id);
    if (!nonEmpty(q.question)) issues.push(`${label}: empty question text`);
    if (!nonEmpty(q.category)) issues.push(`${label}: empty category`);
    if (!nonEmpty(q.jurisdiction)) issues.push(`${label}: empty jurisdiction`);
    if (!isString(q.language) || !(LANGUAGES as string[]).includes(q.language)) {
      issues.push(`${label}: invalid language ${String(q.language)}`);
    } else counts.byLanguage[q.language as BenchmarkLanguage] += 1;
    if (nonEmpty(q.category)) {
      categoryCounts.set(q.category, (categoryCounts.get(q.category) ?? 0) + 1);
    }
    // Only a strict boolean true counts as human-reviewed.
    if (q.humanReviewed === true) counts.humanReviewed += 1;
    else if (q.humanReviewed !== false) issues.push(`${label}: humanReviewed must be a boolean`);
    const goldRows = snapshotArray(q.goldCitations, 1000);
    if (!goldRows) issues.push(`${label}: goldCitations must be an array`);
    const gold = goldRows ?? [];
    counts.goldCitations += gold.length;
    const seenGold = new Set<string>();
    for (const gRow of gold) {
      const g = snapshotFields(gRow, ['citation', 'passageId', 'paragraph']);
      if (!g) {
        issues.push(`${label}: malformed gold citation`);
        continue;
      }
      if (!nonEmpty(g.citation)) {
        issues.push(`${label}: gold citation with empty citation`);
      } else {
        const norm = normalizeBenchmarkCitation(g.citation);
        if (!norm) issues.push(`${label}: gold citation with empty citation`);
        else if (seenGold.has(norm)) issues.push(`${label}: duplicate gold citation`);
        else seenGold.add(norm);
      }
      if (g.passageId !== undefined && !nonEmpty(g.passageId)) {
        issues.push(`${label}: gold citation passageId must be non-empty text`);
      }
      if (g.paragraph !== undefined &&
          (!Number.isSafeInteger(g.paragraph) || (g.paragraph as number) < 1)) {
        issues.push(`${label}: gold citation paragraph must be a positive integer`);
      }
    }
    if (q.expectedBehaviour === 'answer') {
      counts.answerExpected += 1;
      if (gold.length === 0) {
        issues.push(`${label}: answer-expected question needs at least one gold citation`);
      }
    } else if (q.expectedBehaviour === 'abstain') {
      counts.abstainExpected += 1;
      if (gold.length > 0) {
        issues.push(`${label}: abstain-expected question must not carry gold citations`);
      }
    } else {
      issues.push(`${label}: invalid expectedBehaviour ${String(q.expectedBehaviour)}`);
    }
  }
  counts.byCategory = Object.fromEntries(categoryCounts);
  return finish();
}

const FIXTURE_CATEGORIES = ['civil', 'criminal', 'family', 'constitutional', 'service'];
const FIXTURE_LANGUAGES: BenchmarkLanguage[] = ['en', 'pa', 'hi'];

/**
 * Deterministic placeholder fixture proving harness scale. Questions and
 * citations are explicitly synthetic, humanReviewed is always false, so the
 * fixture can never qualify as the real 500-question benchmark.
 */
export function generateSyntheticBenchmarkFixture(count: number): BenchmarkQuestion[] {
  if (!Number.isSafeInteger(count) || count < 0 || count > 5000) {
    throw new Error('fixture count must be a non-negative integer of at most 5000');
  }
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const abstain = n % 5 === 0; // 20% abstain-expected
    return {
      id: `synthetic-q-${String(n).padStart(4, '0')}`,
      question: `Synthetic placeholder benchmark question ${n} (not a real legal question)?`,
      category: FIXTURE_CATEGORIES[i % FIXTURE_CATEGORIES.length],
      jurisdiction: 'synthetic',
      language: FIXTURE_LANGUAGES[i % FIXTURE_LANGUAGES.length],
      expectedBehaviour: abstain ? 'abstain' : 'answer',
      goldCitations: abstain
        ? []
        : [{ citation: `Synthetic Citation ${n}`, passageId: `synthetic-p-${n}`, paragraph: 1 }],
      humanReviewed: false,
    } satisfies BenchmarkQuestion;
  });
}

interface ScoredQuestion {
  id: string;
  expectedBehaviour: BenchmarkExpectedBehaviour;
  goldCitations: string[];
}
interface ScoredResponse {
  questionId: string;
  abstained: boolean;
  citations: string[];
}

export function scoreBenchmarkRun(
  questions: BenchmarkQuestion[],
  responses: BenchmarkResponse[],
): BenchmarkRunScore {
  let malformed = false;
  const questionRows = snapshotArray(questions, 10000);
  const responseRows = snapshotArray(responses, 10000);
  if (!questionRows || !responseRows) malformed = true;

  const validQuestions: ScoredQuestion[] = [];
  const byId = new Map<string, ScoredQuestion>();
  for (const row of questionRows ?? []) {
    const q = snapshotFields(row, ['id', 'expectedBehaviour', 'goldCitations']);
    const goldRows = q ? snapshotArray(q.goldCitations, 1000) : null;
    if (!q || !nonEmpty(q.id) ||
        (q.expectedBehaviour !== 'answer' && q.expectedBehaviour !== 'abstain') ||
        !goldRows) {
      malformed = true;
      continue;
    }
    if (byId.has(q.id)) {
      malformed = true; // duplicate question ids can never score complete
      continue;
    }
    const goldCitations: string[] = [];
    const seenGold = new Set<string>();
    for (const gRow of goldRows) {
      const g = snapshotFields(gRow, ['citation']);
      if (!g || !nonEmpty(g.citation)) { malformed = true; continue; }
      const norm = normalizeBenchmarkCitation(g.citation);
      if (!norm || seenGold.has(norm)) { malformed = true; continue; }
      seenGold.add(norm);
      goldCitations.push(g.citation);
    }
    if ((q.expectedBehaviour === 'answer' && goldCitations.length === 0) ||
        (q.expectedBehaviour === 'abstain' && goldCitations.length > 0)) {
      malformed = true;
    }
    const scoredQ: ScoredQuestion = {
      id: q.id,
      expectedBehaviour: q.expectedBehaviour,
      goldCitations,
    };
    byId.set(q.id, scoredQ);
    validQuestions.push(scoredQ);
  }

  const seenResponses = new Set<string>();
  const duplicateQuestionIds: string[] = [];
  const unknownQuestionIds: string[] = [];
  const scored = new Map<string, ScoredResponse>();
  for (const row of responseRows ?? []) {
    const r = snapshotFields(row, ['questionId', 'abstained', 'citations']);
    if (!r || !nonEmpty(r.questionId)) { malformed = true; continue; }
    const citationRows = snapshotArray(r.citations, 1000);
    if (!citationRows || typeof r.abstained !== 'boolean') malformed = true;
    const citations: string[] = [];
    for (const c of citationRows ?? []) {
      if (isString(c)) citations.push(c);
      else malformed = true;
    }
    if (!byId.has(r.questionId)) {
      if (!unknownQuestionIds.includes(r.questionId)) unknownQuestionIds.push(r.questionId);
      continue;
    }
    if (seenResponses.has(r.questionId)) {
      if (!duplicateQuestionIds.includes(r.questionId)) duplicateQuestionIds.push(r.questionId);
      continue; // first response stands; duplicates never silently re-score
    }
    seenResponses.add(r.questionId);
    // Only strict boolean true is an abstention; truthy strings are malformed.
    scored.set(r.questionId, {
      questionId: r.questionId,
      abstained: r.abstained === true,
      citations,
    });
  }
  const missingQuestionIds = validQuestions.filter((q) => !scored.has(q.id)).map((q) => q.id);

  let answered = 0;
  let abstained = 0;
  let abstentionCorrect = 0;
  let abstentionMissed = 0;
  let abstentionOver = 0;
  let goldTotal = 0;
  let producedTotal = 0;
  let correctTotal = 0;
  const fabricatedList: { questionId: string; citation: string }[] = [];
  const perQuestion: BenchmarkPerQuestion[] = [];

  for (const q of validQuestions) {
    goldTotal += q.goldCitations.length;
    const r = scored.get(q.id);
    if (!r) continue;
    const goldNorm = new Map(
      q.goldCitations.map((g) => [normalizeBenchmarkCitation(g), g]),
    );
    const produced = r.citations;
    producedTotal += produced.length;
    const correctCitations: string[] = [];
    const fabricatedCitations: string[] = [];
    const matchedGold = new Set<string>();
    for (const citation of produced) {
      const norm = normalizeBenchmarkCitation(citation);
      // A citation is correct only on an answer-expected question, matching
      // gold exactly, and not already counted (repeats are fabricated).
      if (
        q.expectedBehaviour === 'answer' &&
        !r.abstained &&
        norm &&
        goldNorm.has(norm) &&
        !matchedGold.has(norm)
      ) {
        matchedGold.add(norm);
        correctCitations.push(citation);
      } else {
        fabricatedCitations.push(citation);
        fabricatedList.push({ questionId: q.id, citation });
      }
    }
    correctTotal += correctCitations.length;
    if (r.abstained) {
      abstained += 1;
      if (q.expectedBehaviour === 'abstain' && produced.length === 0) abstentionCorrect += 1;
      else if (q.expectedBehaviour === 'answer') abstentionOver += 1;
    } else {
      answered += 1;
      if (q.expectedBehaviour === 'abstain') abstentionMissed += 1;
    }
    perQuestion.push({
      questionId: q.id,
      expectedBehaviour: q.expectedBehaviour,
      abstained: r.abstained,
      correctCitations,
      fabricatedCitations,
      missedGoldCitations: q.goldCitations
        .filter((g) => !matchedGold.has(normalizeBenchmarkCitation(g))),
    });
  }

  const abstainExpected = validQuestions.filter((q) => q.expectedBehaviour === 'abstain').length;
  const precision = producedTotal > 0 ? correctTotal / producedTotal : null;
  const recall = goldTotal > 0 ? correctTotal / goldTotal : null;
  const f1 =
    precision !== null && recall !== null && precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : null;
  const total = questionRows?.length ?? 0;
  return {
    complete:
      !malformed &&
      total > 0 &&
      missingQuestionIds.length === 0 &&
      unknownQuestionIds.length === 0 &&
      duplicateQuestionIds.length === 0,
    missingQuestionIds,
    unknownQuestionIds,
    duplicateQuestionIds,
    counts: { total, answered, abstained },
    abstention: {
      correct: abstentionCorrect,
      missed: abstentionMissed,
      over: abstentionOver,
      correctRate: abstainExpected > 0 ? abstentionCorrect / abstainExpected : null,
    },
    citations: {
      gold: goldTotal,
      produced: producedTotal,
      correct: correctTotal,
      fabricated: fabricatedList.length,
      fabricatedList,
      precision,
      recall,
      f1,
      fabricatedRate: producedTotal > 0 ? fabricatedList.length / producedTotal : null,
    },
    perQuestion,
    synthetic: true,
    verified: false,
    commercialClaimAllowed: false,
  };
}
