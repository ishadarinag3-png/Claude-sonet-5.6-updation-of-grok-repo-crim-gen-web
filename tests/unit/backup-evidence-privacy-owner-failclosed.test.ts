import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackupManifest,
  verifyBackupManifest,
  selectBackupsForRetention,
  runSyntheticRestoreDrill,
} from '../../lib/backup-restore.server';
import {
  validateCiEvidence,
  CI_EVIDENCE_REQUIRED_STEPS,
  CI_EVIDENCE_REQUIRED_MARKERS,
} from '../../lib/ci-evidence.server';
import {
  detectConfidentialOrPiiContent,
  evaluateClientStorageWrite,
  safeSetLocalStorageItem,
  buildNonFilingReadyExportText,
} from '../../lib/storage-privacy-guard';
import { featureGate, ownerGate } from '../../lib/professional-gate.server';
import {
  classifyOwnerUidPin,
  evaluateOwnerIdentity,
  ownerAssuranceSummary,
  ownerIdentityConfigFromEnv,
  registerOwnerRevocationChecker,
  verifyOwnerIdentity,
} from '../../lib/owner-identity.server';

const as = <T,>(v: unknown): T => v as T;
const files = [
  { path: 'data/a.json', content: '{"a":1}' },
  { path: 'data/b.json', content: '{"b":2}' },
];

describe('backup-restore fail-closed residuals', () => {
  it('rejects malformed files/options/label/timestamp declarations', () => {
    for (const bad of [null, 'x', [null], [{ path: 1, content: 'x' }], [{ path: 'a.txt', content: 5 }], [{ path: 'a.txt' }]]) {
      assert.throws(() => createBackupManifest(as(bad)), Error, JSON.stringify(bad));
    }
    assert.throws(() => createBackupManifest(files, as(null)));
    assert.throws(() => createBackupManifest(files, as({ label: 42 })));
    assert.throws(() => createBackupManifest(files, { label: '  ' }));
    assert.throws(() => createBackupManifest(files, { label: 'x\ny' }));
    for (const createdAt of ['Dec 26 2026', '2026-02-30T00:00:00Z', '2026-12-26', as<string>(123)]) {
      assert.throws(() => createBackupManifest(files, { createdAt }), Error, String(createdAt));
    }
    for (const path of ['.envrc', '.npmrc', 'keys/id_rsa', 'certs/site.pem', 'certs/site.key', 'a/firebase-adminsdk-x.json', '.ssh/config', 'a/\u0001b.txt', 'C:/windows/x.txt']) {
      assert.throws(() => createBackupManifest([{ path, content: 'x' }]), Error, path);
    }
  });

  it('snapshots flipping path/content getters exactly once', () => {
    let pathReads = 0; let contentReads = 0;
    const flip = {
      get path() { pathReads += 1; return pathReads === 1 ? 'data/ok.txt' : '.env'; },
      get content() { contentReads += 1; return contentReads === 1 ? 'safe' : 'tampered-longer'; },
    };
    const m = createBackupManifest([as(flip)], { createdAt: '2026-12-25T00:00:00.000Z' });
    assert.equal(m.entries[0].path, 'data/ok.txt');
    assert.equal(m.entries[0].bytes, 4);
    const drillFile = { path: 'a.txt', n: 0, get content() { this.n += 1; return this.n <= 2 ? 'orig' : 'EVIL'; } };
    const drill = runSyntheticRestoreDrill([as(drillFile)]);
    assert.equal(drill.ok, true);
    assert.equal(drill.restored['a.txt'], 'orig');
  });

  it('verify refuses bogus version/counts/totals/checksums/duplicates, never throws', () => {
    const m = createBackupManifest(files, { createdAt: '2026-12-25T00:00:00.000Z', label: 'x' });
    const variants: unknown[] = [
      null, 'x', { ...m, version: 2 }, { ...m, version: '1' },
      { ...m, entryCount: 999 }, { ...m, entryCount: '2' }, { ...m, entryCount: Number.NaN },
      { ...m, totalBytes: 0 }, { ...m, totalBytes: '15' }, { ...m, totalBytes: Number.NaN },
      { ...m, manifestSha256: 'zz' }, { ...m, manifestSha256: m.manifestSha256.toUpperCase() },
      { ...m, entries: [...m.entries, m.entries[0]], entryCount: 3 },
      { ...m, entries: m.entries.map((e) => ({ ...e, bytes: String(e.bytes) })) },
      { ...m, entries: m.entries.map((e) => ({ ...e, sha256: 'A'.repeat(64) })) },
      { ...m, entries: 'nope' }, { ...m, createdAt: '2026-02-30T00:00:00Z' },
      { ...m, label: 7 },
    ];
    for (const v of variants) {
      const r = verifyBackupManifest(as(v), files);
      assert.equal(r.ok, false, JSON.stringify(v));
      assert.ok(r.failures.length > 0);
    }
    assert.equal(verifyBackupManifest(m, as(null)).ok, false);
    assert.equal(verifyBackupManifest(m, files).ok, true);
  });

  it('retention refuses malformed records instead of expiring valid backups', () => {
    const good = [
      { id: 'new', createdAt: '2026-12-25T00:00:00.000Z' },
      { id: 'old', createdAt: '2026-12-20T00:00:00.000Z' },
    ];
    assert.deepEqual(selectBackupsForRetention(good, { keepLatest: 1 }).keep.map((b) => b.id), ['new']);
    for (const bad of [null, 'x', [{ id: 'x', createdAt: 'junk' }, ...good], [null, ...good],
      [{ id: 1, createdAt: good[0].createdAt }], [...good, good[0]]]) {
      assert.throws(() => selectBackupsForRetention(as<never[]>(bad), { keepLatest: 1 }), Error, JSON.stringify(bad));
    }
    assert.throws(() => selectBackupsForRetention(good, as(null)));
  });

  it('drill refuses bogus/unknown tamper declarations', () => {
    assert.equal(runSyntheticRestoreDrill(files).ok, true);
    for (const opts of [null, { tamperPath: 42 }, { tamperPath: 'nope.txt' }, { tamperPath: '' }]) {
      const r = runSyntheticRestoreDrill(files, as(opts));
      assert.equal(r.ok, false, JSON.stringify(opts));
      assert.deepEqual(r.restored, {});
    }
  });
});

const HEAD = 'a'.repeat(40);
function validRecord() {
  return {
    commitSha: HEAD,
    workflowName: 'clpav4 quality gates',
    runId: 123,
    runUrl: 'https://example.invalid/actions/runs/123',
    startedAt: '2026-12-25T10:00:00Z',
    completedAt: '2026-12-25T10:30:00Z',
    jobs: [{
      name: 'baseline', conclusion: 'success',
      steps: CI_EVIDENCE_REQUIRED_STEPS.map((name) => ({ name, conclusion: 'success' })),
    }],
    rulesSuite: { pass: 10, fail: 0, skipped: 0 },
    markers: [...CI_EVIDENCE_REQUIRED_MARKERS],
  };
}
const exp = { expectedHeadSha: HEAD, now: '2026-12-25T11:00:00Z', maxAgeMs: 3600_000 };

describe('ci-evidence fail-closed residuals', () => {
  it('accepts the well-formed record', () => {
    assert.equal(validateCiEvidence(validRecord(), exp).proofAccepted, true);
  });
  it('refuses impossible dates, bogus numeric timestamps and huge freshness windows', () => {
    const r1 = validRecord(); r1.completedAt = '2026-02-30T10:30:00Z';
    assert.equal(validateCiEvidence(r1, exp).proofAccepted, false);
    for (const now of [Number.NaN, -5, 1.5, 'junk', 9e15]) {
      assert.equal(validateCiEvidence(validRecord(), as({ ...exp, now })).proofAccepted, false, String(now));
    }
    const stale = validRecord();
    stale.startedAt = '2020-01-01T00:00:00Z'; stale.completedAt = '2020-01-01T01:00:00Z';
    assert.equal(validateCiEvidence(stale, { ...exp, maxAgeMs: 1e15 }).proofAccepted, false);
    assert.equal(validateCiEvidence(validRecord(), { ...exp, maxAgeMs: 1e15 }).proofAccepted, false);
  });
  it('snapshots flipping job/step names and never echoes unsafe names', () => {
    const r = validRecord();
    let reads = 0;
    const job = { conclusion: 'success', steps: r.jobs[0].steps,
      get name() { reads += 1; return reads === 1 ? 'baseline' : 'evil'; } };
    r.jobs = [as(job)];
    const out = validateCiEvidence(r, exp);
    assert.equal(out.proofAccepted, true); // single snapshot is the declared name
    const r2 = validRecord();
    r2.jobs = [{ name: 'baseline', conclusion: 'failure', steps: r2.jobs[0].steps },
      { name: 'secret-token-value-1234567890 with spaces!!', conclusion: 'failure', steps: [] }];
    const out2 = validateCiEvidence(r2, exp);
    assert.equal(out2.proofAccepted, false);
    assert.ok(!out2.reasons.join(' ').includes('secret-token-value'), out2.reasons.join(','));
    const r3 = validRecord();
    r3.jobs[0].steps = [...r3.jobs[0].steps, { name: 'Lint', conclusion: 'success' }];
    assert.equal(validateCiEvidence(r3, exp).proofAccepted, false, 'duplicate step');
    const throwing = { get commitSha() { throw new Error('boom'); } };
    assert.equal(validateCiEvidence(throwing, exp).proofAccepted, false);
  });
});

describe('storage-privacy-guard fail-closed residuals', () => {
  it('bogus kind and truthy-string encryption never allow persistence', () => {
    for (const input of [
      { key: 'k', value: 'note', dataKind: 'public', isEncrypted: false },
      { key: 'k', value: 'note', dataKind: 'client_note', isEncrypted: 'false' },
      { key: 'k', value: 'note', dataKind: 'client_note', isEncrypted: 'yes' },
      { key: 'k', value: 'note', dataKind: 'client_note', isEncrypted: 1 },
      { key: 'k', value: 42, dataKind: 'ui_preference' },
      { key: '', value: 'en', dataKind: 'ui_preference' },
      { key: 'k\u0001', value: 'en', dataKind: 'ui_preference' },
      { key: 'client-9876543210', value: 'en', dataKind: 'ui_preference' },
      null, 'x',
    ]) {
      assert.equal(evaluateClientStorageWrite(as(input)).allowed, false, JSON.stringify(input));
    }
    assert.equal(evaluateClientStorageWrite({ key: 'k', value: 'en', dataKind: 'ui_preference' }).allowed, true);
    assert.equal(evaluateClientStorageWrite({ key: 'k', value: 'note', dataKind: 'client_note', isEncrypted: true }).allowed, true);
  });
  it('detects spaced/hyphenated identifiers and PAN; non-string fails closed', () => {
    for (const text of ['call 98765 43210', 'aadhaar 1234-5678-9012', 'PAN ABCDE1234F', '+91 98765 43210']) {
      assert.equal(detectConfidentialOrPiiContent(text).hasConfidentialOrPii, true, text);
    }
    assert.equal(detectConfidentialOrPiiContent(as(null)).hasConfidentialOrPii, true);
    assert.equal(detectConfidentialOrPiiContent('theme dark, page 12').hasConfidentialOrPii, false);
  });
  it('safeSet writes only the snapshotted checked value', () => {
    const store = new Map<string, string>();
    let reads = 0;
    const input = { key: 'k', dataKind: 'ui_preference' as const,
      storage: { setItem: (k: string, v: string) => { store.set(k, v); } },
      get value() { reads += 1; return reads === 1 ? 'en' : 'confidential 9876543210'; } };
    const r = safeSetLocalStorageItem(as(input));
    assert.equal(r.persisted, true);
    assert.equal(store.get('k'), 'en');
    const bogus = safeSetLocalStorageItem(as({ key: 'k', value: 'en', dataKind: 'ui_preference', storage: 'nope' }));
    assert.equal(bogus.persisted, false);
  });
  it('export text stays non-filing on malformed declarations', () => {
    for (const input of [null, { itemId: 1, title: {}, body: 42, editorialStage: 'verified ' }]) {
      const r = buildNonFilingReadyExportText(as(input));
      assert.equal(r.readiness.filingReady, false);
      assert.match(r.text, /Filing Ready: false/);
    }
  });
});

describe('professional-gate fail-closed residuals', () => {
  it('bogus feature kind is denied, malformed request denied', async () => {
    const req = new Request('http://localhost/api/x', { method: 'POST' });
    assert.ok((await featureGate(req, as('bogus.feature')))?.status ?? 0 >= 400);
    assert.ok(((await featureGate(as(null), 'drafting.studio'))?.status ?? 0) >= 400);
    assert.ok(((await ownerGate(as(null)))?.status ?? 0) >= 400);
    assert.ok(((await ownerGate(as({ method: 42, headers: { get: () => null } })))?.status ?? 0) >= 400);
  });
});

const owner = {
  uid: 'owner-uid-1', email: 'owner@example.com', emailVerified: true,
  authTimeSeconds: 1_700_000_000, ownerClaim: true, secondFactor: 'phone',
};
const cfg = { ownerEmail: owner.email, ownerUid: 'owner-uid-1' };
const now = 1_700_000_600;

describe('owner-identity fail-closed residuals', () => {
  it('well-formed owner still passes', () => {
    assert.equal(evaluateOwnerIdentity(owner, cfg, { production: true, nowSeconds: now }).isOwner, true);
  });
  it('malformed uid/email declarations never make an owner', () => {
    for (const [caller, config] of [
      [{ ...owner, email: '' }, { ownerEmail: '' }],
      [{ ...owner, email: 'not-an-email' }, { ownerEmail: 'not-an-email' }],
      [{ ...owner, email: 42 }, cfg],
      [{ ...owner, uid: '' }, { ownerEmail: owner.email }],
      [{ ...owner, uid: 'x' }, { ownerEmail: owner.email }],
      [{ ...owner, uid: 42 }, { ownerEmail: owner.email }],
      [null, cfg], [owner, null], [owner, { ownerEmail: 42 }],
    ] as const) {
      assert.equal(evaluateOwnerIdentity(as(caller), as(config), { production: false, nowSeconds: now }).isOwner, false,
        JSON.stringify(caller));
    }
    assert.equal(classifyOwnerUidPin(as(42)).status, 'malformed');
    assert.equal(classifyOwnerUidPin(as({ trim: () => 'owner-uid-1' })).status, 'malformed');
  });
  it('truthy-string flags are enforced, not waived; bogus production fails closed', () => {
    const noMfa = { ...owner, secondFactor: undefined };
    assert.equal(evaluateOwnerIdentity(as(noMfa), as({ ...cfg, requireMfa: 'true' }),
      { production: true, nowSeconds: now }).isOwner, false);
    assert.equal(evaluateOwnerIdentity(owner, as({ ...cfg, requireAppCheck: 'true' }),
      { production: true, nowSeconds: now }).isOwner, false);
    assert.equal(evaluateOwnerIdentity({ ...owner, secondFactor: ' ' },
      { ...cfg, requireMfa: true }, { production: true, nowSeconds: now }).isOwner, false);
    assert.equal(evaluateOwnerIdentity({ ...owner, secondFactor: 'password' },
      { ...cfg, requireMfa: true }, { production: true, nowSeconds: now }).isOwner, false);
    // omitted production inherits a production process
    const prev = process.env.NODE_ENV;
    (process.env as Record<string,string|undefined>).NODE_ENV = 'production';
    try {
      assert.equal(evaluateOwnerIdentity(owner, { ownerEmail: owner.email }, as({ nowSeconds: now })).isOwner, false);
      assert.equal(ownerAssuranceSummary(cfg, as({})).production, true);
    } finally { (process.env as Record<string,string|undefined>).NODE_ENV = prev; }
    assert.equal(evaluateOwnerIdentity(owner, { ownerEmail: owner.email },
      as({ production: 'false', nowSeconds: now })).isOwner, false);
  });
  it('NaN/string clock and bogus auth times cannot revive stale auth', () => {
    const staleCfg = { ...cfg, maxAuthAgeSeconds: 300 };
    for (const nowSeconds of [Number.NaN, 'x', Number.POSITIVE_INFINITY, -1, 1.5]) {
      assert.equal(evaluateOwnerIdentity(owner, staleCfg, as({ production: true, nowSeconds })).isOwner, false, String(nowSeconds));
    }
    for (const authTimeSeconds of [0, -99, 1.5, '1700000000']) {
      const r = evaluateOwnerIdentity(as({ ...owner, authTimeSeconds }), cfg, { production: true, nowSeconds: now });
      assert.equal(r.isOwner, false, String(authTimeSeconds));
      assert.equal(r.evidence.authFresh, false);
    }
    for (const maxAuthAgeSeconds of [Number.NaN, '300', 0, -5, 1.5, 999_999]) {
      assert.equal(evaluateOwnerIdentity(owner, as({ ...cfg, maxAuthAgeSeconds }),
        { production: true, nowSeconds: now }).isOwner, false, String(maxAuthAgeSeconds));
    }
  });
  it('flipping caller/config getters are snapshotted', () => {
    let uidReads = 0;
    const caller = { ...owner, get uid() { uidReads += 1; return uidReads === 1 ? 'owner-uid-1' : 'attacker-1'; } };
    const r = evaluateOwnerIdentity(as(caller), cfg, { production: true, nowSeconds: now });
    assert.equal(r.isOwner, true);
    assert.equal(r.evidence.uidPinned, true);
  });
  it('revocation result must strictly declare not-revoked with sane checked-at', async () => {
    const rcfg = { ...cfg, requireRevocationCheck: true };
    for (const result of [{}, { revoked: 0 }, { revoked: 'false' }, null,
      { revoked: false, checkedAtSeconds: 'x' }, { revoked: false, checkedAtSeconds: now - 99999 }]) {
      const r = await verifyOwnerIdentity(owner, rcfg,
        { production: true, nowSeconds: now, revocationChecker: as(async () => result) });
      assert.equal(r.isOwner, false, JSON.stringify(result));
    }
    const ok = await verifyOwnerIdentity(owner, rcfg,
      { production: true, nowSeconds: now, revocationChecker: async () => ({ revoked: false, checkedAtSeconds: now }) });
    assert.equal(ok.isOwner, true);
    assert.throws(() => registerOwnerRevocationChecker(as('nope')));
    registerOwnerRevocationChecker(undefined);
  });
  it('env config: bogus-typed values fail closed, never waive', () => {
    const c = ownerIdentityConfigFromEnv(as({
      CLPA_OWNER_UID: 42, CLPA_OWNER_REQUIRE_CLAIM: true,
      CLPA_OWNER_REQUIRE_MFA: false, CLPA_OWNER_REQUIRE_APP_CHECK: 'yes',
      CLPA_OWNER_MAX_AUTH_AGE_SECONDS: '0x10',
    }), owner.email);
    assert.equal(c.requireOwnerClaim, true);
    assert.notEqual(c.requireMfa, false);
    assert.equal(classifyOwnerUidPin(c.ownerUid).status, 'malformed');
    assert.equal(evaluateOwnerIdentity(owner, c, { production: true, nowSeconds: now }).isOwner, false);
    const malformed = ownerIdentityConfigFromEnv(as(null), owner.email);
    assert.equal(evaluateOwnerIdentity(owner, malformed, { production: true, nowSeconds: now }).isOwner, false);
  });
});
