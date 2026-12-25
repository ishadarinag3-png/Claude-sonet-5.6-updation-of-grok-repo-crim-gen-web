import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertExternalAiEnabled,
  getGeminiBetaImageClient,
  getGeminiClient,
} from '../../lib/gemini';
import { AiGuardError } from '../../lib/ai-route-guard.server';
import { EXTERNAL_AI_DISABLED_MESSAGE } from '../../lib/external-ai-disabled';
import { resolveFeatureFlags } from '../../lib/staging-readiness.server';

// CLPA_KILL_EXTERNAL_AI must gate the actual provider call path
// (lib/gemini.ts assertExternalAiEnabled), not only staging-readiness
// reporting. No provider call is made here: client construction is
// local, and the key is a dummy.

const ENV_KEYS = [
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_KILL_EXTERNAL_AI',
  'GEMINI_API_KEY',
] as const;

type EnvValues = Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>;

function withEnv(values: EnvValues, run: () => void): void {
  const prior = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of ENV_KEYS) {
      const value = values[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    for (const key of ENV_KEYS) {
      const value = prior.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function assertGateClosed(run: () => void): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof AiGuardError);
    assert.equal(error.status, 503);
    assert.equal(error.message, EXTERNAL_AI_DISABLED_MESSAGE);
    return true;
  });
}

const OPEN = {
  CLPA_EXTERNAL_AI_ENABLED: 'true',
  CLPA_OWNER_LIVE_APPROVAL: 'true',
} as const;

describe('external AI kill switch on the actual AI call path', () => {
  test('kill switch overrides both strict enable flags', () => {
    for (const kill of ['true', 'TRUE', ' true ']) {
      withEnv({ ...OPEN, CLPA_KILL_EXTERNAL_AI: kill }, () =>
        assertGateClosed(() => assertExternalAiEnabled())
      );
    }
  });

  test('invalid kill values fail closed and are never echoed', () => {
    for (const kill of ['yes', '1', 'maybe-secret-value']) {
      withEnv({ ...OPEN, CLPA_KILL_EXTERNAL_AI: kill }, () => {
        assert.throws(
          () => assertExternalAiEnabled(),
          (error: unknown) => {
            assert.ok(error instanceof AiGuardError);
            assert.equal(error.status, 503);
            assert.equal(error.message, EXTERNAL_AI_DISABLED_MESSAGE);
            assert.ok(!error.message.includes(kill));
            return true;
          }
        );
      });
    }
  });

  test('kill switch unset/empty/false does not block the strict-flag gate', () => {
    for (const kill of [undefined, '', 'false', 'FALSE', ' false ']) {
      withEnv({ ...OPEN, CLPA_KILL_EXTERNAL_AI: kill }, () =>
        assert.doesNotThrow(() => assertExternalAiEnabled())
      );
    }
  });

  test('kill switch false alone never opens the gate', () => {
    for (const values of [
      { CLPA_KILL_EXTERNAL_AI: 'false' },
      { CLPA_EXTERNAL_AI_ENABLED: 'true', CLPA_KILL_EXTERNAL_AI: 'false' },
      { CLPA_OWNER_LIVE_APPROVAL: 'true', CLPA_KILL_EXTERNAL_AI: 'false' },
    ]) {
      withEnv(values, () => assertGateClosed(() => assertExternalAiEnabled()));
    }
  });

  test('gate outcome matches resolveFeatureFlags().externalAi.effective', () => {
    const flagValues = [undefined, 'false', 'true', 'TRUE', 'yes'];
    const killValues = [undefined, '', 'false', 'true', 'TRUE', ' true ', 'yes'];
    for (const enabled of flagValues) {
      for (const approval of flagValues) {
        for (const kill of killValues) {
          const expected = resolveFeatureFlags({
            CLPA_EXTERNAL_AI_ENABLED: enabled,
            CLPA_OWNER_LIVE_APPROVAL: approval,
            CLPA_KILL_EXTERNAL_AI: kill,
          }).externalAi.effective;
          withEnv(
            {
              CLPA_EXTERNAL_AI_ENABLED: enabled,
              CLPA_OWNER_LIVE_APPROVAL: approval,
              CLPA_KILL_EXTERNAL_AI: kill,
            },
            () => {
              if (expected) {
                assert.doesNotThrow(() => assertExternalAiEnabled());
              } else {
                assertGateClosed(() => assertExternalAiEnabled());
              }
            }
          );
        }
      }
    }
  });

  test('both client factories fail closed before any key use when killed', () => {
    withEnv(
      {
        ...OPEN,
        CLPA_KILL_EXTERNAL_AI: 'true',
        GEMINI_API_KEY: 'dummy-key-not-a-real-secret',
      },
      () => {
        assertGateClosed(() => getGeminiClient());
        assertGateClosed(() => getGeminiBetaImageClient());
      }
    );
  });
});
