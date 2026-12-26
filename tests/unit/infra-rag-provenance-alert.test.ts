import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnRagProvenanceFailure,
  buildRagProvenanceFailureAlert,
  classifyRagProvenanceFailureCode,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import { buildCorpusFreeze } from '../../lib/corpus-freeze.server';
import { verifyRagProvenance } from '../../lib/rag-provenance.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// nothing published/bound, no official-verified badge ever granted.
// Gap fixed here: RAG provenance (lib/rag-provenance.server.ts)
// ProvenanceReasonCode values were absent from ops alerting (9 of 13
// codes unclassified; INVALID_INPUT, PROVIDER_NOT_OFF,
// DUPLICATE_CHUNK_ID and CHUNK_OFFSET_MISMATCH appeared only for
// other subsystems). Only allowlisted codes and counts may reach an
// alert — never a case/chunk id, canonical hash or judgment text.
// Unknown/hostile strings bucket as UNCLASSIFIED.
//
// Severity: quarantine/Level-D, canonical-hash mismatch and identity
// violations (unknown case, level mismatch, duplicate/invalid frozen
// manifest, provider not OFF) are critical; malformed-input style
// codes are the fail-closed verifier working and stay warning.

const SECRET = 'secret person@example.com syn-d-1 CASE-9 ' + 'a'.repeat(64);

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['INVALID_INPUT', 'warning'],
  ['PROVIDER_NOT_OFF', 'critical'],
  ['MANIFEST_INVALID', 'critical'],
  ['DUPLICATE_MANIFEST_CASE_ID', 'critical'],
  ['EMPTY_RETRIEVAL', 'warning'],
  ['MALFORMED_CHUNK', 'warning'],
  ['DUPLICATE_CHUNK_ID', 'warning'],
  ['UNKNOWN_CASE_ID', 'critical'],
  ['LEVEL_MISMATCH', 'critical'],
  ['LEVEL_D_OR_QUARANTINED', 'critical'],
  ['CANONICAL_HASH_MISMATCH', 'critical'],
  ['CHUNK_OFFSET_MISMATCH', 'warning'],
  ['CHUNK_COUNT_EXCEEDED', 'warning'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('RAG provenance codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildRagProvenanceFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'rag_provenance_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `rag-provenance:rag-provenance:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
      assert.equal(classifyRagProvenanceFailureCode(code), code, code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('counted failures keep counts; critical outranks UNCLASSIFIED', () => {
    const alert = buildRagProvenanceFailureAlert({
      operation: 'verify-retrieval',
      reasonCodes: ['nonsense'],
      failures: [
        { code: 'MALFORMED_CHUNK', count: 3 },
        { code: 'LEVEL_D_OR_QUARANTINED', count: 2 },
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 1,
      MALFORMED_CHUNK: 3,
      LEVEL_D_OR_QUARANTINED: 2,
    });
    assert.ok(alert.dedupeKey?.includes('level_d_or_quarantined'));
    assert.ok(alert.message.includes('6 reason(s)'));
  });

  it('unknown and hostile codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [SECRET, 'bound-status', 'rejected-status', 'quarantined-status', '']) {
      const alert = buildRagProvenanceFailureAlert({ reasonCodes: [raw] });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      assert.ok(!json.includes('CASE-9'), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildRagProvenanceFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
    assert.equal(classifyRagProvenanceFailureCode(null), 'UNCLASSIFIED');
    assert.equal(classifyRagProvenanceFailureCode(SECRET), 'UNCLASSIFIED');
  });

  it('hostile failure counts are sanitised, never echoed or looped', () => {
    const alert = buildRagProvenanceFailureAlert({
      reasonCodes: [],
      failures: [
        { code: 'CANONICAL_HASH_MISMATCH', count: SECRET },
        { code: 'MALFORMED_CHUNK', count: -5 },
        { code: 'CHUNK_OFFSET_MISMATCH', count: Number.NaN },
        { code: SECRET, count: 4 },
        null as never,
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      CANONICAL_HASH_MISMATCH: 1,
      MALFORMED_CHUNK: 1,
      CHUNK_OFFSET_MISMATCH: 1,
      UNCLASSIFIED: 5,
    });
    assert.ok(!JSON.stringify(alert).includes('example.com'));
  });

  it('real verifier quarantine / hash-mismatch classify critical', () => {
    const canonB = 'Alpha synthetic passage.';
    const canonD = 'Synthetic quarantined passage SECRET-D-TEXT.';
    const manifest = buildCorpusFreeze({
      corpusId: 'synthetic-provenance-alert-v1',
      frozenAt: '2026-12-26T00:00:00.000Z',
      records: [
        { id: 'syn-b-1', level: 'B', text: canonB, chunkCount: 1 },
        { id: 'syn-d-1', level: 'D', text: canonD, chunkCount: 1 },
      ],
    });
    const quarantined = verifyRagProvenance({
      provider: 'off',
      manifest,
      chunks: [
        {
          chunkId: 'chunk-d-1',
          caseId: 'syn-d-1',
          authenticationLevel: 'D',
          text: canonD,
          canonicalText: canonD,
          charStart: 0,
          charEnd: canonD.length,
        },
      ],
    });
    assert.equal(quarantined.status, 'rejected');
    const alert = buildRagProvenanceFailureAlert({
      reasonCodes: [
        ...quarantined.reasons,
        ...quarantined.chunks.flatMap((c) => c.reasons),
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { LEVEL_D_OR_QUARANTINED: 1 });
    const json = JSON.stringify(alert);
    assert.ok(!json.includes('syn-d-1'));
    assert.ok(!json.includes('SECRET-D-TEXT'));

    const tampered = verifyRagProvenance({
      provider: 'off',
      manifest,
      chunks: [
        {
          chunkId: 'chunk-b-1',
          caseId: 'syn-b-1',
          authenticationLevel: 'B',
          text: 'Alpha synthetic passage!',
          canonicalText: 'Alpha synthetic passage!',
          charStart: 0,
          charEnd: canonB.length,
        },
      ],
    });
    assert.equal(tampered.status, 'rejected');
    const hashAlert = buildRagProvenanceFailureAlert({
      reasonCodes: tampered.chunks.flatMap((c) => c.reasons),
    });
    assert.equal(hashAlert.severity, 'critical');
    assert.deepEqual(reasonCounts(hashAlert), {
      CANONICAL_HASH_MISMATCH: 1,
    });

    const forged = buildRagProvenanceFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['LEVEL_D_OR_QUARANTINED'] };
    const first = await alertOnRagProvenanceFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    assert.equal(first?.record.signal, 'rag_provenance_failure');
    const second = await alertOnRagProvenanceFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('nothing published'));
    assert.ok(sink.records[0].message.includes('Gate 0 stays open'));
    assert.ok(sink.records[0].message.includes('Level A stays 0'));
  });
});
