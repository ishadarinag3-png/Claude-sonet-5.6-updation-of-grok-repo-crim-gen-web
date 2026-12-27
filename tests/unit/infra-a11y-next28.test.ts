import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next28: extend the next27 digits-only maxLength counters to the
// remaining 42 admin authoring fields. Verified at c58c228: 54
// maxLength fields total, 12 already counted (next27), remaining
// components/admin/AdminClient.tsx 15, LessonAuthoringPanel 14,
// RevisionGovernancePanel 7, SourceRegistryPanel 5,
// FinalPhaseLabs 1. None of the five files had an existing
// aria-describedby (error or otherwise), so each counter id is the
// sole describedby value; nothing to merge and no error wiring is
// displaced. Counters are digits only ("{length} / {max}"), so no
// new copy and nothing for Sim to sign off, and are not live
// regions, so they do not chatter while typing. The per-revision
// decision note counter id is templated on rev.id; the FinalPhaseLabs
// search counter is a block span beside (not inside) its wrapping
// label, so the digits do not enter the input's accessible name, and
// the submit button keeps its input-row alignment via sm:mb-5.
// target="_blank" audit at c58c228: 40 occurrences, all 40 already
// carry rel="noopener noreferrer" in the same tag (verified by
// tag-level scan); no rel fix needed. The new-window warning copy
// residual stays Sim-blocked and is deliberately not added here.

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const ALL = [...tsxFiles('app'), ...tsxFiles('components')]
  .map((rel) => read(rel))
  .join('\n');

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

const FILES: Array<[string, number]> = [
  ['components/admin/AdminClient.tsx', 15],
  ['components/admin/LessonAuthoringPanel.tsx', 14],
  ['components/admin/RevisionGovernancePanel.tsx', 7],
  ['components/admin/SourceRegistryPanel.tsx', 5],
  ['components/development/FinalPhaseLabs.tsx', 1],
];

// [file, counter id expression, digits-only counter expression]
const COUNTERS: Array<[string, string, string]> = [
  ['components/admin/AdminClient.tsx', 'id="admin-stage-title-count"', '{stageTitle.length} / 200'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-title-pa-count"', '{stageTitlePa.length} / 220'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-title-hi-count"', '{stageTitleHi.length} / 220'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-office-count"', '{stageOffice.length} / 300'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-statute-old-count"', '{stageStatuteOld.length} / 300'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-statute-new-count"', '{stageStatuteNew.length} / 300'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-required-doc-count"', '{stageRequiredDoc.length} / 400'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-next-action-count"', '{stageNextAction.length} / 400'],
  ['components/admin/AdminClient.tsx', 'id="admin-stage-tip-count"', '{stageTip.length} / 1000'],
  ['components/admin/AdminClient.tsx', 'id="admin-course-title-count"', '{courseTitle.length} / 200'],
  ['components/admin/AdminClient.tsx', 'id="admin-course-title-pa-count"', '{courseTitlePa.length} / 240'],
  ['components/admin/AdminClient.tsx', 'id="admin-course-title-hi-count"', '{courseTitleHi.length} / 240'],
  ['components/admin/AdminClient.tsx', 'id="admin-course-subject-tag-count"', '{courseSubjectTag.length} / 100'],
  ['components/admin/AdminClient.tsx', 'id="admin-course-jurisdiction-count"', '{courseJurisdiction.length} / 160'],
  ['components/admin/AdminClient.tsx', 'id="admin-course-summary-count"', '{courseSummary.length} / 2000'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-lesson-title-english-count"', '{title.length} / 220'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-punjabi-gurmukhi-title-count"', '{titlePa.length} / 240'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-hindi-devanagari-title-count"', '{titleHi.length} / 240'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-concise-operational-summary-count"', '{summary.length} / 2000'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-full-practical-lesson-content-english-count"', '{contentEn.length} / 20000'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-punjabi-gurmukhi-content-optional-count"', '{contentPa.length} / 20000'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-hindi-devanagari-content-optional-count"', '{contentHi.length} / 20000'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-who-performs-count"', '{whoPerforms.length} / 400'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-which-office-court-count"', '{whichOffice.length} / 400'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-required-document-s-count"', '{requiredDocument.length} / 400'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-governing-statute-old-new-count"', '{governingStatute.length} / 400'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-next-procedural-step-count"', '{nextStep.length} / 400'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-common-objections-count"', '{commonObjections.length} / 1000'],
  ['components/admin/LessonAuthoringPanel.tsx', 'id="lesson-authoring-practical-remedy-procedure-count"', '{remedyProcedure.length} / 1000'],
  ['components/admin/RevisionGovernancePanel.tsx', 'id="revision-gov-target-record-id-count"', '{targetId.length} / 128'],
  ['components/admin/RevisionGovernancePanel.tsx', 'id="revision-gov-version-label-count"', '{versionLabel.length} / 32'],
  ['components/admin/RevisionGovernancePanel.tsx', 'id="revision-gov-revision-title-count"', '{title.length} / 220'],
  ['components/admin/RevisionGovernancePanel.tsx', 'id="revision-gov-legal-change-summary-count"', '{changeSummary.length} / 3000'],
  ['components/admin/RevisionGovernancePanel.tsx', 'id="revision-gov-authoritative-source-url-india-code-high-court-gazette-count"', '{authoritativeSourceUrl.length} / 600'],
  ['components/admin/RevisionGovernancePanel.tsx', 'id="revision-gov-editorial-reviewer-notes-optional-count"', '{reviewNotes.length} / 2000'],
  ['components/admin/RevisionGovernancePanel.tsx', 'id={`revision-gov-decision-note-count-${rev.id}`}', "{(decisionNoteById[rev.id] ?? '').length} / 400"],
  ['components/admin/SourceRegistryPanel.tsx', 'id="source-reg-issuing-authority-index-name-count"', '{issuer.length} / 200'],
  ['components/admin/SourceRegistryPanel.tsx', 'id="source-reg-jurisdiction-scope-count"', '{jurisdiction.length} / 160'],
  ['components/admin/SourceRegistryPanel.tsx', 'id="source-reg-official-url-count"', '{officialUrl.length} / 600'],
  ['components/admin/SourceRegistryPanel.tsx', 'id="source-reg-permissions-citation-rule-count"', '{permissions.length} / 400'],
  ['components/admin/SourceRegistryPanel.tsx', 'id="source-reg-replacement-history-optional-count"', '{replacementHistory.length} / 1000'],
  ['components/development/FinalPhaseLabs.tsx', 'id="lab-30-query-count"', '{query.length} / 150'],
];

test('remaining maxLength fields are exactly the 42 admin authoring fields', () => {
  assert.equal(COUNTERS.length, 42);
  for (const [file, expected] of FILES) {
    assert.equal(count(read(file), 'maxLength'), expected, file);
    assert.equal(
      COUNTERS.filter(([f]) => f === file).length,
      expected,
      `${file} counter rows`,
    );
  }
});

test('every admin maxLength field exposes a digits-only describedby counter', () => {
  const seen = new Set<string>();
  for (const [file, idExpr, counterExpr] of COUNTERS) {
    const src = read(file);
    assert.ok(!seen.has(idExpr), `duplicate counter ${idExpr}`);
    seen.add(idExpr);
    assert.ok(src.includes(idExpr), `${file} missing counter ${idExpr}`);
    assert.ok(src.includes(counterExpr), `${file} missing ${counterExpr}`);
    const idRef = idExpr.replace(/^id=/, '');
    assert.ok(
      src.includes(`aria-describedby=${idRef}`),
      `${file} counter ${idExpr} not referenced by aria-describedby`,
    );
    const counterLine = src.split('\n').find((line) => line.includes(idExpr));
    assert.ok(counterLine && !counterLine.includes('aria-live'), `${file} counter must not be a live region`);
  }
});

test('all 54 maxLength fields now have a digits-only counter', () => {
  assert.equal(count(ALL, 'maxLength'), 54);
  const counters = ALL.match(/\.length\} \/ \d+/g) ?? [];
  assert.equal(counters.length, 54);
  for (const [file] of FILES) {
    const src = read(file);
    assert.equal((src.match(/\.length\} \/ \d+/g) ?? []).length, count(src, 'maxLength'), file);
  }
});

test('every target=_blank link already carries rel=noopener noreferrer', () => {
  assert.equal(count(ALL, 'target="_blank"'), 40);
  assert.equal(count(ALL, 'rel="noopener noreferrer"'), 40);
  assert.equal(count(ALL, 'rel='), 40);
});
