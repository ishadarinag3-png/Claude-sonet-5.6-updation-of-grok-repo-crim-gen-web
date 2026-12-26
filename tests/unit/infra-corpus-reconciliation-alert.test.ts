import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnCorpusReconciliationFailure,
  buildCorpusReconciliationFailureAlert,
  classifyCorpusReconciliationFailureCode,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import { verifyCorpusReconciliation } from '../../lib/corpus-reconciliation.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// nothing published, no official-verified badge ever granted.
// Gap fixed here: corpus reconciliation
// (lib/corpus-reconciliation.server.ts) failure codes were absent
// from ops alerting (16 of 17 codes unclassified; DUPLICATE_CHUNK_ID
// appeared only for other subsystems). Only allowlisted codes and
// counts may reach an alert — never a record/case/chunk id, hash,
// evidence reference or text. Unknown/hostile strings bucket as
// UNCLASSIFIED.

const SECRET = 'secret person@example.com syn-4 CASE-4 ' + 'a'.repeat(64);

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['MALFORMED_INPUT', 'warning'],
  ['NOT_SYNTHETIC', 'critical'],
  ['MALFORMED_RECORD', 'warning'],
  ['DUPLICATE_RECORD_ID', 'warning'],
  ['FETCHED_ARITHMETIC_MISMATCH', 'warning'],
  ['EXTRACTED_LEVEL_D', 'critical'],
  ['QUARANTINED_LEVEL_NOT_D', 'warning'],
  ['LEVEL_A_WITHOUT_OFFICIAL_MATCH_EVIDENCE', 'critical'],
  ['INCONSISTENT_LEVEL_FOR_JUDGMENT', 'warning'],
  ['CONFLICTING_CANONICAL_HASH_FOR_CASE', 'warning'],
  ['QUARANTINE_LEAK', 'critical'],
  ['PUBLISHABLE_UNKNOWN_ID', 'critical'],
  ['PUBLISHABLE_NOT_EXTRACTED', 'critical'],
  ['CHUNK_TEXT_LENGTH_MISSING', 'warning'],
  ['CHUNK_OFFSET_INVALID', 'warning'],
  ['CHUNK_OVERLAP', 'warning'],
  ['DUPLICATE_CHUNK_ID', 'warning'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('corpus reconciliation codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildCorpusReconciliationFailureAlert({
        reasonCodes: [code],
      });
      assert.equal(alert.signal, 'corpus_reconciliation_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `corpus-reconciliation:corpus-reconciliation:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
      assert.equal(classifyCorpusReconciliationFailureCode(code), code, code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('report failures keep their counts; critical outranks UNCLASSIFIED', () => {
    const alert = buildCorpusReconciliationFailureAlert({
      operation: 'verify-manifest',
      reasonCodes: ['nonsense'],
      failures: [
        { code: 'CHUNK_OVERLAP', count: 3 },
        { code: 'QUARANTINE_LEAK', count: 2 },
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 1,
      CHUNK_OVERLAP: 3,
      QUARANTINE_LEAK: 2,
    });
    assert.ok(alert.dedupeKey?.includes('quarantine_leak'));
    assert.ok(alert.message.includes('6 reason(s)'));
  });

  it('unknown and hostile codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [SECRET, 'extracted', 'rejected', 'B', '']) {
      const alert = buildCorpusReconciliationFailureAlert({
        reasonCodes: [raw],
      });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      assert.ok(!json.includes('CASE-4'), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildCorpusReconciliationFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
    assert.equal(classifyCorpusReconciliationFailureCode(null), 'UNCLASSIFIED');
    assert.equal(classifyCorpusReconciliationFailureCode(SECRET), 'UNCLASSIFIED');
  });

  it('hostile failure counts are sanitised, never echoed or looped', () => {
    const alert = buildCorpusReconciliationFailureAlert({
      reasonCodes: [],
      failures: [
        { code: 'QUARANTINE_LEAK', count: SECRET },
        { code: 'CHUNK_OVERLAP', count: -5 },
        { code: 'CHUNK_OFFSET_INVALID', count: Number.NaN },
        { code: SECRET, count: 4 },
        null as never,
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      QUARANTINE_LEAK: 1,
      CHUNK_OVERLAP: 1,
      CHUNK_OFFSET_INVALID: 1,
      UNCLASSIFIED: 5,
    });
    assert.ok(!JSON.stringify(alert).includes('example.com'));
  });

  it('real verifier leak / unevidenced Level A classify critical', () => {
    const leak = verifyCorpusReconciliation({
      synthetic: true,
      fetchedCount: 1,
      records: [
        {
          id: 'syn-4',
          caseId: 'CASE-4',
          disposition: 'quarantined',
          level: 'D',
          canonicalTextHash: 'd'.repeat(64),
        },
      ],
      publishableIds: ['syn-4'],
    });
    assert.equal(leak.ok, false);
    const alert = buildCorpusReconciliationFailureAlert({
      reasonCodes: [],
      failures: leak.failures,
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { QUARANTINE_LEAK: 1 });
    assert.ok(!JSON.stringify(alert).includes('syn-4'));
    assert.ok(!JSON.stringify(alert).includes('CASE-4'));

    const forged = buildCorpusReconciliationFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['QUARANTINE_LEAK'] };
    const first = await alertOnCorpusReconciliationFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    assert.equal(first?.record.signal, 'corpus_reconciliation_failure');
    const second = await alertOnCorpusReconciliationFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('nothing published'));
    assert.ok(sink.records[0].message.includes('Gate 0 stays open'));
    assert.ok(sink.records[0].message.includes('Level A stays 0'));
  });
});
