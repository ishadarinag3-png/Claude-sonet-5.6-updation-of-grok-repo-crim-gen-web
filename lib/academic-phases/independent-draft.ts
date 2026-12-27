import type { AcademicPhaseSection, AcademicStudyPhase, AcademicPhaseLessonLink, AcademicSourceReference } from './types';

/** Original educational supplements, not reconstructed Gemini monographs. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const DRAFT_SOURCES = deepFreeze({
  bnss: { name: 'India Code — BNSS 2023, ss.230, 530, 531', url: 'https://www.indiacode.nic.in/bitstream/123456789/21544/1/the_bharatiya_nagarik_suraksha_sanhita%2C_2023.pdf', note: 'Statutory text; check commencement, amendments and savings for the specific file.' },
  rpwd: { name: 'India Code — Rights of Persons with Disabilities Act 2016, s.12', url: 'https://upload.indiacode.nic.in/showfile?actid=AC_DL_64_796_00001_201649_1547618167086&filename=a2016-49_act.pdf&type=actfile', note: 'Access to justice and accommodation; not a determination of individual entitlement.' },
  vc: { name: 'Punjab & Haryana High Court, Rules and Orders Vol. V, Ch.1 Part H — 2026 electronic means rules', url: 'https://highcourtchd.gov.in/sub_pages/left_menu/Rules_orders/high_court_rules/vol5/video%20conferencing%20Rules%202026.pdf', note: 'Rules 1, 2, 8–10, 25 and Schedule II. Gazette commencement and savings must be checked in the actual matter.' },
  district: { name: 'District Court Sangrur — official portal', url: 'https://sangrur.dcourts.gov.in/', note: 'Verify latest establishment-specific instructions and channels; no desk timings or personnel asserted.' },
  ecourts: { name: 'eCourts Services — district and taluka case status', url: 'https://services.ecourts.gov.in/ecourtindia_v6/', note: 'Search instructions and accessibility controls; listing data does not replace judicial orders.' },
  wcag: { name: 'W3C — WCAG 2.2 recommendation', url: 'https://www.w3.org/TR/WCAG22/', note: 'Technical testing reference, not a certification of the academy.' },
  contingency: { name: 'NIST — contingency planning', url: 'https://csrc.nist.gov/Topics/Security-and-Privacy/security-programs-and-operations/contingency-planning', note: 'Technical operational recovery reference, not Indian legal authority.' },
} satisfies Record<string, AcademicSourceReference>);
type SourceKey = keyof typeof DRAFT_SOURCES;
export type DraftSection = readonly [titleEn: string, titlePa: string, en: string, pa: string, refs?: readonly SourceKey[]];

export const LESSONS = deepFreeze({
  evidence: {courseSlug: 'module-4-evidence-forensics-cross-examination', lessonSlug: 'electronic-evidence-section-63-bsa-and-cross-exam'},
  bail: {courseSlug: 'module-2-bail-jurisprudence-punjab-practice', lessonSlug: 'bail-drafting-and-surety-robkar-workflow'},
  remand: {courseSlug: 'module-1-fir-investigation-remand-bnss', lessonSlug: 'opposing-police-remand-section-187-bnss'},
  charges: {courseSlug: 'module-6-criminal-trial-charge-to-arguments', lessonSlug: 'discharge-and-framing-of-charge-bnss-trial'},
  proof: {courseSlug: 'module-7-criminal-evidence-bsa-courtroom-proof', lessonSlug: 'documentary-proof-exhibits-marks-and-objections'},
  cross: {courseSlug: 'module-8-cross-examination-witness-impeachment', lessonSlug: 'prior-statement-contradiction-148-bsa-and-impeachment'},
  appeal: {courseSlug: 'module-9-criminal-appeals-revisions-hc-quashing', lessonSlug: 'appeals-suspension-of-sentence-and-528-bnss-quashing'},
} satisfies Record<string, AcademicPhaseLessonLink>);

const GURMUKHI = /[\u0A00-\u0A7F]/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_TITLE_LENGTH = 1_000;
const MAX_BODY_LENGTH = 100_000;
const MAX_LESSON_LINKS = 32;
const MAX_DRAFT_SECTIONS = 128;
const MAX_REFS_PER_SECTION = 16;

function invalid(): never {
  // Generic message only: never echo caller-supplied values.
  throw new TypeError('Invalid independent study phase definition');
}

function boundedText(value: unknown, max: number, script?: RegExp): string {
  if (
    typeof value !== 'string' || value.length > max || value.trim().length === 0 ||
    (script !== undefined && !script.test(value))
  ) {
    invalid();
  }
  return value as string;
}

function snapshotArray(value: unknown, max: number, allowEmpty = false): unknown[] {
  if (!Array.isArray(value)) invalid();
  let snapshot: unknown[];
  try {
    // Spread snapshots elements once; getters cannot flip values afterwards.
    snapshot = [...(value as unknown[])];
  } catch {
    invalid();
  }
  if ((!allowEmpty && snapshot.length === 0) || snapshot.length > max) invalid();
  return snapshot;
}

export function makeIndependentStudyPhase(
  number: number, titleEn: string, titlePa: string, lessonLinks: AcademicPhaseLessonLink[],
  drafts: readonly DraftSection[], kind: 'legal-access' | 'operational',
  // Companion id prefix. 'OPS' re-homes the operational supplements
  // (OPS34–OPS40) under non-duplicate ids while keeping their CLPAV4
  // phase numbers, since AC34–AC40 are the repo3 legal companions.
  idPrefix: 'AC' | 'OPS' = 'AC'
): AcademicStudyPhase {
  if (!Number.isInteger(number) || number < 1 || number > 99) invalid();
  if (kind !== 'legal-access' && kind !== 'operational') invalid();
  if (idPrefix !== 'AC' && idPrefix !== 'OPS') invalid();
  const safeTitleEn = boundedText(titleEn, MAX_TITLE_LENGTH);
  const safeTitlePa = boundedText(titlePa, MAX_TITLE_LENGTH, GURMUKHI);

  const seenLinks = new Set<string>();
  const safeLessonLinks: AcademicPhaseLessonLink[] = snapshotArray(lessonLinks, MAX_LESSON_LINKS)
    .map((link) => {
      let courseSlug: unknown;
      let lessonSlug: unknown;
      try {
        courseSlug = (link as AcademicPhaseLessonLink)?.courseSlug;
        lessonSlug = (link as AcademicPhaseLessonLink)?.lessonSlug;
      } catch {
        invalid();
      }
      if (
        typeof courseSlug !== 'string' || typeof lessonSlug !== 'string' ||
        courseSlug.length > 128 || lessonSlug.length > 128 ||
        !SLUG.test(courseSlug) || !SLUG.test(lessonSlug)
      ) {
        invalid();
      }
      const key = `${courseSlug}/${lessonSlug}`;
      if (seenLinks.has(key)) invalid();
      seenLinks.add(key);
      return { courseSlug, lessonSlug };
    });

  const sections: AcademicPhaseSection[] = snapshotArray(drafts, MAX_DRAFT_SECTIONS)
    .map((draft, i) => {
      const tuple = snapshotArray(draft, 5);
      if (tuple.length < 4) invalid();
      const [rawTitle, rawTitlePa, rawEn, rawPa, rawRefs] = tuple;
      const title = boundedText(rawTitle, MAX_TITLE_LENGTH);
      const sectionTitlePa = boundedText(rawTitlePa, MAX_TITLE_LENGTH, GURMUKHI);
      const contentEn = boundedText(rawEn, MAX_BODY_LENGTH);
      const contentPa = boundedText(rawPa, MAX_BODY_LENGTH, GURMUKHI);
      const refs = rawRefs === undefined ? [] : snapshotArray(rawRefs, MAX_REFS_PER_SECTION, true);
      const seenRefs = new Set<string>();
      const references: AcademicSourceReference[] = [];
      for (const ref of refs) {
        if (typeof ref !== 'string' || !Object.hasOwn(DRAFT_SOURCES, ref)) invalid();
        if (seenRefs.has(ref)) continue;
        seenRefs.add(ref);
        references.push(DRAFT_SOURCES[ref as SourceKey]);
      }
      return {
        code: 'S' + String(i + 1).padStart(2, '0'),
        title,
        titlePa: sectionTitlePa,
        contentEn,
        contentPa,
        content: 'English\n' + contentEn + '\n\nਪੰਜਾਬੀ\n' + contentPa,
        references,
      };
    });

  const academicPhase = idPrefix + String(number).padStart(2, '0');
  return deepFreeze({
    academicPhase, clpavPhase: number, proposedChapterId: 'CLPAV4-' + academicPhase + '-PH' + number + '-INDEPENDENT-SUPPLEMENT',
    titleEn: safeTitleEn, titlePa: safeTitlePa,
    statusBadge: 'Draft — Legal Verification Pending',
    verificationBanner: 'Original independent educational draft; not an imported monograph, legal approval, publication authorization or operational acceptance. LOCAL PRACTICE—VERIFY. All examples are fictional educational exercises, FILING-READY: FALSE.',
    sourceModel: 'ChatGPT — independently authored supplement',
    sourceWordCount: 0,
    studyKind: kind,
    stageCodes: sections.map((s) => s.code + ' — ' + s.title),
    sourceGaps: [
      'No original Gemini source monograph for this companion ID in the supplied snapshot; proposed supplemental study scope follows the existing master roadmap, not a reconstructed source.',
      'Qualified legal and Punjabi language review, locality confirmation and owner approval remain outstanding.',
      'Full monograph commissioning, device/live tests and engineering phase acceptance are outside this draft.',
    ],
    documentTitleLines: ['Independent study supplement · Draft — Legal Verification Pending', kind === 'operational' ? 'Operational education, not a new legal doctrine or implemented milestone.' : 'Accessible court practice and low-bandwidth study; cross-check sources and the actual court order.'],
    lessonLinks: safeLessonLinks,
    sections,
  });
}
