import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../../lib/generated/course-catalog.json';
import phaseIndex from '../../lib/generated/academic-phase-index.json';
import { buildAcademicPhaseIndex, buildCourseCatalog } from '../../lib/build-content-index';
import { ACADEMIC_PHASE_LOADERS } from '../../lib/academic-phases/loaders';
import { ACADEMIC_STUDY_PHASES } from '../../lib/academic-phases/registry';

const stale = 'Content index is stale: run `npm run content-index` and commit lib/generated.';
const json = (value: unknown) => JSON.parse(JSON.stringify(value));

describe('generated content index', () => {
  it('matches the source courses and study phases', () => {
    assert.deepEqual(catalog, json(buildCourseCatalog()), stale);
    assert.deepEqual(phaseIndex, json(buildAcademicPhaseIndex()), stale);
  });

  it('has a lazy loader returning each registered phase', async () => {
    assert.deepEqual(
      Object.keys(ACADEMIC_PHASE_LOADERS),
      ACADEMIC_STUDY_PHASES.map((p) => p.academicPhase)
    );
    for (const phase of ACADEMIC_STUDY_PHASES) {
      assert.equal(await ACADEMIC_PHASE_LOADERS[phase.academicPhase](), phase);
    }
  });
});
