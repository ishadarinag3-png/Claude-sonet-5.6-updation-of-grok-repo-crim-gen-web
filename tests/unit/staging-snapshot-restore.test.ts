import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStagingReadiness } from '../../lib/staging-readiness.server';
import {
  buildIndexSnapshotManifest,
  type IndexSnapshotEntryInput,
  type IndexSnapshotManifest,
} from '../../lib/search/index-snapshot.server';

// Optional snapshot-restore dry-run planner input, wired fail-closed
// into staging readiness. Synthetic hashes/counts only: no judgment
// text, ids or PII. An authorised dry-run plan performs no restore,
// indexing stays OFF, Gate 0 stays open (Level A 0), and staging /
// deployment / commercial readiness are never granted by a plan.

const NOW = new Date('2026-12-26T03:00:00Z');

const goodStaging = {
  NODE_ENV: 'production',
  CLPA_DEPLOYMENT_ENV: 'staging',
  APP_URL: 'https://staging.example.invalid',
  NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
  NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
  CLPA_COMMERCIAL_MODE: 'preview',
  CLPA_PAYMENTS_ENABLED: 'false',
  CLPA_OWNER_LIVE_APPROVAL: 'false',
  CLPA_EXTERNAL_AI_ENABLED: 'false',
  CLPA_HTTPS_PRODUCTION: 'true',
  CLPA_TRUST_PROXY_HEADERS: 'false',
  CLPA_OWNER_UID: 'owner-uid-not-echoed',
  CLPA_OBSERVABILITY_PROVIDER: 'off',
  CLPA_KILL_EXTERNAL_AI: 'false',
  CLPA_KILL_PAYMENTS: 'false',
  CLPA_KILL_UPLOADS: 'false',
  CLPA_KILL_SEARCH: 'false',
};

const H = (c: string) => c.repeat(64);
function entry(over: Partial<IndexSnapshotEntryInput> = {}): IndexSnapshotEntryInput {
  return { level: 'B', chunkCount: 3, contentHash: H('a'), indexed: true, ...over };
}
interface Side { manifest: IndexSnapshotManifest; entries: IndexSnapshotEntryInput[] }
function side(
  entries: IndexSnapshotEntryInput[],
  over: Partial<Parameters<typeof buildIndexSnapshotManifest>[0]> = {},
): Side {
  return {
    entries,
    manifest: buildIndexSnapshotManifest({
      corpusVersion: 'synthetic-corpus-v2',
      createdAt: '2026-12-20T10:00:00.000Z',
      entries,
      ...over,
    }),
  };
}
function validPlanInput(over: Record<string, unknown> = {}): Record<string, unknown> {
  const current = side(
    [
      entry(),
      entry({ level: 'C', chunkCount: 2, contentHash: H('b') }),
      entry({ chunkCount: 1, contentHash: H('c') }),
      entry({ chunkCount: 4, contentHash: H('d') }),
    ],
    { createdAt: '2026-12-24T10:00:00.000Z' },
  );
  const target = side([
    entry(),
    entry({ level: 'C', chunkCount: 2, contentHash: H('b') }),
    entry({ level: 'C', chunkCount: 4, contentHash: H('d') }),
    entry({ chunkCount: 5, contentHash: H('e') }),
    entry({ level: 'C', chunkCount: 1, contentHash: H('f') }),
  ]);
  return {
    mode: 'dry_run',
    current,
    target,
    expectedCorpusVersion: 'synthetic-corpus-v2',
    currentSchemaVersion: 1,
    now: '2026-12-25T10:00:00.000Z',
    maxAgeMs: 30 * 24 * 3600 * 1000,
    batchSize: 2,
    maxBatches: 10,
    ...over,
  };
}

function withPlan(snapshotRestorePlan: unknown) {
  return evaluateStagingReadiness(goodStaging, NOW, { snapshotRestorePlan } as never);
}
function restoreCheck(r: ReturnType<typeof evaluateStagingReadiness>) {
  const check = r.checklist.find((c) => c.id === 'search-index-snapshot-restore-dry-run');
  assert.ok(check, 'search-index-snapshot-restore-dry-run check present');
  return check;
}
function assertNoEcho(r: unknown) {
  const json = JSON.stringify(r);
  for (const c of 'abcdef') assert.ok(!json.includes(H(c)), 'entry hash not echoed');
  assert.ok(!json.includes('synthetic-corpus'), 'corpus identifier not echoed');
  assert.ok(!json.includes('owner-uid-not-echoed'), 'owner uid not echoed');
}

describe('staging readiness snapshot restore dry-run plan input (optional, fail-closed)', () => {
  test('absent plan input leaves existing behaviour unchanged', () => {
    const absent = evaluateStagingReadiness(goodStaging, NOW);
    assert.deepEqual(evaluateStagingReadiness(goodStaging, NOW, {}), absent);
    assert.deepEqual(
      evaluateStagingReadiness(goodStaging, NOW, { snapshotRestorePlan: undefined }),
      absent,
    );
    assert.ok(!absent.checklist.some((c) => c.id === 'search-index-snapshot-restore-dry-run'));
    assert.equal(absent.deploymentAuthorized, false);
    assert.equal(absent.commercialReady, false);
  });

  test('unknown options follow the existing pattern: extra keys and null options are ignored', () => {
    const absent = evaluateStagingReadiness(goodStaging, NOW);
    assert.deepEqual(
      evaluateStagingReadiness(goodStaging, NOW, { somethingElse: 'x' } as never),
      absent,
    );
    assert.deepEqual(evaluateStagingReadiness(goodStaging, NOW, null as never), absent);
  });

  test('authorised dry-run plan is counts/status only and never passes or marks staging ready', () => {
    const absent = evaluateStagingReadiness(goodStaging, NOW);
    const r = withPlan(validPlanInput());
    const check = restoreCheck(r);
    // Not 'pass': a plan is not a restore. Execution stays an owner
    // decision behind Gate 0, hence 'blocked-owner' (existing vocab).
    assert.equal(check.status, 'blocked-owner');
    assert.match(check.evidence, /planned_dry_run/);
    assert.match(check.evidence, /operations=4/);
    assert.match(check.evidence, /addRecords=2/);
    assert.match(check.evidence, /removeRecords=1/);
    assert.match(check.evidence, /keepRecords=2/);
    assert.match(check.evidence, /levelChangeRecords=1/);
    assert.match(check.evidence, /currentRecords=4/);
    assert.match(check.evidence, /targetRecords=5/);
    assert.match(check.evidence, /batchCount=2/);
    assert.match(check.evidence, /restorePerformed=false/);
    assert.match(check.evidence, /rollbackPerformed=false/);
    assert.match(check.evidence, /indexingEnabled=false/);
    assert.match(check.evidence, /gate0=open/i);
    assert.match(check.evidence, /does not mark staging ready/i);
    // No readiness is granted by a plan.
    assert.equal(r.deploymentAuthorized, false);
    assert.equal(r.commercialReady, false);
    assert.equal(r.configReady, absent.configReady);
    assert.ok(r.checklist.some((c) => c.id === 'gate0-source-legality' && c.status === 'blocked-owner'));
    assert.ok(r.checklist.some((c) => c.id === 'owner-deployment-decision' && c.status === 'blocked-owner'));
    assert.ok(r.checklist.some(
      (c) => c.id === 'firestore-rules-emulator-proof' && c.status === 'blocked-owner',
    ));
    // Every other check and the flags are unchanged.
    assert.deepEqual(
      r.checklist.filter((c) => c.id !== 'search-index-snapshot-restore-dry-run'),
      absent.checklist,
    );
    assert.deepEqual(r.flags, absent.flags);
    assertNoEcho(r);
  });

  test('refused plan (live mode) fails that check closed with reason codes only', () => {
    const r = withPlan(validPlanInput({ mode: 'live' }));
    const check = restoreCheck(r);
    assert.equal(check.status, 'fail');
    assert.match(check.evidence, /refused/);
    assert.ok(check.evidence.includes('live_mode_refused'));
    assert.match(check.evidence, /restorePerformed=false/);
    assert.match(check.evidence, /indexingEnabled=false/);
    assert.match(check.evidence, /gate0=open/i);
    assert.equal(r.configReady, false);
    assert.equal(r.deploymentAuthorized, false);
    assert.equal(r.commercialReady, false);
    assertNoEcho(r);
  });

  test('batch-bound refusal fails closed but still shows the counts that exceeded it', () => {
    const r = withPlan(validPlanInput({ batchSize: 1, maxBatches: 3 }));
    const check = restoreCheck(r);
    assert.equal(check.status, 'fail');
    assert.ok(check.evidence.includes('batch_bound_exceeded'));
    assert.match(check.evidence, /operations=4/);
    assert.match(check.evidence, /batchCount=4/);
    assert.match(check.evidence, /restorePerformed=false/);
    assert.equal(r.configReady, false);
    assertNoEcho(r);
  });

  test('malformed supplied input fails closed, never throws, never echoes values', () => {
    const secret = 'SECRET-JUDGMENT-TEXT-12345';
    for (const snapshotRestorePlan of [
      null,
      'restore it, trust me',
      42,
      [],
      {},
      { mode: 'dry_run' },
      { ...validPlanInput(), extra: secret },
      { ...validPlanInput(), batchSize: 0 },
      { ...validPlanInput(), expectedCorpusVersion: secret },
    ]) {
      let r: ReturnType<typeof evaluateStagingReadiness> | undefined;
      assert.doesNotThrow(() => {
        r = withPlan(snapshotRestorePlan);
      });
      assert.ok(r);
      assert.equal(restoreCheck(r).status, 'fail');
      assert.equal(r.configReady, false);
      assert.equal(r.deploymentAuthorized, false);
      assert.ok(!JSON.stringify(r).includes(secret), 'secret never echoed');
      assertNoEcho(r);
    }
  });

  test('target with Level D entries is refused through staging, not planned in', () => {
    const target = side([
      entry(),
      entry({ level: 'D', chunkCount: 5, contentHash: H('c'), indexed: false }),
    ]);
    const r = withPlan(validPlanInput({ target }));
    const check = restoreCheck(r);
    assert.equal(check.status, 'fail');
    assert.ok(check.evidence.includes('target_level_d_present'));
    assert.equal(r.configReady, false);
    assertNoEcho(r);
  });
});
