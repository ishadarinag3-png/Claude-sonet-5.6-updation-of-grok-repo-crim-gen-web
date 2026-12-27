import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Residuals from the next11 audit of components/ + app/ (137 .tsx files):
// the admin governance panels were fixed in 81e2c0b, but the owner admin
// page's three forms (daily judgment, roadmap stage, course module) still
// had 31 sibling visual labels with no htmlFor/id association, so screen
// readers got no accessible name from the label and label clicks did not
// focus the control. The notebook comment editor textarea had no name at
// all, and the precedent source table's per-row "Open" link did not say
// what it opens. No icon-only buttons, img-without-alt, clickable
// div/span, or aria-expanded-without-controls remained.

const ADMIN_FIELDS = [
  'admin-case-title',
  'admin-citation',
  'admin-decision-date',
  'admin-court-name',
  'admin-bench',
  'admin-statutes-text',
  'admin-headnote',
  'admin-headnote-pa',
  'admin-headnote-hi',
  'admin-full-summary',
  'admin-official-source-url',
  'admin-pdf-url',
  'admin-status',
  'admin-selected-stage-code',
  'admin-stage-title',
  'admin-stage-title-pa',
  'admin-stage-title-hi',
  'admin-stage-office',
  'admin-stage-statute-old',
  'admin-stage-statute-new',
  'admin-stage-required-doc',
  'admin-stage-next-action',
  'admin-stage-tip',
  'admin-course-module-num',
  'admin-course-status',
  'admin-course-title',
  'admin-course-title-pa',
  'admin-course-title-hi',
  'admin-course-subject-tag',
  'admin-course-jurisdiction',
  'admin-course-summary',
] as const;

test('owner admin page labels are associated with their controls via htmlFor/id', () => {
  const src = read('components/admin/AdminClient.tsx');
  assert.equal(ADMIN_FIELDS.length, 31);
  for (const id of ADMIN_FIELDS) {
    assert.match(src, new RegExp(`<label htmlFor="${id}"`), `label points at #${id}`);
    assert.match(
      src,
      new RegExp(`<(?:input|select|textarea) id="${id}"`),
      `control carries id="${id}"`,
    );
    assert.equal(
      src.split(`id="${id}"`).length - 1,
      1,
      `id="${id}" is unique in the page`,
    );
  }
  assert.doesNotMatch(
    src,
    /<label className=/,
    'no unassociated sibling label remains on the admin page',
  );
});

test('notebook comment editor textarea is named from the existing i18n heading', () => {
  const src = read('components/notebook/NotebookClient.tsx');
  const textarea = src.slice(src.indexOf('value={editingComment}'));
  assert.ok(textarea.length > 0, 'editing textarea exists');
  const before = src.slice(Math.max(0, src.indexOf('value={editingComment}') - 300));
  assert.match(
    before,
    /<textarea\s+aria-label=\{nb\.learnerCommentHeading\}/,
    'textarea takes its accessible name from the learner-comment heading string (EN/PA/HI)',
  );
});

test('precedent source "Open" link names the source it opens', () => {
  const src = read('components/precedents/PrecedentLibraryClient.tsx');
  assert.match(
    src,
    /aria-label=\{`Open official source: \$\{src\.issuer\}`\}/,
    'per-row link purpose is identifiable out of table context (English-only copy, PA/HI parity for Sim)',
  );
});
