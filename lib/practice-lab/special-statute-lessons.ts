/**
 * Special Statutes workspace lesson bodies (register entry S-04) —
 * aggregator for existing importers (tests, audits).
 *
 * perf4 split the 18 lesson bodies into one file per statute under
 * special-statute-lessons-data/ (verbatim, governance unchanged) so the
 * /special-statutes route loads only the selected statute via
 * special-statute-lesson-loader. Importing THIS module still pulls the
 * whole corpus: never import it from a client component. Types and the
 * status label live in special-statute-lesson-types.
 */

import { lesson as ndps } from './special-statute-lessons-data/ndps';
import { lesson as corruption } from './special-statute-lessons-data/corruption';
import { lesson as pocso } from './special-statute-lessons-data/pocso';
import { lesson as scStAtrocities } from './special-statute-lessons-data/sc-st-atrocities';
import { lesson as arms } from './special-statute-lessons-data/arms';
import { lesson as niAct } from './special-statute-lessons-data/ni-act';
import { lesson as itAct } from './special-statute-lessons-data/it-act';
import { lesson as juvenileJustice } from './special-statute-lessons-data/juvenile-justice';
import { lesson as domesticViolence } from './special-statute-lessons-data/domestic-violence';
import { lesson as motorVehicles } from './special-statute-lessons-data/motor-vehicles';
import { lesson as pmla } from './special-statute-lessons-data/pmla';
import { lesson as uapa } from './special-statute-lessons-data/uapa';
import { lesson as electricity } from './special-statute-lessons-data/electricity';
import { lesson as essentialCommodities } from './special-statute-lessons-data/essential-commodities';
import { lesson as drugsCosmetics } from './special-statute-lessons-data/drugs-cosmetics';
import { lesson as punjabExcise } from './special-statute-lessons-data/punjab-excise';
import { lesson as prisonLaw } from './special-statute-lessons-data/prison-law';
import { lesson as temporaryRelease } from './special-statute-lessons-data/temporary-release';
import type { SpecialStatuteLesson } from './special-statute-lesson-types';

export {
  SPECIAL_STATUTE_LESSON_STATUS_PA,
  type SpecialStatuteBilingualText,
  type SpecialStatuteLesson,
  type SpecialStatuteLessonSection,
  type SpecialStatuteLessonSupplement,
} from './special-statute-lesson-types';

export const SPECIAL_STATUTE_LESSONS: Record<string, SpecialStatuteLesson> = {
  ndps,
  corruption,
  pocso,
  'sc-st-atrocities': scStAtrocities,
  arms,
  'ni-act': niAct,
  'it-act': itAct,
  'juvenile-justice': juvenileJustice,
  'domestic-violence': domesticViolence,
  'motor-vehicles': motorVehicles,
  pmla,
  uapa,
  electricity,
  'essential-commodities': essentialCommodities,
  'drugs-cosmetics': drugsCosmetics,
  'punjab-excise': punjabExcise,
  'prison-law': prisonLaw,
  'temporary-release': temporaryRelease,
};

export function getSpecialStatuteLesson(slug: string): SpecialStatuteLesson | undefined {
  return SPECIAL_STATUTE_LESSONS[slug];
}
