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

  it('delegated audit create is scoped by action and entity, owner exempt', () => {
    const audit = block('match /auditEvents/{eventId}');
    const create = audit.slice(audit.indexOf('allow create'));
    assert.ok(create.includes('isBootstrappedOwner()'), 'owner exemption on audit create');
    // Scope check may live in the create clause or a helper; exclude the
    // isValidAuditEvent enum lists so they cannot satisfy this by accident.
    const scoped = rules.replace(block('function isValidAuditEvent(data)'), '');
    assert.match(scoped, /\.action\s*(==|in\b)[^;\n]*'update'/, 'delegated audit action scope');
    assert.match(scoped, /\.entityType\s*(==|in\b)\s*\[[\s\S]*?'sourceRegistry'/, 'delegated audit entity scope');
    assert.doesNotMatch(scoped, /\.action[^\n]*'publish'/, 'publish stays owner-only for delegated audit');
  });

  it('audit sourceUrl must be https when present', () => {
    const validator = block('function isValidAuditEvent(data)');
    assert.ok(validator.includes('sourceUrl'));
    assert.match(validator, /[Hh]ttps/, 'sourceUrl routed through https guard');
    assert.match(rules, /https:\/\//, 'https-only sourceUrl guard');
  });

  it('reporter cannot pre-fill reviewerNotes at correction create, owner update keeps it', () => {
    assert.match(rules, /!\s*\(?\s*['"]reviewerNotes['"]\s+in\b/, 'create-time reviewerNotes ban');
    const corrections = block('match /corrections/{correctionId}');
    const update = corrections.slice(corrections.indexOf('allow update'));
    assert.ok(update.includes('reviewerNotes'), 'owner update may still set reviewerNotes');
    assert.ok(update.includes('isBootstrappedOwner()'), 'correction update stays sole-owner');
  });
});
