import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnApiServerError,
  alertOnHealthDegradation,
  apiServerErrorDedupeKey,
  buildAiProviderFailureAlert,
  buildApiServerErrorAlert,
  buildAuditLogFailureAlert,
  buildBillingCoordinatorFailureAlert,
  buildBillingStateFailureAlert,
  buildConsentServiceFailureAlert,
  buildCorpusReconciliationFailureAlert,
  buildGate0RegisterFailureAlert,
  buildHealthDegradationAlert,
  buildIndexApplyLedgerFailureAlert,
  buildInvoiceSandboxFailureAlert,
  buildInvoiceSequenceFailureAlert,
  buildOwnerDecisionsFailureAlert,
  buildPrivacyDispositionFailureAlert,
  buildQuotaStoreFailureAlert,
  buildRagGateRejectionAlert,
  buildRagProvenanceFailureAlert,
  buildRefundSandboxFailureAlert,
  buildSearchFailureAlert,
  buildSessionRevocationFailureAlert,
  buildUserRightsFailureAlert,
  classifyAuditChainVerificationFailures,
  classifyUserRightsError,
  createAlertDispatcher,
  createAuthFailureSpikeTracker,
  createDefaultAlertDispatcher,
  createInMemoryAlertSink,
  createLogAlertSink,
  createRagPolicyAbstainSpikeTracker,
  createWebhookSignatureSpikeTracker,
  dispatchOpsAlert,
  resolveAlertingConfig,
  resolveAuthFailureSpikeConfig,
  resolveRagPolicySpikeConfig,
  resolveWebhookSignatureSpikeConfig,
  routeForSeverity,
} from '../../lib/ops-alerting.server';
import {
  createLogEvent,
  createObservabilityLogger,
  redactForLogging,
  resolveObservabilityConfig,
} from '../../lib/observability.server';
import { extractClientIp } from '../../lib/client-ip.server';

const asAny = (v: unknown) => v as never;

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(vars)) {
    prev.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    fn();
  } finally {
    for (const [k, v] of prev) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function withEnvAsync(
  vars: Record<string, string | undefined>,
  fn: () => Promise<void>
): Promise<void> {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(vars)) {
    prev.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    await fn();
  } finally {
    for (const [k, v] of prev) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function captureConsole(fn: () => void): string[] {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...args: unknown[]) => lines.push(args.join(' '));
  try {
    fn();
  } finally {
    console.log = orig;
  }
  return lines;
}

async function captureConsoleAsync(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...args: unknown[]) => lines.push(args.join(' '));
  try {
    await fn();
  } finally {
    console.log = orig;
  }
  return lines;
}

describe('observability env resolution (env:{} cannot mask process posture)', () => {
  it('omitted provider key inherits process.env; explicit undefined/off wins', () => {
    withEnv({ CLPA_OBSERVABILITY_PROVIDER: 'sentry' }, () => {
      assert.equal(resolveObservabilityConfig({}).requestedProviderBlocked, true);
      assert.equal(
        resolveObservabilityConfig({ CLPA_OBSERVABILITY_PROVIDER: undefined })
          .requestedProviderBlocked,
        false
      );
      assert.equal(
        resolveObservabilityConfig({ CLPA_OBSERVABILITY_PROVIDER: 'off' })
          .requestedProviderBlocked,
        false
      );
    });
  });

  it('non-string / non-record env declarations are blocked, never throw', () => {
    for (const bad of [123, true, ['sentry'], { x: 1 }]) {
      const cfg = resolveObservabilityConfig(
        asAny({ CLPA_OBSERVABILITY_PROVIDER: bad })
      );
      assert.equal(cfg.provider, 'off');
      assert.equal(cfg.externalSendingEnabled, false);
      assert.equal(cfg.requestedProviderBlocked, true);
    }
    withEnv({ CLPA_OBSERVABILITY_PROVIDER: 'sentry' }, () => {
      assert.equal(
        resolveObservabilityConfig(asAny(null)).requestedProviderBlocked,
        true
      );
      assert.equal(
        resolveObservabilityConfig(asAny('bogus')).requestedProviderBlocked,
        true
      );
    });
  });
});

describe('observability log event / redactor malformed declarations', () => {
  it('bogus level escalates to error; malformed event/message/now never throw', () => {
    const ev = createLogEvent(
      asAny({ level: 'critical-ish', event: 42, message: { secret: 'x' }, now: 'now' })
    );
    assert.equal(ev.level, 'error');
    assert.equal(ev.event, 'unknown_event');
    assert.doesNotMatch(ev.message, /secret/);
    assert.ok(Number.isFinite(Date.parse(ev.timestamp)));
    const ev2 = createLogEvent(asAny(null));
    assert.equal(ev2.level, 'error');
    assert.equal(ev2.provider, 'off');
    const ev3 = createLogEvent(
      asAny({ level: 'info', event: 'ok', message: 'hi', now: new Date(Number.NaN) })
    );
    assert.equal(ev3.level, 'info');
    assert.ok(Number.isFinite(Date.parse(ev3.timestamp)));
  });

  it('redactor survives invalid dates and throwing getters, redacts IPs', () => {
    const out = redactForLogging({
      when: new Date(Number.NaN),
      get boom(): string {
        throw new Error('getter boom');
      },
      nested: [{ get x(): string { throw new Error('no'); } }],
      note: 'client 203.0.113.9 via 2001:db8::1 and ::ffff:198.51.100.7',
    }) as Record<string, unknown>;
    assert.equal(out.boom, '[redacted]');
    assert.doesNotMatch(JSON.stringify(out), /203\.0\.113\.9|2001:db8|198\.51\.100\.7/);
    const err = new Error('failed for 203.0.113.9');
    Object.defineProperty(err, 'name', {
      get() {
        throw new Error('name boom');
      },
    });
    assert.doesNotMatch(JSON.stringify(redactForLogging(err)), /203\.0\.113\.9/);
    const ev = createLogEvent({ level: 'error', event: 'x', message: 'm', error: err });
    assert.ok(ev.error);
    assert.doesNotMatch(JSON.stringify(ev), /203\.0\.113\.9/);
  });

  it('logger with bogus sink/clock/env still emits via default sink', () => {
    const lines = captureConsole(() => {
      createObservabilityLogger(asAny({ sink: 'nope', now: 'nope', env: 42 })).info(
        'test.event',
        'hello'
      );
      createObservabilityLogger({
        now: asAny(() => 'bogus'),
        sink: (line) => console.log(line),
      }).warn(asAny(42), asAny(null), asAny('bogus-call'));
      createObservabilityLogger({
        now: () => {
          throw new Error('clock boom');
        },
        sink: (line) => console.log(line),
      }).error('test.event', 'still logged');
    });
    assert.equal(lines.length, 3);
    for (const line of lines) {
      const parsed = JSON.parse(line) as { provider: string; externalSendingEnabled: boolean };
      assert.equal(parsed.provider, 'off');
      assert.equal(parsed.externalSendingEnabled, false);
    }
  });
});

describe('ops-alerting env resolution and severity routing', () => {
  it('omitted provider keys inherit process.env; explicit undefined wins', () => {
    withEnv(
      { CLPA_ALERT_PROVIDER: 'pagerduty', CLPA_ALERTING_PROVIDER: undefined },
      () => {
        assert.equal(resolveAlertingConfig({}).requestedProviderBlocked, true);
        assert.equal(
          resolveAlertingConfig({ CLPA_ALERT_PROVIDER: undefined, CLPA_ALERTING_PROVIDER: undefined })
            .requestedProviderBlocked,
          false
        );
      }
    );
    for (const bad of [123, true, ['pagerduty']]) {
      assert.equal(
        resolveAlertingConfig(asAny({ CLPA_ALERT_PROVIDER: bad }))
          .requestedProviderBlocked,
        true
      );
    }
    withEnv({ CLPA_ALERT_PROVIDER: 'pagerduty' }, () => {
      assert.equal(resolveAlertingConfig(asAny(null)).requestedProviderBlocked, true);
    });
  });

  it('bogus severity routes to ops+owner, never log_only', () => {
    assert.deepEqual(routeForSeverity('info'), ['log_only']);
    assert.deepEqual(routeForSeverity('warning'), ['ops']);
    assert.deepEqual(routeForSeverity('critical'), ['ops', 'owner']);
    assert.deepEqual(routeForSeverity(asAny('critical-ish')), ['ops', 'owner']);
    assert.deepEqual(routeForSeverity(asAny(undefined)), ['ops', 'owner']);
    assert.deepEqual(routeForSeverity(asAny(true)), ['ops', 'owner']);
  });

  it('spike configs inherit process env and reject non-string/hex values', () => {
    withEnv(
      {
        CLPA_AUTH_SPIKE_THRESHOLD: '7',
        CLPA_AUTH_SPIKE_WINDOW_MS: '5000',
        CLPA_WEBHOOK_SIG_SPIKE_THRESHOLD: '3',
        CLPA_RAG_POLICY_SPIKE_THRESHOLD: '4',
      },
      () => {
        assert.deepEqual(resolveAuthFailureSpikeConfig({}), { threshold: 7, windowMs: 5000 });
        assert.equal(resolveWebhookSignatureSpikeConfig({}).threshold, 3);
        assert.equal(resolveRagPolicySpikeConfig({}).threshold, 4);
        // Explicit undefined is a deliberate absent declaration.
        assert.equal(
          resolveAuthFailureSpikeConfig({ CLPA_AUTH_SPIKE_THRESHOLD: undefined }).threshold,
          20
        );
      }
    );
    for (const bad of [true, ['5'], '0x10', '5.0', '1e2', '+5', '  ']) {
      assert.equal(
        resolveAuthFailureSpikeConfig(asAny({ CLPA_AUTH_SPIKE_THRESHOLD: bad })).threshold,
        20,
        String(bad)
      );
    }
    assert.equal(
      resolveAuthFailureSpikeConfig({ CLPA_AUTH_SPIKE_THRESHOLD: ' 7 ' }).threshold,
      7
    );
    assert.equal(resolveAuthFailureSpikeConfig(asAny(null)).threshold >= 1, true);
  });
});

describe('alert dispatcher malformed dependencies', () => {
  it('bogus clock / invalid now / throwing context still record, never throw', async () => {
    const sink = createInMemoryAlertSink();
    const d = createAlertDispatcher({ sink, now: asAny(() => 'bogus'), cooldownMs: 0 });
    const r1 = await d.dispatch({ signal: 'generic', message: 'one' });
    assert.equal(r1.status, 'recorded');
    const r2 = await d.dispatch({
      signal: 'generic',
      message: 'two',
      now: new Date(Number.NaN),
      context: {
        get boom(): string {
          throw new Error('ctx boom');
        },
      },
      dedupeKey: asAny({ not: 'a string' }),
    });
    assert.equal(r2.status, 'recorded');
    assert.ok(Number.isFinite(Date.parse(r2.record.timestamp)));
    assert.equal(sink.records.length, 2);
  });

  it('throwing input getters are rejected_invalid, not thrown', async () => {
    const sink = createInMemoryAlertSink();
    const d = createAlertDispatcher({ sink });
    const input = {
      get signal(): string {
        throw new Error('signal boom');
      },
      message: 'x',
    };
    const r = await d.dispatch(asAny(input));
    assert.equal(r.status, 'rejected_invalid');
    assert.equal(sink.records.length, 0);
  });

  it('oversized cooldown is capped so repeats are not suppressed for years', async () => {
    const sink = createInMemoryAlertSink();
    const d = createAlertDispatcher({ sink, cooldownMs: Number.MAX_SAFE_INTEGER });
    const t0 = new Date('2026-12-26T00:00:00Z');
    assert.equal(
      (await d.dispatch({ signal: 'generic', message: 'x', now: t0 })).status,
      'recorded'
    );
    const later = new Date(t0.getTime() + 2 * 3_600_000);
    assert.equal(
      (await d.dispatch({ signal: 'generic', message: 'x', now: later })).status,
      'recorded'
    );
  });

  it('malformed options/sink declarations never throw at construction', async () => {
    const d = createAlertDispatcher(asAny({ sink: { send: 'nope' }, env: 42 }));
    const r = await d.dispatch({ signal: 'generic', message: 'x' });
    assert.equal(r.status, 'sink_failed');
    const d2 = createAlertDispatcher(asAny('bogus'));
    assert.equal(
      (await d2.dispatch({ signal: 'generic', message: 'x' })).status,
      'no_send_provider_off'
    );
  });

  it('dispatchOpsAlert rejects bogus dispatcher results instead of masking', async () => {
    assert.equal(
      await dispatchOpsAlert({ signal: 'generic', message: 'x' }, asAny(null)),
      null
    );
    assert.equal(
      await dispatchOpsAlert(
        { signal: 'generic', message: 'x' },
        asAny({ dispatch: async () => ({ status: 'recorded' }) })
      ),
      null
    );
    assert.equal(
      await dispatchOpsAlert(
        { signal: 'generic', message: 'x' },
        asAny({
          dispatch: async () => ({
            status: 'recorded',
            suppressedCount: 0,
            record: {
              signal: 'generic',
              severity: 'bogus',
              provider: 'pagerduty',
              externalSendingEnabled: true,
            },
          }),
        })
      ),
      null
    );
  });

  it('log sink with malformed/throwing logger falls back, bogus record escalates', async () => {
    const lines = await captureConsoleAsync(async () => {
      await createLogAlertSink(asAny(null)).send(asAny(null));
      await createLogAlertSink(
        asAny({
          error: () => {
            throw new Error('logger boom');
          },
          warn: () => {
            throw new Error('logger boom');
          },
          info: () => {
            throw new Error('logger boom');
          },
          debug: () => {
            throw new Error('logger boom');
          },
        })
      ).send(
        asAny({
          signal: 'generic',
          severity: 'bogus',
          routes: 'ops',
          message: 42,
          provider: 'off',
          externalSendingEnabled: false,
        })
      );
    });
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.equal((JSON.parse(line) as { level: string }).level, 'error');
    }
  });

  it('default dispatcher: env:{} inherits CLPA_ALERT_LOG=off from process', async () => {
    await withEnvAsync(
      { CLPA_ALERT_LOG: 'off', NODE_ENV: 'production', CLPA_OBSERVABILITY_LOG: undefined },
      async () => {
        const r = await createDefaultAlertDispatcher({}).dispatch({
          signal: 'generic',
          message: 'x',
        });
        assert.equal(r.status, 'no_send_provider_off');
      }
    );
  });

  it('default dispatcher: NODE_ENV=test declaration cannot quiet a production process', async () => {
    await withEnvAsync(
      { CLPA_ALERT_LOG: undefined, NODE_ENV: 'production', CLPA_OBSERVABILITY_LOG: undefined },
      async () => {
        let status = '';
        const lines = await captureConsoleAsync(async () => {
          const r = await createDefaultAlertDispatcher({ NODE_ENV: 'test' }).dispatch({
            signal: 'generic',
            severity: 'warning',
            message: 'production alert must log',
          });
          status = r.status;
        });
        assert.equal(status, 'recorded');
        assert.equal(lines.length, 1);
        assert.match(lines[0], /ops\.alert/);
      }
    );
  });
});

describe('alert builders malformed declarations', () => {
  it('health: truthy-string servingReady and malformed health still alert', async () => {
    assert.ok(
      buildHealthDegradationAlert(
        asAny({ servingReady: 'false', reasons: ['down'], gates: {}, checkedAt: 'x' })
      )
    );
    assert.ok(buildHealthDegradationAlert(asAny(null)));
    const alert = buildHealthDegradationAlert(
      asAny({ servingReady: false, reasons: 'not-an-array', gates: 'x', checkedAt: 42 })
    );
    assert.ok(alert);
    assert.equal(alert.severity, 'critical');
    assert.equal(
      buildHealthDegradationAlert(
        asAny({ servingReady: true, commercialReady: false, reasons: [], gates: {}, checkedAt: 'x' })
      ),
      null
    );
    const sink = createInMemoryAlertSink();
    const r = await alertOnHealthDegradation(
      asAny(null),
      createAlertDispatcher({ sink })
    );
    assert.equal(r?.status, 'recorded');
  });

  it('api server error: bogus status/method/pathname fail closed and strip query', async () => {
    assert.equal(
      buildApiServerErrorAlert(asAny({ method: 'GET', pathname: '/api/x', status: '500' })),
      null
    );
    assert.equal(
      buildApiServerErrorAlert({ method: 'GET', pathname: '/api/x', status: Number.NaN }),
      null
    );
    assert.equal(
      buildApiServerErrorAlert({ method: 'GET', pathname: '/api/x', status: 999 }),
      null
    );
    assert.equal(buildApiServerErrorAlert(asAny(null)), null);
    const alert = buildApiServerErrorAlert(
      asAny({ method: 42, pathname: '/api/x?q=private-query\ninjected', status: 500 })
    );
    assert.ok(alert);
    assert.doesNotMatch(JSON.stringify(alert), /private-query|injected/);
    assert.equal(
      apiServerErrorDedupeKey(asAny({ method: null, pathname: null, status: '500' })),
      'api-server-error:GET:/api/unknown:unknown'
    );
    const sink = createInMemoryAlertSink();
    assert.equal(
      await alertOnApiServerError(asAny(null), createAlertDispatcher({ sink })),
      null
    );
  });

  it('search/ai claim slot: malformed slot is not claimed', () => {
    const search = buildSearchFailureAlert(
      asAny({
        operation: 'search-route',
        reason: 'index_unavailable',
        counts: { batchSize: '10' },
        claimApiServerErrorSlot: { method: 42, pathname: '/api/search?q=x', status: '503' },
      })
    );
    assert.doesNotMatch(search.dedupeKey ?? '', /api-server-error/);
    assert.doesNotMatch(JSON.stringify(search), /q=x/);
    const ai = buildAiProviderFailureAlert(
      asAny({
        category: 'provider_unavailable',
        claimApiServerErrorSlot: { method: 'POST', pathname: '/api/ai', status: 503 },
      })
    );
    assert.equal(ai.dedupeKey, 'api-server-error:POST:/api/ai:503');
    assert.equal(buildQuotaStoreFailureAlert(asAny(null)).severity, 'critical');
  });

  it('reason-code builders: null input / malformed reasonCodes bucket UNCLASSIFIED once', () => {
    const builders = [
      buildGate0RegisterFailureAlert,
      buildPrivacyDispositionFailureAlert,
      buildOwnerDecisionsFailureAlert,
      buildSessionRevocationFailureAlert,
      buildConsentServiceFailureAlert,
      buildAuditLogFailureAlert,
      buildUserRightsFailureAlert,
      buildBillingCoordinatorFailureAlert,
      buildBillingStateFailureAlert,
      buildCorpusReconciliationFailureAlert,
      buildRagProvenanceFailureAlert,
      buildIndexApplyLedgerFailureAlert,
      buildInvoiceSandboxFailureAlert,
      buildInvoiceSequenceFailureAlert,
      buildRefundSandboxFailureAlert,
      buildRagGateRejectionAlert,
    ] as const;
    for (const build of builders) {
      for (const input of [null, { reasonCodes: 123 }, { reasonCodes: { x: 1 } }, {}]) {
        const alert = build(asAny(input));
        const ctx = alert.context as {
          totalRejections?: number;
          totalFailures?: number;
          reasonCounts: Record<string, number>;
        };
        assert.equal(ctx.totalRejections ?? ctx.totalFailures, 1, build.name);
        assert.equal(ctx.reasonCounts.UNCLASSIFIED, 1, build.name);
      }
    }
    // A single string code is one code, not one per character.
    const gate0 = buildGate0RegisterFailureAlert(asAny({ reasonCodes: 'UNAVAILABLE' }));
    assert.equal(gate0.severity, 'critical');
    assert.equal(
      (gate0.context as { totalRejections: number }).totalRejections,
      1
    );
    // Malformed failures arrays / entries do not throw or vanish.
    const corpus = buildCorpusReconciliationFailureAlert(
      asAny({ reasonCodes: [], failures: 'nope' })
    );
    assert.equal((corpus.context as { totalRejections: number }).totalRejections, 1);
    const corpus2 = buildCorpusReconciliationFailureAlert(
      asAny({
        reasonCodes: [],
        failures: [{ get code(): string { throw new Error('code boom'); } }],
      })
    );
    assert.equal((corpus2.context as { totalRejections: number }).totalRejections, 1);
  });

  it('classifiers: non-array failures and prototype-shaped reasons bucket safely', () => {
    assert.deepEqual(
      classifyAuditChainVerificationFailures(asAny('prevHash does not match')),
      ['UNCLASSIFIED']
    );
    assert.deepEqual(classifyAuditChainVerificationFailures(asAny(null)), []);
    assert.equal(classifyUserRightsError({ reason: 'constructor' }), 'UNCLASSIFIED');
    assert.equal(classifyUserRightsError({ reason: '__proto__' }), 'UNCLASSIFIED');
    assert.equal(
      classifyUserRightsError({
        get code(): string {
          throw new Error('code boom');
        },
      }),
      'UNCLASSIFIED'
    );
  });

  it('spike trackers: invalid threshold falls back to defaults, never disables', () => {
    const auth = createAuthFailureSpikeTracker(asAny({ threshold: Number.NaN, windowMs: 'x' }));
    let alert = null as ReturnType<typeof auth.recordFailure>;
    for (let i = 0; i < 20; i += 1) alert = auth.recordFailure(new Date());
    assert.ok(alert);
    assert.equal(alert.severity, 'critical');
    const authNull = createAuthFailureSpikeTracker(asAny(null));
    let alert2 = null as ReturnType<typeof authNull.recordFailure>;
    for (let i = 0; i < 20; i += 1) alert2 = authNull.recordFailure(new Date());
    assert.ok(alert2);
    const hook = createWebhookSignatureSpikeTracker(asAny({ threshold: 0, windowMs: -1 }));
    let spike = null as ReturnType<typeof hook.recordRejection>;
    for (let i = 0; i < 10; i += 1) spike = hook.recordRejection(new Date());
    assert.ok(spike);
    const rag = createRagPolicyAbstainSpikeTracker(asAny(null));
    assert.equal(rag.recordDecision(asAny(null)), null);
    assert.equal(
      rag.recordDecision(asAny({ decision: 'abstain', reasonCodes: 'SOME_CODE' })) ,
      null
    );
  });
});

describe('client IP trusted-proxy parsing', () => {
  const req = (headers: Record<string, string>) =>
    new Request('https://example.test/', { headers });
  const trust = { CLPA_TRUST_PROXY_HEADERS: 'true' };

  // Updated for inheritance direction: env:{} previously inherited
  // CLPA_TRUST_PROXY_HEADERS=true from process.env, trusting
  // spoofable forwarded headers by ambient state alone. Trust now
  // requires explicit declaration or no env argument.
  it('env:{} never inherits trust declaration; explicit/no-arg still works', () => {
    withEnv({ CLPA_TRUST_PROXY_HEADERS: 'true', CLPA_TRUSTED_PROXY_HOPS: undefined }, () => {
      assert.equal(
        extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' }), {}),
        'unknown'
      );
      assert.equal(
        extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' }), {
          CLPA_TRUST_PROXY_HEADERS: 'true',
        }),
        '203.0.113.9'
      );
      assert.equal(
        extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' })),
        '203.0.113.9'
      );
      assert.equal(
        extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' }), {
          CLPA_TRUST_PROXY_HEADERS: 'false',
        }),
        'unknown'
      );
      assert.equal(
        extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' }), {
          CLPA_TRUST_PROXY_HEADERS: undefined,
        }),
        'unknown'
      );
    });
    for (const bad of [true, 1, 'TRUE', ' true ', 'yes']) {
      assert.equal(
        extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' }), asAny({
          CLPA_TRUST_PROXY_HEADERS: bad,
        })),
        'unknown',
        String(bad)
      );
    }
  });

  it('malformed request/headers/env fail closed to unknown, never throw', () => {
    assert.equal(extractClientIp(asAny(null), trust), 'unknown');
    assert.equal(extractClientIp(asAny({}), trust), 'unknown');
    assert.equal(
      extractClientIp(
        asAny({
          headers: {
            get: () => {
              throw new Error('header boom');
            },
          },
        }),
        trust
      ),
      'unknown'
    );
    assert.equal(
      extractClientIp(asAny({ headers: { get: () => 42 } }), trust),
      'unknown'
    );
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' }), asAny(null)),
      'unknown'
    );
  });

  it('malformed entries at/right of the trusted position fail closed', () => {
    const hops3 = { ...trust, CLPA_TRUSTED_PROXY_HOPS: '3' };
    assert.equal(
      extractClientIp(
        req({ 'x-forwarded-for': '198.51.100.1, garbage, 203.0.113.9' }),
        hops3
      ),
      'unknown'
    );
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': '198.51.100.1, , 203.0.113.9' }), hops3),
      'unknown'
    );
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': '198.51.100.1,' }), {
        ...trust,
        CLPA_TRUSTED_PROXY_HOPS: '2',
      }),
      'unknown'
    );
    // Garbage left of the trusted position is client-supplied noise: ignored.
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': 'garbage, 203.0.113.9' }), trust),
      '203.0.113.9'
    );
  });

  it('hops declaration is strict; bogus values fall back to 1', () => {
    const chain = req({ 'x-forwarded-for': '198.51.100.1, 203.0.113.9' });
    for (const bad of ['0x2', '2.0', '1e1', true, ['2'], '0', '6', '-1', 'two']) {
      assert.equal(
        extractClientIp(chain, asAny({ ...trust, CLPA_TRUSTED_PROXY_HOPS: bad })),
        '203.0.113.9',
        String(bad)
      );
    }
    assert.equal(
      extractClientIp(chain, { ...trust, CLPA_TRUSTED_PROXY_HOPS: '2' }),
      '198.51.100.1'
    );
  });

  it('x-real-ip only with a single trusted hop and no XFF header present', () => {
    assert.equal(extractClientIp(req({ 'x-real-ip': '203.0.113.9' }), trust), '203.0.113.9');
    assert.equal(
      extractClientIp(req({ 'x-real-ip': '203.0.113.9' }), {
        ...trust,
        CLPA_TRUSTED_PROXY_HOPS: '2',
      }),
      'unknown'
    );
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': ' ', 'x-real-ip': '203.0.113.9' }), trust),
      'unknown'
    );
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': 'garbage', 'x-real-ip': '203.0.113.9' }), trust),
      'unknown'
    );
  });

  it('IP representations are canonicalised so one client gets one bucket', () => {
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': '::ffff:203.0.113.9' }), trust),
      '203.0.113.9'
    );
    assert.equal(
      extractClientIp(
        req({ 'x-forwarded-for': '2001:0DB8:0000:0000:0000:ff00:0042:8329' }),
        trust
      ),
      '2001:db8::ff00:42:8329'
    );
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': 'fe80::1%eth0' }), trust),
      'unknown'
    );
    assert.equal(
      extractClientIp(req({ 'x-forwarded-for': '203.0.113.9:8080' }), trust),
      'unknown'
    );
  });
});
