import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertExternalAiEnabled,
  getGeminiBetaImageClient,
  getGeminiClient,
} from '../../lib/gemini';
import { AiGuardError } from '../../lib/ai-route-guard.server';
import { EXTERNAL_AI_DISABLED_MESSAGE } from '../../lib/external-ai-disabled';
import { resolveCommercialMode } from '../../lib/commercial/plans';

// Owner live approval must gate the actual provider call path
// (lib/gemini.ts), not only resolveCommercialMode(). No provider call
// is made here: client construction is local, and the key is a dummy.

const ENV_KEYS = [
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  // Cleared (undefined) in every case below so an ambient kill switch
  // cannot mask the approval gate; kill behaviour itself is locked in
  // infra-ai-killswitch.test.ts.
  'CLPA_KILL_EXTERNAL_AI',
  'GEMINI_API_KEY',
] as const;

function withEnv(
  values: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>,
  run: () => void
): void {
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

describe('owner live approval gate on the actual AI call path', () => {
  test('enable flag alone never opens the gate (approval absent/false/non-strict)', () => {
    for (const approval of [undefined, 'false', 'yes', '1', 'TRUE', ' true ']) {
      withEnv(
        { CLPA_EXTERNAL_AI_ENABLED: 'true', CLPA_OWNER_LIVE_APPROVAL: approval },
        () => assertGateClosed(() => assertExternalAiEnabled())
      );
    }
  });

  test('approval alone never opens the gate (enable flag absent/false/non-strict)', () => {
    for (const enabled of [undefined, 'false', 'yes', '1', 'TRUE', ' true ']) {
      withEnv(
        { CLPA_EXTERNAL_AI_ENABLED: enabled, CLPA_OWNER_LIVE_APPROVAL: 'true' },
        () => assertGateClosed(() => assertExternalAiEnabled())
      );
    }
  });

  test('both strict flags together open the gate', () => {
    withEnv(
      { CLPA_EXTERNAL_AI_ENABLED: 'true', CLPA_OWNER_LIVE_APPROVAL: 'true' },
      () => assert.doesNotThrow(() => assertExternalAiEnabled())
    );
  });

  test('gate outcome matches resolveCommercialMode across the flag matrix', () => {
    const values = [undefined, 'false', 'true', 'TRUE', 'yes'];
    for (const enabled of values) {
      for (const approval of values) {
        const expected = resolveCommercialMode({
          CLPA_EXTERNAL_AI_ENABLED: enabled,
          CLPA_OWNER_LIVE_APPROVAL: approval,
        }).externalAiEnabled;
        withEnv(
          {
            CLPA_EXTERNAL_AI_ENABLED: enabled,
            CLPA_OWNER_LIVE_APPROVAL: approval,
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
  });

  test('both client factories fail closed before any key use without approval', () => {
    withEnv(
      {
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: undefined,
        GEMINI_API_KEY: 'dummy-key-not-real',
      },
      () => {
        assertGateClosed(() => getGeminiClient());
        assertGateClosed(() => getGeminiBetaImageClient());
      }
    );
  });

  test('both client factories construct locally with both flags (no provider call)', () => {
    withEnv(
      {
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
        GEMINI_API_KEY: 'dummy-key-not-real',
      },
      () => {
        assert.ok(getGeminiClient());
        assert.ok(getGeminiBetaImageClient());
      }
    );
  });

  test('no provider client is constructed outside lib/gemini.ts', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else if (/\.(ts|tsx)$/.test(entry)) {
          const source = readFileSync(path, 'utf8');
          if (source.includes('new GoogleGenAI')) offenders.push(path);
        }
      }
    };
    walk(join(process.cwd(), 'app'));
    walk(join(process.cwd(), 'lib'));
    walk(join(process.cwd(), 'components'));
    assert.deepEqual(offenders, [join(process.cwd(), 'lib', 'gemini.ts')]);
  });
});
