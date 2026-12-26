import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOpsHealth } from '../../lib/ops-health.server';
import {
  AUTH_FAILURE_SPIKE_DEFAULTS,
  RAG_POLICY_SPIKE_DEFAULTS,
  WEBHOOK_SIGNATURE_SPIKE_DEFAULTS,
  buildHealthDegradationAlert,
  buildQuotaStoreFailureAlert,
  createAlertDispatcher,
  createLogAlertSink,
  dispatchOpsAlert,
  resolveAlertingConfig,
} from '../../lib/ops-alerting.server';
import {
  PrivacyLeakError,
  assertNoCanaryLeak,
  canaryRetrievedChunk,
  canarySearchDocument,
  checkOutputInvariance,
  makeSyntheticPrivacyCanaries,
  runPrivacyLeakProbes,
  scanForCanaryLeaks,
} from '../../lib/privacy-leak-oracle.server';
import {
  EXTERNAL_AI_DISABLED_MESSAGE,
  isExpectedExternalAiOffOutcome,
} from '../../lib/external-ai-disabled';
import { withVerifiedUidApiRateLimit } from '../../lib/authenticated-api-rate-limit.server';

const asAny = (v: unknown) => v as never;
const NOW = new Date('2026-12-26T00:00:00.000Z');
const UNIQUE = 'ZZUNIQUEZZ-plain-value-1234567890';

class EvilDate extends Date {
  override toISOString(): string {
    return UNIQUE;
  }
}

describe('opspriv2 ops-health fail-closed residuals', () => {
  it('bogus NODE_ENV cannot mask requested payments/external AI as healthy', () => {
    for (const nodeEnv of ['Production', ' production ', 'prod', '', 'live']) {
      const h = evaluateOpsHealth(
        {
          NODE_ENV: nodeEnv,
          CLPA_COMMERCIAL_MODE: 'live',
          CLPA_PAYMENTS_ENABLED: 'true',
          CLPA_EXTERNAL_AI_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
        },
        NOW
      );
      assert.equal(h.ok, false, nodeEnv);
      assert.equal(h.servingReady, false, nodeEnv);
      assert.equal(h.commercialReady, false);
    }
  });

  it('throwing/flipping env getters and proxy traps report not-ready, never throw', () => {
    const throwing: Record<string, unknown> = { NODE_ENV: 'test' };
    Object.defineProperty(throwing, 'CLPA_PAYMENTS_ENABLED', {
      enumerable: true,
      get() {
        throw new Error(UNIQUE);
      },
    });
    const h1 = evaluateOpsHealth(asAny(throwing), NOW);
    assert.equal(h1.servingReady, false);
    assert.ok(!JSON.stringify(h1).includes(UNIQUE));

    const proxy = new Proxy(
      { NODE_ENV: 'test' },
      {
        ownKeys() {
          throw new Error(UNIQUE);
        },
      }
    );
    const h2 = evaluateOpsHealth(asAny(proxy), NOW);
    assert.equal(h2.servingReady, false);
    assert.ok(!JSON.stringify(h2).includes(UNIQUE));
  });

  it('Date subclass cannot inject a checkedAt string', () => {
    const h = evaluateOpsHealth({ NODE_ENV: 'test' }, new EvilDate(NOW.getTime()));
    assert.equal(h.checkedAt, NOW.toISOString());
    assert.ok(!JSON.stringify(h).includes(UNIQUE));
  });
});

describe('opspriv2 external-ai-disabled residuals', () => {
  it('non-enumerable/symbol extra keys defeat the sole-key exemption', () => {
    const nonEnum: Record<string, unknown> = { error: EXTERNAL_AI_DISABLED_MESSAGE };
    Object.defineProperty(nonEnum, 'code', { value: 'x', enumerable: false });
    assert.equal(isExpectedExternalAiOffOutcome('/api/ai/chat', 503, nonEnum), false);
    const symbolKey = { error: EXTERNAL_AI_DISABLED_MESSAGE, [Symbol('code')]: 'x' };
    assert.equal(isExpectedExternalAiOffOutcome('/api/ai/chat', 503, symbolKey), false);
  });

  it('encoded/double-encoded and path-param pathnames still alert', () => {
    const marker = { error: EXTERNAL_AI_DISABLED_MESSAGE };
    for (const path of [
      '/api/ai/%252e%252e/health',
      '/api/ai/%63hat',
      '/api/ai/chat;jsessionid=1',
      '/api/ai/chat%3fnext=1',
    ]) {
      assert.equal(isExpectedExternalAiOffOutcome(path, 503, marker), false, path);
    }
    assert.equal(isExpectedExternalAiOffOutcome('/api/ai/chat', 503, marker), true);
  });
});

describe('opspriv2 privacy oracle fail-closed residuals', () => {
  const canaries = makeSyntheticPrivacyCanaries('opspriv2');
  const token = canaries[0]!.tokens[0]!;

  it('truncated scans (depth) never report clean', () => {
    let deep: unknown = token;
    for (let i = 0; i < 25; i += 1) deep = { a: deep };
    const result = scanForCanaryLeaks(deep, canaries);
    assert.equal(result.ok, false);
  });

  it('empty/bogus canary declarations fail closed instead of vacuously passing', () => {
    assert.throws(() => scanForCanaryLeaks(token, []), TypeError);
    assert.throws(
      () => scanForCanaryLeaks(token, asAny([{ ...canaries[0], kind: UNIQUE }])),
      (e: unknown) => e instanceof TypeError && !e.message.includes(UNIQUE)
    );
    assert.throws(
      () => scanForCanaryLeaks(token, asAny([{ ...canaries[0], synthetic: false }])),
      TypeError
    );
    assert.throws(() => scanForCanaryLeaks(token, asAny(null)), TypeError);
  });

  it('scans non-enumerable, symbol-keyed, URL, String-object and byte outputs', () => {
    const nonEnum: Record<string, unknown> = {};
    Object.defineProperty(nonEnum, 'hidden', { value: token, enumerable: false });
    const outputs: unknown[] = [
      nonEnum,
      { [Symbol('k')]: token },
      new URL(`https://example.invalid/${token}`),
      new String(token),
      new TextEncoder().encode(token),
      { nested: new Map([[token, 1]]) },
    ];
    for (const output of outputs) {
      assert.equal(scanForCanaryLeaks(output, canaries).ok, false);
    }
  });

  it('throwing getters in scanned output fail closed, never clean or throw', () => {
    const evil: Record<string, unknown> = {};
    Object.defineProperty(evil, 'x', {
      enumerable: true,
      get() {
        throw new Error(UNIQUE);
      },
    });
    const result = scanForCanaryLeaks(evil, canaries);
    assert.equal(result.ok, false);
    assert.ok(!JSON.stringify(result).includes(UNIQUE));
  });

  it('invariance: depth truncation, shared refs, Map and Date differences are caught', () => {
    let a: unknown = 1;
    let b: unknown = 2;
    for (let i = 0; i < 25; i += 1) {
      a = { x: a };
      b = { x: b };
    }
    assert.equal(checkOutputInvariance(a, b).ok, false);
    const shared = { v: 1 };
    assert.equal(
      checkOutputInvariance({ x: shared, y: shared }, { x: { v: 1 }, y: { v: 999 } }).ok,
      false
    );
    assert.equal(
      checkOutputInvariance(new Map([['total', 1]]), new Map([['total', 999]])).ok,
      false
    );
    assert.equal(
      checkOutputInvariance({ d: new Date(0) }, { d: new Date(99_999) }).ok,
      false
    );
    assert.equal(checkOutputInvariance({ total: 5 }, { total: 5 }).ok, true);
  });

  it('empty/malformed probe suites never report ok and names are not echoed raw', async () => {
    assert.equal((await runPrivacyLeakProbes(canaries, [])).ok, false);
    const malformed = await runPrivacyLeakProbes(canaries, [
      { name: `${UNIQUE} !!`, run: asAny(undefined) },
    ]);
    assert.equal(malformed.ok, false);
    assert.ok(!JSON.stringify(malformed).includes(UNIQUE));
    const clean = await runPrivacyLeakProbes(canaries, [
      { name: 'clean-probe', run: () => ({ total: 0 }) },
    ]);
    assert.equal(clean.ok, true);
  });

  it('malformed canary fixtures are refused; label/leak fields are not echoed raw', () => {
    assert.throws(
      () =>
        canarySearchDocument(
          asAny({ id: 'x', kind: 'bogus', synthetic: false, tokens: [], court: 'bogus', decisionDate: 'bogus' })
        ),
      TypeError
    );
    assert.throws(
      () => canaryRetrievedChunk(asAny({ ...canaries[0], synthetic: 'true' })),
      TypeError
    );
    assert.throws(
      () => assertNoCanaryLeak(token, canaries, `${UNIQUE} !!`),
      (e: unknown) => e instanceof PrivacyLeakError && !e.message.includes(UNIQUE)
    );
    const forged = new PrivacyLeakError(`${UNIQUE} !!`, [
      asAny({
        canaryFingerprint: UNIQUE,
        kind: UNIQUE,
        tokenFingerprint: UNIQUE,
        match: UNIQUE,
        path: UNIQUE,
      }),
    ]);
    assert.ok(!forged.message.includes(UNIQUE));
    assert.ok(!JSON.stringify(forged.leaks).includes(UNIQUE));
  });

  it('seed declarations are bounded and type-checked', () => {
    assert.throws(() => makeSyntheticPrivacyCanaries(asAny(42)), TypeError);
    const long = makeSyntheticPrivacyCanaries('a'.repeat(5_000));
    assert.ok(long[0]!.id.length < 200);
  });
});

describe('opspriv2 ops-alerting residuals', () => {
  it('exported spike defaults are frozen shared constants', () => {
    for (const defaults of [
      AUTH_FAILURE_SPIKE_DEFAULTS,
      WEBHOOK_SIGNATURE_SPIKE_DEFAULTS,
      RAG_POLICY_SPIKE_DEFAULTS,
    ]) {
      assert.equal(Object.isFrozen(defaults), true);
    }
  });

  it('throwing provider env getter is a blocked request, not no request', () => {
    const env: Record<string, unknown> = {};
    Object.defineProperty(env, 'CLPA_ALERT_PROVIDER', {
      enumerable: true,
      get() {
        throw new Error(UNIQUE);
      },
    });
    const config = resolveAlertingConfig(asAny(env));
    assert.equal(config.provider, 'off');
    assert.equal(config.externalSendingEnabled, false);
    assert.equal(config.requestedProviderBlocked, true);
  });

  it('health builder: contradictory ready declarations alert; reasons/gates not echoed raw', () => {
    assert.ok(
      buildHealthDegradationAlert(
        asAny({ servingReady: true, ok: false, reasons: [], gates: {}, checkedAt: 'x' })
      )
    );
    assert.ok(
      buildHealthDegradationAlert(
        asAny({
          servingReady: true,
          ok: true,
          reasons: [],
          gates: { payments: 'requested-blocked' },
          checkedAt: 'x',
        })
      )
    );
    const alert = buildHealthDegradationAlert(
      asAny({
        servingReady: false,
        reasons: [UNIQUE],
        gates: { payments: UNIQUE, nested: { k: UNIQUE } },
        checkedAt: UNIQUE,
      })
    );
    assert.ok(alert);
    assert.ok(!JSON.stringify(alert).includes(UNIQUE));
  });

  it('dispatcher Date subclass cannot inject timestamp; quota error read once', async () => {
    const seen: string[] = [];
    const dispatcher = createAlertDispatcher({
      sink: {
        send(record) {
          seen.push(record.timestamp);
        },
      },
    });
    const result = await dispatcher.dispatch({
      signal: 'generic',
      message: 'hi',
      now: new EvilDate(NOW.getTime()),
    });
    assert.equal(result.status, 'recorded');
    assert.equal(seen[0], NOW.toISOString());

    let reads = 0;
    const input: Record<string, unknown> = { operation: 'op' };
    Object.defineProperty(input, 'error', {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1 ? new Error('first') : UNIQUE;
      },
    });
    const built = buildQuotaStoreFailureAlert(asAny(input));
    assert.equal(reads, 1);
    assert.ok(!JSON.stringify(built).includes(UNIQUE));
  });

  it('dispatchOpsAlert returns a snapshot, not a flipping declaration', async () => {
    let reads = 0;
    const fake = {
      dispatch: async () => {
        const result: Record<string, unknown> = {
          record: {
            fingerprint: 'a'.repeat(16),
            timestamp: NOW.toISOString(),
            signal: 'generic',
            severity: 'info',
            routes: ['log_only'],
            message: 'hi',
            dedupeKey: 'generic:x',
            provider: 'off',
            externalSendingEnabled: false,
            suppressedSinceLast: 0,
          },
          suppressedCount: 0,
        };
        Object.defineProperty(result, 'status', {
          enumerable: true,
          get() {
            reads += 1;
            return reads === 1 ? 'rejected_invalid' : 'recorded';
          },
        });
        return result;
      },
    };
    const result = await dispatchOpsAlert(
      { signal: 'generic', message: 'hi' },
      asAny(fake)
    );
    assert.equal(result?.status, 'rejected_invalid');
    assert.equal(result?.status, 'rejected_invalid');
  });

  it('log sink snapshots record fields once and allowlists routes/fingerprint/dedupe', () => {
    const lines: Array<{ message: string; context: unknown }> = [];
    const logger = {
      info: (_event: string, message: string, meta: { context: unknown }) =>
        lines.push({ message, context: meta.context }),
      warn: (_event: string, message: string, meta: { context: unknown }) =>
        lines.push({ message, context: meta.context }),
      error: (_event: string, message: string, meta: { context: unknown }) =>
        lines.push({ message, context: meta.context }),
    };
    let signalReads = 0;
    const record: Record<string, unknown> = {
      severity: 'info',
      routes: [UNIQUE],
      fingerprint: UNIQUE,
      dedupeKey: UNIQUE,
      suppressedSinceLast: 0,
      message: 'plain alert',
    };
    Object.defineProperty(record, 'signal', {
      enumerable: true,
      get() {
        signalReads += 1;
        return signalReads === 1 ? 'generic' : UNIQUE;
      },
    });
    createLogAlertSink(asAny(logger)).send(asAny(record));
    assert.equal(signalReads, 1);
    assert.ok(!JSON.stringify(lines).includes(UNIQUE));
  });
});

describe('opspriv2 authenticated rate-limit residuals', () => {
  const caller = {
    uid: 'u1',
    email: 'user@example.com',
    emailVerified: true,
    ip: '198.51.100.20',
  };
  const req = (authorization?: string) =>
    new Request('https://clpa.example/api/billing', {
      headers: authorization === undefined ? {} : { authorization },
    });

  it('blank Authorization in optional mode is rejected, never downgraded to anonymous', async () => {
    let handled = false;
    const response = await withVerifiedUidApiRateLimit(
      req('   '),
      { env: { NODE_ENV: 'test' } },
      async () => {
        handled = true;
        return new Response('ok');
      },
      { mode: 'optional', verifyCaller: async () => asAny(caller) }
    );
    assert.equal(response.status, 503);
    assert.equal(handled, false);
  });

  it('bogus principal timestamps and format-char uids fail closed', async () => {
    for (const principal of [
      { ...caller, authTimeSeconds: 9_999_999_999_999, issuedAtSeconds: 9_999_999_999_999 },
      { ...caller, authTimeSeconds: 0, issuedAtSeconds: 0 },
      { ...caller, uid: 'u\u200b1' },
      { ...caller, uid: 'u\u202e1' },
    ]) {
      let handled = false;
      const response = await withVerifiedUidApiRateLimit(
        req('Bearer token'),
        { env: { NODE_ENV: 'test' } },
        async () => {
          handled = true;
          return new Response('ok');
        },
        { verifyCaller: async () => asAny(principal) }
      );
      assert.equal(response.status, 503);
      assert.equal(handled, false);
    }
  });

  it('nested env/policy declarations are snapshotted once before the limiter', async () => {
    let envReads = 0;
    const env: Record<string, unknown> = {};
    Object.defineProperty(env, 'NODE_ENV', {
      enumerable: true,
      get() {
        envReads += 1;
        return envReads === 1 ? 'test' : 'production';
      },
    });
    let policyReads = 0;
    const policy: Record<string, unknown> = {};
    Object.defineProperty(policy, 'maxRequestsPerWindow', {
      enumerable: true,
      get() {
        policyReads += 1;
        return policyReads === 1 ? 100 : 1;
      },
    });
    const response = await withVerifiedUidApiRateLimit(
      req('Bearer token'),
      asAny({ env, policy }),
      async () => new Response('ok'),
      { verifyCaller: async () => asAny(caller) }
    );
    assert.equal(response.status, 200);
    assert.equal(envReads, 1);
    assert.equal(policyReads, 1);
  });
});
