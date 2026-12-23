import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync('lib/release-readiness-gate.ts','utf8');
for (const id of ['gate-5-firestore-rules','gate-6-original-preservation','gate-7-punjab-bilingual','gate-9-owner-entitlement-tiers']) {
  test(id + ' cannot certify production readiness from an unconditional pass', () => {
    const gate = source.slice(source.indexOf("id: '"+id+"'")).split(/\n    \},/)[0];
    assert.match(gate, /status: 'hold_pending_owner_signoff'/);
    assert.match(gate, /blocking: true/);
  });
}
