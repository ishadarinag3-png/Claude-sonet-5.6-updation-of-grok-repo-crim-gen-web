import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {EXTENDED_PHASES, FOUNDATION_LINKS, EARLY_PHASE_STATUS, ROADMAP_PHASE_COUNT, LEARNING_BENCH_STEPS} from '../../lib/development-roadmap.ts';
const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

test('native roadmap reaches 65 without mutating the archival 40-phase plan', () => {
  const original = JSON.parse(read('lib/final-phase-plan.json'));
  assert.equal(ROADMAP_PHASE_COUNT, 65);
  assert.deepEqual([...original.roadmap, ...EXTENDED_PHASES].map(p => p.number), Array.from({length: 65}, (_, index) => index + 1));
  assert.equal(original.roadmap.length, 40);
  assert.deepEqual(original.requirements.map((p: {phase: number}) => p.phase), Array.from({length:11}, (_, i) => 30+i));
  assert.match(read('app/development-roadmap/page.tsx'), /EXTENDED_PHASES/);
  assert.match(read('app/development-roadmap/page.tsx'), /65-phase development roadmap/);
});
test('all later-phase links resolve to existing private workspace pages, never implying acceptance', () => {
  for (const phase of EXTENDED_PHASES) {
    assert.ok(phase.title && phase.pa && phase.description && phase.acceptance);
    assert.ok(phase.status === 'Partially implemented' || phase.status === 'Blocked');
    assert.ok(existsSync(new URL('app'+phase.href.split('#')[0]+'/page.tsx', root)), phase.href);
  }
  assert.equal(EXTENDED_PHASES.find(p => p.number === 55)?.status, 'Blocked');
  assert.equal(EXTENDED_PHASES.find(p => p.number === 65)?.status, 'Partially implemented');
  assert.equal(EXTENDED_PHASES.find(p => p.number === 63)?.href, '/practice-tutor#phase63-tutor-verifier');
});
test('earlier phase status and subject links reflect draft panels 18 and 19', () => {
  assert.equal(EARLY_PHASE_STATUS[10], 'Not implemented');
  assert.equal(FOUNDATION_LINKS[10]?.href, '/courses#academic-phase-ac29-companion');
  assert.match(read('app/development-roadmap/page.tsx'), /16 non-sample draft judgment briefs/);
  assert.match(read('app/development-roadmap/page.tsx'), /Operational milestone not implemented; academic companion is a draft/);
  for (const n of [18,19]) assert.equal(EARLY_PHASE_STATUS[n], 'Partially implemented');
  assert.equal(FOUNDATION_LINKS[18]?.href, '/courses#phase18-motor-accidents-mact');
  assert.equal(FOUNDATION_LINKS[19]?.href, '/courses#phase19-punjab-special-cyber-financial');
});
test('visual evidence study bench teaches a linked record-review process with draft caution', () => {
  assert.equal(LEARNING_BENCH_STEPS.length, 4);
  for (const step of LEARNING_BENCH_STEPS) {
    assert.ok(step.title && step.pa && step.question);
    assert.ok(existsSync(new URL('app'+step.href+'/page.tsx', root)), step.href);
  }
  const view = read('components/home/EvidenceLearningBench.tsx');
  assert.match(view, /<ol/);
  // Caption localised via evidenceLearningBench strings
  // (infra-i18n-residual12); EN fictional-setting wording must remain
  // in the string table.
  assert.match(view, /strings\.figureCaption/);
  assert.match(read('lib/i18n/ui-strings.ts'), /Fictional evidence setting/);
  assert.match(view, /forensic_evidence_lab_1797235433043.jpg/);
  assert.match(read('components/home/EvidenceSpotlightSection.tsx'), /<EvidenceLearningBench/);
});

test('new supplementary home artwork is locally available and truthfully captioned', () => {
  const home = read('components/HomeWorkbenchClient.tsx');
  assert.match(home, /learning-art\/fictional-punjab-court-study.webp/);
  // Caption localised via homeCards strings (infra-i18n-residual); EN
  // truthfulness wording must remain in the string table.
  assert.match(home, /strings\.homeCards\.figureCaption/);
  const strings = read('lib/i18n/ui-strings.ts');
  assert.match(strings, /AI-generated fictional court-study illustration/);
  assert.match(strings, /Not a depiction of an actual court/);
  const bytes = readFileSync(new URL('public/learning-art/fictional-punjab-court-study.webp', root));
  assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
});
