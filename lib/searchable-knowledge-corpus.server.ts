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

export const SEARCHABLE_KNOWLEDGE_CORPUS = [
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
