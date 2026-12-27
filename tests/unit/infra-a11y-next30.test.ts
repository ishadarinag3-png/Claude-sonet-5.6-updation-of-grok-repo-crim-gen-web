import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next30: WCAG 4.1.3 Status Messages residuals. Audit at c365818
// (174 tsx under app/+components/, excl. app/api): role="status" 40,
// role="alert" 43, aria-live 10 — the convention is well established
// (chamber folder/task feedback even switch alert/status on kind),
// but two residual classes never announce to assistive tech:
// (1) Four visible feedback blocks render conditionally with NO live
//     role at all: JudgmentsPortalClient alertFeedback (save success
//     AND failure), AdvocateDiaryClient matterNotice (matter added),
//     PrecedentLibraryClient savedCardMsg (save success AND failure),
//     ChamberWorkspaceClient tierValidationMsg (kind ok/err, unlike
//     its sibling folder/task feedback in the same file).
// (2) Eight transient confirmations exist only as a 2–3s label/icon
//     swap on the focused button itself (setTimeout-cleared state):
//     LessonDetail savedNote, JudgmentDetail saved, DraftingLab
//     copied + savedDraft, CriminalRoadmap savedStageId,
//     AiChamber savedNotice, DraftingStudio copied,
//     AdvancedLegalTutor copiedSummary. A focused button's name
//     change is not reliably announced, so AT users get no
//     confirmation the save/copy happened. Fix: a persistent
//     sr-only role="status" sibling (the BilingualAudioParityPanel /
//     RevenuePreview pattern) whose text is the exact confirmation
//     copy the button already shows — no new copy, so no PA/HI
//     parity work (JudgmentDetail reuses detail.bookmarked).
// Residuals needing Sim copy / owner call (unchanged from next29):
// target="_blank" new-window warning (40 links, rel correct);
// worded character counters PA/HI; EditableDiagramStudio canvas
// label is English-only.

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (rel === 'app/api') continue;
      out.push(...tsxFiles(rel));
    } else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const FILES = [...tsxFiles('app'), ...tsxFiles('components')];

test('every conditional feedback/message block carries a live role', () => {
  const unannounced: string[] = [];
  let blocks = 0;
  for (const rel of FILES) {
    const src = read(rel);
    for (const m of src.matchAll(/\{(\w*(?:Msg|Notice|Feedback|Message)) && \(/g)) {
      blocks += 1;
      const window = src.slice(m.index, m.index + 400);
      if (!/role=(?:"(?:status|alert)"|\{[^}]*'(?:status|alert)')/.test(window) && !window.includes('aria-live')) {
        unannounced.push(`${rel}: ${m[1]}`);
      }
    }
  }
  assert.equal(blocks, 15, 'feedback block count drifted; re-audit');
  assert.deepEqual(unannounced, [], `feedback blocks with no live role:\n${unannounced.join('\n')}`);
});

test('tier validation feedback switches alert/status on kind like its siblings', () => {
  const src = read('components/chamber/ChamberWorkspaceClient.tsx');
  assert.ok(
    src.includes("role={tierValidationMsg.kind === 'err' ? 'alert' : 'status'}"),
    'tierValidationMsg must announce via alert/status',
  );
});

// Each transient confirmation: [file, exact persistent status span].
const TRANSIENT: [string, string][] = [
  [
    'components/LessonDetailClient.tsx',
    '<span className="sr-only" role="status">{savedNote ? \'Saved to Notebook\' : \'\'}</span>',
  ],
  [
    'components/JudgmentDetailClient.tsx',
    '<span className="sr-only" role="status">{saved ? detail.bookmarked : \'\'}</span>',
  ],
  [
    'components/DraftingLabSection.tsx',
    '<span className="sr-only" role="status">{copied ? \'Copied\' : \'\'}</span>',
  ],
  [
    'components/DraftingLabSection.tsx',
    '<span className="sr-only" role="status">{savedDraft ? \'Saved!\' : \'\'}</span>',
  ],
  [
    'components/CriminalRoadmapSection.tsx',
    '<span className="sr-only" role="status">{savedStageId === activeStage.id ? \'Saved to Notebook\' : \'\'}</span>',
  ],
  [
    'components/AiChamberSection.tsx',
    '<span className="sr-only" role="status">{savedNotice ? \'Saved to Notebook\' : \'\'}</span>',
  ],
  [
    'components/drafting/DraftingStudioClient.tsx',
    '<span className="sr-only" role="status">{copied ? \'Copied Draft\' : \'\'}</span>',
  ],
  [
    'components/tutor/AdvancedLegalTutorPanel.tsx',
    '<span className="sr-only" role="status">{copiedSummary ? \'Copied Summary\' : \'\'}</span>',
  ],
];

test('every transient button-label confirmation also feeds a persistent status region', () => {
  // The setTimeout-cleared confirmation states are exactly these eight.
  let timers = 0;
  for (const rel of FILES) {
    timers += (read(rel).match(/setTimeout\(\(\) => set(?:Saved|Copied)\w*\(/g) ?? []).length;
  }
  assert.equal(timers, 8, 'transient confirmation count drifted; re-audit');
  for (const [rel, span] of TRANSIENT) {
    assert.ok(read(rel).includes(span), `${rel} missing persistent status span: ${span}`);
  }
});

test('status regions are persistent siblings, not inside the button name', () => {
  for (const [rel, span] of TRANSIENT) {
    const src = read(rel);
    const at = src.indexOf(span);
    assert.ok(at !== -1, `${rel} missing ${span}`);
    // The span must not sit between a <button ...> and its </button>:
    // the nearest button boundary before it must be a closing tag.
    const before = src.slice(0, at);
    assert.ok(
      before.lastIndexOf('</button>') > before.lastIndexOf('<button'),
      `${rel}: status span is inside a button`,
    );
  }
});
