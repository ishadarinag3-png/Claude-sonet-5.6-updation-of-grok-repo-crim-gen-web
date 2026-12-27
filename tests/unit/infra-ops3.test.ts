import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redactForLogging } from '../../lib/observability.server';
import { jsonNoStore } from '../../lib/ai-route-guard.server';
import { auth, handleFirestoreError, OperationType } from '../../lib/firebase';

// infra-ops3 (staging/ops residual): log/error PII + secret-shape
// redaction, and the no-store response helper must not be defeatable
// by caller-supplied headers. Payments/external AI stay OFF; nothing
// here claims commercial readiness.

describe('infra-ops3 observability redaction shapes', () => {
  it('redacts provider secret shapes that use underscores/prefixes', () => {
    const samples = [
      'stripe sk_live_51H7exampleSecretValue123',
      'stripe rk_test_51H7exampleSecretValue123',
      'webhook whsec_exampleSecretValue123456',
      'razorpay rzp_live_exampleSecret123',
      'google ' + 'AI' + 'zaSyExampleKeyValue1234567890abc',
      'aws ' + 'AK' + 'IAIOSFODNN7EXAMPLE',
      'aws ' + 'AS' + 'IAIOSFODNN7EXAMPLE',
      'Authorization: Basic dXNlcjpwYXNzd29yZA==',
    ];
    for (const sample of samples) {
      const out = redactForLogging(sample) as string;
      assert.ok(out.includes('[redacted]'), sample);
      assert.ok(!/sk_live|rk_test|whsec_|rzp_live|AIza|AKIA|ASIA|dXNlcj/.test(out), out);
    }
  });

  it('redacts Indian PAN and UPI handles in free text', () => {
    const out = redactForLogging(
      'pan ABCDE1234F paid via advocate.name@okhdfcbank ref 123'
    ) as string;
    assert.ok(!out.includes('ABCDE1234F'), out);
    assert.ok(!out.includes('advocate.name@okhdfcbank'), out);
    // Ordinary legal prose / citations survive.
    const prose = redactForLogging('Section 482 CrPC, (2024) 3 SCC 123') as string;
    assert.equal(prose, 'Section 482 CrPC, (2024) 3 SCC 123');
  });
});

describe('infra-ops3 jsonNoStore cannot be overridden', () => {
  it('caller Cache-Control (any case) never replaces no-store', () => {
    const attempts: Record<string, string>[] = [
      { 'Cache-Control': 'public, max-age=3600' },
      { 'cache-control': 'public, s-maxage=3600' },
      { 'CACHE-CONTROL': 'public' },
    ];
    for (const headers of attempts) {
      const res = jsonNoStore({ ok: true }, { status: 200, headers });
      assert.equal(res.headers.get('cache-control'), 'no-store', JSON.stringify(headers));
    }
    // Non-cache caller headers still pass through.
    const res = jsonNoStore(
      { code: 'METHOD_NOT_ALLOWED' },
      { status: 405, headers: { Allow: 'POST' } }
    );
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });
});

describe('infra-ops3 Firestore error info carries no PII', () => {
  it('redacts uid/email/provider email and user-scoped paths in log + throw', () => {
    const descriptor = Object.getOwnPropertyDescriptor(auth, 'currentUser');
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      value: {
        uid: 'uid-secret-123',
        email: 'advocate@example.com',
        emailVerified: true,
        isAnonymous: false,
        tenantId: 'tenant-1',
        providerData: [{ providerId: 'google.com', email: 'advocate@example.com' }],
      },
    });
    const logged: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => logged.push(args.map(String).join(' '));
    try {
      let thrown = '';
      try {
        handleFirestoreError(
          new Error('denied for advocate@example.com'),
          OperationType.GET,
          'users/uid-secret-123/notes/note-1'
        );
      } catch (e) {
        thrown = (e as Error).message;
      }
      const parsed = JSON.parse(thrown);
      assert.equal(parsed.operationType, 'get');
      assert.ok(!thrown.includes('uid-secret-123'), thrown);
      assert.ok(!thrown.includes('advocate@example.com'), thrown);
      assert.ok(!thrown.includes('tenant-1'), thrown);
      assert.equal(parsed.path, 'users/[redacted]/notes/note-1');
      assert.equal(parsed.authInfo.userId, null);
      assert.equal(parsed.authInfo.email, null);
      assert.equal(parsed.authInfo.emailVerified, true);
      assert.deepEqual(parsed.authInfo.providerInfo, [
        { providerId: 'google.com', email: null },
      ]);
      assert.equal(logged.length, 1);
      assert.ok(!logged[0].includes('uid-secret-123'), logged[0]);
      assert.ok(!logged[0].includes('advocate@example.com'), logged[0]);
    } finally {
      console.error = originalError;
      if (descriptor) Object.defineProperty(auth, 'currentUser', descriptor);
      else delete (auth as { currentUser?: unknown }).currentUser;
    }
  });

  it('keeps non-user paths and plain messages intact', () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      let thrown = '';
      try {
        handleFirestoreError(new Error('denied'), OperationType.GET, 'courses/x');
      } catch (e) {
        thrown = (e as Error).message;
      }
      const parsed = JSON.parse(thrown);
      assert.equal(parsed.error, 'denied');
      assert.equal(parsed.path, 'courses/x');
    } finally {
      console.error = originalError;
    }
  });
});
