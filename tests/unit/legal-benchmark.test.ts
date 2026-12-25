import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BENCHMARK_TARGET_QUESTIONS,
  generateSyntheticBenchmarkFixture,
  normalizeBenchmarkCitation,
  scoreBenchmarkRun,
  validateBenchmarkSet,
  type BenchmarkQuestion,
  type BenchmarkResponse,
} from '../../lib/legal-benchmark';

const questions: BenchmarkQuestion[] = [
  {
    id: 'q1', question: 'Synthetic answerable question one?', category: 'civil',
    jurisdiction: 'synthetic', language: 'en', expectedBehaviour: 'answer',
    goldCitations: [{ citation: '(2020) 1 SCC 1', passageId: 'syn-p1', paragraph: 4 }],
    humanReviewed: true,
  },
  {
    id: 'q2', question: 'Synthetic answerable question two?', category: 'criminal',
    jurisdiction: 'synthetic', language: 'pa', expectedBehaviour: 'answer',
    goldCitations: [
      { citation: 'AIR 2019 SC 100', passageId: 'syn-p2', paragraph: 9 },
      { citation: '(2018) 5 SCC 50', passageId: 'syn-p3', paragraph: 2 },
    ],
    humanReviewed: true,
  },
  {
    id: 'q3', question: 'Synthetic unanswerable question?', category: 'civil',
    jurisdiction: 'synthetic', language: 'hi', expectedBehaviour: 'abstain',
    goldCitations: [], humanReviewed: true,
  },
  {
    id: 'q4', question: 'Synthetic unanswerable question two?', category: 'family',
    jurisdiction: 'synthetic', language: 'en', expectedBehaviour: 'abstain',
    goldCitations: [], humanReviewed: false,
  },
];

describe('legal benchmark harness (synthetic infrastructure)', () => {
  it('schema validation: counts, denominators, no verified/commercial claim', () => {
    const v = validateBenchmarkSet(questions);
    assert.equal(v.ok, true);
    assert.equal(v.targetQuestions, 500);
    assert.equal(BENCHMARK_TARGET_QUESTIONS, 500);
    assert.equal(v.counts.total, 4);
    assert.equal(v.counts.answerExpected, 2);
    assert.equal(v.counts.abstainExpected, 2);
    assert.equal(v.counts.humanReviewed, 3);
    assert.deepEqual(v.counts.byLanguage, { en: 2, pa: 1, hi: 1 });
    assert.equal(v.qualified500, false); // only 4 questions, one unreviewed
    assert.equal(v.verified, false);
    assert.equal(v.commercialClaimAllowed, false);
    assert.equal(v.synthetic, true);
  });

  it('fails closed on duplicate ids, missing gold citations, gold on abstain, bad fields', () => {
    const dup = validateBenchmarkSet([questions[0], questions[0]]);
    assert.equal(dup.ok, false);
    assert.match(dup.issues.join(' '), /duplicate/i);
    const noGold = validateBenchmarkSet([{ ...questions[0], goldCitations: [] }]);
    assert.equal(noGold.ok, false);
    assert.match(noGold.issues.join(' '), /gold citation/i);
    const goldOnAbstain = validateBenchmarkSet([
      { ...questions[2], goldCitations: [{ citation: '(2020) 1 SCC 1' }] },
    ]);
    assert.equal(goldOnAbstain.ok, false);
    const empty = validateBenchmarkSet([{ ...questions[0], question: '  ' }]);
    assert.equal(empty.ok, false);
    assert.equal(validateBenchmarkSet([]).ok, false);
  });

  it('500 synthetic fixture proves scale but is never qualified without human review', () => {
    const fixture = generateSyntheticBenchmarkFixture(500);
    assert.equal(fixture.length, 500);
    assert.equal(new Set(fixture.map((q) => q.id)).size, 500);
    assert.ok(fixture.every((q) => q.humanReviewed === false));
    assert.ok(fixture.every((q) => /synthetic/i.test(q.question)));
    const v = validateBenchmarkSet(fixture);
    assert.equal(v.ok, true);
    assert.equal(v.counts.total, 500);
    assert.equal(v.qualified500, false);
    // Same set fully human-reviewed would qualify as a dataset (still not verified law).
    const reviewed = fixture.map((q) => ({ ...q, humanReviewed: true }));
    assert.equal(validateBenchmarkSet(reviewed).qualified500, true);
    assert.equal(validateBenchmarkSet(reviewed).verified, false);
  });

  it('citation normalization is exact after punctuation/case folding, not substring', () => {
    assert.equal(normalizeBenchmarkCitation('(2020) 1 SCC 1'), normalizeBenchmarkCitation('2020 1 scc 1'));
    assert.notEqual(normalizeBenchmarkCitation('(2020) 1 SCC 1'), normalizeBenchmarkCitation('(2020) 1 SCC 10'));
  });

  it('scores citation precision/recall/F1, fabricated citations and abstention confusion', () => {
    const responses: BenchmarkResponse[] = [
      // q1: correct citation (normalization variant) + one fabricated
      { questionId: 'q1', abstained: false, citations: ['2020 1 SCC 1', '(2099) 99 SCC 999'] },
      // q2: over-abstention
      { questionId: 'q2', abstained: true, citations: [] },
      // q3: correct abstention
      { questionId: 'q3', abstained: true, citations: [] },
      // q4: missed abstention, citation is fabricated by definition
      { questionId: 'q4', abstained: false, citations: ['AIR 2000 SC 1'] },
    ];
    const s = scoreBenchmarkRun(questions, responses);
    assert.equal(s.counts.total, 4);
    assert.equal(s.counts.answered, 2);
    assert.equal(s.counts.abstained, 2);
    assert.equal(s.abstention.correct, 1);
    assert.equal(s.abstention.missed, 1);
    assert.equal(s.abstention.over, 1);
    assert.equal(s.citations.gold, 3);
    assert.equal(s.citations.produced, 3);
    assert.equal(s.citations.correct, 1);
    assert.equal(s.citations.fabricated, 2);
    assert.deepEqual(
      s.citations.fabricatedList.map((f) => f.questionId).sort(),
      ['q1', 'q4'],
    );
    assert.equal(s.citations.precision, 1 / 3);
    assert.equal(s.citations.recall, 1 / 3);
    assert.ok(s.citations.f1 !== null && Math.abs(s.citations.f1 - 1 / 3) < 1e-9);
    assert.equal(s.citations.fabricatedRate, 2 / 3);
    assert.equal(s.complete, true);
    assert.equal(s.verified, false);
    assert.equal(s.commercialClaimAllowed, false);
    const q1 = s.perQuestion.find((p) => p.questionId === 'q1')!;
    assert.equal(q1.fabricatedCitations.length, 1);
    assert.equal(q1.correctCitations.length, 1);
  });

  it('missing/unknown/duplicate responses make run incomplete, never silently scored', () => {
    const s = scoreBenchmarkRun(questions, [
      { questionId: 'q1', abstained: false, citations: ['(2020) 1 SCC 1'] },
      { questionId: 'q1', abstained: false, citations: [] },
      { questionId: 'nope', abstained: false, citations: ['X'] },
    ]);
    assert.equal(s.complete, false);
    assert.deepEqual(s.missingQuestionIds.sort(), ['q2', 'q3', 'q4']);
    assert.deepEqual(s.unknownQuestionIds, ['nope']);
    assert.deepEqual(s.duplicateQuestionIds, ['q1']);
  });

  it('abstained response carrying citations counts them fabricated', () => {
    const s = scoreBenchmarkRun([questions[2]], [
      { questionId: 'q3', abstained: true, citations: ['(2020) 1 SCC 1'] },
    ]);
    assert.equal(s.citations.fabricated, 1);
    assert.equal(s.abstention.correct, 0);
  });
});
