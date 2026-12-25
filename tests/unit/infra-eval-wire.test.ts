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

// Wiring of the validated owner eval-threshold config into release
// preflight. Fixture numbers/ids are synthetic test inputs, NOT chosen
// owner thresholds; preflight ships no defaults, a usable config closes
// no launch gate, and config values/ids are never echoed.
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
// Distinctive value so a leak of config values into output is detectable.
const SEARCH_THRESHOLDS: SearchEvaluationGateThresholds = {
  minQueries: 3, minJudgedQueries: 3, k: 3, minPrecisionAtK: 0.400001,
  minRecallAtK: 0.9, minNdcgAtK: 0.9, minMrr: 0.9,
  maxZeroResultRate: 0, maxLeakCount: 0,
};

function ownerConfig(): Record<string, unknown> {
  return {
    configId: 'cfg-wire-secret-777',
    ownerApproval: { referenceId: 'approval-wire-secret-888', approvedOn: '2026-12-26' },
    search: { ...SEARCH_THRESHOLDS },
    rag: { ...RAG_THRESHOLDS },
  };
}
const reports = async () => ({
  rag: { report: ragReport() },
  search: { report: await searchReport() },
});
function assertNoConfigEcho(r: unknown) {
  const text = JSON.stringify(r);
  for (const leaked of [
    'cfg-wire-secret-777', 'approval-wire-secret-888', '0.400001',
    'secretKeyName999', '9.876543',
  ]) {
    assert.ok(!text.includes(leaked), leaked);
  }
}

describe('release preflight owner eval-threshold config wiring', () => {
  test('usable owner config feeds both gates; pass closes nothing, values not echoed', async () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      ...(await reports()),
      ownerThresholdConfig: ownerConfig(),
    });
    assert.equal(r.evaluation.ownerThresholdConfig.supplied, true);
    assert.equal(r.evaluation.ownerThresholdConfig.usable, true);
    assert.equal(r.evaluation.ownerThresholdConfig.status, 'usable');
    assert.equal(r.evaluation.ownerThresholdConfig.thresholdsSource, 'owner-supplied');
    assert.deepEqual(r.evaluation.ownerThresholdConfig.counts,
      { issues: 0, missing: 0, unknownKeys: 0, invalid: 0 });
    assert.deepEqual(r.evaluation.ownerThresholdConfig.issues, []);
    assert.equal(r.evaluation.rag.status, 'pass');
    assert.equal(r.evaluation.search.status, 'pass');
    assert.equal(r.evaluation.rag.thresholdsSource, 'owner-supplied');
    assert.equal(r.evaluation.search.thresholdsSource, 'owner-supplied');
    assert.equal(r.evaluation.status, 'pass');
    assert.equal(r.evaluation.syntheticEvaluationPass, true);
    // A usable config + synthetic pass authorises and closes nothing.
    assert.equal(r.evaluation.qualifiedBenchmark, false);
    assert.equal(r.evaluation.launchGateClosed, false);
    assert.equal(r.evaluation.launchReady, false);
    assert.equal(r.decision, 'blocked');
    assert.equal(r.deploymentAuthorized, false);
    assert.equal(r.commercialReady, false);
    assert.equal(r.gates.gate0SourceLegality, 'open');
    assert.equal(r.gates.levelAVerifiedJudgments, 0);
    assert.equal(r.counts.fail, 0);
    assertNoConfigEcho(r);
  });

  test('usable config thresholds are the ones applied (strict config fails the gate)', async () => {
    const config = ownerConfig();
    (config.rag as Record<string, unknown>).minCases = 999;
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      ...(await reports()),
      ownerThresholdConfig: config,
    });
    assert.equal(r.evaluation.ownerThresholdConfig.usable, true);
    assert.equal(r.evaluation.rag.status, 'fail');
    assert.ok(r.evaluation.rag.failureCodes.includes('metric-below-threshold'));
    assert.equal(r.evaluation.search.status, 'pass');
    assert.equal(r.evaluation.status, 'fail');
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.equal(r.decision, 'blocked');
  });

  test('usable config without reports: not-run, thresholds owner-supplied, no pass', () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      ownerThresholdConfig: ownerConfig(),
    });
    assert.equal(r.evaluation.ownerThresholdConfig.usable, true);
    assert.equal(r.evaluation.rag.status, 'not-run');
    assert.equal(r.evaluation.search.status, 'not-run');
    assert.equal(r.evaluation.rag.thresholdsSource, 'owner-supplied');
    assert.equal(r.evaluation.search.thresholdsSource, 'owner-supplied');
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.equal(r.counts.fail, 0);
    assert.equal(r.decision, 'blocked');
    assertNoConfigEcho(r);
  });

  test('missing owner approval fails both gates closed, even with passing raw thresholds', async () => {
    const config = ownerConfig();
    delete config.ownerApproval;
    const base = await reports();
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { ...base.rag, thresholds: RAG_THRESHOLDS },
      search: { ...base.search, thresholds: SEARCH_THRESHOLDS },
      ownerThresholdConfig: config,
    });
    assert.equal(r.evaluation.ownerThresholdConfig.supplied, true);
    assert.equal(r.evaluation.ownerThresholdConfig.usable, false);
    assert.equal(r.evaluation.ownerThresholdConfig.status, 'unusable');
    assert.equal(r.evaluation.ownerThresholdConfig.thresholdsSource, 'not-set');
    assert.ok(r.evaluation.ownerThresholdConfig.counts.missing >= 2);
    assert.ok(r.evaluation.ownerThresholdConfig.issues.some(
      (i) => i.path === 'ownerApproval.referenceId' && i.code === 'missing'));
    // Fail closed: raw Partial thresholds cannot bypass the config boundary.
    assert.equal(r.evaluation.rag.status, 'fail');
    assert.equal(r.evaluation.search.status, 'fail');
    assert.ok(r.evaluation.rag.failureCodes.includes('owner-threshold-config-unusable'));
    assert.ok(r.evaluation.search.failureCodes.includes('owner-threshold-config-unusable'));
    assert.equal(r.evaluation.rag.thresholdsSource, 'not-set');
    assert.equal(r.evaluation.search.thresholdsSource, 'not-set');
    assert.equal(r.evaluation.status, 'fail');
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assert.ok(r.counts.fail >= 2);
    assert.ok(r.reasonCodes.includes('rag-evaluation-threshold-config-unusable'));
    assert.ok(r.reasonCodes.includes('search-evaluation-threshold-config-unusable'));
    assert.equal(r.decision, 'blocked');
    assertNoConfigEcho(r);
  });

  test('invalid values and unknown keys fail closed with counts/reasons only', async () => {
    const config = ownerConfig();
    (config.search as Record<string, unknown>).minMrr = 9.876543;
    (config as Record<string, unknown>).secretKeyName999 = 'x';
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      ...(await reports()),
      ownerThresholdConfig: config,
    });
    assert.equal(r.evaluation.ownerThresholdConfig.usable, false);
    assert.ok(r.evaluation.ownerThresholdConfig.counts.invalid >= 1);
    assert.ok(r.evaluation.ownerThresholdConfig.counts.unknownKeys >= 1);
    assert.equal(r.evaluation.rag.status, 'fail');
    assert.equal(r.evaluation.search.status, 'fail');
    assert.equal(r.evaluation.syntheticEvaluationPass, false);
    assertNoConfigEcho(r);
  });

  test('null config is supplied-but-unusable and fails closed without reports', () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      ownerThresholdConfig: null,
    });
    assert.equal(r.evaluation.ownerThresholdConfig.supplied, true);
    assert.equal(r.evaluation.ownerThresholdConfig.usable, false);
    assert.ok(r.evaluation.ownerThresholdConfig.counts.issues >= 1);
    assert.equal(r.evaluation.rag.status, 'fail');
    assert.equal(r.evaluation.search.status, 'fail');
    assert.equal(r.evaluation.rag.reportSupplied, false);
    assert.equal(r.evaluation.search.reportSupplied, false);
    assert.equal(r.evaluation.status, 'fail');
    assert.ok(r.counts.fail >= 2);
    assert.equal(r.decision, 'blocked');
  });

  test('usable config takes precedence over raw Partial thresholds', async () => {
    const base = await reports();
    const r = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { ...base.rag, thresholds: { minCases: 999 } },
      search: { ...base.search, thresholds: { minQueries: 999 } },
      ownerThresholdConfig: ownerConfig(),
    });
    assert.equal(r.evaluation.rag.status, 'pass');
    assert.equal(r.evaluation.search.status, 'pass');
    assert.equal(r.evaluation.status, 'pass');
  });

  test('no config supplied: raw Partial path unchanged, summary not-supplied', async () => {
    const base = await reports();
    const passing = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { ...base.rag, thresholds: RAG_THRESHOLDS },
      search: { ...base.search, thresholds: SEARCH_THRESHOLDS },
    });
    assert.equal(passing.evaluation.ownerThresholdConfig.supplied, false);
    assert.equal(passing.evaluation.ownerThresholdConfig.usable, false);
    assert.equal(passing.evaluation.ownerThresholdConfig.status, 'not-supplied');
    assert.equal(passing.evaluation.status, 'pass');

    const partial = evaluateReleasePreflight(goodStaging, NOW, {
      rag: { report: ragReport(), thresholds: { minCases: 2 } },
      search: { report: await searchReport(), thresholds: { minQueries: 3 } },
    });
    assert.equal(partial.evaluation.ownerThresholdConfig.status, 'not-supplied');
    assert.notEqual(partial.evaluation.rag.status, 'pass');
    assert.notEqual(partial.evaluation.search.status, 'pass');
    assert.ok(partial.evaluation.rag.failureCodes.includes('thresholds-not-set'));
    assert.equal(partial.evaluation.syntheticEvaluationPass, false);

    const absent = evaluateReleasePreflight(goodStaging, NOW);
    assert.equal(absent.evaluation.ownerThresholdConfig.status, 'not-supplied');
    assert.equal(absent.evaluation.status, 'not-run');
    assert.equal(absent.counts.fail, 0);
  });
});
