import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('admin page does not statically import 1MB legal-data or tab panels', () => {
  const page = read('components/admin/AdminClient.tsx');
  assert.ok(!/from '@\/lib\/legal-data'/.test(page), 'static legal-data import pulls full lesson corpus');
  assert.match(page, /ACADEMY_COURSE_METADATA/);
  assert.match(page, /from '@\/lib\/course-metadata'/);
  assert.match(page, /CRIMINAL_CASE_ROADMAP/);
  assert.match(page, /from '@\/lib\/roadmap-data'/);
  for (const panel of [
    'LessonAuthoringPanel',
    'RevisionGovernancePanel',
    'AuditLogPanel',
    'LocalityGovernancePanel',
    'SourceRegistryPanel',
    'PrecedentGovernancePanel',
    'DailyIntakePanel',
    'OwnerPlan',
    'AdvancedReview',
  ]) {
    assert.ok(
      !new RegExp(`^import \\{[^}]*${panel}`).test(page) &&
        !new RegExp(`^import \\{${panel}\\}`).test(page),
      `${panel} static import`,
    );
    assert.ok(page.includes(`components/admin/${panel}`), `${panel} dynamic target present`);
  }
  assert.match(page, /next\/dynamic/);
});

test('roadmap data module is standalone and legal-data re-exports it', () => {
  const roadmap = read('lib/roadmap-data.ts');
  assert.match(roadmap, /export const CRIMINAL_CASE_ROADMAP/);
  assert.match(roadmap, /export interface RoadmapStageItem/);
  assert.ok(!/ACADEMY_COURSES|DRAFTING_TEMPLATES/.test(roadmap));
  const legal = read('lib/legal-data.ts');
  assert.match(legal, /export \{ CRIMINAL_CASE_ROADMAP/);
  assert.match(legal, /from '\.\/roadmap-data'/);
});

test('lesson authoring panel uses course metadata, not full legal-data', () => {
  const panel = read('components/admin/LessonAuthoringPanel.tsx');
  assert.ok(!/from '@\/lib\/legal-data'/.test(panel));
  assert.match(panel, /ACADEMY_COURSE_METADATA/);
});

test('admin-firestore helper uses course metadata, not full legal-data', () => {
  const src = read('lib/admin-firestore.ts');
  assert.ok(!/from '@\/lib\/legal-data'/.test(src));
  assert.match(src, /ACADEMY_COURSE_METADATA/);
});

test('admin route has a gzip bundle budget ratchet', () => {
  const script = read('scripts/check-route-budgets.mjs');
  const m = script.match(/'\/admin\/page': (\d+)/);
  assert.ok(m, 'admin budget present');
  assert.ok(Number(m[1]) <= 600, `admin budget ${m[1]} too high vs 1.46MB baseline`);
});
