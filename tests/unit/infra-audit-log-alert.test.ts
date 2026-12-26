import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnAuditLogFailure,
  buildAuditLogFailureAlert,
  classifyAuditChainVerificationFailures,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import {
  AuditLogUnavailableError,
  createAuditChain,
  verifyAuditChain,
  verifyAuditCheckpoint,
  createAuditCheckpoint,
} from '../../lib/audit-log.server';
import { GovernanceAuditError } from '../../lib/audit-wire.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// deletion never performed, AUDIT_LOG_POLICY stays preview/unapproved.
// Gap fixed here: audit-log family (lib/audit-log.server.ts,
// lib/audit-log-service.server.ts, lib/audit-wire.server.ts) error
// codes and hash-chain verification failures were absent from ops
// alerting, so a store that cannot be trusted (503, fail-closed),
// a governance append refusal and possible chain tampering were
// indistinguishable (or invisible) to ops. Only allowlisted codes and
// counts may reach an alert — never an actorRef/fingerprint, eventId,
// entityId, summary, metadata or hash. Verification failure strings
// embed event ids, so they are classified into categories and never
// echoed. Unknown/hostile runtime strings bucket as UNCLASSIFIED.

const SECRET = 'secret person@example.com https://example.com/x?y=1';
const HASH_LIKE = 'a'.repeat(64);

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['AUDIT_LOG_STORE_UNAVAILABLE', 'critical'],
  ['GOVERNANCE_AUDIT_UNAVAILABLE', 'critical'],
  ['chain_seq_out_of_order', 'critical'],
  ['chain_duplicate_event_id', 'critical'],
  ['chain_prev_hash_mismatch', 'critical'],
  ['chain_malformed_hash', 'critical'],
  ['chain_entry_hash_mismatch', 'critical'],
  ['chain_backdated_entry', 'critical'],
  ['chain_head_hash_mismatch', 'critical'],
  ['chain_length_mismatch', 'critical'],
  ['chain_checkpoint_hash_mismatch', 'critical'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

function syntheticChain() {
  return createAuditChain([
    {
      eventId: 'evt-synthetic-1',
      occurredAt: '2026-12-26T00:00:00.000Z',
      actorRef: SECRET,
      action: 'owner.gate',
      entityType: 'adminRoute',
      entityId: 'synthetic-entity',
      outcome: 'success',
    },
    {
      eventId: 'evt-synthetic-2',
      occurredAt: '2026-12-26T00:01:00.000Z',
      actorRef: SECRET,
      action: 'owner.gate',
      entityType: 'adminRoute',
      entityId: 'synthetic-entity',
      outcome: 'denied',
    },
  ]);
}

describe('audit log codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildAuditLogFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'audit_log_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `audit-log:audit-log:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks UNCLASSIFIED', () => {
    const alert = buildAuditLogFailureAlert({
      operation: 'governance-append',
      reasonCodes: ['nonsense', 'nonsense', 'AUDIT_LOG_STORE_UNAVAILABLE'],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 2,
      AUDIT_LOG_STORE_UNAVAILABLE: 1,
    });
    assert.ok(alert.dedupeKey?.includes('audit_log_store_unavailable'));
  });

  it('unknown, hostile and non-failure codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [SECRET, HASH_LIKE, 'success', 'denied', 'recorded', '']) {
      const alert = buildAuditLogFailureAlert({ reasonCodes: [raw] });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      assert.ok(!json.includes(HASH_LIKE), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildAuditLogFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
  });

  it('thrown store/governance error codes extracted; message never reaches alert', () => {
    const store = buildAuditLogFailureAlert({
      reasonCodes: [],
      error: new AuditLogUnavailableError(`down ${SECRET}`),
    });
    assert.equal(store.severity, 'critical');
    assert.deepEqual(reasonCounts(store), { AUDIT_LOG_STORE_UNAVAILABLE: 1 });
    assert.ok(!JSON.stringify(store).includes('example.com'));

    const governance = buildAuditLogFailureAlert({
      reasonCodes: [],
      error: new GovernanceAuditError(`refused ${SECRET}`),
    });
    assert.equal(governance.severity, 'critical');
    assert.deepEqual(reasonCounts(governance), {
      GOVERNANCE_AUDIT_UNAVAILABLE: 1,
    });
    assert.ok(!JSON.stringify(governance).includes('example.com'));

    const forged = buildAuditLogFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
  });

  it('real chain verification failures classify by category, ids/hashes never echoed', () => {
    const chain = syntheticChain();
    const tampered = chain.map((entry, i) =>
      i === 1 ? { ...entry, summary: 'tampered' } : entry,
    );
    const verification = verifyAuditChain(tampered);
    assert.equal(verification.ok, false);
    const codes = classifyAuditChainVerificationFailures(verification.failures);
    assert.deepEqual(codes, ['chain_entry_hash_mismatch']);

    const alert = buildAuditLogFailureAlert({
      operation: 'chain-verify',
      reasonCodes: [],
      error: verification,
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { chain_entry_hash_mismatch: 1 });
    const json = JSON.stringify(alert);
    assert.ok(!json.includes('evt-synthetic'));
    assert.ok(!json.includes('example.com'));
    assert.ok(!json.includes(chain[0].entryHash));
    assert.ok(!json.includes(chain[0].actorFingerprint));
  });

  it('head/length/checkpoint mismatches classify distinctly', () => {
    const chain = syntheticChain();
    const head = verifyAuditChain(chain, {
      expectedHeadHash: HASH_LIKE,
      expectedLength: 99,
    });
    assert.deepEqual(
      classifyAuditChainVerificationFailures(head.failures).sort(),
      ['chain_head_hash_mismatch', 'chain_length_mismatch'],
    );

    const checkpoint = createAuditCheckpoint(chain);
    const badCheckpoint = verifyAuditCheckpoint(chain, {
      ...checkpoint,
      checkpointHash: HASH_LIKE,
    });
    assert.ok(
      classifyAuditChainVerificationFailures(badCheckpoint.failures).includes(
        'chain_checkpoint_hash_mismatch',
      ),
    );

    assert.deepEqual(
      classifyAuditChainVerificationFailures([`mystery ${SECRET}`]),
      ['UNCLASSIFIED'],
    );
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['AUDIT_LOG_STORE_UNAVAILABLE'] };
    const first = await alertOnAuditLogFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    assert.equal(first?.record.signal, 'audit_log_failure');
    const second = await alertOnAuditLogFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('no deletion performed'));
  });
});
