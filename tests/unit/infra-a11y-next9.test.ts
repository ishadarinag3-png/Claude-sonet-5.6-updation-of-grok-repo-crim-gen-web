import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

// Phase 11-19 course panels: stage tablists (roving tabindex + aria-selected
// already present) whose tabs had no id/aria-controls and whose active-stage
// workspace had no tabpanel role, so assistive tech could not associate the
// selected stage tab with the panel it swaps.
const PANELS = [
  ['11', 'components/courses/Phase11ComplaintJourneyPanel.tsx'],
  ['12', 'components/courses/Phase12CustodyBailOfficesPanel.tsx'],
  ['13', 'components/courses/Phase13MedicalForensicRecordsPanel.tsx'],
  ['14', 'components/courses/Phase14ExhibitsElectronicEvidencePanel.tsx'],
  ['15', 'components/courses/Phase15TrialAdvocacyPanel.tsx'],
  ['16', 'components/courses/Phase16VigilanceNdpsArmsPanel.tsx'],
  ['17', 'components/courses/Phase17MatrimonialProtectiveRemediesPanel.tsx'],
  ['18', 'components/courses/Phase18MotorAccidentsMactPanel.tsx'],
  ['19', 'components/courses/Phase19PunjabSpecialCyberFinancialPanel.tsx'],
] as const;

for (const [phase, file] of PANELS) {
  test(`Phase ${phase} stage tabs are wired to a labelled tabpanel`, () => {
    const src = read(file);

    // One shared active-stage workspace panel per panel component.
    assert.equal(count(src, /role="tabpanel"/g), 1, 'shared panel');
    assert.match(
      src,
      new RegExp(
        `role="tabpanel"\\s+id="phase${phase}-stage-panel"\\s+aria-labelledby=\\{\\x60phase${phase}-stage-tab-\\$\\{activeStage\\.id\\}\\x60\\}`,
      ),
      'panel has role=tabpanel, matching id, and aria-labelledby selected stage tab',
    );

    // Each mapped stage tab carries a stable id and points at the panel.
    assert.match(
      src,
      new RegExp(
        `id=\\{\\x60phase${phase}-stage-tab-\\$\\{stage\\.id\\}\\x60\\}[\\s\\S]{0,300}?role="tab"[\\s\\S]{0,300}?aria-controls="phase${phase}-stage-panel"`,
      ),
      'stage tab has id and aria-controls for the shared panel',
    );
  });
}

test('Phase 16 track tabs are wired to the stage panel they swap', () => {
  const src = read('components/courses/Phase16VigilanceNdpsArmsPanel.tsx');

  assert.equal(count(src, /role="tablist"/g), 2, 'track + stage tablists');
  assert.equal(count(src, /role="tab"/g), 2, 'track and stage tabs rendered from maps');

  // Selecting a track swaps the stage list and the active-stage panel, so
  // track tabs point at that panel (the stage selector itself already
  // carries role=tablist and cannot double as the tabpanel).
  assert.match(
    src,
    /id=\{`phase16-track-tab-\$\{track\.id\}`\}[\s\S]{0,300}?role="tab"[\s\S]{0,300}?aria-controls="phase16-stage-panel"/,
    'track tab has id and aria-controls for the shared panel',
  );
});
