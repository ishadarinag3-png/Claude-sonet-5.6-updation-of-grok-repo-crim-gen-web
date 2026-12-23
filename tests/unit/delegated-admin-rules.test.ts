import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');

function block(marker: string): string {
  const start = rules.indexOf(marker);
  assert.ok(start >= 0, `missing ${marker}`);
  const open = rules.indexOf('{', start + marker.length);
  let depth = 0;
  for (let i = open; i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    if (rules[i] === '}' && --depth === 0) return rules.slice(start, i + 1);
  }
  throw new Error(`unclosed ${marker}`);
}

describe('delegated-admin least privilege', () => {
  it('private learner data is learner-owner only, never delegated-admin', () => {
    for (const marker of ['match /notes/{noteId}', 'match /progress/{lessonId}', 'match /practiceAttempts/{attemptId}', 'match /readerAlertSubscriptions/{userId}']) {
      assert.ok(!block(marker).includes('isAdmin()'), marker);
    }
    const users = block('match /users/{userId}');
    assert.match(users, /allow list: if isBootstrappedOwner\(\);/);
  });

  it('court adapter and public status writes are sole-owner only', () => {
    for (const marker of ['match /courtAdapters/{adapterId}', 'match /publicCourtStatuses/{adapterId}']) {
      const b = block(marker);
      assert.ok(!b.includes('isAdmin()'), marker);
      assert.ok(b.includes('isBootstrappedOwner()'), marker);
    }
  });

  it('audit log reads and corrections are sole-owner, audit remains append-only', () => {
    const audit = block('match /auditEvents/{eventId}');
    assert.match(audit, /allow get:.*isBootstrappedOwner/);
    assert.match(audit, /allow list: if isBootstrappedOwner/);
    assert.match(audit, /allow update: if false/);
    assert.match(audit, /allow delete: if false/);
    assert.ok(!block('match /corrections/{correctionId}').includes('isAdmin()'));
  });

  it('source registry delegated writes are draft-only and delete is sole-owner', () => {
    const b = block('match /sourceRegistry/{sourceId}');
    assert.ok(b.includes("incoming().status == 'draft'"));
    assert.match(b, /allow delete:.*isBootstrappedOwner/);
  });
});
