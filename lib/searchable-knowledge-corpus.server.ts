/**
 * Server-only generated search index for semantic search
 * (app/api/ai/semantic-search/route.ts is the sole consumer).
 *
 * This corpus used to be generated at the end of lib/legal-data.ts. Because
 * that module is imported by client components, the top-level corpus
 * computation (and every dataset it references) was retained in the client
 * bundle — the "Academy Lesson"/"Roadmap Stage" corpus code shipped in the
 * ~2.9 MB raw shared chunk loaded by / and /courses at commit 0e7ba09,
 * even though no client code reads it. Keeping the generation here, in a
 * .server module imported only by the API route, keeps it out of the
 * client module graph entirely. Corpus content and order are unchanged.
 */
import {
  ACADEMY_COURSES,
  CRIMINAL_CASE_ROADMAP,
  PUNJAB_COURT_GLOSSARY,
  STATUTE_TRANSITION_TABLE,
} from '@/lib/legal-data';

const SEARCHABLE_KNOWLEDGE_ENTRIES = [
  ...CRIMINAL_CASE_ROADMAP.map((stage) => ({
    id: stage.id,
    type: 'Roadmap Stage' as const,
    title: `Stage ${stage.stageCode}: ${stage.title}`,
    titlePa: stage.titlePa,
    subtitle: `${stage.officeResponsible} · ${stage.keyStatuteNew}`,
    href: `/#roadmap`,
    text: `${stage.stageCode} ${stage.title} ${stage.titlePa} ${stage.titleHi} ${stage.officeResponsible} ${stage.keyStatuteOld} ${stage.keyStatuteNew} ${stage.requiredDocument} ${stage.nextAction} ${stage.commonObjection} ${stage.remedyProcedure} ${stage.practicalTip}`,
  })),
  ...ACADEMY_COURSES.flatMap((course) =>
    course.lessons.map((lesson) => ({
      id: lesson.id,
      type: 'Academy Lesson' as const,
      title: lesson.title,
      titlePa: lesson.titlePa,
      subtitle: `${course.title} · ${lesson.governingStatute}`,
      href: `/courses/${course.slug}/${lesson.slug}`,
      text: `${course.title} ${course.titlePa} ${lesson.title} ${lesson.titlePa} ${lesson.summary} ${lesson.whoPerforms} ${lesson.whichOffice} ${lesson.requiredDocument} ${lesson.governingStatute} ${lesson.contentEn} ${lesson.contentPa}`,
    }))
  ),
  ...PUNJAB_COURT_GLOSSARY.map((term) => ({
    id: term.id,
    type: 'Punjab Court Glossary' as const,
    title: `${term.romanPunjabi} (${term.gurmukhi})`,
    titlePa: term.gurmukhi,
    subtitle: term.englishLegal,
    href: `/#glossary`,
    text: `${term.romanPunjabi} ${term.gurmukhi} ${term.devanagari} ${term.englishLegal} ${term.officeContext} ${term.practicalUsage}`,
  })),
  ...STATUTE_TRANSITION_TABLE.map((row, i) => ({
    id: `transition-${i}`,
    type: 'Statute Transition' as const,
    title: `${row.topic}: ${row.oldSection} ${row.oldCode} -> ${row.newSection} ${row.newCode}`,
    titlePa: row.topic,
    subtitle: row.category,
    href: `/#transitions`,
    text: `${row.topic} ${row.oldCode} ${row.oldSection} ${row.newCode} ${row.newSection} ${row.applicabilityNote} ${row.category}`,
  })),
];

/**
 * Fail-closed integrity gate + freeze. The corpus is generated from
 * static academy data; if that data ever yields duplicate ids,
 * empty/undefined-templated fields, an unknown entry type or a
 * non-internal href, module load throws instead of silently serving
 * a malformed search index. Entries and the array are frozen so no
 * consumer (or flipping/mutating caller) can alter the shared index
 * between embedding-cache reads. No verified/Level A claim is made:
 * these are academy lessons/roadmap/glossary/statute-transition
 * entries only.
 */
const SEARCHABLE_ENTRY_TYPES: ReadonlySet<string> = new Set([
  'Roadmap Stage',
  'Academy Lesson',
  'Punjab Court Glossary',
  'Statute Transition',
]);

function validateSearchableCorpus(
  entries: typeof SEARCHABLE_KNOWLEDGE_ENTRIES,
): typeof SEARCHABLE_KNOWLEDGE_ENTRIES {
  const seen = new Set<string>();
  for (const entry of entries) {
    const fields = [
      entry.id, entry.type, entry.title, entry.titlePa,
      entry.subtitle, entry.href, entry.text,
    ];
    // Short templated fields must never contain an interpolated
    // 'undefined'; long lesson text may legitimately use the word.
    const shortFields = [
      entry.id, entry.title, entry.titlePa, entry.subtitle, entry.href,
    ];
    if (
      fields.some((f) => typeof f !== 'string' || f.trim().length === 0) ||
      shortFields.some((f) => f.includes('undefined')) ||
      !SEARCHABLE_ENTRY_TYPES.has(entry.type) ||
      !entry.href.startsWith('/') ||
      entry.href.startsWith('//') ||
      seen.has(entry.id)
    ) {
      throw new Error('Searchable knowledge corpus failed integrity validation');
    }
    seen.add(entry.id);
  }
  return entries;
}

export const SEARCHABLE_KNOWLEDGE_CORPUS: ReadonlyArray<
  (typeof SEARCHABLE_KNOWLEDGE_ENTRIES)[number]
> = Object.freeze(
  validateSearchableCorpus(SEARCHABLE_KNOWLEDGE_ENTRIES).map((entry) =>
    Object.freeze(entry),
  ),
);
