import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLogEvent,
  createObservabilityLogger,
  getOrCreateRequestId,
  redactForLogging,
  requestIdHeaders,
  resolveObservabilityConfig,
  sanitizeRequestId,
} from '../../lib/observability.server';

describe('observability provider gate', () => {
  it('provider is OFF by default and naming a provider does not enable sending', () => {
    assert.deepEqual(resolveObservabilityConfig({}), {
      provider: 'off',
      externalSendingEnabled: false,
      requestedProviderBlocked: false,
    });
    assert.deepEqual(
      resolveObservabilityConfig({ CLPA_OBSERVABILITY_PROVIDER: 'sentry' }),
      {
        provider: 'off',
        externalSendingEnabled: false,
        requestedProviderBlocked: true,
      }
    );
    assert.equal(
      resolveObservabilityConfig({
        CLPA_OBSERVABILITY_PROVIDER: 'sentry',
        CLPA_OBSERVABILITY_ENABLED: 'true',
      }).externalSendingEnabled,
      false
    );
  });
});

describe('request IDs', () => {
  it('accepts bounded safe incoming IDs and replaces unsafe ones', () => {
    assert.equal(sanitizeRequestId('req_abc-123.456'), 'req_abc-123.456');
    assert.equal(sanitizeRequestId('bad\nid injected'), null);
    assert.equal(sanitizeRequestId('x'.repeat(200)), null);
    assert.equal(sanitizeRequestId('short'), null);

    const generated = getOrCreateRequestId(
      new Headers({ 'x-request-id': 'bad id!' })
    );
    assert.match(generated, /^[A-Za-z0-9._-]{8,128}$/);
    assert.ok(!generated.includes('bad'));
    assert.equal(
      getOrCreateRequestId(new Headers({ 'x-request-id': 'req_abc-123.456' })),
      'req_abc-123.456'
    );
    assert.deepEqual(requestIdHeaders('req_abc-123.456'), {
      'x-request-id': 'req_abc-123.456',
    });
  });
});

describe('privacy-safe redaction', () => {
  it('redacts sensitive keys, PII and secret-shaped strings deeply', () => {
    const redacted = redactForLogging({
      route: '/api/ai/tutor?token=abc123&next=/home',
      authorization: 'Bearer abc.def.ghi',
      nested: {
        email: 'person@example.com',
        phone: '+91 98765 43210',
        uid: 'user-123',
        apiKey: 'sk-live-secret-value',
        note: 'contact person@example.com with Bearer abc.def.ghi',
        jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepart',
      },
      safe: { feature: 'tutor', status: 503, retryable: true },
    }) as Record<string, any>;

    const serialized = JSON.stringify(redacted);
    for (const leaked of [
      'person@example.com',
      '98765',
      'user-123',
      'sk-live',
      'abc.def.ghi',
      'eyJhbGci',
      'token=abc123',
    ]) {
      assert.ok(!serialized.includes(leaked), `leaked: ${leaked}`);
    }
    assert.deepEqual(redacted.safe, {
      feature: 'tutor',
      status: 503,
      retryable: true,
    });
  });

  it('bounds depth, collections, strings and survives cycles and proto keys', () => {
    const cyclic: Record<string, unknown> = { name: 'root' };
    cyclic.self = cyclic;
    const parsed = JSON.parse(
      `{"__proto__":{"polluted":true},"long":"${'a'.repeat(900)}","items":[${Array.from({ length: 40 }, (_, i) => i).join(',')}]}`
    );
    const redacted = redactForLogging({ cyclic, parsed }) as Record<string, any>;

    assert.equal(redacted.cyclic.self, '[circular]');
    assert.equal(
      Object.prototype.hasOwnProperty.call(redacted.parsed, '__proto__'),
      false
    );
    assert.ok(!JSON.stringify(redacted).includes('polluted'));
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.ok(redacted.parsed.long.length <= 503);
    assert.equal(redacted.parsed.items.length, 20);
  });
});

describe('structured log events', () => {
  it('creates a redacted event with request ID and error fingerprint, no stack', () => {
    const error = new Error('failed for person@example.com token=abc123');
    error.name = 'ProviderError';
    const event = createLogEvent({
      level: 'error',
      event: 'ai.provider_failed',
      message: 'Provider failed for person@example.com',
      requestId: 'req_abc-123.456',
      context: { feature: 'tutor', authorization: 'Bearer secret' },
      error,
      now: new Date('2026-12-25T00:00:00.000Z'),
    });

    assert.equal(event.timestamp, '2026-12-25T00:00:00.000Z');
    assert.equal(event.level, 'error');
    assert.equal(event.event, 'ai.provider_failed');
    assert.equal(event.requestId, 'req_abc-123.456');
    assert.equal(event.provider, 'off');
    assert.equal(event.externalSendingEnabled, false);
    const serialized = JSON.stringify(event);
    for (const leaked of ['person@example.com', 'abc123', 'Bearer secret', 'at ']) {
      assert.ok(!serialized.includes(leaked), `leaked: ${leaked}`);
    }
    assert.equal(event.error?.name, 'ProviderError');
    assert.match(event.error?.fingerprint ?? '', /^[a-f0-9]{16}$/);
  });

  it('sanitizes event names and logger sink failures never throw', () => {
    const seen: string[] = [];
    const logger = createObservabilityLogger({
      env: { CLPA_OBSERVABILITY_PROVIDER: 'sentry' },
      sink: (line) => {
        seen.push(line);
        throw new Error('sink unavailable');
      },
      now: () => new Date('2026-12-25T00:00:00.000Z'),
    });

    assert.doesNotThrow(() =>
      logger.warn('Bad Event\nInjected', 'hello person@example.com', {
        requestId: 'bad\nid',
        context: { status: 429 },
      })
    );
    assert.equal(seen.length, 1);
    const event = JSON.parse(seen[0]);
    assert.equal(event.event, 'bad_event_injected');
    assert.match(event.requestId, /^[A-Za-z0-9._-]{8,128}$/);
    assert.ok(!JSON.stringify(event).includes('person@example.com'));
    assert.equal(event.externalSendingEnabled, false);
  });
});
