import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

// Phase 16 has a track tablist in addition to its stage tablist; every
// role="tablist" in these panels must share the same keyboard pattern.
const PHASE_PANELS: Array<[string, number]> = [
  ['components/courses/Phase11ComplaintJourneyPanel.tsx', 1],
  ['components/courses/Phase12CustodyBailOfficesPanel.tsx', 1],
  ['components/courses/Phase13MedicalForensicRecordsPanel.tsx', 1],
  ['components/courses/Phase14ExhibitsElectronicEvidencePanel.tsx', 1],
  ['components/courses/Phase15TrialAdvocacyPanel.tsx', 1],
  ['components/courses/Phase16VigilanceNdpsArmsPanel.tsx', 2],
  ['components/courses/Phase17MatrimonialProtectiveRemediesPanel.tsx', 1],
  ['components/courses/Phase18MotorAccidentsMactPanel.tsx', 1],
  ['components/courses/Phase19PunjabSpecialCyberFinancialPanel.tsx', 1],
];

test('Phase 11-19 stage tablists use arrow-key roving tabindex', () => {
  for (const [file, tablistCount] of PHASE_PANELS) {
    const src = read(file);
    assert.match(
      src,
      /import \{ handleTabListKeyDown \} from '@\/components\/ui\/tablist-keyboard';/,
      `${file} imports the shared tablist keyboard helper`,
    );
    assert.equal(
      count(src, /role="tablist"/g),
      tablistCount,
      `${file} tablist count`,
    );
    assert.equal(
      count(src, /onKeyDown=\{handleTabListKeyDown\}/g),
      tablistCount,
      `${file} every tablist handles arrow/Home/End keys`,
    );
    assert.equal(
      count(src, /role="tab"/g),
      tablistCount,
      `${file} tab render sites`,
    );
    assert.equal(
      count(src, /tabIndex=\{isSelected \? 0 : -1\}/g),
      tablistCount,
      `${file} every tab uses roving tabindex (selected 0, others -1)`,
    );
  }
});
