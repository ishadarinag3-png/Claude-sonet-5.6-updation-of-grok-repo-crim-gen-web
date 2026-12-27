import { mkdirSync, writeFileSync } from 'node:fs';
import { buildAcademicPhaseIndex, buildCourseCatalog } from '../lib/build-content-index';

mkdirSync('lib/generated', { recursive: true });
for (const [name, data] of [
  ['course-catalog', buildCourseCatalog()],
  ['academic-phase-index', buildAcademicPhaseIndex()],
] as const) {
  writeFileSync(`lib/generated/${name}.json`, JSON.stringify(data, null, 1) + '\n');
}
