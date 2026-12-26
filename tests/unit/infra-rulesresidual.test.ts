import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Static residual audit guards (rules UNDEPLOYED; emulator proof still owed
// in CI — local VM has no Java, so no emulator pass is claimed here).
// Scan at 3ecfba7: firestore.rules 38 match blocks, 162 allow statements
// (get/list/create/update/delete x36 + default-deny read/write x1),
// 49 functions, 7 get(/ 4 exists(; storage.rules 2 match, 1 deny allow.
const root = process.cwd();
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const storage = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');

function block(marker: string, src = rules): string {
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `missing ${marker}`);
  const open = src.indexOf('{', start + marker.length);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`unclosed ${marker}`);
}

describe('infra-rulesresidual: counts and catch-alls', () => {
  it('match/allow/op counts are pinned; only documented public lists are if-true', () => {
    assert.equal((rules.match(/^\s*match\s+\S+/gm) ?? []).length, 38);
    const allows = [...rules.matchAll(/allow\s+([^:]+):\s*if\s+([^;]+);/g)];
    assert.equal(allows.length, 162);
    const ops: Record<string, number> = {};
    for (const [, opList] of allows) {
      for (const op of opList.split(',').map((s) => s.trim())) ops[op] = (ops[op] ?? 0) + 1;
    }
    assert.deepEqual(ops, { read: 1, write: 1, get: 36, list: 36, create: 36, update: 36, delete: 36 });
    // The only unconditional allows: default-deny + 2 public-read lists
    // (localityFacts, publicCourtStatuses — intentional public desks).
    assert.deepEqual(
      allows.filter(([, , cond]) => cond.trim() === 'true').map(([, op]) => op.trim()),
      ['list', 'list'],
    );
    assert.match(block('match /localityFacts/{factId}'), /allow list: if true;/);
    assert.match(block('match /publicCourtStatuses/{adapterId}'), /allow list: if true;/);
    assert.equal((storage.match(/allow [^;]+;/g) ?? []).length, 1);
    assert.match(storage, /allow read, write: if false;/);
  });

  it('no recursive functions; get()/exists() cost is capped', () => {
    assert.ok((rules.match(/get\(\//g) ?? []).length <= 7, 'get() count grew — re-audit access-call cost');
    assert.ok((rules.match(/exists\(\//g) ?? []).length <= 4, 'exists() count grew');
    for (const m of rules.matchAll(/function (\w+)\(/g)) {
      const body = block(`function ${m[1]}(`);
      const calls = (body.match(new RegExp(`\\b${m[1]}\\(`, 'g')) ?? []).length;
      assert.equal(calls, 1, `${m[1]} must not call itself (only its declaration)`);
    }
  });

  it('every create/update pins request.time except the 7 owner-only Phase-41 combined writes', () => {
    const unpinned: string[] = [];
    for (const m of rules.matchAll(/allow (create|update)[^;]*;/g)) {
      if (/if false/.test(m[0]) || m[0].includes('request.time')) continue;
      unpinned.push(m[0].slice(0, 90));
    }
    // Owner-only editorial/config collections with client-string reviewedAt;
    // any NEW unpinned write must be added here deliberately, not silently.
    assert.equal(unpinned.length, 7, unpinned.join('\n'));
    assert.ok(unpinned.every((s) => s.startsWith('allow create, update: if isBootstrappedOwner()')));
  });

  it('every delete is owner/admin/bootstrapped/false gated', () => {
    for (const m of rules.matchAll(/allow delete[^;]*;/g)) {
      assert.match(m[0], /isAdmin\(\)|isBootstrappedOwner\(\)|isOwner\(|if false/, m[0].slice(0, 120));
    }
    assert.match(block('match /auditEvents/{eventId}'), /allow delete: if false;/);
    assert.match(block('match /subscriptions/{subscriptionId}'), /allow create, update, delete: if false;/);
  });
});

describe('infra-rulesresidual: URL scheme bounds on stored links', () => {
  it('reporter/delegated/learner URL fields reject javascript:/data: schemes', () => {
    // http(s) only where the app deliberately allows plain-HTTP official
    // portals (governance isSafeHttpUrl); never an unbounded string.
    assert.ok(block('function isOptionalHttpUrl(data, key)').includes("matches('^https?://[^\\\\s]+$')"));
    for (const fn of ['isValidCorrection(data)', 'isValidContentRevision(data)', 'isValidResearchCard(data, userId)']) {
      assert.doesNotMatch(block(`function ${fn}`), /isOptionalString\(data, '(authoritativeSourceUrl|officialSourceUrl)'/, fn);
    }
    assert.match(block('function isValidCorrection(data)'), /isOptionalHttpUrl\(data, 'authoritativeSourceUrl'\)/);
    assert.match(block('function isValidContentRevision(data)'), /isOptionalHttpUrl\(data, 'authoritativeSourceUrl'\)/);
    assert.match(block('function isValidResearchCard(data, userId)'), /isOptionalHttpUrl\(data, 'officialSourceUrl'\)/);
    assert.match(block('function isValidSourceRegistry(data, sourceId)'), /data\.officialUrl\.matches\('\^https\?:/);
  });

  it('intake/court-adapter/public-status URLs are https-only (lib verifyOfficialDestination parity)', () => {
    const intake = block('function isValidIntakeItem(data, intakeId)');
    assert.ok(intake.includes("data.officialSourceUrl.matches('^https://"), 'officialSourceUrl');
    assert.match(intake, /isOptionalHttpsUrl\(data, 'pdfUrl'\)/);
    const adapter = block('function isValidCourtAdapter(data, adapterId)');
    assert.ok(adapter.includes("data.baseUrl.matches('^https://"), 'baseUrl');
    assert.ok(adapter.includes("data.directSearchUrl.matches('^https://"), 'directSearchUrl');
    const status = block('function isValidPublicCourtStatus(data, adapterId)');
    assert.ok(status.includes("data.portalUrl.matches('^https://"), 'portalUrl');
    assert.ok(status.includes("data.directSearchUrl.matches('^https://"), 'directSearchUrl');
  });
});

describe('infra-rulesresidual: citationAlertRules is the one user-writable Phase-41 doc', () => {
  it('strict key allowlist, bounded label/court/record fields, no stuffed claims', () => {
    const v = block('function isValidCitationAlertRule(data, ruleId)');
    assert.match(v, /data\.keys\(\)\.hasOnly\(\[/);
    for (const key of ['id', 'ownerUid', 'targetType', 'watchQuery', 'cadence', 'label', 'courtFilter', 'createdAt', 'updatedAt']) {
      assert.ok(v.includes(`'${key}'`), `allowlist missing ${key}`);
    }
    // Denylist kept as defence-in-depth behind the allowlist.
    for (const key of ['verified', 'levelA', 'badge', 'role', 'isAdmin', 'entitlement']) {
      assert.ok(v.includes(`!('${key}' in data)`), `must forbid ${key}`);
    }
    assert.match(v, /data\.label\.keys\(\)\.hasOnly\(\['en', 'pa', 'hi'\]\)/);
    assert.match(v, /isOptionalString\(data\.label, 'en', 200\)/);
    assert.match(v, /data\.courtFilter in \['phhc', 'supreme-court', 'sangrur-sunam-district', 'all'\]/);
    assert.match(v, /data\.recordType in \['public_bookmark', 'folder_id', 'ui_preference', 'client_note', 'case_file_note'\]/);
    assert.match(v, /containsConfidentialClientData' in data\) \|\| data\.containsConfidentialClientData != true/);
  });

  it('timestamps cannot be backdated; update pins immutable fields; delete needs verified owner', () => {
    const m = block('match /citationAlertRules/{ruleId}');
    assert.match(m, /incoming\(\)\.createdAt == request\.time/);
    assert.match(m, /incoming\(\)\.updatedAt == request\.time/);
    assert.match(m, /affectedKeys\(\)\.hasOnly\(/);
    assert.match(m, /allow delete: if isValidId\(ruleId\) && \(isBootstrappedOwner\(\) \|\| \(isVerifiedUser\(\) && existing\(\)\.ownerUid == request\.auth\.uid\)\);/);
  });
});

describe('infra-rulesresidual: owner-only Phase-41 validators cap key count', () => {
  it('no unbounded extra-field stuffing in owner editorial/config docs', () => {
    for (const fn of [
      'isValidStatutoryMapping(data, mappingId)',
      'isValidVerifiedLegalRecord(data, recordId)',
      'isValidPrecedentRelationship(data, linkId)',
      'isValidLegalUpdate(data, updateId)',
      'isValidPracticeBulletin(data, bulletinId)',
      'isValidChamberConfig(data, configId)',
      'isValidEditorialReview(data, reviewId)',
    ]) {
      assert.match(block(`function ${fn}`), /data\.keys\(\)\.size\(\) <= \d+/, fn);
    }
  });
});

describe('infra-rulesresidual: list element bounds', () => {
  it('bounded string lists check every index up to the cap, not just [0]', () => {
    const helper = block('function isBoundedStringList(list, maxItems, maxLen)');
    for (let i = 0; i <= 9; i++) {
      assert.ok(helper.includes(`list[${i}] is string`), `helper must check index ${i}`);
    }
    assert.match(block('function isValidJudgment(data)'), /isBoundedStringList\(data\.statutes, 10, 160\)/);
    assert.match(block('function isValidIntakeItem(data, intakeId)'), /isBoundedStringList\(data\.statutes, 10, 160\)/);
    assert.match(block('function isValidReaderAlertSubscription(data, userId)'), /isBoundedStringList\(data\.topics, 10, 80\)/);
    assert.match(block('function isValidReaderAlertSubscription(data, userId)'), /isBoundedStringList\(data\.courtTabs, 4, 32\)/);
    // Longer lists (applicableLaw 15, features 30) at least bound element 0 length.
    assert.match(block('function isValidPrecedentRecord(data, precedentId)'), /data\.applicableLaw\[0\]\.size\(\) <= 200/);
    assert.match(block('function isValidPlan(data, planId)'), /data\.features\[0\]\.size\(\) <= 120/);
  });

  it('progress delete requires verified owner (create/update already do) or bootstrapped owner', () => {
    const m = block('match /progress/{lessonId}');
    assert.match(m, /allow delete: if isValidId\(userId\) && isValidId\(lessonId\) && \(\(isVerifiedUser\(\) && isOwner\(userId\)\) \|\| isBootstrappedOwner\(\)\);/);
  });
});
