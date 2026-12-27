import type { SpecialStatuteLesson } from './special-statute-lesson-types';

/**
 * Per-statute lesson loading (perf4). Each draft lesson body is its own
 * chunk under special-statute-lessons-data/, fetched only when that
 * statute is selected on /special-statutes. Static imports here would
 * put all 18 lessons back into the route's First Load JS — the guard
 * test tests/unit/infra-perf4.test.ts pins the dynamic-import shape.
 * Content and governance are unchanged: every lesson stays draft /
 * legal-verification-pending.
 */
const LESSON_LOADERS: Record<string, () => Promise<{ lesson: SpecialStatuteLesson }>> = {
  ndps: () => import('./special-statute-lessons-data/ndps'),
  corruption: () => import('./special-statute-lessons-data/corruption'),
  pocso: () => import('./special-statute-lessons-data/pocso'),
  'sc-st-atrocities': () => import('./special-statute-lessons-data/sc-st-atrocities'),
  arms: () => import('./special-statute-lessons-data/arms'),
  'ni-act': () => import('./special-statute-lessons-data/ni-act'),
  'it-act': () => import('./special-statute-lessons-data/it-act'),
  'juvenile-justice': () => import('./special-statute-lessons-data/juvenile-justice'),
  'domestic-violence': () => import('./special-statute-lessons-data/domestic-violence'),
  'motor-vehicles': () => import('./special-statute-lessons-data/motor-vehicles'),
  pmla: () => import('./special-statute-lessons-data/pmla'),
  uapa: () => import('./special-statute-lessons-data/uapa'),
  electricity: () => import('./special-statute-lessons-data/electricity'),
  'essential-commodities': () => import('./special-statute-lessons-data/essential-commodities'),
  'drugs-cosmetics': () => import('./special-statute-lessons-data/drugs-cosmetics'),
  'punjab-excise': () => import('./special-statute-lessons-data/punjab-excise'),
  'prison-law': () => import('./special-statute-lessons-data/prison-law'),
  'temporary-release': () => import('./special-statute-lessons-data/temporary-release'),
};

export async function loadSpecialStatuteLesson(
  slug: string,
): Promise<SpecialStatuteLesson | undefined> {
  const load = LESSON_LOADERS[slug];
  if (!load) return undefined;
  const mod = await load();
  return mod.lesson;
}
