import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeAiSvg, validateAiUpload } from '../../lib/ai-upload-security.server';
import {
  assertJsonContentType,
  bodyTooLargeResponse,
  readJsonObject,
  RequestBodyError,
} from '../../lib/request-body.server';
import { withVerifiedUidApiRateLimit } from '../../lib/authenticated-api-rate-limit.server';
import {
  generateRequestId,
  getOrCreateRequestId,
  requestIdHeaders,
  sanitizeRequestId,
} from '../../lib/request-id';
import { InMemorySharedQuotaStore } from '../../lib/commercial/shared-quota-store.server';

const consent = { externalAiConsent: 'true', piiAttestation: 'no-confidential-pii' };
const enc = (s: string) => new TextEncoder().encode(s);
const pdf = enc('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const goodUpload = { bytes: pdf, fileName: 'a.pdf', declaredMime: 'application/pdf', prompt: '', ...consent };

function flipping<T>(first: T, rest: T) {
  let calls = 0;
  return { get: () => (++calls === 1 ? first : rest), calls: () => calls };
}

describe('validateAiUpload malformed declarations fail closed (no throw, no accept)', () => {
  it('rejects non-record input and non-Uint8Array bytes instead of throwing/coercing', () => {
    for (const input of [
      null, undefined, 'x', 42, [], {},
      { ...goodUpload, bytes: '%PDF-1.7' },
      { ...goodUpload, bytes: Array.from(pdf) },
      { ...goodUpload, bytes: { length: pdf.length } },
      { ...goodUpload, bytes: new DataView(pdf.buffer) },
      { ...goodUpload, bytes: null },
    ]) {
      const r = validateAiUpload(input as never);
      assert.equal(r.ok, false, JSON.stringify(input)?.slice(0, 60));
    }
    // Buffer (Uint8Array subclass) still works.
    assert.equal(validateAiUpload({ ...goodUpload, bytes: Buffer.from(pdf) }).ok, true);
  });

  it('rejects non-string fileName/declaredMime/prompt and truthy consent flags', () => {
    for (const patch of [
      { fileName: 42 }, { fileName: null }, { fileName: ['a.pdf'] },
      { declaredMime: 42 }, { declaredMime: null }, { declaredMime: { toString: () => 'application/pdf' } },
      { prompt: 42 }, { prompt: { toString: () => '' } }, { prompt: ['hi'] },
      { externalAiConsent: true }, { externalAiConsent: 1 }, { externalAiConsent: 'TRUE' },
      { externalAiConsent: ' true' }, { piiAttestation: true }, { piiAttestation: 'no-confidential-pii ' },
    ]) {
      assert.equal(validateAiUpload({ ...goodUpload, ...patch } as never).ok, false, JSON.stringify(patch));
    }
  });

  it('prototype-shaped extensions and bogus declared MIME parameters are refused', () => {
    for (const fileName of ['a.constructor', 'a.toString', 'a.__proto__', 'a.hasOwnProperty', '.pdf', 'a.pdf ', 'a.pdf.', 'dir/a.pdf', 'dir\\a.pdf', 'a\u0000.pdf', `${'x'.repeat(300)}.pdf`]) {
      assert.equal(validateAiUpload({ ...goodUpload, fileName }).ok, false, fileName);
    }
    for (const declaredMime of [
      'application/pdf;foo=bar', 'application/pdf;', 'application/pdf;;charset=utf-8',
      'application/pdf;charset=latin1', 'application/pdf;charset=utf-8;charset=latin1',
      'application/pdf; charset', 'application/pdf\nextra',
    ]) {
      assert.equal(validateAiUpload({ ...goodUpload, declaredMime }).ok, false, declaredMime);
    }
    assert.equal(validateAiUpload({ ...goodUpload, declaredMime: 'application/pdf; charset=utf-8' }).ok, true);
    assert.equal(validateAiUpload({ ...goodUpload, fileName: 'Judgment.PDF' }).ok, true);
  });

  it('snapshots flipping/throwing getters once: consent, name and bytes cannot flip after the check', () => {
    const nameFlip = flipping('a.pdf', 'a.txt');
    const input: Record<string, unknown> = { ...goodUpload };
    Object.defineProperty(input, 'fileName', { get: nameFlip.get });
    assert.equal(validateAiUpload(input as never).ok, true);
    assert.equal(nameFlip.calls(), 1);

    const consentFlip = flipping('true', 'false');
    const input2: Record<string, unknown> = { ...goodUpload };
    Object.defineProperty(input2, 'externalAiConsent', { get: consentFlip.get });
    assert.equal(validateAiUpload(input2 as never).ok, true);
    assert.equal(consentFlip.calls(), 1);

    const throwing: Record<string, unknown> = { ...goodUpload };
    Object.defineProperty(throwing, 'bytes', { get() { throw new Error('boom'); } });
    assert.equal(validateAiUpload(throwing as never).ok, false);
  });

  it('bounds prompt length and catches hex-escaped PDF active-content names', () => {
    assert.equal(validateAiUpload({ ...goodUpload, prompt: 'x'.repeat(50_000) }).ok, false);
    const sneaky = enc('%PDF-1.7 /Java#53cript /Open#41ction %%EOF');
    assert.equal(validateAiUpload({ ...goodUpload, bytes: sneaky }).ok, false);
  });
});

describe('sanitizeAiSvg malformed input and attribute tricks fail closed', () => {
  it('rejects non-string svg instead of coercing/throwing', () => {
    for (const svg of [null, undefined, 42, {}, [], { toString: () => '<svg></svg>' }]) {
      assert.equal(sanitizeAiSvg(svg as never).ok, false);
    }
    assert.equal(sanitizeAiSvg('<svg><circle r="4"/></svg>').ok, true);
  });

  it('slash-separated and unquoted attributes cannot smuggle handlers, hrefs or style URLs', () => {
    for (const dirty of [
      '<svg><rect/onload="alert(1)" width="1"/></svg>',
      '<svg><a/href="https://evil.test/x"><rect width="1"/></a></svg>',
      '<svg><rect width="1" style=fill:url(https://evil.test/x)/></svg>',
      '<svg><rect width="1" style="fill:url(&#104;ttps://evil.test/x)"/></svg>',
      '<svg xml:base="https://evil.test/"><a href="#x"><rect width="1"/></a></svg>',
    ]) {
      const r = sanitizeAiSvg(dirty);
      if (r.ok) {
        assert.doesNotMatch(r.svg, /onload|evil\.test|url\s*\(/i, dirty);
      }
    }
  });
});

function jsonRequest(body: string, headers: Record<string, string> = {}): Request {
  return new Request('https://clpa.example/api/x', {
    method: 'POST', body, headers: { 'content-type': 'application/json', ...headers },
  });
}
function fakeRequest(parts: Record<string, unknown>): Request {
  return {
    headers: { get: (n: string) => (n === 'content-type' ? 'application/json' : null) },
    ...parts,
  } as never;
}
function readerOf(chunks: unknown[], extra: Record<string, unknown> = {}) {
  let i = 0;
  return {
    read: async () => (i < chunks.length ? chunks[i++] : { done: true, value: undefined }),
    cancel: async () => {},
    releaseLock: () => {},
    ...extra,
  };
}

describe('request-body size bound and content-type declarations', () => {
  it('NaN/string/Infinity/fractional/negative/huge maxBytes never silently unbound the read', async () => {
    for (const maxBytes of [Number.NaN, '16', 'abc', Number.POSITIVE_INFINITY, 0, -1, 16.5, 10 ** 12, null, true]) {
      await assert.rejects(
        readJsonObject(jsonRequest('{"ok":true}'), maxBytes as never),
        (e: unknown) => e instanceof RequestBodyError,
        String(maxBytes)
      );
    }
    assert.deepEqual(await readJsonObject(jsonRequest('{"ok":true}'), 16), { ok: true });
  });

  it('bogus content-type kinds and charset declarations are refused, valid +json kept', () => {
    for (const ct of [
      'text/foo+json', 'application/+json', '+json', 'application/jsonx',
      'application/json; charset = latin1', 'application/json; charset=utf-8; charset=latin1',
      'application/json; charset', 'application/json;;', 'application/json; =utf-8',
      'application/json; charset="utf-8', 'application /json', '',
    ]) {
      assert.throws(
        () => assertJsonContentType(jsonRequest('{}', { 'content-type': ct })),
        (e: unknown) => e instanceof RequestBodyError && e.status === 415,
        ct
      );
    }
    for (const ct of ['application/json', 'application/vnd.clpa+json; charset=utf-8', 'application/json; charset = "UTF-8"', 'application/json; version=1']) {
      assert.doesNotThrow(() => assertJsonContentType(jsonRequest('{}', { 'content-type': ct })), ct);
    }
  });

  it('malformed request/headers declarations throw RequestBodyError, never TypeError or accept', async () => {
    for (const req of [null, undefined, 'x', 42, {}, { headers: null }, { headers: {} },
      { headers: { get: 'x' } }, { headers: { get: () => { throw new Error('boom'); } } },
      { headers: { get: () => 42 } }, { headers: { get: () => ({ toString: () => 'application/json' }) } }]) {
      assert.throws(() => assertJsonContentType(req as never),
        (e: unknown) => e instanceof RequestBodyError && e.status === 415);
    }
    await assert.rejects(readJsonObject(null as never), (e: unknown) => e instanceof RequestBodyError);
  });

  it('bogus Content-Length declarations fail closed; oversize still 413 before reading', async () => {
    for (const len of ['abc', '-5', '1e9', '12.5', '+12', '0x10', '12, 12', '99999999999999999999']) {
      await assert.rejects(
        readJsonObject(jsonRequest('{"ok":true}', { 'content-length': len })),
        (e: unknown) => e instanceof RequestBodyError,
        len
      );
    }
    await assert.rejects(
      readJsonObject(jsonRequest('{"ok":true}', { 'content-length': '999999' }), 16),
      (e: unknown) => e instanceof RequestBodyError && e.status === 413
    );
  });
});

describe('request-body reader malformation cannot mask outcome or hang', () => {
  it('non-Uint8Array chunks, truthy done and missing reader methods are 400s', async () => {
    const cases = [
      fakeRequest({ body: { getReader: () => readerOf([{ done: false, value: '{"ok":true}' }]) } }),
      fakeRequest({ body: { getReader: () => readerOf([{ done: false, value: { byteLength: 11 } }]) } }),
      // done:'yes' must not truncate-and-accept the first chunk as the whole body
      fakeRequest({ body: { getReader: () => readerOf([{ done: 'yes', value: enc('{"ok":true}') }]) } }),
      fakeRequest({ body: { getReader: () => null } }),
      fakeRequest({ body: { getReader: 'x' } }),
      fakeRequest({ body: { getReader: () => { throw new Error('locked'); } } }),
      fakeRequest({ body: { getReader: () => readerOf([null]) } }),
      fakeRequest({ body: { getReader: () => readerOf([{ done: false }]) } }),
    ];
    for (const req of cases) {
      await assert.rejects(readJsonObject(req), (e: unknown) => e instanceof RequestBodyError && e.status === 400);
    }
  });

  it('endless empty chunks terminate with an error instead of looping forever', async () => {
    const req = fakeRequest({
      body: { getReader: () => ({ read: async () => ({ done: false, value: new Uint8Array(0) }), cancel: async () => {}, releaseLock: () => {} }) },
    });
    await assert.rejects(readJsonObject(req, 16), (e: unknown) => e instanceof RequestBodyError);
  });

  it('throwing cancel/releaseLock never mask the 413 or a successful parse', async () => {
    const oversize = fakeRequest({
      body: { getReader: () => readerOf([{ done: false, value: enc('{"ok":"0123456789abcdef"}') }],
        { cancel: () => { throw new Error('cancel boom'); }, releaseLock: () => { throw new Error('lock boom'); } }) },
    });
    await assert.rejects(readJsonObject(oversize, 16),
      (e: unknown) => e instanceof RequestBodyError && e.status === 413);

    const good = fakeRequest({
      body: { getReader: () => readerOf([{ done: false, value: enc('{"ok":true}') }],
        { releaseLock: () => { throw new Error('lock boom'); } }) },
    });
    assert.deepEqual(await readJsonObject(good), { ok: true });
  });

  it('prototype-shaped JSON keys stay own data and do not pollute Object.prototype', async () => {
    const parsed = await readJsonObject(jsonRequest('{"__proto__":{"polluted":true},"constructor":{"x":1},"ok":true}'));
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.hasOwn(parsed, '__proto__'), true);
    assert.equal(parsed.ok, true);
  });

  it('absurdly deep JSON nesting is refused, ordinary nesting kept', async () => {
    const deep = `{"a":${'{"a":'.repeat(500)}1${'}'.repeat(500)}}`;
    await assert.rejects(readJsonObject(jsonRequest(deep)), (e: unknown) => e instanceof RequestBodyError);
    assert.deepEqual(await readJsonObject(jsonRequest('{"a":{"b":{"c":1}}}')), { a: { b: { c: 1 } } });
  });

  it('bodyTooLargeResponse snapshots forged/flipping error declarations', async () => {
    const flip = flipping(413, 200);
    const forged = Object.create(RequestBodyError.prototype);
    Object.defineProperty(forged, 'status', { get: flip.get });
    Object.defineProperty(forged, 'message', { get() { throw new Error('msg boom'); } });
    const res = bodyTooLargeResponse(forged);
    assert.equal(res?.status, 413);
    assert.equal(flip.calls(), 1);
    const body = await res!.json() as { error: unknown };
    assert.equal(typeof body.error, 'string');

    assert.equal(bodyTooLargeResponse({ status: 413, message: 'x' }), null);
    const stringStatus = Object.create(RequestBodyError.prototype);
    stringStatus.status = '413'; stringStatus.message = 'x';
    assert.equal(bodyTooLargeResponse(stringStatus), null);
    // Constructor declarations are normalised fail-closed.
    const bogus = new RequestBodyError(42 as never, 999 as never);
    assert.equal(bogus.status, 400);
    assert.equal(typeof bogus.message, 'string');
  });
});

const caller = (patch: Record<string, unknown> = {}) => ({
  uid: 'real-verified-uid', email: 'user@example.com', emailVerified: true, ip: '198.51.100.20', ...patch,
});
const authReq = (headers: Record<string, string> = { authorization: 'Bearer <redacted>' }) =>
  new Request('https://clpa.example/api/me/entitlements', { headers });
const limitOpts = () => ({ store: new InMemorySharedQuotaStore(), env: { NODE_ENV: 'test' } });

describe('withVerifiedUidApiRateLimit declaration hardening', () => {
  it('bogus mode never downgrades a required route to anonymous', async () => {
    for (const mode of ['Optional', 'optional ', 'REQUIRED', true, 1, null, '', 'anon']) {
      let handled = false;
      const res = await withVerifiedUidApiRateLimit(
        authReq({}), limitOpts(),
        async () => { handled = true; return Response.json({ ok: true }); },
        { mode, verifyCaller: async () => caller() } as never
      );
      assert.equal(res.status, 503, String(mode));
      assert.equal(handled, false, String(mode));
    }
  });

  it('malformed config/options/handler/req refuse 503 before handler or bucket', async () => {
    const handler = async () => Response.json({ ok: true });
    for (const [req, options, h, config] of [
      [authReq(), limitOpts(), handler, null],
      [authReq(), limitOpts(), handler, []],
      [authReq(), limitOpts(), handler, { verifyCaller: null }],
      [authReq(), limitOpts(), handler, { verifyCaller: 'yes' }],
      [authReq(), null, handler, { verifyCaller: async () => caller() }],
      [authReq(), [], handler, { verifyCaller: async () => caller() }],
      [authReq(), limitOpts(), 'not-a-function', { verifyCaller: async () => caller() }],
      [null, limitOpts(), handler, { verifyCaller: async () => caller() }],
      [{ headers: { get: () => 42 } }, limitOpts(), handler, { mode: 'optional', verifyCaller: async () => caller() }],
      [{ headers: { get: () => { throw new Error('boom'); } } }, limitOpts(), handler, { mode: 'optional', verifyCaller: async () => caller() }],
    ] as const) {
      const res = await withVerifiedUidApiRateLimit(req as never, options as never, h as never, config as never);
      assert.equal(res.status, 503);
    }
  });

  it('malformed principal declarations never reach handler or share a bucket', async () => {
    for (const principal of [
      null, 'real-verified-uid', 42, [], {},
      caller({ uid: 42 }), caller({ uid: '' }), caller({ uid: '   ' }), caller({ uid: 'a b' }),
      caller({ uid: 'x'.repeat(200) }), caller({ uid: { toString: () => 'real-verified-uid' } }),
      caller({ email: 42 }), caller({ email: '' }), caller({ emailVerified: 'true' }),
      caller({ emailVerified: 1 }), caller({ emailVerified: false }), caller({ ip: 42 }),
      caller({ ip: 'not an ip!' }), caller({ authTimeSeconds: Number.NaN }),
      caller({ issuedAtSeconds: '123' }), caller({ secondFactor: 42 }),
    ]) {
      let handled = false;
      const res = await withVerifiedUidApiRateLimit(
        authReq(), limitOpts(),
        async () => { handled = true; return Response.json({ ok: true }); },
        { verifyCaller: async () => principal } as never
      );
      assert.equal(res.status, 503, JSON.stringify(principal)?.slice(0, 70));
      assert.equal(handled, false);
    }
  });

  it('flipping uid/email getters are snapshotted: bucket identity equals handler identity', async () => {
    const uidFlip = flipping('uid-first', 'uid-second');
    const emailFlip = flipping('first@example.com', 'second@example.com');
    const principal: Record<string, unknown> = { emailVerified: true, ip: '198.51.100.20' };
    Object.defineProperty(principal, 'uid', { get: uidFlip.get });
    Object.defineProperty(principal, 'email', { get: emailFlip.get });
    let seenUid = ''; let seenEmail = '';
    const res = await withVerifiedUidApiRateLimit(
      authReq(), limitOpts(),
      async (verified) => { seenUid = verified!.uid; seenEmail = verified!.email; return Response.json({ ok: true }); },
      { verifyCaller: async () => principal } as never
    );
    assert.equal(res.status, 200);
    assert.equal(seenUid, 'uid-first');
    assert.equal(seenEmail, 'first@example.com');
    assert.equal(uidFlip.calls(), 1);
    assert.equal(emailFlip.calls(), 1);
  });

  it('config mode/verifyCaller getters are read once; handler non-Response fails closed', async () => {
    const modeFlip = flipping('required', 'optional');
    let verifyCalls = 0;
    const config: Record<string, unknown> = {};
    Object.defineProperty(config, 'mode', { get: modeFlip.get });
    Object.defineProperty(config, 'verifyCaller', {
      get: () => async () => { verifyCalls += 1; return caller(); },
    });
    const res = await withVerifiedUidApiRateLimit(
      authReq(), limitOpts(), async () => Response.json({ ok: true }), config as never
    );
    assert.equal(res.status, 200);
    assert.equal(modeFlip.calls(), 1);
    assert.equal(verifyCalls, 1);

    const bogus = await withVerifiedUidApiRateLimit(
      authReq(), limitOpts(),
      async () => ({ status: 200 }) as never,
      { verifyCaller: async () => caller() }
    );
    assert.equal(bogus.status, 503);
  });
});

describe('request-id malformed dependencies', () => {
  it('throwing/non-function headers and non-string values mint a fresh valid id', () => {
    for (const headers of [
      { get: () => { throw new Error('boom'); } }, { get: 'x' }, { get: () => 42 },
      { get: () => ({ toString: () => 'req_abc-123.456' }) }, 'req_abc-123.456', 42, [],
    ]) {
      const id = getOrCreateRequestId(headers as never);
      assert.match(id, /^[A-Za-z0-9._-]{8,128}$/);
      assert.notEqual(id, 'req_abc-123.456');
    }
    assert.equal(getOrCreateRequestId(new Headers({ 'x-request-id': 'req_abc-123.456' })), 'req_abc-123.456');
    assert.equal(sanitizeRequestId(' req_abc-123.456 '), 'req_abc-123.456');
    assert.equal(sanitizeRequestId({ toString: () => 'req_abc-123.456' }), null);
  });

  it('bogus/throwing crypto.randomUUID cannot mint a shared or invalid id', () => {
    const original = globalThis.crypto;
    try {
      for (const fake of [
        { randomUUID: () => 'bad id!\n' },
        { randomUUID: () => 'aaaaaaaa' },
        { randomUUID: () => 42 },
        { randomUUID: () => { throw new Error('boom'); } },
        { get randomUUID() { throw new Error('getter boom'); } },
      ]) {
        Object.defineProperty(globalThis, 'crypto', { value: fake, configurable: true });
        const a = generateRequestId();
        const b = generateRequestId();
        assert.match(a, /^[A-Za-z0-9._-]{8,128}$/);
        assert.notEqual(a, 'aaaaaaaa');
        assert.notEqual(a, b);
        assert.match(requestIdHeaders('bad id!')['x-request-id'], /^[A-Za-z0-9._-]{8,128}$/);
      }
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
    }
  });
});
