import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACADEMY_IDENTITY,
  PUBLIC_ENV_ALLOWLIST,
  findPublicEnvSecretViolations,
  validateRuntimeEnvironment,
} from '../../lib/env';

const firebaseCfg = {
  projectId: ACADEMY_IDENTITY.expectedFirebaseProjectId,
  firestoreDatabaseId: ACADEMY_IDENTITY.expectedFirestoreDatabaseId,
};

describe('generic NEXT_PUBLIC_* secret guard', () => {
  it('allowlists only the two known public academy identifiers', () => {
    assert.deepEqual([...PUBLIC_ENV_ALLOWLIST].sort(), [
      'NEXT_PUBLIC_ACADEMY_ID',
      'NEXT_PUBLIC_ACADEMY_JURISDICTION',
    ]);
    assert.deepEqual(
      findPublicEnvSecretViolations({
        NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
        NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
      }),
      []
    );
  });

  it('rejects secret-shaped public variable names beyond the two hard-coded ones', () => {
    const violations = findPublicEnvSecretViolations({
      NEXT_PUBLIC_STRIPE_SECRET_KEY: 'value-one',
      NEXT_PUBLIC_DB_PASSWORD: 'value-two',
      NEXT_PUBLIC_WEBHOOK_SIGNING_TOKEN: 'value-three',
      NEXT_PUBLIC_SERVICE_ACCOUNT_PRIVATE_KEY: 'value-four',
      NEXT_PUBLIC_SOME_API_KEY: 'value-five',
      NEXT_PUBLIC_CLIENT_CREDENTIAL: 'value-six',
    });
    assert.equal(violations.length, 6);
    for (const name of [
      'NEXT_PUBLIC_STRIPE_SECRET_KEY',
      'NEXT_PUBLIC_DB_PASSWORD',
      'NEXT_PUBLIC_WEBHOOK_SIGNING_TOKEN',
      'NEXT_PUBLIC_SERVICE_ACCOUNT_PRIVATE_KEY',
      'NEXT_PUBLIC_SOME_API_KEY',
      'NEXT_PUBLIC_CLIENT_CREDENTIAL',
    ]) {
      assert.ok(violations.some((v) => v.includes(name)), name);
    }
    // Error text must never echo the secret values themselves.
    for (const value of ['value-one', 'value-two', 'value-three', 'value-four', 'value-five', 'value-six']) {
      assert.ok(!violations.join('\n').includes(value), value);
    }
  });

  it('rejects secret-shaped values even under an innocuous public name', () => {
    const violations = findPublicEnvSecretViolations({
      NEXT_PUBLIC_CONFIG_BLOB: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
      NEXT_PUBLIC_FEATURE_FLAG: 'sk-' + 'a'.repeat(32),
    });
    assert.equal(violations.length, 2);
    assert.ok(!violations.join('\n').includes('sk-'));
  });

  it('ignores empty values and non-public variables', () => {
    assert.deepEqual(
      findPublicEnvSecretViolations({
        NEXT_PUBLIC_STRIPE_SECRET_KEY: '',
        NEXT_PUBLIC_DB_PASSWORD: '   ',
        STRIPE_SECRET_KEY: 'server-side-only',
        GEMINI_API_KEY: 'server-side-only',
      }),
      []
    );
  });

  it('does not flag ordinary public names without secret markers', () => {
    assert.deepEqual(
      findPublicEnvSecretViolations({
        NEXT_PUBLIC_APP_NAME: 'Criminal Law Practice Academy',
        NEXT_PUBLIC_SUPPORT_EMAIL: 'support@example.invalid',
      }),
      []
    );
  });

  it('validateRuntimeEnvironment fails closed on a generic public secret', () => {
    const report = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production',
      NEXT_PUBLIC_PAYMENT_WEBHOOK_SECRET: 'do-not-echo-this',
    });
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.includes('NEXT_PUBLIC_PAYMENT_WEBHOOK_SECRET')));
    assert.ok(!report.errors.join('\n').includes('do-not-echo-this'));
  });

  it('validateRuntimeEnvironment still passes with only allowlisted public vars', () => {
    const report = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'development',
      NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
      NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
    });
    assert.ok(!report.errors.some((e) => e.includes('NEXT_PUBLIC_')));
  });
});
