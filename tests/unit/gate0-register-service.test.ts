import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasGate0Register,
  Gate0RegisterPersistenceError,
  InMemoryGate0RegisterCasBackend,
  type Gate0RegisterRecord,
  type Gate0SourceEntry,
} from '../../lib/gate0-register-persistence.server';
import { GATE0_CLEARED_STATUS } from '../../lib/gate0-register.server';
import {
  GATE0_REGISTER_SERVICE_POLICY,
  Gate0RegisterService,
  createGate0RegisterService,
  type Gate0RegisterServicePersistence,
} from '../../lib/gate0-register-service.server';

// Interface-only service tests. Every fixture is synthetic with opaque
// source ids: the service creates no clearance and clears no source,
// Gate 0 remains open, Level A remains 0, payments/external AI remain
// OFF and Firestore rules remain undeployed. A stored `Cleared` entry
// is only a claim that passed the register validator's
// shape/consistency checks; gate0Closed and launchReady stay
// literally false in every output. Outputs are counts/status/reason
// codes only: source ids, evidence references and hashes never leave.

const SECRET_MARKER = 'counsel-secret-ref-marker';
const SHA = 'a'.repeat(64);

function completeEvidence(): Record<string, unknown> {
  return {
    termsCaptureRef: 'evidence/opaque-1/terms-capture',
    termsSha256: SHA,
    robotsTxtPosition: 'recorded: no disallow for the permitted method',
    capturedAt: '2026-12-26T02:40:00Z',
    capturedByRef: 'capturer-ref-1',
    simReviewRef: 'sim-review-ref-1',
    permittedMethod: 'manual',
    rateLimit: 'recorded: manual capture only, no automated rate',
    redistributionPosition: 'recorded position text',
    privacyDuties: 'recorded anonymisation duties text',
    writtenPermission: { required: true, reference: 'permission-ref-1' },
  };
}

function blockedEntry(): Gate0SourceEntry {
  return { sourceId: 'G0-SRC-001', status: 'Blocked pending terms/reuse review' };
}

function clearedEntry(): Gate0SourceEntry {
  return {
    sourceId: 'G0-SRC-001',
    status: GATE0_CLEARED_STATUS,
    evidence: completeEvidence(),
    counselSignOffRef: SECRET_MARKER,
    ownerSignOffRef: 'owner-signoff-ref-1',
  } as unknown as Gate0SourceEntry;
}

function makeService(options: { maxAttempts?: number; requireDurable?: boolean } = {}) {
  const backend = new InMemoryGate0RegisterCasBackend();
  const persistence = new CasGate0Register(backend);
  const service = createGate0RegisterService({ persistence, ...options });
  return { backend, persistence, service };
}

function assertNoLeak(value: unknown): void {
  const text = JSON.stringify(value);
  assert.ok(!text.includes('G0-SRC'), 'must not echo source ids');
  assert.ok(!text.includes(SECRET_MARKER), 'must not echo sign-off refs');
  assert.ok(!text.includes(SHA), 'must not echo hashes');
  assert.ok(!text.includes('evidence/opaque'), 'must not echo evidence refs');
}

describe('gate0 register service construction', () => {
  it('requires injected persistence; there is no default/live fallback', () => {
    for (const options of [{}, { persistence: null }, { persistence: { kind: 'in-memory', durable: false } }]) {
      assert.throws(
        () => new Gate0RegisterService(options as never),
        (err: unknown) =>
          err instanceof Gate0RegisterPersistenceError && err.code === 'UNAVAILABLE',
      );
    }
  });

  it('refuses kind/durable mismatch and requireDurable on volatile state', () => {
    const { persistence } = makeService();
    const mismatched: Gate0RegisterServicePersistence = {
      kind: 'durable',
      durable: false,
      loadState: () => persistence.loadState(),
      save: (record, version) => persistence.save(record, version),
    };
    assert.throws(
      () => new Gate0RegisterService({ persistence: mismatched }),
      (err: unknown) =>
        err instanceof Gate0RegisterPersistenceError && err.code === 'UNAVAILABLE',
    );
    assert.throws(
      () => makeService({ requireDurable: true }),
      (err: unknown) =>
        err instanceof Gate0RegisterPersistenceError && err.code === 'UNAVAILABLE',
    );
  });

  it('accepts requireDurable with a durable-declared persistence', () => {
    const inner = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    const service = createGate0RegisterService({
      requireDurable: true,
      persistence: {
        kind: 'durable',
        durable: true,
        loadState: () => inner.loadState(),
        save: (record, version) => inner.save(record, version),
      },
    });
    assert.equal(service.kind, 'durable');
    assert.equal(service.durable, true);
  });

  it('bounds injected CAS attempts', () => {
    for (const maxAttempts of [0, -1, 1.5, 11, Number.NaN]) {
      assert.throws(
        () => makeService({ maxAttempts }),
        (err: unknown) =>
          err instanceof Gate0RegisterPersistenceError && err.code === 'INVALID_INPUT',
      );
    }
    assert.equal(makeService({ maxAttempts: 1 }).service.maxAttempts, 1);
    assert.equal(makeService().service.maxAttempts, 3);
  });

  it('exposes an interface-only policy and no delete/clear path', () => {
    const { service } = makeService();
    assert.equal(service.kind, 'in-memory');
    assert.equal(service.durable, false);
    assert.equal(GATE0_REGISTER_SERVICE_POLICY.liveBackendWired, false);
    assert.equal(GATE0_REGISTER_SERVICE_POLICY.routeWired, false);
    assert.equal(GATE0_REGISTER_SERVICE_POLICY.deletionEnabled, false);
    assert.equal(GATE0_REGISTER_SERVICE_POLICY.gate0Closed, false);
    assert.equal(GATE0_REGISTER_SERVICE_POLICY.launchReady, false);
    assert.ok(Object.isFrozen(GATE0_REGISTER_SERVICE_POLICY));
    for (const name of ['delete', 'remove', 'clear', 'reset', 'clearSource', 'closeGate']) {
      assert.equal(name in service, false, name);
    }
  });
});

describe('gate0 register service summary', () => {
  it('absent record is zero counts, nothing fabricated, gate open', async () => {
    const { service } = makeService();
    const summary = await service.summary();
    assert.equal(summary.present, false);
    assert.equal(summary.version, null);
    assert.equal(summary.total, 0);
    assert.equal(summary.clearedClaimed, 0);
    assert.equal(summary.withCompleteEvidence, 0);
    assert.equal(summary.withCounselSignOff, 0);
    assert.ok(Object.values(summary.byStatus).every((n) => n === 0));
    assert.equal(summary.gate0Closed, false);
    assert.equal(summary.launchReady, false);
    assert.equal(summary.deletionPerformed, false);
    assert.ok(Object.isFrozen(summary));
    assert.ok(Object.isFrozen(summary.byStatus));
  });

  it('stored register summarises as counts/status only, no ids/refs/hashes', async () => {
    const { persistence, service } = makeService();
    await persistence.save(
      { sources: [clearedEntry(), { sourceId: 'G0-SRC-002', status: 'Deferred' }] } as Gate0RegisterRecord,
      null,
    );
    const summary = await service.summary();
    assert.equal(summary.present, true);
    assert.equal(summary.version, 1);
    assert.equal(summary.total, 2);
    assert.equal(summary.clearedClaimed, 1);
    assert.equal(summary.withCompleteEvidence, 1);
    assert.equal(summary.withCounselSignOff, 1);
    assert.equal(summary.byStatus[GATE0_CLEARED_STATUS], 1);
    assert.equal(summary.byStatus.Deferred, 1);
    // Even a Cleared claim closes nothing through this service.
    assert.equal(summary.gate0Closed, false);
    assert.equal(summary.launchReady, false);
    assertNoLeak(summary);
  });
});

describe('gate0 register service recordSource', () => {
  it('records a first source into an absent register, then adds preserving it', async () => {
    const { service } = makeService();
    const first = await service.recordSource(blockedEntry());
    assert.equal(first.ok, true);
    if (!first.ok) assert.fail('expected recorded');
    assert.equal(first.outcome, 'recorded');
    assert.equal(first.version, 1);
    assert.equal(first.attempts, 1);
    assert.equal(first.summary.total, 1);
    assert.equal(first.gate0Closed, false);
    assert.equal(first.launchReady, false);
    assert.equal(first.deletionPerformed, false);
    assert.ok(Object.isFrozen(first));
    assertNoLeak(first);

    const second = await service.recordSource({ sourceId: 'G0-SRC-002', status: 'Deferred' });
    assert.equal(second.ok, true);
    if (!second.ok) assert.fail('expected recorded');
    assert.equal(second.version, 2);
    assert.equal(second.summary.total, 2);
    assert.equal(second.summary.byStatus['Blocked pending terms/reuse review'], 1);
    assert.equal(second.summary.byStatus.Deferred, 1);
  });

  it('progresses an existing source status in place without duplicating it', async () => {
    const { service } = makeService();
    await service.recordSource(blockedEntry());
    const progressed = await service.recordSource({
      sourceId: 'G0-SRC-001',
      status: 'Blocked pending reuse review',
    });
    assert.equal(progressed.ok, true);
    if (!progressed.ok) assert.fail('expected recorded');
    assert.equal(progressed.summary.total, 1);
    assert.equal(progressed.summary.byStatus['Blocked pending reuse review'], 1);
  });

  it('rejects a Cleared claim without evidence/sign-offs and writes nothing', async () => {
    const { service } = makeService();
    const result = await service.recordSource({
      sourceId: 'G0-SRC-001',
      status: GATE0_CLEARED_STATUS,
    });
    assert.equal(result.ok, false);
    if (result.ok) assert.fail('expected rejected');
    assert.equal(result.outcome, 'rejected');
    assert.ok(result.reasons.includes('cleared-without-evidence'));
    assert.ok(result.reasons.includes('cleared-without-counsel-sign-off'));
    assert.ok(result.reasons.includes('cleared-without-owner-sign-off'));
    assert.equal(result.summary.present, false);
    assert.equal(result.summary.total, 0);
    assert.equal(result.gate0Closed, false);
    assert.equal(result.launchReady, false);
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.reasons));
    assertNoLeak(result);
    assert.equal((await service.summary()).present, false);
  });

  it('rejects unknown fields and malformed entries with reason codes only', async () => {
    const { service } = makeService();
    const unknown = await service.recordSource({
      ...blockedEntry(),
      note: SECRET_MARKER,
    } as never);
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.ok(unknown.reasons.includes('unknown-field'));
    assertNoLeak(unknown);

    const malformed = await service.recordSource(null as never);
    assert.equal(malformed.ok, false);
    if (!malformed.ok) assert.ok(malformed.reasons.length > 0);
    assert.equal((await service.summary()).present, false);
  });

  it('refuses regressing a Cleared claim or dropping recorded evidence', async () => {
    const { service } = makeService();
    const recorded = await service.recordSource(clearedEntry());
    assert.equal(recorded.ok, true);

    const regressed = await service.recordSource(blockedEntry());
    assert.equal(regressed.ok, false);
    if (!regressed.ok) assert.ok(regressed.reasons.includes('monotonic-preservation'));

    const summary = await service.summary();
    assert.equal(summary.version, 1);
    assert.equal(summary.clearedClaimed, 1);
    assert.equal(summary.withCompleteEvidence, 1);
    assert.equal(summary.gate0Closed, false);
    assertNoLeak(regressed);
  });

  it('caller mutation after recording cannot alter the stored entry', async () => {
    const { persistence, service } = makeService();
    const entry = clearedEntry() as unknown as Record<string, unknown>;
    await service.recordSource(entry as never);
    (entry.evidence as Record<string, unknown>).termsCaptureRef = 'evidence/mutated';
    entry.counselSignOffRef = 'mutated-ref';
    const loaded = await persistence.loadState();
    assert.ok(loaded);
    assert.equal(loaded.record.sources[0].counselSignOffRef, SECRET_MARKER);
    assert.equal(
      loaded.record.sources[0].evidence?.termsCaptureRef,
      'evidence/opaque-1/terms-capture',
    );
  });
});

describe('gate0 register service concurrency and backend failure', () => {
  it('retries on version conflict only, preserving a concurrent source', async () => {
    const inner = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    let saveCalls = 0;
    const persistence: Gate0RegisterServicePersistence = {
      kind: 'in-memory',
      durable: false,
      loadState: () => inner.loadState(),
      save: async (record, version) => {
        saveCalls += 1;
        if (saveCalls === 1) {
          // A concurrent writer lands first; our CAS then conflicts.
          await inner.save(
            { sources: [{ sourceId: 'G0-SRC-009', status: 'Deferred' }] } as Gate0RegisterRecord,
            null,
          );
          throw new Gate0RegisterPersistenceError('VERSION_CONFLICT', 'conflict');
        }
        return inner.save(record, version);
      },
    };
    const service = createGate0RegisterService({ persistence });
    const result = await service.recordSource(blockedEntry());
    assert.equal(result.ok, true);
    if (!result.ok) assert.fail('expected recorded after retry');
    assert.equal(result.attempts, 2);
    assert.equal(result.summary.total, 2);
    assert.equal(result.summary.byStatus.Deferred, 1);
    assertNoLeak(result);
  });

  it('exhausted conflicts reject with version-conflict and claim nothing recorded', async () => {
    const inner = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    let saveCalls = 0;
    const service = createGate0RegisterService({
      maxAttempts: 2,
      persistence: {
        kind: 'in-memory',
        durable: false,
        loadState: () => inner.loadState(),
        save: async () => {
          saveCalls += 1;
          throw new Gate0RegisterPersistenceError('VERSION_CONFLICT', 'conflict');
        },
      },
    });
    const result = await service.recordSource(blockedEntry());
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.deepEqual([...result.reasons], ['version-conflict']);
      assert.equal(result.attempts, 2);
      assert.equal(result.summary.present, false);
    }
    assert.equal(saveCalls, 2);
    assert.equal(await inner.loadState(), null);
  });

  it('wraps backend load errors without leaking ids/refs/hashes, no retry', async () => {
    let loadCalls = 0;
    const service = createGate0RegisterService({
      persistence: {
        kind: 'in-memory',
        durable: false,
        loadState: async () => {
          loadCalls += 1;
          throw new Error(`backend exploded for G0-SRC-001 ${SECRET_MARKER} ${SHA}`);
        },
        save: async () => {
          throw new Error('unreachable');
        },
      },
    });
    await assert.rejects(
      service.summary(),
      (err: unknown) => {
        assert.ok(err instanceof Gate0RegisterPersistenceError);
        assert.equal((err as Gate0RegisterPersistenceError).code, 'UNAVAILABLE');
        assertNoLeak((err as Error).message);
        return true;
      },
    );
    assert.equal(loadCalls, 1);
  });

  it('wraps backend save errors without leaking and does not retry non-conflicts', async () => {
    const inner = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    let saveCalls = 0;
    const service = createGate0RegisterService({
      persistence: {
        kind: 'in-memory',
        durable: false,
        loadState: () => inner.loadState(),
        save: async () => {
          saveCalls += 1;
          throw new Error(`write failed G0-SRC-001 ${SECRET_MARKER} ${SHA}`);
        },
      },
    });
    await assert.rejects(
      service.recordSource(blockedEntry()),
      (err: unknown) => {
        assert.ok(err instanceof Gate0RegisterPersistenceError);
        assert.equal((err as Gate0RegisterPersistenceError).code, 'UNAVAILABLE');
        assertNoLeak((err as Error).message);
        return true;
      },
    );
    assert.equal(saveCalls, 1);
    assert.equal(await inner.loadState(), null);
  });

  it('re-wraps persistence errors preserving code but sanitising the message', async () => {
    const service = createGate0RegisterService({
      persistence: {
        kind: 'in-memory',
        durable: false,
        loadState: async () => {
          throw new Gate0RegisterPersistenceError(
            'CORRUPT_RECORD',
            `corrupt G0-SRC-001 ${SECRET_MARKER} ${SHA}`,
          );
        },
        save: async () => {
          throw new Error('unreachable');
        },
      },
    });
    await assert.rejects(
      service.summary(),
      (err: unknown) => {
        assert.ok(err instanceof Gate0RegisterPersistenceError);
        assert.equal((err as Gate0RegisterPersistenceError).code, 'CORRUPT_RECORD');
        assertNoLeak((err as Error).message);
        return true;
      },
    );
  });

  it('fails closed on a loaded state claiming a closed gate or invalid sources', async () => {
    for (const loaded of [
      {
        version: 1,
        record: { sources: [blockedEntry()] },
        summary: {},
        gate0Closed: true,
        launchReady: false,
      },
      {
        version: 1,
        record: { sources: [{ sourceId: 'G0-SRC-001', status: 'Cleared' }] },
        summary: {},
        gate0Closed: false,
        launchReady: false,
      },
      { version: 0, record: { sources: [blockedEntry()] }, gate0Closed: false, launchReady: false },
    ]) {
      const service = createGate0RegisterService({
        persistence: {
          kind: 'in-memory',
          durable: false,
          loadState: async () => loaded as never,
          save: async () => {
            throw new Error('unreachable');
          },
        },
      });
      await assert.rejects(
        service.summary(),
        (err: unknown) =>
          err instanceof Gate0RegisterPersistenceError && err.code === 'CORRUPT_RECORD',
      );
    }
  });

  it('fails closed on an invalid save result from persistence', async () => {
    const inner = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    const service = createGate0RegisterService({
      persistence: {
        kind: 'in-memory',
        durable: false,
        loadState: () => inner.loadState(),
        save: async () =>
          ({
            status: 'saved',
            version: 1,
            summary: {},
            gate0Closed: true,
            launchReady: false,
            deletionPerformed: false,
          }) as never,
      },
    });
    await assert.rejects(
      service.recordSource(blockedEntry()),
      (err: unknown) =>
        err instanceof Gate0RegisterPersistenceError && err.code === 'UNAVAILABLE',
    );
  });
});
