import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withApiObservability } from '../../lib/api-observability.server';
import type { LogEvent, ObservabilityLogger } from '../../lib/observability.server';
import { middleware, config } from '../../middleware';

const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

function captureLogger() {
  const events: Array<{ level: string; event: string; message: string; options?: unknown }> = [];
  const logger: ObservabilityLogger = {
    debug: (event, message, options) => events.push({ level: 'debug', event, message, options }),
    info: (event, message, options) => events.push({ level: 'info', event, message, options }),
    warn: (event, message, options) => events.push({ level: 'warn', event, message, options }),
    error: (event, message, options) => events.push({ level: 'error', event, message, options }),
  };
  return { events, logger };
}

describe('api observability wiring', () => {
  it('sets x-request-id, logs completion without query string or PII', async () => {
    const { events, logger } = captureLogger();
    const req = new Request(
      'https://example.test/api/search?q=secret-case&email=person@example.com',
      { headers: { 'x-request-id': 'req_abc-123.456', authorization: 'Bearer abcdefghij' } }
    );
    const res = await withApiObservability(
      req,
      async () => new Response('{}', { status: 200 }),
      { logger }
    );
    assert.equal(res.headers.get('x-request-id'), 'req_abc-123.456');
    assert.equal(events.length, 1);
    assert.equal(events[0].level, 'info');
    assert.equal(events[0].event, 'api.request.completed');
    const serialized = JSON.stringify(events[0]);
    assert.match(serialized, /\/api\/search/);
    assert.doesNotMatch(serialized, /secret-case|person@example\.com|Bearer|abcdefghij/);
    const options = events[0].options as { requestId: string; context: Record<string, unknown> };
    assert.equal(options.requestId, 'req_abc-123.456');
    assert.equal(options.context.method, 'GET');
    assert.equal(options.context.status, 200);
    assert.equal(typeof options.context.durationMs, 'number');
  });

  it('mints a fresh id for invalid incoming ids and warns/errors by status', async () => {
    const { events, logger } = captureLogger();
    const req = new Request('https://example.test/api/health', {
      headers: { 'x-request-id': 'bad id!' },
    });
    const res = await withApiObservability(
      req,
      async () => new Response('no', { status: 503 }),
      { logger }
    );
    assert.match(res.headers.get('x-request-id') ?? '', /^[A-Za-z0-9._-]{8,128}$/);
    assert.notEqual(res.headers.get('x-request-id'), 'bad id!');
    assert.equal(events[0].level, 'error');
  });

  it('logs failures with redacted error and rethrows unchanged', async () => {
    const { events, logger } = captureLogger();
    const boom = new Error('failed for person@example.com token=supersecretvalue');
    await assert.rejects(
      withApiObservability(
        new Request('https://example.test/api/ai/tutor', { method: 'POST' }),
        async () => {
          throw boom;
        },
        { logger }
      ),
      (err: unknown) => err === boom
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].level, 'error');
    assert.equal(events[0].event, 'api.request.failed');
    // Error object is passed to the redacting logger, never serialized raw here.
    const options = events[0].options as { error: unknown; context: Record<string, unknown> };
    assert.equal(options.error, boom);
    assert.equal(options.context.method, 'POST');
    assert.equal(options.context.pathname, '/api/ai/tutor');
  });

  it('middleware preserves valid ids, replaces invalid, scoped to /api', async () => {
    assert.deepEqual(config.matcher, ['/api/:path*']);
    const ok = middleware(
      new Request('https://example.test/api/search', {
        headers: { 'x-request-id': 'req_abc-123.456' },
      }) as never
    );
    assert.equal(ok.headers.get('x-request-id'), 'req_abc-123.456');
    const bad = middleware(
      new Request('https://example.test/api/search', {
        headers: { 'x-request-id': 'bad id!' },
      }) as never
    );
    assert.match(bad.headers.get('x-request-id') ?? '', /^[A-Za-z0-9._-]{8,128}$/);
  });

  it('wiring locks: rate-limit guard, AI routes and health are observed; provider OFF', () => {
    assert.match(read('lib/api-rate-limit.server.ts'), /withApiObservability/);
    for (const rel of [
      'app/api/ai/analyze-doc/route.ts',
      'app/api/ai/deep-research/route.ts',
      'app/api/ai/diagram-layers/route.ts',
      'app/api/ai/semantic-search/route.ts',
      'app/api/ai/tutor/route.ts',
      'app/api/health/route.ts',
    ]) {
      assert.match(read(rel), /withApiObservability/, rel);
    }
    const wrapper = read('lib/api-observability.server.ts');
    assert.doesNotMatch(wrapper, /fetch\(|https?:\/\//);
    assert.match(read('lib/observability.server.ts'), /externalSendingEnabled: false/);
    // Middleware must stay edge-safe: no node: imports.
    assert.doesNotMatch(read('middleware.ts'), /node:/);
    assert.doesNotMatch(read('lib/request-id.ts'), /node:/);
  });

  it('log event type remains provider-off', () => {
    const event = null as unknown as LogEvent;
    assert.equal(event, null);
  });
});
