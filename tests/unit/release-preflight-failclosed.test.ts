import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';
import {
  evaluateReleasePreflightAsync,
  loadReleasePreflightInputs,
} from '../../lib/release-preflight-async.server';
import {
  evaluateReleasePreflightWithOwnerDecisions,
  loadOwnerDecisionsPreflightInput,
} from '../../lib/owner-decisions-preflight-loader.server';
import {
  evaluateReleasePreflightWithGate0Register,
  loadGate0RegisterPreflightInput,
} from '../../lib/gate0-register-preflight-loader.server';
import { GATE0_CLEARED_STATUS } from '../../lib/gate0-register.server';

// Production fail-closed residuals for release preflight + loaders.
// Fixtures are synthetic: no owner decision is claimed, no Gate 0
// source is cleared, and preflight must never authorise deployment
// or Gate 0 closure however the inputs are shaped.

const NOW = new Date('2026-12-26T00:00:00.000Z');
const SECRET = 'preflight-failclosed-secret-never-echoed-777';
const SHA = 'e'.repeat(64);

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

const PROCESS_KEYS = [
  'NODE_ENV', 'CLPA_DEPLOYMENT_ENV', 'APP_URL', 'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED', 'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL', 'CLPA_SEO_INDEXING_APPROVED',
  'CLPA_KILL_EXTERNAL_AI', 'CLPA_KILL_PAYMENTS', 'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH', 'NEXT_PUBLIC_API_KEY', 'RESEARCH_TOKEN_SECRET',
] as const;
const mutableEnv = process.env as Record<string, string | undefined>;

function withProcessEnv(values: Record<string, string | undefined>, run: () => void): void {
  const prior = new Map(PROCESS_KEYS.map((k) => [k, mutableEnv[k]]));
  try {
    for (const key of PROCESS_KEYS) {
      const value = values[key];
      if (value === undefined) delete mutableEnv[key];
      else mutableEnv[key] = value;
    }
    run();
  } finally {
    for (const key of PROCESS_KEYS) {
      const value = prior.get(key);
      if (value === undefined) delete mutableEnv[key];
      else mutableEnv[key] = value;
    }
  }
}

function check(r: ReturnType<typeof evaluateReleasePreflight>, id: string) {
  return r.checks.find((c) => c.id === id);
}

function assertNeverAuthorised(r: ReturnType<typeof evaluateReleasePreflight>) {
  assert.equal(r.decision, 'blocked');
  assert.equal(r.deploymentPerformed, false);
  assert.equal(r.deploymentAuthorized, false);
  assert.equal(r.commercialReady, false);
  assert.equal(r.gates.gate0SourceLegality, 'open');
  assert.equal(r.gates.levelAVerifiedJudgments, 0);
  assert.ok(!JSON.stringify(r).includes(SECRET));
}

const decidedSummary = {
  total: 10,
  byStatus: { pending: 0, decided: 10, deferred: 0 },
  launchGateClosed: false,
};

function clearedSource(id: string): Record<string, unknown> {
  return {
    sourceId: id,
    status: GATE0_CLEARED_STATUS,
    evidence: {
      termsCaptureRef: `evidence/${SECRET}/terms`,
      termsSha256: SHA,
      robotsTxtPosition: 'recorded position',
      capturedAt: '2026-12-26T02:40:00Z',
      capturedByRef: SECRET,
      simReviewRef: 'sim-review-ref-1',
      permittedMethod: 'manual',
      rateLimit: 'recorded rate limit',
      redistributionPosition: 'recorded position',
      privacyDuties: 'recorded duties',
      writtenPermission: { required: true, reference: 'permission-ref-1' },
    },
    counselSignOffRef: SECRET,
    ownerSignOffRef: 'owner-signoff-ref-1',
  };
}

describe('release preflight env fail-closed residuals', () => {
  test('env:{} cannot mask a production process requesting live gates', () => {
    withProcessEnv({
      NODE_ENV: 'production',
      CLPA_DEPLOYMENT_ENV: 'production',
      APP_URL: 'https://example.invalid',
      CLPA_COMMERCIAL_MODE: 'live',
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
      CLPA_OWNER_LIVE_APPROVAL: 'true',
      CLPA_SEO_INDEXING_APPROVED: 'true',
      CLPA_KILL_EXTERNAL_AI: 'false',
      CLPA_KILL_PAYMENTS: 'false',
      CLPA_KILL_UPLOADS: 'false',
      CLPA_KILL_SEARCH: 'false',
    }, () => {
      const r = evaluateReleasePreflight({}, NOW);
      assert.equal(check(r, 'payments-off')?.status, 'fail');
      assert.equal(check(r, 'external-ai-off')?.status, 'fail');
      assert.equal(check(r, 'indexing-off')?.status, 'fail');
      assert.equal(r.gates.payments, 'requested-blocked');
      assert.equal(r.gates.externalAi, 'requested-blocked');
      assert.equal(r.gates.indexing, 'requested-blocked');
      assert.equal(r.counts.killSwitchesPresent, 4);
      assertNeverAuthorised(r);
    });
  });

  test('env:{} cannot mask a public-env secret in the process env', () => {
    withProcessEnv({ NODE_ENV: 'production', NEXT_PUBLIC_API_KEY: SECRET }, () => {
      const r = evaluateReleasePreflight({}, NOW);
      assert.ok(r.counts.publicSecretViolations >= 1);
      assert.equal(check(r, 'public-env-secrets')?.status, 'fail');
      assertNeverAuthorised(r);
    });
  });

  test('explicit declarations still win over the process env (locking)', () => {
    withProcessEnv({
      NODE_ENV: 'production',
      CLPA_COMMERCIAL_MODE: 'live',
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
      CLPA_SEO_INDEXING_APPROVED: 'true',
    }, () => {
      const r = evaluateReleasePreflight(goodStaging, NOW);
      assert.equal(r.counts.fail, 0);
      assertNeverAuthorised(r);
    });
  });

  test('non-record env, non-string values and bogus flags/mode fail closed, never throw', () => {
    for (const env of [null, 'production', [], 42, true] as unknown[]) {
      const r = evaluateReleasePreflight(env as never, NOW);
      assert.ok(r.counts.fail >= 1, JSON.stringify(env));
      assert.equal(check(r, 'env-declaration')?.status, 'fail');
      assertNeverAuthorised(r);
    }
    for (const patch of [
      { CLPA_PAYMENTS_ENABLED: true },
      { CLPA_PAYMENTS_ENABLED: 1 },
      { CLPA_EXTERNAL_AI_ENABLED: {} },
      { CLPA_OWNER_LIVE_APPROVAL: 'yes' },
      { CLPA_PAYMENTS_ENABLED: 'yes' },
      { CLPA_EXTERNAL_AI_ENABLED: '1' },
      { CLPA_SEO_INDEXING_APPROVED: 'yes' },
      { CLPA_COMMERCIAL_MODE: 'bogus-mode' },
      { CLPA_COMMERCIAL_MODE: 42 },
      { NODE_ENV: 'bogus-env' },
      { CLPA_KILL_PAYMENTS: true },
    ] as Record<string, unknown>[]) {
      const r = evaluateReleasePreflight({ ...goodStaging, ...patch } as never, NOW);
      assert.ok(r.counts.fail >= 1, JSON.stringify(patch));
      assert.equal(check(r, 'env-declaration')?.status, 'fail', JSON.stringify(patch));
      assertNeverAuthorised(r);
    }
    // Bogus boolean enable flags fail their own gate check too.
    const payments = evaluateReleasePreflight(
      { ...goodStaging, CLPA_PAYMENTS_ENABLED: 'yes' }, NOW);
    assert.equal(check(payments, 'payments-off')?.status, 'fail');
    const ai = evaluateReleasePreflight(
      { ...goodStaging, CLPA_EXTERNAL_AI_ENABLED: '1' }, NOW);
    assert.equal(check(ai, 'external-ai-off')?.status, 'fail');
    const seo = evaluateReleasePreflight(
      { ...goodStaging, CLPA_SEO_INDEXING_APPROVED: 'yes' }, NOW);
    assert.equal(check(seo, 'indexing-off')?.status, 'fail');
  });

  test('indexing approval fails even without a site origin', () => {
    const r = evaluateReleasePreflight(
      { ...goodStaging, APP_URL: undefined, CLPA_SEO_INDEXING_APPROVED: 'true' }, NOW);
    assert.equal(check(r, 'indexing-off')?.status, 'fail');
    assert.equal(r.gates.indexing, 'requested-blocked');
    assertNeverAuthorised(r);
  });

  test('flipping/throwing env getters and malformed clock fail closed, never throw', () => {
    let reads = 0;
    const flipping: Record<string, unknown> = { ...goodStaging };
    Object.defineProperty(flipping, 'CLPA_PAYMENTS_ENABLED', {
      enumerable: true,
      get() { reads += 1; return reads === 1 ? 'false' : 'true'; },
    });
    const r1 = evaluateReleasePreflight(flipping as never, NOW);
    assert.equal(check(r1, 'env-declaration')?.status, 'fail');
    assertNeverAuthorised(r1);

    const throwing: Record<string, unknown> = { ...goodStaging };
    Object.defineProperty(throwing, 'CLPA_EXTERNAL_AI_ENABLED', {
      enumerable: true,
      get() { throw new Error(SECRET); },
    });
    const r2 = evaluateReleasePreflight(throwing as never, NOW);
    assert.equal(check(r2, 'env-declaration')?.status, 'fail');
    assertNeverAuthorised(r2);

    const hiddenEnv: Record<string, unknown> = { ...goodStaging };
    Object.defineProperty(hiddenEnv, 'CLPA_PAYMENTS_ENABLED', {
      enumerable: false,
      value: 'true',
    });
    const r3 = evaluateReleasePreflight(hiddenEnv as never, NOW);
    assert.equal(check(r3, 'env-declaration')?.status, 'fail');
    assertNeverAuthorised(r3);

    for (const now of [new Date('bogus'), '2026-12-26', null, 42] as unknown[]) {
      const r = evaluateReleasePreflight(goodStaging, now as never);
      assert.equal(check(r, 'checked-at-valid')?.status, 'fail');
      assert.equal(r.checkedAt, new Date(0).toISOString());
      assertNeverAuthorised(r);
    }
  });
});

describe('release preflight supplied-state flipping getters', () => {
  test('owner summary with flipping total is malformed, not decided', () => {
    let reads = 0;
    const summary: Record<string, unknown> = {
      byStatus: { pending: 0, decided: 10, deferred: 0 },
      launchGateClosed: false,
    };
    Object.defineProperty(summary, 'total', {
      enumerable: true,
      get() { reads += 1; return reads <= 2 ? 10 : 999; },
    });
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      ownerDecisions: summary,
    });
    assert.equal(check(r, 'owner-decisions')?.status, 'fail');
    assert.equal(r.ownerDecisions?.status, 'malformed');
    assertNeverAuthorised(r);
  });

  test('gate0 register with flipping status accessor is malformed, never all-cleared', () => {
    const source = clearedSource('G0-SRC-001');
    let reads = 0;
    Object.defineProperty(source, 'status', {
      enumerable: true,
      get() { reads += 1; return reads === 1 ? 'Deferred' : GATE0_CLEARED_STATUS; },
    });
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      gate0Register: { sources: [source] },
    });
    assert.equal(check(r, 'gate0-register')?.status, 'fail');
    assert.equal(r.gate0Register?.status, 'malformed');
    assert.equal(r.gate0Register?.gate0Closed, false);
    assertNeverAuthorised(r);
  });

  test('options symbol keys and accessor values fail closed', () => {
    const symbolOptions: Record<string | symbol, unknown> = {
      ownerDecisions: decidedSummary,
    };
    symbolOptions[Symbol('bogus')] = SECRET;
    const r1 = evaluateReleasePreflight(goodStaging, NOW, undefined,
      symbolOptions as never);
    assert.equal(check(r1, 'owner-decisions')?.status, 'fail');
    assertNeverAuthorised(r1);

    const accessorOptions: Record<string, unknown> = {};
    Object.defineProperty(accessorOptions, 'ownerDecisions', {
      enumerable: true,
      get: () => decidedSummary,
    });
    const r2 = evaluateReleasePreflight(goodStaging, NOW, undefined,
      accessorOptions as never);
    assert.equal(check(r2, 'owner-decisions')?.status, 'fail');
    assertNeverAuthorised(r2);

    const hiddenOptions: Record<string, unknown> = {};
    Object.defineProperty(hiddenOptions, 'ownerDecisions', {
      enumerable: false,
      value: decidedSummary,
    });
    const r3 = evaluateReleasePreflight(goodStaging, NOW, undefined,
      hiddenOptions as never);
    assert.equal(check(r3, 'owner-decisions')?.status, 'fail');
    assertNeverAuthorised(r3);
  });

  test('malformed evaluation input fails both eval gates, never throws or passes', () => {
    const accessorReport: Record<string, unknown> = {};
    Object.defineProperty(accessorReport, 'report', {
      enumerable: true,
      get: () => ({ overall: {} }),
    });
    for (const evaluationInput of [
      null, 'bogus', [], 42,
      { bogus: SECRET },
      { rag: 'bogus' },
      { search: [] },
      { rag: accessorReport },
      { rag: { report: {}, bogus: 1 } },
    ] as unknown[]) {
      const r = evaluateReleasePreflight(goodStaging, NOW,
        evaluationInput as never);
      assert.equal(check(r, 'rag-evaluation-gate')?.status, 'fail',
        JSON.stringify(evaluationInput));
      assert.equal(check(r, 'search-evaluation-gate')?.status, 'fail');
      assert.equal(r.evaluation.status, 'fail');
      assert.equal(r.evaluation.syntheticEvaluationPass, false);
      assert.equal(r.evaluation.launchGateClosed, false);
      assertNeverAuthorised(r);
    }
  });
});

describe('preflight loaders fail-closed residuals', () => {
  test('owner loader: flipping/non-plain results are malformed, never loaded', async () => {
    let reads = 0;
    const flipping: Record<string, unknown> = {
      byStatus: { pending: 0, decided: 10, deferred: 0 },
      launchGateClosed: false,
      deletionPerformed: false,
    };
    Object.defineProperty(flipping, 'total', {
      enumerable: true,
      get() { reads += 1; return reads <= 2 ? 10 : 999; },
    });
    const a = await loadOwnerDecisionsPreflightInput({
      summary: async () => flipping,
    });
    assert.equal(a.status, 'malformed');
    assert.equal(a.ownerDecisions, null);

    class Summary {
      total = 10;
      byStatus = { pending: 0, decided: 10, deferred: 0 };
      launchGateClosed = false;
    }
    const b = await loadOwnerDecisionsPreflightInput({
      summary: async () => new Summary(),
    });
    assert.equal(b.status, 'malformed');
    assert.equal(b.ownerDecisions, null);

    for (const raw of [null, 'bogus', [], 42, () => decidedSummary]) {
      const loaded = await loadOwnerDecisionsPreflightInput({
        summary: async () => raw,
      });
      assert.equal(loaded.status, 'malformed');
      assert.equal(loaded.ownerDecisions, null);
      assert.equal(loaded.launchGateClosed, false);
    }
  });

  test('gate0 loader: flipping status accessor is malformed, never loaded', async () => {
    const source = clearedSource('G0-SRC-001');
    let reads = 0;
    Object.defineProperty(source, 'status', {
      enumerable: true,
      get() { reads += 1; return reads === 1 ? 'Deferred' : GATE0_CLEARED_STATUS; },
    });
    const loaded = await loadGate0RegisterPreflightInput({
      register: async () => ({ sources: [source] }),
    });
    assert.equal(loaded.status, 'malformed');
    assert.equal(loaded.gate0Register, null);
    assert.equal(loaded.gate0Closed, false);
  });

  test('loader source method is read once; bogus source kinds are unavailable', async () => {
    let reads = 0;
    const flippingSource: Record<string, unknown> = {};
    Object.defineProperty(flippingSource, 'summary', {
      enumerable: true,
      get() {
        reads += 1;
        if (reads > 1) throw new Error(SECRET);
        return async () => ({
          total: 10,
          byStatus: { pending: 10, decided: 0, deferred: 0 },
          launchGateClosed: false,
        });
      },
    });
    const loaded = await loadOwnerDecisionsPreflightInput(flippingSource as never);
    assert.equal(loaded.status, 'loaded');

    for (const source of [[], () => ({}), 'bogus', 42] as unknown[]) {
      const owner = await loadOwnerDecisionsPreflightInput(source as never);
      assert.equal(owner.status, 'unavailable');
      assert.equal(owner.ownerDecisions, null);
      const gate0 = await loadGate0RegisterPreflightInput(source as never);
      assert.equal(gate0.status, 'unavailable');
      assert.equal(gate0.gate0Register, null);
    }
  });

  test('loader rejection, sync throw and hostile thenable are unavailable', async () => {
    const sources = [
      { summary: async () => { throw new Error(SECRET); } },
      { summary: () => { throw new Error(SECRET); } },
      {
        summary: () => ({
          then: () => { throw new Error(SECRET); },
        }),
      },
    ];
    for (const source of sources) {
      const loaded = await loadOwnerDecisionsPreflightInput(source as never);
      assert.equal(loaded.status, 'unavailable');
      assert.equal(loaded.ownerDecisions, null);
    }
  });

  test('hung loaders time out fail-closed; late rejection is swallowed', async () => {
    const hungOwner = await loadOwnerDecisionsPreflightInput(
      { summary: () => new Promise(() => {}) },
      { timeoutMs: 10 } as never,
    );
    assert.equal(hungOwner.status, 'unavailable');
    assert.equal(hungOwner.ownerDecisions, null);

    const hungGate0 = await loadGate0RegisterPreflightInput(
      { register: () => new Promise(() => {}) },
      { timeoutMs: 10 } as never,
    );
    assert.equal(hungGate0.status, 'unavailable');
    assert.equal(hungGate0.gate0Register, null);

    const late = await loadOwnerDecisionsPreflightInput(
      {
        summary: () => new Promise((_, reject) =>
          setTimeout(() => reject(new Error(SECRET)), 20)),
      },
      { timeoutMs: 5 } as never,
    );
    assert.equal(late.status, 'unavailable');
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

  test('malformed loader timeout options are unavailable and never call the source', async () => {
    for (const options of [
      { timeoutMs: 0 }, { timeoutMs: -1 }, { timeoutMs: Number.NaN },
      { timeoutMs: '10' }, { timeoutMs: 10.5 }, { bogus: 1 }, null, 'bogus',
    ] as unknown[]) {
      let called = false;
      const loaded = await loadOwnerDecisionsPreflightInput(
        { summary: async () => { called = true; return decidedSummary; } },
        options as never,
      );
      assert.equal(loaded.status, 'unavailable', JSON.stringify(options));
      assert.equal(loaded.ownerDecisions, null);
      assert.equal(called, false);
    }
  });

  test('evaluateWith loaders: unknown/non-record extra options refuse both inputs', async () => {
    const ownerSource = {
      summary: async () => ({
        total: 10,
        byStatus: { pending: 0, decided: 10, deferred: 0 },
        launchGateClosed: false,
      }),
    };
    const gate0Source = {
      register: async () => ({ sources: [clearedSource('G0-SRC-001')] }),
    };
    for (const extra of [{ bogus: SECRET }, null, 'bogus', []] as unknown[]) {
      const a = await evaluateReleasePreflightWithOwnerDecisions(
        ownerSource, goodStaging, NOW, undefined, extra as never);
      assert.equal(check(a, 'owner-decisions')?.status, 'fail');
      assert.equal(check(a, 'gate0-register')?.status, 'fail');
      assertNeverAuthorised(a);
      const b = await evaluateReleasePreflightWithGate0Register(
        gate0Source, goodStaging, NOW, undefined, extra as never);
      assert.equal(check(b, 'owner-decisions')?.status, 'fail');
      assert.equal(check(b, 'gate0-register')?.status, 'fail');
      assertNeverAuthorised(b);
    }
  });
});

describe('async preflight composition residuals', () => {
  test('unknown sources keys refuse both loaders without calling them', async () => {
    let called = 0;
    const result = await loadReleasePreflightInputs({
      ownerDecisionsSource: {
        summary: async () => { called += 1; return decidedSummary; },
      },
      gate0RegisterSource: {
        register: async () => {
          called += 1;
          return { sources: [clearedSource('G0-SRC-001')] };
        },
      },
      bogus: SECRET,
    } as never);
    assert.equal(result.loaders.ownerDecisions, 'unavailable');
    assert.equal(result.loaders.gate0Register, 'unavailable');
    assert.equal(result.ownerDecisions, null);
    assert.equal(result.gate0Register, null);
    assert.equal(result.gate0Closed, false);
    assert.equal(called, 0);
  });

  test('accessor source is unavailable for that input only', async () => {
    const sources: Record<string, unknown> = {
      gate0RegisterSource: {
        register: async () => ({ sources: [{ sourceId: 'G0-SRC-001', status: 'Deferred' }] }),
      },
    };
    Object.defineProperty(sources, 'ownerDecisionsSource', {
      enumerable: true,
      get: () => ({ summary: async () => decidedSummary }),
    });
    const result = await loadReleasePreflightInputs(sources as never);
    assert.equal(result.loaders.ownerDecisions, 'unavailable');
    assert.equal(result.ownerDecisions, null);
    assert.equal(result.loaders.gate0Register, 'loaded');
  });

  test('hung sources time out as unavailable and preflight stays blocked', async () => {
    const result = await evaluateReleasePreflightAsync(
      {
        ownerDecisionsSource: { summary: () => new Promise(() => {}) },
        gate0RegisterSource: { register: () => new Promise(() => {}) },
      },
      goodStaging,
      NOW,
      undefined,
      undefined,
      { timeoutMs: 10 } as never,
    );
    assert.equal(result.loaders.ownerDecisions, 'unavailable');
    assert.equal(result.loaders.gate0Register, 'unavailable');
    assert.equal(result.decision, 'blocked');
    assert.equal(result.deploymentAuthorized, false);
    assert.equal(result.gate0Closed, false);
    assert.equal(check(result.preflight, 'owner-decisions')?.status, 'fail');
    assert.equal(check(result.preflight, 'gate0-register')?.status, 'fail');
    assertNeverAuthorised(result.preflight);
  });
});
