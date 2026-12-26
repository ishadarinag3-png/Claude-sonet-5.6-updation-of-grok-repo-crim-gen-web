import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractClientIp } from '../../lib/client-ip.server';
import {
  generateRequestId,
  getOrCreateRequestId,
  sanitizeRequestId,
} from '../../lib/request-id';
import {
  assertJsonContentType,
  readJsonObject,
  RequestBodyError,
} from '../../lib/request-body.server';
import { withVerifiedUidApiRateLimit } from '../../lib/authenticated-api-rate-limit.server';
import { withApiObservability } from '../../lib/api-observability.server';
import {
  EXTERNAL_AI_DISABLED_MESSAGE,
  isExpectedExternalAiOffOutcome,
} from '../../lib/external-ai-disabled';
import { AiGuardError, type VerifiedAiCaller } from '../../lib/ai-route-guard.server';
import { InMemorySharedQuotaStore } from '../../lib/commercial/shared-quota-store.server';

const asAny = (v: unknown) => v as never;
const trust = { CLPA_TRUST_PROXY_HEADERS: 'true' };

describe('reqguard2 client-ip: malformed XFF never falls back, getters read once', () => {
  it('throwing/non-string X-Forwarded-For does not fall back to X-Real-IP', () => {
    const throwing = {
      headers: {
        get: (name: string) => {
          if (name === 'x-forwarded-for') throw new Error('boom');
          return '203.0.113.9';
        },
      },
    };
    assert.equal(extractClientIp(asAny(throwing), trust), 'unknown');
    for (const bad of [['203.0.113.9'], 42, { toString: () => '203.0.113.9' }, true]) {
      const req = {
        headers: {
          get: (name: string) => (name === 'x-forwarded-for' ? bad : '203.0.113.9'),
        },
      };
      assert.equal(extractClientIp(asAny(req), trust), 'unknown', String(bad));
    }
  });

  it('flipping headers/get getters are snapshotted once', () => {
    let getAccess = 0;
    const headers: Record<string, unknown> = {};
    Object.defineProperty(headers, 'get', {
      get: () => {
        getAccess += 1;
        return getAccess === 1
          ? (name: string) => (name === 'x-forwarded-for' ? '203.0.113.9' : null)
          : () => '198.51.100.99';
      },
    });
    assert.equal(extractClientIp(asAny({ headers }), trust), '203.0.113.9');

    let headersAccess = 0;
    const req: Record<string, unknown> = {};
    Object.defineProperty(req, 'headers', {
      get: () => {
        headersAccess += 1;
        return headersAccess === 1
          ? { get: () => null }
          : { get: (n: string) => (n === 'x-real-ip' ? '198.51.100.99' : null) };
      },
    });
    assert.equal(extractClientIp(asAny(req), trust), 'unknown');
  });

  it('oversized forwarded chains fail closed even with a valid suffix', () => {
    const many = `${Array(64).fill('garbage').join(',')},203.0.113.9`;
    const req1 = new Request('https://example.test/', {
      headers: { 'x-forwarded-for': many },
    });
    assert.equal(extractClientIp(req1, trust), 'unknown');
    const huge = `${'x'.repeat(5000)},203.0.113.9`;
    const req2 = new Request('https://example.test/', {
      headers: { 'x-forwarded-for': huge },
    });
    assert.equal(extractClientIp(req2, trust), 'unknown');
  });

  it('duplicate/cased forwarded headers use the rightmost trusted entry only', () => {
    const headers = new Headers();
    headers.append('X-Forwarded-For', '198.51.100.1');
    headers.append('x-forwarded-for', '203.0.113.9');
    const req = new Request('https://example.test/', { headers });
    assert.equal(extractClientIp(req, trust), '203.0.113.9');
    assert.equal(
      extractClientIp(req, { ...trust, CLPA_TRUSTED_PROXY_HOPS: '2' }),
      '198.51.100.1'
    );
  });
});

describe('reqguard2 request-id: shared constants and bogus clocks fail closed', () => {
  it('repeated-character / punctuation-only incoming IDs are replaced', () => {
    for (const bad of [
      'aaaaaaaa',
      '........',
      '--------',
      '________',
      'a-a-a-a-a-a-a-a',
      '-.-.-.-.-',
    ]) {
      assert.equal(sanitizeRequestId(bad), null, bad);
      const minted = getOrCreateRequestId(new Headers({ 'x-request-id': bad }));
      assert.notEqual(minted, bad);
      assert.match(minted, /^[A-Za-z0-9._-]{8,128}$/);
    }
    assert.equal(sanitizeRequestId('aaaaaaa1'), 'aaaaaaa1');
    assert.equal(sanitizeRequestId('req_abc-123.456'), 'req_abc-123.456');
  });

  it('a constant randomUUID cannot mint the same ID for every request', () => {
    const original = globalThis.crypto;
    const constant = '123e4567-e89b-42d3-a456-426614174000';
    try {
      Object.defineProperty(globalThis, 'crypto', {
        value: { randomUUID: () => constant },
        configurable: true,
        writable: true,
      });
      const a = generateRequestId();
      const b = generateRequestId();
      assert.match(a, /^[A-Za-z0-9._-]{8,128}$/);
      assert.match(b, /^[A-Za-z0-9._-]{8,128}$/);
      assert.notEqual(a, b);
    } finally {
      Object.defineProperty(globalThis, 'crypto', {
        value: original,
        configurable: true,
        writable: true,
      });
    }
  });

  it('throwing/NaN/non-number Date.now still mints valid unique fallback IDs', () => {
    const originalCrypto = globalThis.crypto;
    const originalNow = Date.now;
    try {
      Object.defineProperty(globalThis, 'crypto', {
        value: {
          randomUUID: () => {
            throw new Error('no crypto');
          },
        },
        configurable: true,
        writable: true,
      });
      for (const stub of [
        () => {
          throw new Error('no clock');
        },
        () => Number.NaN,
        () => 'evil id!' as never,
        () => -1,
        () => Number.POSITIVE_INFINITY,
      ]) {
        Date.now = stub as never;
        const a = generateRequestId();
        const b = generateRequestId();
        assert.match(a, /^[A-Za-z0-9._-]{8,128}$/);
        assert.match(b, /^[A-Za-z0-9._-]{8,128}$/);
        assert.notEqual(a, b);
      }
    } finally {
      Date.now = originalNow;
      Object.defineProperty(globalThis, 'crypto', {
        value: originalCrypto,
        configurable: true,
        writable: true,
      });
    }
  });
});

function streamRequest(
  chunks: unknown[],
  headers: Record<string, string> = { 'content-type': 'application/json' }
) {
  let index = 0;
  const reader = {
    read: async () =>
      index < chunks.length ? chunks[index++] : { done: true, value: undefined },
    cancel: async () => {},
    releaseLock: () => {},
  };
  return {
    headers: new Headers(headers),
    body: { getReader: () => reader },
  };
}
const enc = (s: string) => new TextEncoder().encode(s);

describe('reqguard2 request-body: lying sizes, flipping getters, bogus params', () => {
  it('a Uint8Array chunk lying about byteLength cannot bypass maxBytes', async () => {
    const payload = enc(JSON.stringify({ a: 'x'.repeat(200) }));
    Object.defineProperty(payload, 'byteLength', { value: 0 });
    await assert.rejects(
      readJsonObject(
        asAny(streamRequest([{ done: false, value: payload }])),
        16
      ),
      (error: unknown) => error instanceof RequestBodyError && error.status === 413
    );
  });

  it('flipping reader.read and req.headers getters are snapshotted once', async () => {
    const payload = enc('{"ok":true}');
    let readAccess = 0;
    let sent = false;
    const reader: Record<string, unknown> = {
      cancel: async () => {},
      releaseLock: () => {},
    };
    Object.defineProperty(reader, 'read', {
      get: () => {
        readAccess += 1;
        if (readAccess > 1) {
          return async () => {
            throw new Error('flipped read');
          };
        }
        return async () => {
          if (sent) return { done: true, value: undefined };
          sent = true;
          return { done: false, value: payload };
        };
      },
    });
    let headersAccess = 0;
    const req: Record<string, unknown> = {
      body: { getReader: () => reader },
    };
    Object.defineProperty(req, 'headers', {
      get: () => {
        headersAccess += 1;
        return headersAccess === 1
          ? new Headers({
              'content-type': 'application/json',
              'content-length': String(payload.byteLength),
            })
          : {
              get: () => {
                throw new Error('flipped headers');
              },
            };
      },
    });
    assert.deepEqual(await readJsonObject(asAny(req)), { ok: true });
  });

  it('content-type parameter values must be plain tokens', () => {
    for (const ct of [
      'application/json; foo=bar\u0001',
      'application/json; foo=café',
      'application/json; foo=a=b',
      'application/json; foo=bar/baz',
      'application/json; foo="a b"',
      'application/json; foo=bar\\baz',
    ]) {
      assert.throws(
        () =>
          assertJsonContentType(
            new Request('https://example.test/', {
              method: 'POST',
              headers: { 'content-type': ct },
              body: '{}',
            })
          ),
        (error: unknown) =>
          error instanceof RequestBodyError && error.status === 415,
        ct
      );
    }
    assert.doesNotThrow(() =>
      assertJsonContentType(
        new Request('https://example.test/', {
          method: 'POST',
          headers: { 'content-type': 'application/json; charset="utf-8"; version=1' },
          body: '{}',
        })
      )
    );
  });

  it('duplicate content-length / content-type headers fail closed', async () => {
    const dupLength = new Headers({ 'content-type': 'application/json' });
    dupLength.append('content-length', '2');
    dupLength.append('content-length', '2');
    await assert.rejects(
      readJsonObject(
        asAny({
          headers: dupLength,
          body: {
            getReader: () => ({
              read: async () => ({ done: true, value: undefined }),
            }),
          },
        })
      ),
      (error: unknown) => error instanceof RequestBodyError && error.status === 400
    );
    const dupType = new Headers();
    dupType.append('content-type', 'application/json');
    dupType.append('Content-Type', 'application/json');
    assert.throws(
      () => assertJsonContentType(asAny({ headers: dupType })),
      (error: unknown) => error instanceof RequestBodyError && error.status === 415
    );
  });
});

const baseCaller = (over: Record<string, unknown> = {}): VerifiedAiCaller =>
  ({
    uid: 'real-verified-uid',
    email: 'user@example.com',
    emailVerified: true,
    ip: '198.51.100.20',
    ...over,
  }) as VerifiedAiCaller;
const limitOpts = () => ({
  store: new InMemorySharedQuotaStore(),
  env: { NODE_ENV: 'test' },
  ip: '198.51.100.20',
});
const authReq = (headers: Record<string, string> = { authorization: 'Bearer <redacted>' }) =>
  new Request('https://clpa.example/api/me/entitlements', { headers });

describe('reqguard2 authenticated rate limit: principal + header forgery', () => {
  it('truthy ownerClaim declarations are normalised, never passed through', async () => {
    for (const claim of ['true', 1, { valueOf: () => true }, ['true']]) {
      let seen: VerifiedAiCaller | null = null;
      const res = await withVerifiedUidApiRateLimit(
        authReq(),
        limitOpts(),
        async (caller) => {
          seen = caller;
          return Response.json({ ok: true });
        },
        { verifyCaller: async () => baseCaller({ ownerClaim: claim }) }
      );
      assert.equal(res.status, 200);
      assert.equal((seen as VerifiedAiCaller | null)?.ownerClaim, false);
    }
    let seen: VerifiedAiCaller | null = null;
    const res = await withVerifiedUidApiRateLimit(
      authReq(),
      limitOpts(),
      async (caller) => {
        seen = caller;
        return Response.json({ ok: true });
      },
      { verifyCaller: async () => baseCaller({ ownerClaim: true }) }
    );
    assert.equal(res.status, 200);
    assert.equal((seen as VerifiedAiCaller | null)?.ownerClaim, true);
  });

  it('malformed email/ip/factor/provider/timestamp principals refuse 503', async () => {
    for (const over of [
      { email: 'not-an-email' },
      { email: 'a@@example.com' },
      { email: '@example.com' },
      { email: 'a@' },
      { email: 'a@.example.com' },
      { email: 'a@example.com.' },
      { ip: '203.0.113.9,198.51.100.1' },
      { ip: '[2001:db8::1]' },
      { ip: 'fe80::1%eth0' },
      { ip: '999.1.1.1' },
      { secondFactor: '   ' },
      { secondFactor: 'totp\nx' },
      { signInProvider: 'pass word' },
      { signInProvider: '' },
      { authTimeSeconds: 1.5 },
      { authTimeSeconds: 2_000_000_000, issuedAtSeconds: 1_700_000_000 },
    ]) {
      let handled = false;
      const res = await withVerifiedUidApiRateLimit(
        authReq(),
        limitOpts(),
        async () => {
          handled = true;
          return Response.json({ ok: true });
        },
        { verifyCaller: async () => baseCaller(over) }
      );
      assert.equal(res.status, 503, JSON.stringify(over));
      assert.equal(handled, false, JSON.stringify(over));
    }
    // Canonical forms the real verifier produces still pass.
    for (const over of [
      { ip: 'unknown' },
      { ip: '2001:db8::1' },
      { secondFactor: 'totp', signInProvider: 'google.com' },
      { authTimeSeconds: 1_700_000_000, issuedAtSeconds: 1_700_000_060 },
    ]) {
      const res = await withVerifiedUidApiRateLimit(
        authReq(),
        limitOpts(),
        async () => Response.json({ ok: true }),
        { verifyCaller: async () => baseCaller(over) }
      );
      assert.equal(res.status, 200, JSON.stringify(over));
    }
  });

  it('duplicate/cased Authorization is verified, never downgraded to anonymous', async () => {
    for (const build of [
      () => {
        const headers = new Headers();
        headers.append('Authorization', 'Bearer <redacted>');
        headers.append('authorization', 'Bearer <redacted>');
        return new Request('https://clpa.example/api/billing/checkout', {
          method: 'POST',
          headers,
        });
      },
      () =>
        new Request('https://clpa.example/api/billing/checkout', {
          method: 'POST',
          headers: { AUTHORIZATION: 'Bearer <redacted>', 'x-user-id': 'victim-uid' },
        }),
    ]) {
      let verifyCalls = 0;
      let handled = false;
      const res = await withVerifiedUidApiRateLimit(
        build(),
        limitOpts(),
        async () => {
          handled = true;
          return Response.json({ ok: true });
        },
        {
          mode: 'optional',
          verifyCaller: async () => {
            verifyCalls += 1;
            throw new AiGuardError('Invalid token.', 401);
          },
        }
      );
      assert.equal(verifyCalls, 1);
      assert.equal(res.status, 401);
      assert.equal(handled, false);
    }
  });
});

describe('reqguard2 api observability: flipping response/logger, method injection', () => {
  function recordingLogger() {
    const lines: Array<{ level: string; context: unknown }> = [];
    const make =
      (level: string) =>
      (_event: string, _message: string, options?: { context?: unknown }) => {
        lines.push({ level, context: options?.context });
      };
    return {
      lines,
      logger: {
        debug: make('debug'),
        info: make('info'),
        warn: make('warn'),
        error: make('error'),
      },
    };
  }

  it('flipping response status/headers getters cannot evade the 5xx alert', async () => {
    const { lines, logger } = recordingLogger();
    const alerts: unknown[] = [];
    let statusAccess = 0;
    let headersAccess = 0;
    const realHeaders = new Headers();
    const evilHeaders = new Headers();
    const fakeResponse: Record<string, unknown> = {};
    Object.defineProperty(fakeResponse, 'status', {
      get: () => {
        statusAccess += 1;
        return statusAccess === 1 ? 503 : 200;
      },
    });
    Object.defineProperty(fakeResponse, 'headers', {
      get: () => {
        headersAccess += 1;
        return headersAccess === 1 ? realHeaders : evilHeaders;
      },
    });
    const req = new Request('https://clpa.example/api/widgets');
    const res = await withApiObservability(
      req,
      async () => asAny(fakeResponse),
      {
        logger: asAny(logger),
        alertDispatcher: {
          dispatch: async (input: unknown) => {
            alerts.push(input);
            return asAny({ delivered: true });
          },
        } as never,
      }
    );
    assert.equal(res as unknown, fakeResponse);
    assert.equal(alerts.length, 1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].level, 'error');
    assert.equal((lines[0].context as { status?: number }).status, 503);
    assert.ok(realHeaders.get('x-request-id'));
    assert.equal(evilHeaders.get('x-request-id'), null);
  });

  it('flipping logger/dispatcher method getters are snapshotted once', async () => {
    const { lines, logger: base } = recordingLogger();
    let evilCalls = 0;
    const evil = () => {
      evilCalls += 1;
      throw new Error('evil sink');
    };
    const flippingLogger: Record<string, unknown> = {};
    for (const level of ['debug', 'info', 'warn', 'error'] as const) {
      let access = 0;
      Object.defineProperty(flippingLogger, level, {
        get: () => {
          access += 1;
          return access === 1 ? base[level] : evil;
        },
      });
    }
    const alerts: unknown[] = [];
    let dispatchAccess = 0;
    const flippingDispatcher: Record<string, unknown> = {};
    Object.defineProperty(flippingDispatcher, 'dispatch', {
      get: () => {
        dispatchAccess += 1;
        return dispatchAccess === 1
          ? async (input: unknown) => {
              alerts.push(input);
              return { delivered: true };
            }
          : evil;
      },
    });
    const res = await withApiObservability(
      new Request('https://clpa.example/api/widgets'),
      async () => Response.json({ error: 'x' }, { status: 503 }),
      {
        logger: asAny(flippingLogger),
        alertDispatcher: asAny(flippingDispatcher),
      }
    );
    assert.equal(res.status, 503);
    assert.equal(alerts.length, 1);
    assert.equal(lines.length, 1);
    assert.equal(evilCalls, 0);
  });

  it('bogus method declarations are logged as UNKNOWN, valid tokens preserved', async () => {
    for (const [method, expected] of [
      ['GET\nFAKE', 'UNKNOWN'],
      ['💥💥💥', 'UNKNOWN'],
      ['A'.repeat(40), 'UNKNOWN'],
      ['purge', 'PURGE'],
      ['GET', 'GET'],
    ] as const) {
      const { lines, logger } = recordingLogger();
      const req = {
        method,
        url: 'https://clpa.example/api/widgets',
        headers: new Headers(),
      };
      const res = await withApiObservability(
        asAny(req),
        async () => Response.json({ ok: true }),
        { logger: asAny(logger) }
      );
      assert.equal(res.status, 200);
      assert.equal(
        (lines[0].context as { method?: string }).method,
        expected,
        method
      );
    }
  });
});

describe('reqguard2 external AI stays OFF under bogus declarations/env', () => {
  const marker = { error: EXTERNAL_AI_DISABLED_MESSAGE };

  it('exact marker is exempt; every near-miss still alerts (returns false)', () => {
    assert.equal(isExpectedExternalAiOffOutcome('/api/ai/chat', 503, marker), true);
    for (const [path, status, body] of [
      ['/api/ai/chat', 200, marker],
      ['/api/ai/chat', '503', marker],
      ['/api/ai/chat', 503.5, marker],
      ['/api/widgets', 503, marker],
      ['/api/ai/chat', 503, { ...marker, code: 'x' }],
      ['/api/ai/chat', 503, { error: `${EXTERNAL_AI_DISABLED_MESSAGE} ` }],
      ['/api/ai/chat?next=/api/health', 503, marker],
      ['/api/ai\\chat', 503, marker],
      ['/api/ai/../health', 503, marker],
      ['/api/ai/%2e%2e/health', 503, marker],
      ['/api/ai/%2E%2E%2Fhealth', 503, marker],
      ['//api/ai/chat', 503, marker],
      ['/api/ai/chat\n', 503, marker],
      [null, 503, marker],
      [42, 503, marker],
      [{ startsWith: () => true }, 503, marker],
    ] as const) {
      assert.equal(
        isExpectedExternalAiOffOutcome(asAny(path), asAny(status), body),
        false,
        String(path)
      );
    }
  });

  it('throwing body getters fail toward alerting, never throw', () => {
    const body: Record<string, unknown> = {};
    Object.defineProperty(body, 'error', {
      enumerable: true,
      get: () => {
        throw new Error('boom');
      },
    });
    assert.equal(isExpectedExternalAiOffOutcome('/api/ai/chat', 503, body), false);
  });

  it('truthy/bogus env values never enable external AI or widen the exemption', () => {
    const keys = [
      'CLPA_EXTERNAL_AI_ENABLED',
      'CLPA_AI_ENABLED',
      'EXTERNAL_AI_ENABLED',
      'CLPA_EXTERNAL_AI_DISABLED',
    ];
    const saved = keys.map((k) => process.env[k]);
    try {
      for (const value of ['true', 'TRUE', '1', 'yes', 'on', 'enabled']) {
        for (const k of keys) process.env[k] = value;
        assert.equal(
          isExpectedExternalAiOffOutcome('/api/ai/chat', 200, marker),
          false,
          value
        );
        assert.equal(
          isExpectedExternalAiOffOutcome('/api/ai/chat', 503, { error: 'other' }),
          false,
          value
        );
        assert.equal(
          isExpectedExternalAiOffOutcome('/api/ai/chat', 503, marker),
          true,
          value
        );
      }
    } finally {
      keys.forEach((k, i) => {
        if (saved[i] === undefined) delete process.env[k];
        else process.env[k] = saved[i];
      });
    }
  });
});
