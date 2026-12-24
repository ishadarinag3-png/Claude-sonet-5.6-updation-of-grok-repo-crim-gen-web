import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { register } from '../../instrumentation';
import { ACADEMY_IDENTITY, validateRuntimeEnvironment } from '../../lib/env';
import {
  AiGuardError,
  createResearchPollToken,
  verifyResearchPollToken,
} from '../../lib/ai-route-guard.server';

const firebaseCfg = {
  projectId: ACADEMY_IDENTITY.expectedFirebaseProjectId,
  firestoreDatabaseId: ACADEMY_IDENTITY.expectedFirestoreDatabaseId,
};

/** Run fn with the given env vars set (undefined = deleted), then restore. */
function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const prev = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    prev.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    fn();
  } finally {
    console.warn = originalWarn;
    for (const [key, value] of prev) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const CLEAN = {
  NEXT_PUBLIC_ACADEMY_ID: undefined,
  NEXT_PUBLIC_GEMINI_API_KEY: undefined,
  NEXT_PUBLIC_RESEARCH_TOKEN_SECRET: undefined,
  APP_URL: undefined,
  GEMINI_API_KEY: undefined,
} as const;

describe('env fail-closed wiring (F13/BUG-010, F10, BUG-005)', () => {
  it('instrumentation register() is a no-op outside the nodejs runtime', () => {
    withEnv(
      { ...CLEAN, NEXT_RUNTIME: 'edge', NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'true', RESEARCH_TOKEN_SECRET: undefined },
      () => assert.doesNotThrow(() => register())
    );
  });

  it('register() does not block dev startup when optional vars are absent', () => {
    withEnv(
      { ...CLEAN, NEXT_RUNTIME: 'nodejs', NODE_ENV: 'development', CLPA_EXTERNAL_AI_ENABLED: undefined, RESEARCH_TOKEN_SECRET: undefined },
      () => assert.doesNotThrow(() => register())
    );
  });

  it('register() does not block production preview with external AI off and no secrets', () => {
    withEnv(
      { ...CLEAN, NEXT_RUNTIME: 'nodejs', NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'false', RESEARCH_TOKEN_SECRET: undefined },
      () => assert.doesNotThrow(() => register())
    );
  });

  it('register() fails closed in production when external AI lacks a >=32-char secret, without leaking its value', () => {
    withEnv(
      { ...CLEAN, NEXT_RUNTIME: 'nodejs', NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'true', RESEARCH_TOKEN_SECRET: 'short-secret-value', GEMINI_API_KEY: 'x'.repeat(40) },
      () =>
        assert.throws(
          () => register(),
          (e: unknown) =>
            e instanceof Error &&
            e.message.includes('RESEARCH_TOKEN_SECRET') &&
            !e.message.includes('short-secret-value')
        )
    );
  });

  it('validateRuntimeEnvironment flags a too-short production secret even with AI off, but not an absent one', () => {
    const shortSet = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production',
      CLPA_EXTERNAL_AI_ENABLED: 'false',
      RESEARCH_TOKEN_SECRET: 'x'.repeat(31),
    });
    assert.equal(shortSet.ok, false);
    const absent = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production',
      CLPA_EXTERNAL_AI_ENABLED: 'false',
    });
    assert.equal(absent.ok, true);
    const devShort = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'development',
      RESEARCH_TOKEN_SECRET: 'x'.repeat(16),
    });
    assert.equal(devShort.ok, true);
  });

  it('research token signing fails closed in production with no ephemeral fallback, AI on or off', () => {
    for (const ai of ['true', 'false', undefined] as const) {
      withEnv(
        { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: ai, RESEARCH_TOKEN_SECRET: undefined },
        () =>
          assert.throws(
            () => createResearchPollToken('u1', 'int_1'),
            (e: unknown) => e instanceof AiGuardError && e.status === 503
          )
      );
      withEnv(
        { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: ai, RESEARCH_TOKEN_SECRET: 'x'.repeat(31) },
        () =>
          assert.throws(
            () => createResearchPollToken('u1', 'int_1'),
            (e: unknown) => e instanceof AiGuardError && e.status === 503
          )
      );
    }
  });

  it('research token round-trips in production with a >=32-char secret', () => {
    withEnv(
      { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'false', RESEARCH_TOKEN_SECRET: 'x'.repeat(32) },
      () => {
        const token = createResearchPollToken('u1', 'int_1');
        assert.equal(verifyResearchPollToken(token, 'u1').interactionId, 'int_1');
      }
    );
  });

  it('development fallback is ephemeral-only: absent or short secret still round-trips locally', () => {
    for (const secret of [undefined, 'x'.repeat(16)] as const) {
      withEnv({ NODE_ENV: 'development', RESEARCH_TOKEN_SECRET: secret }, () => {
        const token = createResearchPollToken('u1', 'int_1');
        assert.equal(verifyResearchPollToken(token, 'u1').interactionId, 'int_1');
      });
    }
  });

  it('BUG-005: every integration test honours SMOKE_BASE_URL; INTEGRATION_BASE_URL is never the sole override', () => {
    const dir = join(process.cwd(), 'tests', 'integration');
    const files = readdirSync(dir).filter((f) => f.endsWith('.test.ts'));
    assert.ok(files.length >= 29, `expected >=29 integration files, found ${files.length}`);
    for (const file of files) {
      const src = readFileSync(join(dir, file), 'utf8');
      assert.ok(src.includes('SMOKE_BASE_URL'), `${file} does not read SMOKE_BASE_URL`);
      const integrationIdx = src.indexOf('INTEGRATION_BASE_URL');
      if (integrationIdx !== -1) {
        assert.ok(
          src.indexOf('SMOKE_BASE_URL') < integrationIdx,
          `${file} reads INTEGRATION_BASE_URL before SMOKE_BASE_URL`
        );
      }
    }
    const workflow = readFileSync(join(process.cwd(), '.github', 'workflows', 'clpav4-quality.yml'), 'utf8');
    assert.ok(workflow.includes('SMOKE_BASE_URL'), 'CI workflow does not set SMOKE_BASE_URL');
    assert.ok(!workflow.includes('INTEGRATION_BASE_URL'), 'CI workflow sets INTEGRATION_BASE_URL');
  });
});
