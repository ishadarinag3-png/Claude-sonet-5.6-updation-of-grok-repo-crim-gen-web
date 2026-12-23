import type { AcademicPhaseSection, AcademicStudyPhase, AcademicPhaseLessonLink, AcademicSourceReference } from './types';

/** Original educational supplements, not reconstructed Gemini monographs. */
export const DRAFT_SOURCES = {
  bnss: { name: 'India Code — BNSS 2023, ss.230, 530, 531', url: 'https://www.indiacode.nic.in/bitstream/123456789/21544/1/the_bharatiya_nagarik_suraksha_sanhita%2C_2023.pdf', note: 'Statutory text; check commencement, amendments and savings for the specific file.' },
  rpwd: { name: 'India Code — Rights of Persons with Disabilities Act 2016, s.12', url: 'https://upload.indiacode.nic.in/showfile?actid=AC_DL_64_796_00001_201649_1547618167086&filename=a2016-49_act.pdf&type=actfile', note: 'Access to justice and accommodation; not a determination of individual entitlement.' },
  vc: { name: 'Punjab & Haryana High Court, Rules and Orders Vol. V, Ch.1 Part H — 2026 electronic means rules', url: 'https://highcourtchd.gov.in/sub_pages/left_menu/Rules_orders/high_court_rules/vol5/video%20conferencing%20Rules%202026.pdf', note: 'Rules 1, 2, 8–10, 25 and Schedule II. Gazette commencement and savings must be checked in the actual matter.' },
  district: { name: 'District Court Sangrur — official portal', url: 'https://sangrur.dcourts.gov.in/', note: 'Verify latest establishment-specific instructions and channels; no desk timings or personnel asserted.' },
  ecourts: { name: 'eCourts Services — district and taluka case status', url: 'https://services.ecourts.gov.in/ecourtindia_v6/', note: 'Search instructions and accessibility controls; listing data does not replace judicial orders.' },
  wcag: { name: 'W3C — WCAG 2.2 recommendation', url: 'https://www.w3.org/TR/WCAG22/', note: 'Technical testing reference, not a certification of the academy.' },
  contingency: { name: 'NIST — contingency planning', url: 'https://csrc.nist.gov/Topics/Security-and-Privacy/security-programs-and-operations/contingency-planning', note: 'Technical operational recovery reference, not Indian legal authority.' },
} satisfies Record<string, AcademicSourceReference>;
type SourceKey = keyof typeof DRAFT_SOURCES;
export type DraftSection = readonly [titleEn: string, titlePa: string, en: string, pa: string, refs?: readonly SourceKey[]];

export const LESSONS = {
  evidence: {courseSlug: 'module-4-evidence-forensics-cross-examination', lessonSlug: 'electronic-evidence-section-63-bsa-and-cross-exam'},
  bail: {courseSlug: 'module-2-bail-jurisprudence-punjab-practice', lessonSlug: 'bail-drafting-and-surety-robkar-workflow'},
  remand: {courseSlug: 'module-1-fir-investigation-remand-bnss', lessonSlug: 'opposing-police-remand-section-187-bnss'},
  charges: {courseSlug: 'module-6-criminal-trial-charge-to-arguments', lessonSlug: 'discharge-and-framing-of-charge-bnss-trial'},
  proof: {courseSlug: 'module-7-criminal-evidence-bsa-courtroom-proof', lessonSlug: 'documentary-proof-exhibits-marks-and-objections'},
  cross: {courseSlug: 'module-8-cross-examination-witness-impeachment', lessonSlug: 'prior-statement-contradiction-148-bsa-and-impeachment'},
  appeal: {courseSlug: 'module-9-criminal-appeals-revisions-hc-quashing', lessonSlug: 'appeals-suspension-of-sentence-and-528-bnss-quashing'},
} satisfies Record<string, AcademicPhaseLessonLink>;

export function makeIndependentStudyPhase(
  number: number, titleEn: string, titlePa: string, lessonLinks: AcademicPhaseLessonLink[],
  drafts: readonly DraftSection[], kind: 'legal-access' | 'operational'
): AcademicStudyPhase {
  const academicPhase = 'AC' + String(number).padStart(2, '0');
  const sections: AcademicPhaseSection[] = drafts.map(([title, titlePa, contentEn, contentPa, refs], i) => ({
    code: 'S' + String(i + 1).padStart(2, '0'),
    title,
    titlePa,
    contentEn,
    contentPa,
    content: 'English\n' + contentEn + '\n\nਪੰਜਾਬੀ\n' + contentPa,
    references: (refs ?? []).map((ref) => DRAFT_SOURCES[ref]),
  }));
  return {
    academicPhase, clpavPhase: number, proposedChapterId: 'CLPAV4-' + academicPhase + '-PH' + number + '-INDEPENDENT-SUPPLEMENT',
    titleEn, titlePa,
    statusBadge: 'Draft — Legal Verification Pending',
    verificationBanner: 'Original independent educational draft; not an imported monograph, legal approval, publication authorization or operational acceptance. LOCAL PRACTICE—VERIFY. All examples are fictional educational exercises, FILING-READY: FALSE.',
    sourceModel: 'ChatGPT — independently authored supplement',
    sourceWordCount: 0,
    studyKind: kind,
    stageCodes: sections.map((s) => s.code + ' — ' + s.title),
    sourceGaps: [
      'No original Gemini source monograph for this AC ID in the supplied snapshot; proposed supplemental study scope follows the existing master roadmap, not a reconstructed source.',
      'Qualified legal and Punjabi language review, locality confirmation and owner approval remain outstanding.',
      'Full monograph commissioning, device/live tests and engineering phase acceptance are outside this draft.',
    ],
    documentTitleLines: ['Independent study supplement · Draft — Legal Verification Pending', kind === 'operational' ? 'Operational education, not a new legal doctrine or implemented milestone.' : 'Accessible court practice and low-bandwidth study; cross-check sources and the actual court order.'],
    lessonLinks,
    sections,
  };
}
