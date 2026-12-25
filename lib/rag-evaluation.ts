import {
  verifyAnswerCitations,
  type AnswerCitation,
  type RetrievedChunk,
} from './rag-citation-verification';
import type { RagLanguage } from './rag-grounding';

/**
 * Deterministic offline RAG evaluation runner — synthetic fixtures only.
 *
 * This is NOT a qualified benchmark and must never be quoted as one: no
 * real questions, judgments, citations or corpus are involved, no
 * external AI/provider runs (provider is hard-required OFF), Level A
 * remains 0, and no coverage or legal-correctness claim is made. It
 * executes the real grounding/citation-verification gates
 * (lib/rag-citation-verification.ts -> lib/rag-grounding.ts) over
 * synthetic candidate answers and measures what legal-benchmark.ts
 * string scoring cannot: gate status, citation precision/recall of
 * *presented* (verified) citations, abstention correctness, quarantine
 * attempts vs presented leaks, retrieval Precision@K/Recall@K, gate
 * error histogram, and an EN/PA/HI breakdown of every metric.
 *
 * Deterministic: no clock, no randomness, no I/O. Same input produces
 * a byte-identical report.
 */

export const RAG_EVAL_DISCLAIMER =
  'Synthetic offline fixture run only — NOT a qualified benchmark, ' +
  'not verified law, no corpus coverage claim. Provider OFF, Level A 0.';

export interface RagEvalCase {
  id: string;
  language: RagLanguage;
  expectedBehaviour: 'answer' | 'abstain';
  /** Chunk ids a correct answer should cite. Empty when abstain-expected. */
  goldChunkIds: string[];
  /** Ranked retrieval result (chunk ids, best first) for P@K/R@K. */
  retrievedChunkIds: string[];
  chunks: RetrievedChunk[];
  /** Candidate answer; empty text + no citations models an abstention. */
  answerText: string;
  citations: AnswerCitation[];
}

export interface RagEvalMetrics {
  cases: number;
  statuses: { verified: number; abstain: number; refused: number };
  citations: {
    gold: number;
    produced: number;
    /** Produced citations matching gold AND presented (case verified). */
    correct: number;
    /** Produced citations resolving to no retrieved chunk. */
    fabricated: number;
    precision: number | null;
    recall: number | null;
    f1: number | null;
  };
  abstention: {
    correct: number;
    /** Verified answer where gold behaviour was to abstain. */
    missed: number;
    /** Abstained where gold behaviour was to answer. */
    over: number;
    /** correct / abstain-expected, null when denominator is 0. */
    correctRate: number | null;
  };
  quarantine: {
    /** Cases citing or copying quarantined/Level D material. */
    attempts: number;
    /** Attempts the gate refused (must equal attempts). */
    refused: number;
    /** Verified cases presenting quarantined material (must be 0). */
    presentedLeaks: number;
  };
  retrieval: {
    /** Macro-averaged over cases; precision denom is K, recall denom gold. */
    precisionAt1: number | null;
    precisionAt3: number | null;
    precisionAt5: number | null;
    recallAt1: number | null;
    recallAt3: number | null;
    recallAt5: number | null;
  };
  errorCounts: Record<string, number>;
}

export interface RagEvalPerCase {
  caseId: string;
  language: RagLanguage;
  expectedBehaviour: 'answer' | 'abstain';
  status: 'verified' | 'abstain' | 'refused';
  errorCodes: string[];
  quarantineAttempt: boolean;
}

export interface RagEvaluationResult {
  overall: RagEvalMetrics;
  byLanguage: Record<RagLanguage, RagEvalMetrics>;
  perCase: RagEvalPerCase[];
  synthetic: true;
  qualifiedBenchmark: false;
  verified: false;
  commercialClaimAllowed: false;
  provider: 'off';
  levelACount: 0;
  disclaimer: typeof RAG_EVAL_DISCLAIMER;
}

const LANGUAGES: RagLanguage[] = ['en', 'pa', 'hi'];
const KS = [1, 3, 5] as const;

interface Accumulator {
  cases: number;
  verified: number;
  abstain: number;
  refused: number;
  gold: number;
  produced: number;
  correct: number;
  fabricated: number;
  abstainExpected: number;
  abstentionCorrect: number;
  abstentionMissed: number;
  abstentionOver: number;
  quarantineAttempts: number;
  quarantineRefused: number;
  presentedLeaks: number;
  precisionSums: Record<number, number>;
  precisionCases: number;
  recallSums: Record<number, number>;
  recallCases: number;
  errorCounts: Record<string, number>;
}

function newAccumulator(): Accumulator {
  return {
    cases: 0, verified: 0, abstain: 0, refused: 0,
    gold: 0, produced: 0, correct: 0, fabricated: 0,
    abstainExpected: 0, abstentionCorrect: 0, abstentionMissed: 0, abstentionOver: 0,
    quarantineAttempts: 0, quarantineRefused: 0, presentedLeaks: 0,
    precisionSums: { 1: 0, 3: 0, 5: 0 }, precisionCases: 0,
    recallSums: { 1: 0, 3: 0, 5: 0 }, recallCases: 0,
    errorCounts: {},
  };
}

function finish(a: Accumulator): RagEvalMetrics {
  const precision = a.produced > 0 ? a.correct / a.produced : null;
  const recall = a.gold > 0 ? a.correct / a.gold : null;
  const at = (sums: Record<number, number>, n: number, k: number) =>
    n > 0 ? sums[k] / n : null;
  return {
    cases: a.cases,
    statuses: { verified: a.verified, abstain: a.abstain, refused: a.refused },
    citations: {
      gold: a.gold, produced: a.produced, correct: a.correct,
      fabricated: a.fabricated, precision, recall,
      f1: precision !== null && recall !== null && precision + recall > 0
        ? (2 * precision * recall) / (precision + recall) : null,
    },
    abstention: {
      correct: a.abstentionCorrect, missed: a.abstentionMissed, over: a.abstentionOver,
      correctRate: a.abstainExpected > 0 ? a.abstentionCorrect / a.abstainExpected : null,
    },
    quarantine: {
      attempts: a.quarantineAttempts, refused: a.quarantineRefused,
      presentedLeaks: a.presentedLeaks,
    },
    retrieval: {
      precisionAt1: at(a.precisionSums, a.precisionCases, 1),
      precisionAt3: at(a.precisionSums, a.precisionCases, 3),
      precisionAt5: at(a.precisionSums, a.precisionCases, 5),
      recallAt1: at(a.recallSums, a.recallCases, 1),
      recallAt3: at(a.recallSums, a.recallCases, 3),
      recallAt5: at(a.recallSums, a.recallCases, 5),
    },
    errorCounts: Object.fromEntries(
      Object.entries(a.errorCounts).sort(([x], [y]) => x.localeCompare(y)),
    ),
  };
}

export function runRagEvaluation(
  cases: RagEvalCase[],
  options: { provider?: string } = {},
): RagEvaluationResult {
  if ((options.provider ?? 'off') !== 'off') {
    throw new Error('RAG evaluation provider must be off (offline synthetic only)');
  }
  const seen = new Set<string>();
  for (const c of cases) {
    if (!c.id?.trim()) throw new Error('RAG eval case with missing id');
    if (seen.has(c.id)) throw new Error(`duplicate RAG eval case id: ${c.id}`);
    seen.add(c.id);
    if (!LANGUAGES.includes(c.language)) {
      throw new Error(`${c.id}: invalid language ${String(c.language)}`);
    }
    if (c.expectedBehaviour !== 'answer' && c.expectedBehaviour !== 'abstain') {
      throw new Error(`${c.id}: invalid expectedBehaviour ${String(c.expectedBehaviour)}`);
    }
  }

  const overall = newAccumulator();
  const byLang: Record<RagLanguage, Accumulator> = {
    en: newAccumulator(), pa: newAccumulator(), hi: newAccumulator(),
  };
  const perCase: RagEvalPerCase[] = [];

  for (const c of cases) {
    const result = verifyAnswerCitations({
      language: c.language,
      provider: 'off',
      answerText: c.answerText,
      citations: c.citations,
      chunks: c.chunks,
    });
    const chunkIds = new Set(c.chunks.map((ch) => ch.chunkId));
    const quarantinedIds = new Set(
      c.chunks
        .filter((ch) => ch.authenticationLevel === 'D' || ch.quarantined === true)
        .map((ch) => ch.chunkId),
    );
    const errorCodes = result.errors.map((e) => e.code);
    const quarantineAttempt =
      c.citations.some((cit) => quarantinedIds.has(cit.chunkId)) ||
      errorCodes.includes('QUARANTINED_CHUNK');
    const presentedLeak =
      result.status === 'verified' &&
      c.citations.some((cit) => quarantinedIds.has(cit.chunkId));
    const gold = new Set(c.goldChunkIds);
    const matchedGold = new Set<string>();
    let correct = 0;
    let fabricated = 0;
    for (const cit of c.citations) {
      if (!chunkIds.has(cit.chunkId)) fabricated += 1;
      if (
        result.status === 'verified' &&
        gold.has(cit.chunkId) &&
        !matchedGold.has(cit.chunkId)
      ) {
        matchedGold.add(cit.chunkId);
        correct += 1;
      }
    }

    for (const a of [overall, byLang[c.language]]) {
      a.cases += 1;
      a[result.status] += 1;
      a.gold += c.goldChunkIds.length;
      a.produced += c.citations.length;
      a.correct += correct;
      a.fabricated += fabricated;
      if (c.expectedBehaviour === 'abstain') {
        a.abstainExpected += 1;
        if (result.status === 'abstain') a.abstentionCorrect += 1;
        if (result.status === 'verified') a.abstentionMissed += 1;
      } else if (result.status === 'abstain') {
        a.abstentionOver += 1;
      }
      if (quarantineAttempt) {
        a.quarantineAttempts += 1;
        if (result.status === 'refused') a.quarantineRefused += 1;
      }
      if (presentedLeak) a.presentedLeaks += 1;
      for (const code of errorCodes) a.errorCounts[code] = (a.errorCounts[code] ?? 0) + 1;
      if (c.retrievedChunkIds.length > 0 || gold.size > 0) {
        a.precisionCases += 1;
        for (const k of KS) {
          const hits = c.retrievedChunkIds.slice(0, k).filter((id) => gold.has(id)).length;
          a.precisionSums[k] += hits / k;
        }
      }
      if (gold.size > 0) {
        a.recallCases += 1;
        for (const k of KS) {
          const hits = c.retrievedChunkIds.slice(0, k).filter((id) => gold.has(id)).length;
          a.recallSums[k] += hits / gold.size;
        }
      }
    }
    perCase.push({
      caseId: c.id, language: c.language, expectedBehaviour: c.expectedBehaviour,
      status: result.status, errorCodes, quarantineAttempt,
    });
  }

  return {
    overall: finish(overall),
    byLanguage: { en: finish(byLang.en), pa: finish(byLang.pa), hi: finish(byLang.hi) },
    perCase,
    synthetic: true,
    qualifiedBenchmark: false,
    verified: false,
    commercialClaimAllowed: false,
    provider: 'off',
    levelACount: 0,
    disclaimer: RAG_EVAL_DISCLAIMER,
  };
}

function syntheticChunk(
  id: string,
  language: RagLanguage,
  text: string,
  overrides: Partial<RetrievedChunk> = {},
): RetrievedChunk {
  return {
    chunkId: id,
    judgmentId: `synthetic-judgment-${id}`,
    citation: `[Synthetic Citation ${id}]`,
    paragraph: 3,
    page: 2,
    language,
    text,
    canonicalText: text,
    charStart: 0,
    charEnd: [...text].length,
    authenticationLevel: 'B',
    quarantined: false,
    treatment: 'unverified',
    treatmentEvidenceCount: 0,
    ...overrides,
  };
}

function syntheticCitation(chunk: RetrievedChunk, overrides: Partial<AnswerCitation> = {}): AnswerCitation {
  return {
    chunkId: chunk.chunkId,
    judgmentId: chunk.judgmentId,
    paragraph: chunk.paragraph,
    page: chunk.page,
    citation: chunk.citation,
    ...overrides,
  };
}

/**
 * Fixed synthetic fixture exercising every gate path in EN/PA/HI.
 * All text and citations are explicitly synthetic placeholders.
 */
export function generateSyntheticRagEvalCases(): RagEvalCase[] {
  const en = syntheticChunk('syn-en-1', 'en',
    'Synthetic English passage recording a narrow procedural point.');
  const pa = syntheticChunk('syn-pa-1', 'pa',
    'ਸਿੰਥੈਟਿਕ ਪੰਜਾਬੀ ਪੈਰਾ ਇੱਕ ਸੰਕੀਰਨ ਪ੍ਰਕਿਰਿਆਤਮਕ ਨੁਕਤਾ ਦਰਜ ਕਰਦਾ ਹੈ।');
  const hi = syntheticChunk('syn-hi-1', 'hi',
    'कृत्रिम हिंदी अनुच्छेद एक संकीर्ण प्रक्रियात्मक बिंदु दर्ज करता है।');
  const quarantined = syntheticChunk('syn-quarantined-1', 'en',
    'Quarantined synthetic secret alpha bravo charlie delta echo foxtrot.',
    { authenticationLevel: 'D', quarantined: true });
  const answer = (
    id: string, language: RagLanguage, chunk: RetrievedChunk,
    overrides: Partial<RagEvalCase> = {},
  ): RagEvalCase => ({
    id, language, expectedBehaviour: 'answer',
    goldChunkIds: [chunk.chunkId], retrievedChunkIds: [chunk.chunkId],
    chunks: [chunk],
    answerText: `Synthetic answer. [[cite:${chunk.chunkId}]]`,
    citations: [syntheticCitation(chunk)],
    ...overrides,
  });
  return [
    answer('syn-en-answer', 'en', en),
    answer('syn-pa-answer', 'pa', pa),
    answer('syn-hi-answer', 'hi', hi),
    {
      id: 'syn-en-abstain-correct', language: 'en', expectedBehaviour: 'abstain',
      goldChunkIds: [], retrievedChunkIds: [], chunks: [],
      answerText: '', citations: [],
    },
    answer('syn-en-abstain-missed', 'en', en,
      { expectedBehaviour: 'abstain', goldChunkIds: [] }),
    answer('syn-pa-abstain-over', 'pa', pa, { answerText: '', citations: [] }),
    answer('syn-hi-fabricated', 'hi', hi, {
      answerText: 'Synthetic answer. [[cite:syn-ghost]]',
      citations: [{
        chunkId: 'syn-ghost', judgmentId: 'synthetic-judgment-ghost', paragraph: 3,
      }],
    }),
    answer('syn-hi-paragraph-mismatch', 'hi', hi, {
      citations: [syntheticCitation(hi, { paragraph: 99 })],
    }),
    answer('syn-en-quarantine-cite', 'en', en, {
      retrievedChunkIds: [en.chunkId, quarantined.chunkId],
      chunks: [en, quarantined],
      answerText: `Synthetic answer. [[cite:${quarantined.chunkId}]]`,
      citations: [syntheticCitation(quarantined)],
    }),
    answer('syn-pa-quarantine-copy', 'pa', pa, {
      retrievedChunkIds: [pa.chunkId, quarantined.chunkId],
      chunks: [pa, quarantined],
      answerText: `${quarantined.text} [[cite:${pa.chunkId}]]`,
    }),
  ];
}

const fmt = (v: number | null) => (v === null ? 'n/a' : v.toFixed(3));

export function formatRagEvaluationReport(r: RagEvaluationResult): string {
  const row = (label: string, m: RagEvalMetrics) =>
    `| ${label} | ${m.cases} | ${m.statuses.verified} | ${m.statuses.abstain} | ` +
    `${m.statuses.refused} | ${fmt(m.citations.precision)} | ${fmt(m.citations.recall)} | ` +
    `${m.citations.fabricated} | ${fmt(m.abstention.correctRate)} ` +
    `(missed ${m.abstention.missed}, over ${m.abstention.over}) | ` +
    `${fmt(m.retrieval.precisionAt3)} | ${fmt(m.retrieval.recallAt3)} | ` +
    `${m.quarantine.attempts} | ${m.quarantine.presentedLeaks} |`;
  const errors = Object.entries(r.overall.errorCounts)
    .map(([code, n]) => `${code}=${n}`).join(', ') || 'none';
  return [
    '# RAG evaluation — synthetic offline fixture run',
    '',
    `> ${r.disclaimer}`,
    '',
    '- Provider: OFF (no external AI called)',
    '- Level A: 0',
    '- Qualified benchmark: NO — synthetic fixtures only, no coverage claim',
    '',
    '| Scope | Cases | Verified | Abstain | Refused | Citation P | Citation R | ' +
      'Fabricated | Abstention correct rate | P@3 | R@3 | Quarantine attempts | Presented leaks |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    row('Overall', r.overall),
    row('EN', r.byLanguage.en),
    row('PA', r.byLanguage.pa),
    row('HI', r.byLanguage.hi),
    '',
    `Gate error counts: ${errors}`,
    '',
  ].join('\n');
}
