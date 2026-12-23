import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = path => readFileSync(new URL('../../'+path, import.meta.url), 'utf8');
test('owner status is derived from authenticated caller, never JSON', () => {
  for (const path of ['judgment-search','punjab-legal-updates','punjab-practice-bulletin','precedent-intelligence']) {
    assert.match(source('app/api/'+path+'/route.ts'), /requireSoleOwner/);
  }
  // ownerGate delegates to requireSoleOwner (verified token, never JSON)
  assert.match(source('lib/professional-gate.server.ts'), /requireSoleOwner\(request\)/);
  for (const path of ['verification-audit','release-readiness','legal-verification','statutory-comparison']) {
    assert.match(source('app/api/'+path+'/route.ts'), /ownerGate\(request\)/);
  }
  for (const path of ['drafting-studio','chamber-workspace','advocate-diary','fir-evidence-analysis','court-workflows']) {
    assert.match(source('app/api/'+path+'/route.ts'), /featureGate\(request,/);
  }
});
test('Gemini construction is locked by default', () => {
  const code = source('lib/gemini.ts');
  assert.equal((code.match(/assertExternalAiEnabled\(\);/g)||[]).length,2);
});
test('owner-only review writes and immutable citation alert ownership', () => {
  const rules = source('firestore.rules');
  const review = rules.split('match /editorialReviews/{reviewId}')[1].split('}')[0];
  assert.match(review,/allow create, update: if isBootstrappedOwner\(\)/);
  assert.match(rules,/incoming\(\).ownerUid == existing\(\).ownerUid/);
});
test('bounded JSON request parser authenticates input shape and size', async () => {
  const { readJsonObject } = await import('../../lib/request-body.server.ts');
  const request = body => new Request('https://example.test/',{method:'POST',body,headers:{'content-type':'application/json'}});
  assert.deepEqual(await readJsonObject(request('{"ok":true}')), {ok:true});
  for (const bad of ['null','[]','0','"abc"','{']) {
    await assert.rejects(readJsonObject(request(bad)),error=>error.status===400);
  }
  await assert.rejects(readJsonObject(request('{"long":"123"}'), 5),error=>error.status===413);
});
test('streamed body size enforcement ignores untrusted Content-Length; accepts Unicode', async () => {
  const { readJsonObject, RequestBodyError, bodyTooLargeResponse } = await import('../../lib/request-body.server.ts');
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"data":"'));
      controller.enqueue(new TextEncoder().encode('ਪੰਜਾਬੀ"}'));
      controller.close();
    },
  });
  const req = new Request('https://example.test/', {
    method:'POST', body:stream, duplex:'half', headers:{'content-length':'1','content-type':'application/json'}
  });
  await assert.rejects(readJsonObject(req, 16), error => error.status===413);
  const unicode = new Request('https://example.test/',{method:'POST',body:'{"data":"ਪੰਜਾਬੀ"}',headers:{'content-type':'application/json'}});
  assert.deepEqual(await readJsonObject(unicode), {data:'ਪੰਜਾਬੀ'});
  const response = bodyTooLargeResponse(new RequestBodyError('oversize', 413));
  assert.equal(response.status, 413);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('non-JSON bodies are rejected with 415', async () => {
  const { readJsonObject } = await import('../../lib/request-body.server.ts');
  const req = new Request('https://example.test/',{method:'POST',body:'{"ok":true}',headers:{'content-type':'text/plain'}});
  await assert.rejects(readJsonObject(req), error => error.status===415);
});
test('security headers baseline present in next.config', () => {
  const cfg = source('next.config.ts');
  for (const h of ['X-Frame-Options','Strict-Transport-Security','Content-Security-Policy-Report-Only','X-Content-Type-Options']) assert.match(cfg, new RegExp(h));
});
