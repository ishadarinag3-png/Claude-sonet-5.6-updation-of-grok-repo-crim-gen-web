import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';
import { runRagEvaluation, type RagEvalCase } from '../../lib/rag-evaluation';
import type { RagEvaluationGateThresholds } from '../../lib/rag-evaluation-gate';
import {
  runSearchEvaluation,
  type SearchEvalFrozenSet,
} from '../../lib/search/search-evaluation';
import type { SearchEvaluationGateThresholds } from '../../lib/search/search-evaluation-gate';

// Synthetic fixtures only; thresholds are test fixtures supplied as if by
// the owner. Preflight must ship no defaults and never qualify a pass.
const NOW = new Date('2026-12-26T00:00:00.000Z');
const goodStaging: Record<string, string | undefined> = {
  NODE_ENV: 'production',
  CLPA_DEPLOYMENT_ENV: 'staging',
  APP_URL: 'https://staging.example.invalid',
  NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
  NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
  CLPA_COMMERCIAL_MODE: 'preview',
  CLPA_PAYMENTS_ENABLED: 'false',
  CLPA_OWNER_LIVE_APPROVAL: 'false',
  CLPA_EXTERNAL_AI_ENABLED: 'false',
  CLPA_SEO_INDEXING_APPROVED: 'false',
  CLPA_HTTPS_PRODUCTION: 'true',
  CLPA_TRUST_PROXY_HEADERS: 'false',
  CLPA_OWNER_UID: 'owner-uid-not-echoed',
  CLPA_OBSERVABILITY_PROVIDER: 'off',
  CLPA_KILL_EXTERNAL_AI: 'false',
  CLPA_KILL_PAYMENTS: 'false',
  CLPA_KILL_UPLOADS: 'false',
  CLPA_KILL_SEARCH: 'false',
};

function chunk(id: string) {
  const text = `Synthetic passage ${id} records a narrow procedural point.`;
  return {
    chunkId: id, judgmentId: `syn-judgment-${id}`,
    citation: `[Synthetic Citation ${id}]`, paragraph: 3, page: 2,
    language: 'en' as const, text, canonicalText: text,
    charStart: 0, charEnd: [...text].length,
    authenticationLevel: 'B' as const, quarantined: false,
    treatment: 'unverified', treatmentEvidenceCount: 0,
  };
}
function ragReport() {
  const cases: RagEvalCase[] = [
    {
      id: 'answer-1', language: 'en', expectedBehaviour: 'answer',
      goldChunkIds: ['a'], retrievedChunkIds: ['a'], chunks: [chunk('a')],
      answerText: 'A narrow point. [[cite:a]]',
      citations: [{
        chunkId: 'a', judgmentId: 'syn-judgment-a', paragraph: 3, page: 2,
        citation: '[Synthetic Citation a]',
      }],
    },
    {
      id: 'abstain-1', language: 'en', expectedBehaviour: 'abstain',
      goldChunkIds: [], retrievedChunkIds: [], chunks: [],
      answerText: '', citations: [],
    },
  ];
  return runRagEvaluation(cases);
}
const RAG_THRESHOLDS: RagEvaluationGateThresholds = {
  minCases: 2, minCitationPrecision: 0.9, minCitationRecall: 0.9,
  minAbstentionCorrectRate: 0.9, maxFabricatedCitations: 0,
  maxPresentedQuarantineLeaks: 0,
};

const FROZEN: SearchEvalFrozenSet = {
  id: 'synthetic-gate-frozen', version: 1,
  queries: [
    { id: 'en-1', language: 'en', query: 'synthetic en one',
      relevant: [{ id: 'a', grade: 3 }, { id: 'b', grade: 1 }] },
    { id: 'pa-1', language: 'pa', query: 'synthetic pa one',
      relevant: [{ id: 'c', grade: 2 }] },
    { id: 'hi-1', language: 'hi', query: 'synthetic hi one',
      relevant: [{ id: 'd', grade: 1 }] },
  ],
};
const SEARCH = ({ id }: { id: string }) =>
  id === 'en-1' ? [{ id: 'a' }, { id: 'b' }]
    : id === 'pa-1' ? [{ id: 'c' }] : [{ id: 'd' }];
const searchReport = () => runSearchEvaluation(FROZEN, SEARCH, { ks: [1, 3] });
const SEARCH_THRESHOLDS: SearchEvaluationGateThresholds = {
  minQueries: 3, minJudgedQueries: 3, k: 3, minPrecisionAtK: 0.4,
  minRecallAtK: 0.9, minNdcgAtK: 0.9, minMrr: 0.9,
  maxZeroResultRate: 0, maxLeakCount: 0,
};
const clone = (r: unknown) => JSON.parse(JSON.stringify(r)) as Record<string, any>;

describe('release preflight evaluation-gate composition', () => {
  test('absent reports/thresholds: not-run/not-set, no evaluation pass or launch claim', () => {
    const r = evaluateReleasePreflight(goodStaging, NOW);
    assert.equal(r.evaluation.status, 'not-run');
    assert.equal(r.evaluation.rag.status, 'not-run');
    assert.equal(r.evaluation.search.status, 'not-run');
    assert.equal(r.evaluation.rag.thresholdsSource, 'not-set');
    assert.equal(r.evaluation.search.thresholdsSource, 'not-set');
    assert.equal(r.evaluation.rag.reportSupplied, false);
    assert.equal(r.evaluation.search.reportSupplied, false);
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.equal(r.evaluation.qualifiedBenchmark, false);
    assert.equal(r.evaluation.launchGateClosed, false);
    assert.equal(r.evaluation.launchReady, false);
    assert.equal(r.decision, 'blocked');
    assert.equal(r.commercialReady, false);
    assert.equal(r.gates.gate0SourceLegality, 'open');
    assert.equal(r.gates.levelAVerifiedJudgments, 0);
    // Absence is owner-blocked, not a config fail: existing contract holds.
    assert.equal(r.counts.fail, 0);
    for (const id of ['rag-evaluation-gate', 'search-evaluation-gate']) {
      const check = r.checks.find((c) => c.id === id);
      assert.equal(check?.status, 'blocked-owner', id);
    }
    assert.ok(r.reasonCodes.includes('rag-evaluation-not-run'));
    assert.ok(r.reasonCodes.includes('search-evaluation-not-run'));
  });

  test('reports without owner thresholds: not-set, thresholds-not-set surfaced', async () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { report: ragReport() },
      search: { report: await searchReport() },
    });
    assert.equal(r.evaluation.status, 'not-set');
    assert.equal(r.evaluation.rag.status, 'not-set');
    assert.equal(r.evaluation.search.status, 'not-set');
    assert.ok(r.evaluation.rag.failureCodes.includes('thresholds-not-set'));
    assert.ok(r.evaluation.search.failureCodes.includes('thresholds-not-set'));
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.equal(r.evaluation.launchReady, false);
    assert.equal(r.decision, 'blocked');
  });

  test('passing synthetic reports: counts/codes only, never qualified or launch-ready', async () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { report: ragReport(), thresholds: RAG_THRESHOLDS },
      search: { report: await searchReport(), thresholds: SEARCH_THRESHOLDS },
    });
    assert.equal(r.evaluation.status, 'pass');
    assert.equal(r.evaluation.rag.status, 'pass');
    assert.equal(r.evaluation.search.status, 'pass');
    assert.equal(r.evaluation.syntheticEvaluationPass, true);
    assert.deepEqual(r.evaluation.rag.failureCodes, []);
    assert.deepEqual(r.evaluation.search.failureCodes, []);
    assert.ok(r.evaluation.rag.counts.checks > 0);
    assert.equal(r.evaluation.rag.counts.fail, 0);
    assert.ok(r.evaluation.search.counts.checks > 0);
    assert.equal(r.evaluation.search.counts.fail, 0);
    // Even a gate pass closes nothing.
    assert.equal(r.evaluation.qualifiedBenchmark, false);
    assert.equal(r.evaluation.launchGateClosed, false);
    assert.equal(r.evaluation.launchReady, false);
    assert.equal(r.evaluation.rag.qualifiedBenchmark, false);
    assert.equal(r.evaluation.search.qualifiedBenchmark, false);
    assert.equal(r.evaluation.rag.gate0, 'open');
    assert.equal(r.evaluation.search.gate0, 'open');
    assert.equal(r.evaluation.rag.levelACount, 0);
    assert.equal(r.evaluation.search.levelACount, 0);
    assert.equal(r.decision, 'blocked');
    assert.equal(r.deploymentAuthorized, false);
    assert.equal(r.deploymentPerformed, false);
    assert.equal(r.commercialReady, false);
    assert.equal(r.counts.fail, 0);
    // Report contents/ids never echoed — counts and failure codes only.
    const text = JSON.stringify(r);
    for (const leaked of ['syn-judgment-a', 'synthetic-gate-frozen', 'answer-1', 'en-1']) {
      assert.ok(!text.includes(leaked), leaked);
    }
  });

  test('failing synthetic reports surface failure codes and fail preflight checks', async () => {
    const rag = clone(ragReport());
    rag.overall.citations.precision = 0.5;
    const search = clone(await searchReport());
    search.overall.mrr = 0.2;
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { report: rag, thresholds: RAG_THRESHOLDS },
      search: { report: search, thresholds: SEARCH_THRESHOLDS },
    });
    assert.equal(r.evaluation.status, 'fail');
    assert.equal(r.evaluation.rag.status, 'fail');
    assert.equal(r.evaluation.search.status, 'fail');
    assert.ok(r.evaluation.rag.failureCodes.includes('metric-below-threshold'));
    assert.ok(r.evaluation.search.failureCodes.includes('metric-below-threshold'));
    assert.ok(r.evaluation.rag.counts.fail >= 1);
    assert.ok(r.evaluation.search.counts.fail >= 1);
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.equal(r.evaluation.launchReady, false);
    assert.ok(r.counts.fail >= 2);
    assert.equal(r.decision, 'blocked');
  });

  test('one gate passing alone cannot claim evaluation pass', async () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { report: ragReport(), thresholds: RAG_THRESHOLDS },
    });
    assert.equal(r.evaluation.rag.status, 'pass');
    assert.equal(r.evaluation.search.status, 'not-run');
    assert.equal(r.evaluation.status, 'not-run');
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.equal(r.evaluation.launchReady, false);
  });

  test('report claiming qualified status is rejected, never echoed as qualified', () => {
    const rag = clone(ragReport());
    rag.qualifiedBenchmark = true;
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { report: rag, thresholds: RAG_THRESHOLDS },
      search: { thresholds: SEARCH_THRESHOLDS },
    });
    assert.equal(r.evaluation.rag.status, 'fail');
    assert.ok(r.evaluation.rag.failureCodes.includes('report-not-eligible'));
    assert.equal(r.evaluation.rag.qualifiedBenchmark, false);
    assert.equal(r.evaluation.qualifiedBenchmark, false);
    // Thresholds without a report are still not-run.
    assert.equal(r.evaluation.search.status, 'not-run');
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.equal(r.decision, 'blocked');
  });
});
