import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateOwnerEvalThresholdConfig } from '../../lib/eval-thresholds.server';

// Owner eval-threshold configuration interface: strict validation only.
// Fixture numbers below are synthetic test inputs, NOT chosen thresholds;
// the module ships no defaults and a valid config closes no gate.

function validConfig(): Record<string, unknown> {
  return {
    configId: 'eval-thresholds-fixture-1',
    ownerApproval: { referenceId: 'owner-approval-fixture-1', approvedOn: '2026-12-26' },
    search: {
      minQueries: 30, minJudgedQueries: 20, k: 5,
      minPrecisionAtK: 0.5, minRecallAtK: 0.5, minNdcgAtK: 0.5,
      minMrr: 0.5, maxZeroResultRate: 0.2, maxLeakCount: 0,
    },
    rag: {
      minCases: 30, minCitationPrecision: 0.5, minCitationRecall: 0.5,
      minAbstentionCorrectRate: 0.5, maxFabricatedCitations: 0,
      maxPresentedQuarantineLeaks: 0,
    },
  };
}

function codes(result: ReturnType<typeof validateOwnerEvalThresholdConfig>): string[] {
  return result.ok ? [] : result.issues.map((i) => `${i.path}:${i.code}`);
}

describe('owner eval-threshold config validation', () => {
  test('accepts a complete owner-approved config and returns a frozen copy', () => {
    const input = validConfig();
    (input.search as Record<string, unknown>).minLanguageMrr = 0.4;
    (input.rag as Record<string, unknown>).minCitationF1 = 0.4;
    const result = validateOwnerEvalThresholdConfig(input);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.usable, true);
    assert.equal(result.config.search.k, 5);
    assert.equal(result.config.search.minLanguageMrr, 0.4);
    assert.equal(result.config.rag.minCitationF1, 0.4);
    assert.equal(result.config.ownerApproval.referenceId, 'owner-approval-fixture-1');
    assert.notEqual(result.config, input);
    assert.notEqual(result.config.search, input.search);
    for (const part of [result.config, result.config.search, result.config.rag,
      result.config.ownerApproval]) {
      assert.equal(Object.isFrozen(part), true);
    }
    // Interface only: a valid config closes nothing.
    assert.equal(result.thresholdsSource, 'owner-supplied');
    assert.equal(result.qualifiedBenchmark, false);
    assert.equal(result.launchGateClosed, false);
    assert.equal(result.gate0, 'open');
    assert.equal(result.levelACount, 0);
    assert.equal(result.provider, 'off');
    assert.equal(result.indexing, 'off');
  });

  test('does not mutate the input and is deterministic', () => {
    const input = validConfig();
    const snapshot = JSON.stringify(input);
    const a = validateOwnerEvalThresholdConfig(input);
    const b = validateOwnerEvalThresholdConfig(input);
    assert.equal(JSON.stringify(input), snapshot);
    assert.deepEqual(a, b);
  });

  test('boundary values are accepted (rates 0 and 1, counts 0, k 1)', () => {
    const input = validConfig();
    const s = input.search as Record<string, unknown>;
    s.k = 1; s.minPrecisionAtK = 0; s.minRecallAtK = 1; s.minQueries = 0;
    assert.equal(validateOwnerEvalThresholdConfig(input).ok, true);
  });

  test('rejects non-object inputs without echoing them', () => {
    for (const bad of [null, undefined, 'sk-live-secret-value', 42, true, []]) {
      const result = validateOwnerEvalThresholdConfig(bad);
      assert.equal(result.ok, false);
      assert.equal(result.usable, false);
      assert.equal(result.config, null);
      assert.ok(!JSON.stringify(result).includes('sk-live-secret-value'));
    }
  });

  test('empty config lists every missing core threshold and approval field', () => {
    const result = validateOwnerEvalThresholdConfig({});
    assert.equal(result.ok, false);
    if (result.ok) return;
    const paths = result.issues.filter((i) => i.code === 'missing').map((i) => i.path);
    for (const expected of [
      'configId', 'ownerApproval.referenceId', 'ownerApproval.approvedOn',
      'search.minQueries', 'search.minJudgedQueries', 'search.k',
      'search.minPrecisionAtK', 'search.minRecallAtK', 'search.minNdcgAtK',
      'search.minMrr', 'search.maxZeroResultRate', 'search.maxLeakCount',
      'rag.minCases', 'rag.minCitationPrecision', 'rag.minCitationRecall',
      'rag.minAbstentionCorrectRate', 'rag.maxFabricatedCitations',
      'rag.maxPresentedQuarantineLeaks',
    ]) assert.ok(paths.includes(expected), `missing ${expected}`);
    // Optional thresholds are not required and not defaulted.
    assert.ok(!paths.some((p) => p.includes('PerLanguage') || p.includes('F1')));
    assert.equal(result.counts.missing, paths.length);
  });

  test('a single missing core threshold fails closed and is listed', () => {
    const input = validConfig();
    delete (input.rag as Record<string, unknown>).minCitationRecall;
    const result = validateOwnerEvalThresholdConfig(input);
    assert.equal(result.ok, false);
    assert.deepEqual(codes(result), ['rag.minCitationRecall:missing']);
  });

  test('unknown keys at every level are rejected and never echoed', () => {
    const input = validConfig();
    input['sk-live-unknown-key'] = 1;
    (input.search as Record<string, unknown>).minPrecisionAt10 = 0.9;
    (input.rag as Record<string, unknown>).minFoo = 0.9;
    (input.ownerApproval as Record<string, unknown>).note = 'x';
    const result = validateOwnerEvalThresholdConfig(input);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.counts.unknownKeys, 4);
    assert.ok(result.issues.every((i) => i.code === 'unknown-key'));
    const json = JSON.stringify(result);
    assert.ok(!json.includes('sk-live-unknown-key'));
    assert.ok(!json.includes('minPrecisionAt10'));
  });

  test('rejects out-of-range, non-finite and wrongly-typed rates', () => {
    for (const bad of [1.01, -0.1, Number.NaN, Number.POSITIVE_INFINITY,
      '0.5', true, null]) {
      const input = validConfig();
      (input.search as Record<string, unknown>).minMrr = bad;
      const result = validateOwnerEvalThresholdConfig(input);
      assert.equal(result.ok, false, String(bad));
      assert.deepEqual(codes(result), ['search.minMrr:invalid-value']);
    }
  });

  test('rejects negative, fractional and unsafe counts and bad k', () => {
    for (const [section, key, bad] of [
      ['search', 'minQueries', -1], ['search', 'minQueries', 2.5],
      ['search', 'maxLeakCount', Number.MAX_SAFE_INTEGER + 1],
      ['search', 'k', 0], ['search', 'k', 1.5], ['search', 'k', '5'],
      ['rag', 'maxFabricatedCitations', -1], ['rag', 'minCases', '30'],
    ] as const) {
      const input = validConfig();
      (input[section] as Record<string, unknown>)[key] = bad;
      const result = validateOwnerEvalThresholdConfig(input);
      assert.equal(result.ok, false, `${section}.${key}=${String(bad)}`);
      assert.deepEqual(codes(result), [`${section}.${key}:invalid-value`]);
    }
  });

  test('optional thresholds are validated when present, absent is fine', () => {
    const input = validConfig();
    (input.rag as Record<string, unknown>).minCasesPerLanguage = -3;
    const result = validateOwnerEvalThresholdConfig(input);
    assert.equal(result.ok, false);
    assert.deepEqual(codes(result), ['rag.minCasesPerLanguage:invalid-value']);
    assert.equal(validateOwnerEvalThresholdConfig(validConfig()).ok, true);
  });

  test('config without owner approval is not usable', () => {
    const input = validConfig();
    delete input.ownerApproval;
    const result = validateOwnerEvalThresholdConfig(input);
    assert.equal(result.ok, false);
    assert.equal(result.usable, false);
    assert.ok(codes(result).includes('ownerApproval.referenceId:missing'));
    assert.ok(codes(result).includes('ownerApproval.approvedOn:missing'));
  });

  test('owner approval needs a non-empty opaque id and a real date', () => {
    for (const approval of [
      { referenceId: '', approvedOn: '2026-12-26' },
      { referenceId: '   ', approvedOn: '2026-12-26' },
      { referenceId: 'has spaces', approvedOn: '2026-12-26' },
      { referenceId: 'ok-id', approvedOn: '26-12-2026' },
      { referenceId: 'ok-id', approvedOn: '2026-02-30' },
      { referenceId: 'ok-id', approvedOn: '2026-13-01' },
      { referenceId: 'ok-id', approvedOn: 20261226 },
      { referenceId: 7, approvedOn: '2026-12-26' },
    ]) {
      const input = validConfig();
      input.ownerApproval = approval;
      assert.equal(validateOwnerEvalThresholdConfig(input).ok, false,
        JSON.stringify(approval));
    }
    const leap = validConfig();
    (leap.ownerApproval as Record<string, unknown>).approvedOn = '2028-02-29';
    assert.equal(validateOwnerEvalThresholdConfig(leap).ok, true);
  });

  test('empty, malformed and duplicate identifiers are rejected', () => {
    for (const configId of ['', '  ', 'has space', 'x'.repeat(129), 9, null]) {
      const input = validConfig();
      input.configId = configId;
      assert.equal(validateOwnerEvalThresholdConfig(input).ok, false, String(configId));
    }
    const dup = validConfig();
    dup.configId = 'owner-approval-fixture-1'; // same as approval referenceId
    const result = validateOwnerEvalThresholdConfig(dup);
    assert.equal(result.ok, false);
    assert.deepEqual(codes(result), ['configId:duplicate-identifier']);
  });

  test('secret-like supplied values are never echoed in failures', () => {
    const input = validConfig();
    (input.search as Record<string, unknown>).minPrecisionAtK = 'sk-live-abc123';
    (input.rag as Record<string, unknown>).minCases = { token: 'sk-live-def456' };
    const result = validateOwnerEvalThresholdConfig(input);
    assert.equal(result.ok, false);
    const json = JSON.stringify(result);
    assert.ok(!json.includes('sk-live-abc123'));
    assert.ok(!json.includes('sk-live-def456'));
  });

  test('accessor properties, symbol keys and class instances are rejected', () => {
    const withGetter = validConfig();
    Object.defineProperty(withGetter.search, 'minMrr', {
      enumerable: true, get: () => 0.5,
    });
    assert.equal(validateOwnerEvalThresholdConfig(withGetter).ok, false);

    const withSymbol = validConfig();
    (withSymbol as Record<symbol, unknown>)[Symbol('x')] = 1;
    assert.equal(validateOwnerEvalThresholdConfig(withSymbol).ok, false);

    class Holder { }
    const instance = Object.assign(new Holder(), validConfig());
    assert.equal(validateOwnerEvalThresholdConfig(instance).ok, false);
  });

  test('section of wrong type fails with its core fields listed missing', () => {
    const input = validConfig();
    input.search = 'not-an-object';
    const result = validateOwnerEvalThresholdConfig(input);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.ok(result.issues.some(
      (i) => i.path === 'search' && i.code === 'invalid-value'));
    assert.ok(result.issues.some(
      (i) => i.path === 'search.minQueries' && i.code === 'missing'));
  });
});
