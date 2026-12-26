import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { groundingSourcesStep } from '@/lib/grounding-sources';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

describe('Deep-research step/status i18n (monkey/infra-deepresearch-i18n 2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded step/status strings', () => {
    assert.deepEqual(getUiStrings('en').deepResearch, {
      liveStepsHeading: 'Live Research Steps',
      statusRunning: 'running',
      statusCompleted: 'completed',
      statusFailed: 'failed',
      steps: {
        submitting: 'Submitting research query to server...',
        agentStarted: 'Autonomous Deep Research task started in your verified chamber session.',
        planningQueries: 'Planning multi-step statutory & judicial verification queries...',
        agentInProgress:
          'Autonomous Deep Research in progress ({count} research stages completed)...',
        parsedScope:
          'Parsed Indian criminal statutory scope & 01 July 2024 transitional boundary',
        queriedWeb: 'Queried live web search for statutory text and official judicial rulings',
        sourcesReceivedOne:
          'Received {count} provider-returned source reference (not independently verified)',
        sourcesReceivedMany:
          'Received {count} provider-returned source references (not independently verified)',
        synthesizedMemo:
          'Synthesized structured chamber memorandum with verification checklist',
      },
    });
  });

  test('EN templates render exactly the strings the server/client produced before', () => {
    const steps = getUiStrings('en').deepResearch.steps;
    assert.equal(
      steps.sourcesReceivedOne.replace('{count}', '1'),
      groundingSourcesStep(1),
    );
    assert.equal(
      steps.sourcesReceivedMany.replace('{count}', '7'),
      groundingSourcesStep(7),
    );
    assert.equal(
      steps.agentInProgress.replace('{count}', '3'),
      'Autonomous Deep Research in progress (3 research stages completed)...',
    );
  });

  test('new keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').deepResearch, 'deepResearch'));
    assert.equal(en.size, 13);
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = new Map(flatten(getUiStrings(locale).deepResearch, 'deepResearch'));
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
        // Count templates must keep the placeholder in every language.
        if (en.get(key)?.includes('{count}')) {
          assert.ok(value.includes('{count}'), `${locale}.${key} lost {count}`);
        }
      }
    }
  });

  test('whole ui-strings key parity EN = PA = HI', () => {
    const enKeys = flatten(getUiStrings('en')).map(([k]) => k).sort();
    for (const locale of ['pa', 'hi'] as const) {
      assert.deepEqual(flatten(getUiStrings(locale)).map(([k]) => k).sort(), enKeys, `${locale} parity`);
    }
  });

  test('bilingual mode falls back to EN strings (existing getUiStrings behaviour)', () => {
    assert.equal(getUiStrings('bilingual'), getUiStrings('en'));
  });

  test('client renders steps/status from ui-strings with English fallback for unknown steps', () => {
    const text = source('components/AiChamberSection.tsx');
    for (const hardcoded of [
      "'Submitting research query to server...'",
      "'Autonomous Deep Research task started in your verified chamber session.'",
      "'Planning multi-step statutory & judicial verification queries...'",
      'Autonomous Deep Research in progress (${',
      'Live Research Steps',
    ]) {
      assert.ok(!text.includes(hardcoded), `AiChamberSection still hardcodes: ${hardcoded}`);
    }
    assert.match(text, /strings\.deepResearch/);
    // Server step codes are mapped to localised templates; unknown/missing
    // codes fall back to the server-provided English step text.
    assert.match(text, /data\.stepCodes/);
    assert.match(text, /fallback/);
  });

  test('server keeps English steps and adds additive stepCodes (incl. sources count)', () => {
    const text = source('app/api/ai/deep-research/route.ts');
    assert.match(text, /groundingSourcesStep\(sources\.length\)/);
    assert.match(text, /stepCodes:/);
    assert.match(text, /code: 'sourcesReceived', count: sources\.length/);
    for (const code of ['parsedScope', 'queriedWeb', 'synthesizedMemo']) {
      assert.ok(text.includes(`'${code}'`), `route missing step code ${code}`);
    }
  });
});
