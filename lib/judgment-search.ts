import {
  EDITORIAL_STAGES,
  PRECEDENT_TREATMENT_STATUSES,
  canPersistToUnencryptedLocalStorage,
  canTransitionEditorialStage,
  validateFourPartVerification,
  validatePrecedentRelationship,
  validatePrecedentTreatment,
  type EditorialStage,
  type FourPartVerificationRecord,
  type PrecedentRelationshipInput,
  type PrecedentTreatmentStatus,
} from './legal-verification';
import { SAMPLE_JUDGMENTS } from './sample-judgments';
import type { LanguageMode } from './legal-data';
import { SAMPLE_PRECEDENT_RECORDS, DRAFT_UNVERIFIED_PRECEDENT_RECORDS } from './phase07/precedent-data';
import { STATUTORY_MAPPINGS, type StatutoryMappingRecord } from './statutory-comparison';

export type CourtFacetKey = 'supreme_court' | 'phhc' | 'district_sessions';
export type BenchStrengthKey =
  | 'single_bench'
  | 'division_bench'
  | 'full_constitution_bench'
  | 'unspecified';

export interface LocalizedText {
  en: string;
  pa: string;
  hi: string;
}

export interface IndexedJudgmentRecord {
  id: string;
  slug: string;
  sourceDataset: 'legal_data_sample' | 'phase07_precedent_sample' | 'synthetic_demo_fixture' | 'draft_sci_brief_unverified';
  caseTitle: string;
  citation: string;
  neutralCitation?: string;
  courtKey: CourtFacetKey;
  courtName: string;
  benchLabel: string;
  benchStrength: BenchStrengthKey;
  decisionDate: string;
  decisionYear: number;
  statutes: string[];
  linkedStatutoryMappingIds: string[];
  headnote: LocalizedText;
  summary: string;
  officialSourceUrl: string;
  editorialStage: EditorialStage;
  precedentTreatment: PrecedentTreatmentStatus;
  treatmentScopeNote: string;
  fourPartVerification: FourPartVerificationRecord;
  precedentRelationships: PrecedentRelationshipInput[];
  syntheticDemoRecord: boolean;
  syntheticDemoNotice?: string;
  redactedOrConfidential?: boolean;
  punjabRelevance?: string;
}

export interface JudgmentSearchOptions {
  q?: string;
  court?: CourtFacetKey | 'all';
  bench?: BenchStrengthKey | 'all';
  yearFrom?: number;
  yearTo?: number;
  statute?: string;
  treatment?: string;
  editorialStage?: EditorialStage | 'all';
}

export interface JudgmentFacetCounts {
  courts: Record<CourtFacetKey, number>;
  benches: Record<BenchStrengthKey, number>;
  treatments: Record<PrecedentTreatmentStatus, number>;
  years: Record<string, number>;
  statuteMappings: Record<string, number>;
}

export interface JudgmentSearchStoragePolicy {
  unencryptedClientNotesAllowed: false;
  publicUiBookmarksAllowed: boolean;
  clientNoteGuardReason: string;
  bookmarkGuardReason: string;
}

export interface JudgmentSearchResult {
  ok: boolean;
  error?: string;
  results: IndexedJudgmentRecord[];
  totalCount: number;
  facets: JudgmentFacetCounts;
  storagePolicy: JudgmentSearchStoragePolicy;
}

export const JUDGMENT_SEARCH_DISCLAIMER: LocalizedText = {
  en: 'For research and education only. A link to an official court website does not by itself prove a judgment is correct or still good law; each record still needs checking (the document, the case identity, the relevant paragraphs, and how later courts treated it). Always check the official Supreme Court / Punjab and Haryana High Court record before relying on a judgment in court.',
  pa: 'ਸਿਰਫ਼ ਖੋਜ ਅਤੇ ਸਿੱਖਿਆ ਲਈ। ਸਿਰਫ਼ ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਵੈੱਬਸਾਈਟ ਦਾ ਲਿੰਕ ਇਹ ਸਾਬਤ ਨਹੀਂ ਕਰਦਾ ਕਿ ਫੈਸਲਾ ਸਹੀ ਹੈ ਜਾਂ ਅਜੇ ਵੀ ਲਾਗੂ ਕਾਨੂੰਨ ਹੈ; ਹਰ ਰਿਕਾਰਡ ਦੀ ਜਾਂਚ ਬਾਕੀ ਹੈ (ਦਸਤਾਵੇਜ਼, ਕੇਸ ਦੀ ਪਛਾਣ, ਸੰਬੰਧਿਤ ਪੈਰੇ, ਅਤੇ ਬਾਅਦ ਦੀਆਂ ਅਦਾਲਤਾਂ ਨੇ ਉਸਨੂੰ ਕਿਵੇਂ ਲਿਆ)। ਅਦਾਲਤ ਵਿੱਚ ਭਰੋਸਾ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਹਮੇਸ਼ਾ ਸੁਪਰੀਮ ਕੋਰਟ / ਪੰਜਾਬ ਅਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ ਦੇ ਅਧਿਕਾਰਤ ਰਿਕਾਰਡ ਨਾਲ ਜਾਂਚੋ।',
  hi: 'केवल शोध और शिक्षा के लिए। आधिकारिक न्यायालय वेबसाइट का लिंक अपने आप यह सिद्ध नहीं करता कि निर्णय सही है या अभी भी लागू कानून है; हर अभिलेख की जाँच बाकी है (दस्तावेज़, केस की पहचान, संबंधित पैरे, और बाद के न्यायालयों ने उसे कैसे लिया)। न्यायालय में भरोसा करने से पहले हमेशा सुप्रीम कोर्ट / पंजाब और हरियाणा उच्च न्यायालय के आधिकारिक अभिलेख से जाँचें।',
};


// --- Fail-closed snapshot helpers (infra-searchidx2) ---
// Search inputs and caller-supplied corpora may be storage-/caller-
// controlled: read each field once, own properties only, and treat a
// throwing getter as invalid rather than crashing or trusting a second,
// flipped read. Level A is 0 and Gate 0 is open: no record may claim
// official/positive verification through this module.
function ownSnapshot(record: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return null;
  try {
    const source = record as Record<string, unknown>;
    const snapshot: Record<string, unknown> = {};
    for (const key of keys) {
      snapshot[key] = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function snapshotArray(value: unknown, max: number): unknown[] | null {
  if (!Array.isArray(value)) return null;
  try {
    const length = value.length;
    if (!Number.isSafeInteger(length) || length < 0 || length > max) return null;
    const out: unknown[] = [];
    for (let i = 0; i < length; i += 1) out.push(value[i]);
    return out;
  } catch {
    return null;
  }
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 500;
}

function stringArraySnapshot(value: unknown, max: number): string[] | null {
  const arr = snapshotArray(value, max);
  if (!arr || !arr.every((v) => typeof v === 'string')) return null;
  return arr as string[];
}

const COURT_KEYS: readonly string[] = ['supreme_court', 'phhc', 'district_sessions'];
const BENCH_KEYS: readonly string[] = [
  'single_bench',
  'division_bench',
  'full_constitution_bench',
  'unspecified',
];
const SOURCE_DATASETS: readonly string[] = [
  'legal_data_sample',
  'phase07_precedent_sample',
  'synthetic_demo_fixture',
  'draft_sci_brief_unverified',
];
const MAX_SEARCH_QUERY_CHARS = 500;
const MAX_SEARCH_TERMS = 32;
const MAX_CORPUS_RECORDS = 100000;

const RECORD_KEYS = [
  'id', 'slug', 'sourceDataset', 'caseTitle', 'citation', 'neutralCitation',
  'courtKey', 'courtName', 'benchLabel', 'benchStrength', 'decisionDate',
  'decisionYear', 'statutes', 'linkedStatutoryMappingIds', 'headnote',
  'summary', 'officialSourceUrl', 'editorialStage', 'precedentTreatment',
  'treatmentScopeNote', 'fourPartVerification', 'precedentRelationships',
  'syntheticDemoRecord', 'syntheticDemoNotice', 'redactedOrConfidential',
  'punjabRelevance',
] as const;

/** Validate + snapshot one corpus record; null when malformed. Verified
 * claims are downgraded, never trusted (Level A is 0, Gate 0 open). */
function sanitizeIndexedRecord(raw: unknown): IndexedJudgmentRecord | null {
  const r = ownSnapshot(raw, RECORD_KEYS);
  if (!r) return null;
  const headnote = ownSnapshot(r.headnote, ['en', 'pa', 'hi']);
  const statutes = stringArraySnapshot(r.statutes, 256);
  const mappingIds = stringArraySnapshot(r.linkedStatutoryMappingIds, 256);
  const relationships = snapshotArray(r.precedentRelationships, 256);
  if (
    !isNonBlankString(r.id) ||
    !isNonBlankString(r.slug) ||
    typeof r.sourceDataset !== 'string' ||
    !SOURCE_DATASETS.includes(r.sourceDataset) ||
    typeof r.caseTitle !== 'string' ||
    typeof r.citation !== 'string' ||
    (r.neutralCitation !== undefined && typeof r.neutralCitation !== 'string') ||
    typeof r.courtKey !== 'string' ||
    !COURT_KEYS.includes(r.courtKey) ||
    typeof r.courtName !== 'string' ||
    typeof r.benchLabel !== 'string' ||
    typeof r.benchStrength !== 'string' ||
    !BENCH_KEYS.includes(r.benchStrength) ||
    typeof r.decisionDate !== 'string' ||
    typeof r.decisionYear !== 'number' ||
    !Number.isSafeInteger(r.decisionYear) ||
    r.decisionYear < 1000 ||
    r.decisionYear > 9999 ||
    !statutes ||
    !mappingIds ||
    !headnote ||
    typeof headnote.en !== 'string' ||
    typeof headnote.pa !== 'string' ||
    typeof headnote.hi !== 'string' ||
    typeof r.summary !== 'string' ||
    typeof r.officialSourceUrl !== 'string' ||
    typeof r.editorialStage !== 'string' ||
    !(EDITORIAL_STAGES as readonly string[]).includes(r.editorialStage) ||
    typeof r.precedentTreatment !== 'string' ||
    !(PRECEDENT_TREATMENT_STATUSES as readonly string[]).includes(r.precedentTreatment) ||
    typeof r.treatmentScopeNote !== 'string' ||
    typeof r.fourPartVerification !== 'object' ||
    r.fourPartVerification === null ||
    Array.isArray(r.fourPartVerification) ||
    !relationships ||
    typeof r.syntheticDemoRecord !== 'boolean' ||
    (r.syntheticDemoNotice !== undefined && typeof r.syntheticDemoNotice !== 'string') ||
    (r.redactedOrConfidential !== undefined && typeof r.redactedOrConfidential !== 'boolean') ||
    (r.punjabRelevance !== undefined && typeof r.punjabRelevance !== 'string')
  ) {
    return null;
  }
  return {
    id: r.id,
    slug: r.slug,
    sourceDataset: r.sourceDataset as IndexedJudgmentRecord['sourceDataset'],
    caseTitle: r.caseTitle,
    citation: r.citation,
    neutralCitation: r.neutralCitation as string | undefined,
    courtKey: r.courtKey as CourtFacetKey,
    courtName: r.courtName,
    benchLabel: r.benchLabel,
    benchStrength: r.benchStrength as BenchStrengthKey,
    decisionDate: r.decisionDate,
    decisionYear: r.decisionYear,
    statutes,
    linkedStatutoryMappingIds: mappingIds,
    headnote: { en: headnote.en, pa: headnote.pa, hi: headnote.hi },
    summary: r.summary,
    officialSourceUrl: r.officialSourceUrl,
    // Downgrade, never trust, a self-declared verified stage/treatment.
    editorialStage: (r.editorialStage === 'verified'
      ? 'legal_review'
      : r.editorialStage) as EditorialStage,
    precedentTreatment: (r.precedentTreatment === 'positively_verified_with_evidence'
      ? 'unverified'
      : r.precedentTreatment) as PrecedentTreatmentStatus,
    treatmentScopeNote: r.treatmentScopeNote,
    fourPartVerification: r.fourPartVerification as FourPartVerificationRecord,
    precedentRelationships: relationships as PrecedentRelationshipInput[],
    syntheticDemoRecord: r.syntheticDemoRecord,
    syntheticDemoNotice: r.syntheticDemoNotice as string | undefined,
    redactedOrConfidential: r.redactedOrConfidential as boolean | undefined,
    punjabRelevance: r.punjabRelevance as string | undefined,
  };
}

function classifyCourtKey(courtName: string): CourtFacetKey {
  const lower = courtName.toLowerCase();
  if (lower.includes('supreme court')) return 'supreme_court';
  if (lower.includes('punjab') || lower.includes('haryana') || lower.includes('phhc')) return 'phhc';
  return 'district_sessions';
}

function classifyBenchStrength(benchOrCoram: string): BenchStrengthKey {
  const lower = benchOrCoram.toLowerCase();
  if (lower.includes('constitution') || lower.includes('5-judge') || lower.includes('full bench')) {
    return 'full_constitution_bench';
  }
  if (lower.includes('division bench') || lower.includes('2-judge')) {
    return 'division_bench';
  }
  if (lower.includes('single bench') || lower.includes('single judge') || lower.includes('sessions') || lower.includes('sdjm')) {
    return 'single_bench';
  }
  return 'unspecified';
}

function extractYear(isoDate: string): number {
  const match = /^(\d{4})/.exec(isoDate.trim());
  return match ? Number(match[1]) : 2024;
}

function inferLinkedStatutoryMappingIds(statutes: string[], text: string): string[] {
  const combined = `${statutes.join(' ')} ${text}`.toLowerCase();
  const ids = new Set<string>();
  if (combined.includes('302') || combined.includes('bns 103') || combined.includes('103 bns')) {
    ids.add('map-ipc-302-bns-103');
  }
  if (combined.includes('420') || combined.includes('415') || combined.includes('bns 318') || combined.includes('318 bns')) {
    ids.add('map-ipc-415-420-bns-318');
  }
  if (combined.includes('111 bns') || combined.includes('bns 111') || combined.includes('organised crime')) {
    ids.add('map-bns-111-112-organised-crime');
  }
  if (combined.includes('124a') || combined.includes('sedition')) {
    ids.add('map-ipc-124a-repealed');
  }
  if (combined.includes('438') || combined.includes('482 bnss') || combined.includes('bnss 482') || combined.includes('anticipatory bail')) {
    ids.add('map-crpc-438-bnss-482');
  }
  if (combined.includes('154 crpc') || combined.includes('173 bnss') || combined.includes('zero fir')) {
    ids.add('map-crpc-154-bnss-173');
  }
  if (combined.includes('section 27') || combined.includes('sec. 27') || combined.includes('23 bsa') || combined.includes('bsa 23')) {
    ids.add('map-iea-25-27-bsa-23');
  }
  if (combined.includes('65b') || combined.includes('63 bsa') || combined.includes('bsa 63') || combined.includes('electronic')) {
    ids.add('map-iea-65b-bsa-63');
  }
  return Array.from(ids);
}

function makeUnverifiedFourPart(officialSourceUrl: string): FourPartVerificationRecord {
  return {
    officialSourceUrl,
    documentVerified: false,
    caseIdentityVerified: false,
    relevantParagraphsVerified: false,
    subsequentTreatmentChecked: false,
    verifiedParagraphRefs: [],
    reviewerId: '',
    reviewedAt: '',
  };
}

const FROM_SAMPLE_JUDGMENTS: IndexedJudgmentRecord[] = SAMPLE_JUDGMENTS.map((j) => ({
  id: j.id,
  slug: j.slug,
  sourceDataset: 'legal_data_sample',
  caseTitle: j.caseTitle,
  citation: j.citation,
  courtKey: classifyCourtKey(j.courtName),
  courtName: j.courtName,
  benchLabel: j.bench,
  benchStrength: classifyBenchStrength(j.bench),
  decisionDate: j.decisionDate,
  decisionYear: extractYear(j.decisionDate),
  statutes: j.statutes,
  linkedStatutoryMappingIds: inferLinkedStatutoryMappingIds(j.statutes, `${j.caseTitle} ${j.headnote}`),
  headnote: {
    en: j.headnote,
    pa: j.headnotePa,
    hi: j.headnoteHi,
  },
  summary: j.fullSummary,
  officialSourceUrl: j.officialSourceUrl,
  editorialStage: 'draft',
  precedentTreatment: 'unverified',
  treatmentScopeNote: 'Checking against the official record is still pending; a link to the official court portal alone does not prove legal accuracy.',
  fourPartVerification: makeUnverifiedFourPart(j.officialSourceUrl),
  precedentRelationships: [],
  syntheticDemoRecord: j.isSample,
  syntheticDemoNotice: j.isSample
    ? 'SYNTHETIC DEMO — NOT A REAL JUDGMENT (Existing CLPAV4 sample placeholder awaiting Owner Admin replacement).'
    : undefined,
}));

const FROM_PRECEDENT_RECORDS: IndexedJudgmentRecord[] = SAMPLE_PRECEDENT_RECORDS.map((p) => ({
  id: p.precedentId,
  slug: p.slug,
  sourceDataset: 'phase07_precedent_sample',
  caseTitle: p.title,
  citation: p.reportedCitation || p.neutralCitation || p.caseTypeNumberYear,
  neutralCitation: p.neutralCitation,
  courtKey: classifyCourtKey(p.court),
  courtName: p.court,
  benchLabel: p.coram,
  benchStrength: classifyBenchStrength(p.coram),
  decisionDate: p.decisionDate,
  decisionYear: extractYear(p.decisionDate),
  statutes: p.applicableLaw,
  linkedStatutoryMappingIds: inferLinkedStatutoryMappingIds(p.applicableLaw, `${p.title} ${p.ratio}`),
  headnote: {
    en: p.ratio,
    pa: `[ਨਮੂਨਾ ਪੂਰਵ-ਨਿਰਣਾ ਸਾਰ — ਤਸਦੀਕ ਬਾਕੀ] ${p.ratio}`,
    hi: `[नमूना पूर्वनिर्णय सार — सत्यापन लंबित] ${p.ratio}`,
  },
  summary: p.reasoning,
  officialSourceUrl: p.officialUrl || 'https://www.sci.gov.in/',
  editorialStage: 'draft',
  precedentTreatment: 'unverified',
  treatmentScopeNote: 'Checking against the official record is still pending; this is a sample record from the precedent library.',
  fourPartVerification: makeUnverifiedFourPart(p.officialUrl || 'https://www.sci.gov.in/'),
  precedentRelationships: [],
  syntheticDemoRecord: p.isSample,
  syntheticDemoNotice: p.isSample
    ? 'SYNTHETIC DEMO — NOT A REAL JUDGMENT (Phase 07 training fixture; replace via Owner Admin Studio).'
    : undefined,
  redactedOrConfidential: p.redactedOrConfidential,
  punjabRelevance: p.punjabRelevance,
}));

/**
 * Clearly labeled structural test fixtures for facet coverage (District/Sessions Punjab practice
 * and Division Bench evidence-backed treatment demonstration). Zero real Indian judgments fabricated.
 */
const SYNTHETIC_FACET_FIXTURES: IndexedJudgmentRecord[] = [
  {
    id: 'synth-demo-sangrur-bail-482',
    slug: 'synthetic-demo-sangrur-anticipatory-bail-bnss-482',
    sourceDataset: 'synthetic_demo_fixture',
    caseTitle: '[SYNTHETIC DEMO — NOT A REAL JUDGMENT] Sangrur Sessions Anticipatory Bail & Zero-FIR Practice Reference (Sec. 482 BNSS / Sec. 438 CrPC)',
    citation: '[SYNTHETIC DEMO FIXTURE — NO REAL CITATION] CLPA-DEMO-SGR-01',
    neutralCitation: '[SYNTHETIC DEMO] CLPA-SGR-2024-001',
    courtKey: 'district_sessions',
    courtName: 'Sessions Court, Sangrur / Sunam Practice Reference (Synthetic Demo)',
    benchLabel: 'Single Bench — Additional Sessions Judge (Synthetic Demo)',
    benchStrength: 'single_bench',
    decisionDate: '2024-11-12',
    decisionYear: 2024,
    statutes: ['Sec. 482 BNSS 2023', 'Sec. 438 CrPC 1973', 'Sec. 173 BNSS 2023', 'Sec. 154 CrPC 1973'],
    linkedStatutoryMappingIds: ['map-crpc-438-bnss-482', 'map-crpc-154-bnss-173'],
    headnote: {
      en: '[SYNTHETIC DEMO — NOT A REAL JUDGMENT] Structural fixture illustrating District & Sessions practice indexing for anticipatory bail and Zero-FIR transitional queries in Sangrur / Sunam courts.',
      pa: '[ਨਕਲੀ ਡੈਮੋ — ਅਸਲ ਫੈਸਲਾ ਨਹੀਂ] ਸੰਗਰੂਰ/ਸੁਨਾਮ ਸੈਸ਼ਨ ਅਦਾਲਤਾਂ ਵਿੱਚ ਅਗਾਊਂ ਜ਼ਮਾਨਤ (ਧਾਰਾ 482 BNSS / 438 CrPC) ਅਤੇ ਜ਼ੀਰੋ-FIR ਖੋਜ ਢਾਂਚੇ ਦਾ ਡੈਮੋ.',
      hi: '[सिंथेटिक डेमो — वास्तविक निर्णय नहीं] संगरूर/सुनाम सत्र न्यायालय में अग्रिम जमानत (धारा 482 BNSS / 438 CrPC) व ज़ीरो-FIR खोज संरचना का डेमो।',
    },
    summary:
      'SYNTHETIC DEMO — NOT A REAL JUDGMENT. Created strictly to exercise the District/Sessions court facet, Single Bench facet, and Phase 41 CrPC 438 ↔ BNSS 482 statutory cross-link without fabricating any real judicial decision.',
    officialSourceUrl: 'https://services.ecourts.gov.in/',
    editorialStage: 'draft',
    precedentTreatment: 'no_negative_treatment_found',
    treatmentScopeNote:
      'Sample record only: no later court criticising it was found in this sample index, which does not make it settled law; checking is still pending.',
    fourPartVerification: makeUnverifiedFourPart('https://services.ecourts.gov.in/'),
    precedentRelationships: [],
    syntheticDemoRecord: true,
    syntheticDemoNotice:
      'SYNTHETIC DEMO — NOT A REAL JUDGMENT. Structural test fixture only; never cite in any court or legal filing.',
    punjabRelevance: 'Sangrur Sessions & Sunam SDJM anticipatory bail and Zero-FIR workflow training.',
  },
  {
    id: 'synth-demo-phhc-db-bsa-23',
    slug: 'synthetic-demo-phhc-division-bench-discovery-murder',
    sourceDataset: 'synthetic_demo_fixture',
    caseTitle: '[SYNTHETIC DEMO — NOT A REAL JUDGMENT] Division Bench Discovery Statement & Murder Sentencing Structure (Sec. 23 BSA / Sec. 103 BNS)',
    citation: '[SYNTHETIC DEMO FIXTURE — NO REAL CITATION] CLPA-DEMO-PHHC-DB-02',
    neutralCitation: '[SYNTHETIC DEMO] CLPA-PHHC-DB-2025-002',
    courtKey: 'phhc',
    courtName: 'High Court of Punjab and Haryana, Chandigarh (Synthetic Demo)',
    benchLabel: 'Division Bench (Synthetic Demo Fixture)',
    benchStrength: 'division_bench',
    decisionDate: '2025-03-18',
    decisionYear: 2025,
    statutes: ['Sec. 103 BNS 2023', 'Sec. 302 IPC 1860', 'Sec. 23 BSA 2023', 'Sec. 27 IEA 1872'],
    linkedStatutoryMappingIds: ['map-ipc-302-bns-103', 'map-iea-25-27-bsa-23'],
    headnote: {
      en: '[SYNTHETIC DEMO — NOT A REAL JUDGMENT] Structural fixture demonstrating Division Bench facet filtering and evidence-backed precedent relationship metadata (citing case, source reference, paragraph excerpt, verification record ID, reviewer, and timestamp).',
      pa: '[ਨਕਲੀ ਡੈਮੋ — ਅਸਲ ਫੈਸਲਾ ਨਹੀਂ] ਡਿਵੀਜ਼ਨ ਬੈਂਚ ਫਿਲਟਰ ਅਤੇ ਸਬੂਤ-ਅਧਾਰਤ ਪੂਰਵ-ਨਿਰਣਾ ਸਬੰਧ ਮੈਟਾਡੇਟਾ (ਧਾਰਾ 103 BNS / 23 BSA) ਦਾ ਢਾਂਚਾਗਤ ਡੈਮੋ.',
      hi: '[सिंथेटिक डेमो — वास्तविक निर्णय नहीं] डिवीजन बेंच फ़िल्टर और साक्ष्य-आधारित पूर्वनिर्णय संबंध मेटाडेटा (धारा 103 BNS / 23 BSA) का संरचनात्मक डेमो।',
    },
    summary:
      'SYNTHETIC DEMO — NOT A REAL JUDGMENT. Demonstrates how a "distinguished" treatment badge MUST carry complete evidence metadata under lib/legal-verification.ts while remaining in draft stage.',
    officialSourceUrl: 'https://highcourtchd.gov.in/',
    editorialStage: 'draft',
    precedentTreatment: 'distinguished',
    treatmentScopeNote:
      'Sample record showing how a "distinguished" link between judgments is recorded (sample only — not a real, checked judgment).',
    fourPartVerification: makeUnverifiedFourPart('https://highcourtchd.gov.in/'),
    precedentRelationships: [
      {
        citingCaseId: 'synth-demo-phhc-db-bsa-23',
        targetCaseId: 'prec-sample-bail-checklist',
        relationshipType: 'distinguished',
        sourceReference: 'https://highcourtchd.gov.in/ (Synthetic Fixture Cross-Reference)',
        paragraphOrExcerptRef: 'Demo Para 18 — Distinguishes custodial discovery statement scrutiny from initial remand checklist',
        verificationRecordId: 'synth-ver-rec-001',
        reviewerId: 'demo-editorial-queue',
        reviewedAt: '2026-12-20T00:00:00.000Z',
      },
    ],
    syntheticDemoRecord: true,
    syntheticDemoNotice:
      'SYNTHETIC DEMO — NOT A REAL JUDGMENT. Structural test fixture only; never cite in any court or legal filing.',
    punjabRelevance: 'Illustrates P&H High Court Division Bench criminal appeal structure and Section 23 BSA discovery statement scrutiny.',
  },
];


// Draft SCI headnotes — unverified. Verified education is 0 and Level A is 0;
// nothing in this dataset may be presented as verified.
const DRAFT_SCI_BILINGUAL_HEADNOTES_UNVERIFIED: Record<string, { pa: string; hi: string }> = {
  'prec-sci-sushila-aggarwal-2020': {
    pa: '5-ਜੱਜ ਸੰਵਿਧਾਨਕ ਬੈਂਚ ਨੇ ਫੈਸਲਾ ਦਿੱਤਾ ਕਿ ਧਾਰਾ 438 CrPC (ਹੁਣ ਧਾਰਾ 482 BNSS) ਅਧੀਨ ਅਗਾਊਂ ਜ਼ਮਾਨਤ ਦੀ ਸੁਰੱਖਿਆ ਨੂੰ ਲਾਜ਼ਮੀ ਤੌਰ ਉੱਤੇ ਕਿਸੇ ਨਿਸ਼ਚਿਤ ਸਮੇਂ ਤੱਕ ਸੀਮਤ ਨਹੀਂ ਕੀਤਾ ਜਾਣਾ ਚਾਹੀਦਾ ਅਤੇ ਇਹ ਆਮ ਤੌਰ ਉੱਤੇ ਮੁਕੱਦਮੇ ਦੇ ਅੰਤ ਤੱਕ ਜਾਰੀ ਰਹਿੰਦੀ ਹੈ, ਜਦਕਿ ਵਿਸ਼ੇਸ਼ ਹਾਲਾਤਾਂ ਵਿੱਚ ਅਦਾਲਤ ਉਚਿਤ ਸ਼ਰਤਾਂ ਲਗਾ ਸਕਦੀ ਹੈ.',
    hi: '5-न्यायाधीश संविधान पीठ ने निर्धारित किया कि धारा 438 CrPC (अब धारा 482 BNSS) के अंतर्गत अग्रिम जमानत की सुरक्षा को अनिवार्य रूप से निश्चित अवधि तक सीमित नहीं किया जाना चाहिए और यह सामान्यतः विचारण के अंत तक जारी रहती है।',
  },
  'prec-sci-satender-antil-2022': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ ਨੇ ਨਿੱਜੀ ਆਜ਼ਾਦੀ ਅਤੇ ਧਾਰਾ 41 ਤੇ 41A CrPC (ਹੁਣ ਧਾਰਾ 35 BNSS) ਦੀ ਸਖ਼ਤ ਪਾਲਣਾ ਉੱਤੇ ਜ਼ੋਰ ਦਿੱਤਾ; ਨਿਰਦੇਸ਼ ਦਿੱਤਾ ਕਿ ਇਨ੍ਹਾਂ ਨਿਯਮਾਂ ਦੀ ਅਣਪਾਲਣਾ ਮੁਲਜ਼ਮ ਨੂੰ ਜ਼ਮਾਨਤ ਦਾ ਹੱਕਦਾਰ ਬਣਾਉਂਦੀ ਹੈ ਅਤੇ ਬੇਲੋੜੀ ਹਿਰਾਸਤ ਤੋਂ ਬਚਿਆ ਜਾਵੇ.',
    hi: 'सर्वोच्च न्यायालय ने व्यक्तिगत स्वतंत्रता और धारा 41 तथा 41A CrPC (अब धारा 35 BNSS) के कठोर अनुपालन पर बल दिया और निर्देश दिया कि इनका उल्लंघन अभियुक्त को जमानत का अधिकारी बनाता है।',
  },
  'prec-sci-satender-antil-2026-insc-115': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2026 INSC 115) ਨੇ ਸਪਸ਼ਟ ਕੀਤਾ ਕਿ ਧਾਰਾ 35(3) BNSS ਨੋਟਿਸ ਤੋਂ ਬਾਅਦ ਧਾਰਾ 35(6) ਅਤੇ 35(1)(b) BNSS ਅਧੀਨ ਗ੍ਰਿਫ਼ਤਾਰੀ ਦੀ ਸ਼ਕਤੀ ਰੁਟੀਨ ਨਹੀਂ ਸਗੋਂ ਇੱਕ ਅਪਵਾਦ ਹੈ, ਅਤੇ ਪੁਲਿਸ ਅਧਿਕਾਰੀਆਂ ਨੂੰ ਲਾਜ਼ਮੀ ਲੋੜ ਤੋਂ ਬਿਨਾਂ ਗ੍ਰਿਫ਼ਤਾਰੀ ਤੋਂ ਗੁਰੇਜ਼ ਕਰਨਾ ਚਾਹੀਦਾ ਹੈ.',
    hi: 'सर्वोच्च न्यायालय (2026 INSC 115) ने स्पष्ट किया कि धारा 35(3) BNSS नोटिस के पश्चात धारा 35(6) सहपठित 35(1)(b) BNSS के तहत गिरफ्तारी की शक्ति सामान्य प्रक्रिया नहीं बल्कि अपवाद है।',
  },
  'prec-sci-rakesh-kumar-paul-2017': {
    pa: 'ਬਹੁਮਤ ਫੈਸਲੇ ਅਨੁਸਾਰ 90-ਦਿਨਾਂ ਦੀ ਡਿਫਾਲਟ ਜ਼ਮਾਨਤ ਮਿਆਦ ਸਿਰਫ਼ ਉੱਥੇ ਲਾਗੂ ਹੁੰਦੀ ਹੈ ਜਿੱਥੇ ਘੱਟੋ-ਘੱਟ ਸਜ਼ਾ 10 ਸਾਲ ਤੋਂ ਘੱਟ ਨਾ ਹੋਵੇ (ਜਾਂ ਮੌਤ/ਉਮਰ ਕੈਦ); 10 ਸਾਲ ਤੱਕ ਦੀ ਸਜ਼ਾ ਵਾਲੇ ਅਪਰਾਧ 60-ਦਿਨਾਂ ਦੀ ਸ਼੍ਰੇਣੀ ਵਿੱਚ ਆਉਂਦੇ ਹਨ ਅਤੇ ਚਲਾਨ ਪੇਸ਼ ਹੋਣ ਤੋਂ ਪਹਿਲਾਂ ਜ਼ਮਾਨਤ ਦੀ ਪੇਸ਼ਕਸ਼ ਕਰਨ ਉੱਤੇ ਇਹ ਅਟੱਲ ਅਧਿਕਾਰ ਬਣਦਾ ਹੈ.',
    hi: 'बहुमत निर्णय के अनुसार 90 दिनों की डिफ़ॉल्ट जमानत अवधि केवल न्यूनतम 10 वर्ष (या मृत्यु/आजीवन कारावास) के अपराधों पर लागू होती है; 10 वर्ष तक की सजा वाले अपराध 60 दिनों की श्रेणी में आते हैं।',
  },
  'prec-sci-deepak-yadav-2022': {
    pa: '3-ਜੱਜ ਬੈਂਚ ਨੇ ਜ਼ਮਾਨਤ ਤੋਂ ਬਾਅਦ ਦੁਰਵਰਤੋਂ ਕਾਰਨ ਜ਼ਮਾਨਤ ਰੱਦ ਕਰਨ ਅਤੇ ਅਪਰਾਧ ਦੀ ਗੰਭੀਰਤਾ, ਭੂਮਿਕਾ ਤੇ ਪਿਛੋਕੜ ਵਰਗੇ ਅਹਿਮ ਤੱਥਾਂ ਨੂੰ ਅਣਦੇਖਿਆ ਕਰਕੇ ਦਿੱਤੇ ਗਏ ਗ਼ੈਰ-ਵਾਜਬ ਜ਼ਮਾਨਤ ਹੁਕਮ ਨੂੰ ਰੱਦ ਕਰਨ ਵਿਚਕਾਰ ਸਪਸ਼ਟ ਅੰਤਰ ਦਰਸਾਇਆ.',
    hi: '3-न्यायाधीश पीठ ने जमानत के बाद के कदाचार के आधार पर जमानत निरस्तीकरण और अपराध की गंभीरता, भूमिका व पृष्ठभूमि की अनदेखी कर पारित त्रुटिपूर्ण जमानत आदेश को निरस्त करने के बीच अंतर स्पष्ट किया।',
  },
  'prec-sci-tarun-kumar-2023-insc-1006': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2023 INSC 1006) ਨੇ ਫੈਸਲਾ ਦਿੱਤਾ ਕਿ ਸਮਾਨਤਾ (Parity) ਜ਼ਮਾਨਤ ਦਾ ਇਕੱਲਾ ਜਾਂ ਮਸ਼ੀਨੀ ਆਧਾਰ ਨਹੀਂ ਹੈ; ਅਦਾਲਤਾਂ ਨੂੰ ਹਰੇਕ ਮੁਲਜ਼ਮ ਦੀ ਭੂਮਿਕਾ ਅਤੇ ਸਬੂਤਾਂ ਦੀ ਤੁਲਨਾ ਕਰਨੀ ਚਾਹੀਦੀ ਹੈ ਅਤੇ ਧਾਰਾ 21 ਅਧੀਨ ਤੇਜ਼ ਸੁਣਵਾਈ ਦਾ ਵੀ ਧਿਆਨ ਰੱਖਣਾ ਚਾਹੀਦਾ ਹੈ.',
    hi: 'सर्वोच्च न्यायालय (2023 INSC 1006) ने निर्णय दिया कि समता (Parity) जमानत का एकमात्र या यांत्रिक आधार नहीं है; न्यायालय को प्रत्येक अभियुक्त की भूमिका व साक्ष्य की तुलना करनी होगी।',
  },
  'prec-sci-inhuman-conditions-1382-prisons-2024': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ ਨੇ ਪੁਸ਼ਟੀ ਕੀਤੀ ਕਿ ਧਾਰਾ 479 BNSS 2023 ਦੇ ਲਾਭਦਾਇਕ ਉਪਬੰਧ (ਪਹਿਲੀ ਵਾਰ ਦੇ ਮੁਲਜ਼ਮਾਂ ਲਈ 1/3 ਹਿਰਾਸਤ ਸੀਮਾ ਅਤੇ ਧਾਰਾ 479(3) ਅਧੀਨ ਜੇਲ੍ਹ ਸੁਪਰਡੈਂਟ ਦੀ ਡਿਊਟੀ) 1 ਜੁਲਾਈ 2024 ਤੋਂ ਪਹਿਲਾਂ ਦਰਜ ਲੰਬਿਤ ਮਾਮਲਿਆਂ ਉੱਤੇ ਵੀ ਪਿਛਲੀ ਤਾਰੀਖ ਤੋਂ ਲਾਗੂ ਹੁੰਦੇ ਹਨ.',
    hi: 'सर्वोच्च न्यायालय ने पुष्टि की कि धारा 479 BNSS 2023 के लाभकारी प्रावधान (प्रथम बार के अभियुक्तों हेतु 1/3 अवधि एवं धारा 479(3) का कर्तव्य) 1 जुलाई 2024 से पूर्व दर्ज लंबित मामलों पर भी पूर्वव्यापी रूप से लागू होते हैं।',
  },
  'prec-sci-general-insurance-council-2010': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ ਨੇ Sunderbhai Ambalal Desai ਦੇ ਸਿਧਾਂਤਾਂ ਨੂੰ ਅੱਗੇ ਵਧਾਉਂਦਿਆਂ ਜ਼ਬਤ, ਬਰਾਮਦ ਅਤੇ ਲਾਵਾਰਿਸ ਵਾਹਨਾਂ ਦੀ ਫੋਟੋਗ੍ਰਾਫੀ ਤੇ ਪੰਚਨਾਮੇ ਉਪਰੰਤ ਮਾਲਕਾਂ ਅਤੇ ਬੀਮਾ ਕੰਪਨੀਆਂ ਨੂੰ ਤੁਰੰਤ ਸਪੁਰਦਾਰੀ/ਨਿਪਟਾਰੇ ਲਈ ਦੇਸ਼-ਵਿਆਪੀ ਨਿਰਦੇਸ਼ ਜਾਰੀ ਕੀਤੇ.',
    hi: 'सर्वोच्च न्यायालय ने Sunderbhai Ambalal Desai के निर्देशों को आगे बढ़ाते हुए जब्त व बरामद वाहनों की शीघ्र सुपुर्दगी और बीमा कंपनियों के दावों के निस्तारण हेतु राष्ट्रव्यापी निर्देश जारी किए।',
  },
  'prec-sci-bishwajit-dey-2025-insc-32': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2025 INSC 32) ਨੇ ਫੈਸਲਾ ਦਿੱਤਾ ਕਿ NDPS ਐਕਟ ਅਧੀਨ ਜ਼ਬਤ ਵਾਹਨ ਦੀ ਅੰਤਰਿਮ ਸਪੁਰਦਾਰੀ ਉੱਤੇ ਕੋਈ ਖਾਸ ਪਾਬੰਦੀ ਨਹੀਂ ਹੈ; ਪੈਰਾ 29-30 ਵਿੱਚ ਚਾਰ ਤੱਥ-ਆਧਾਰਤ ਸ਼੍ਰੇਣੀਆਂ ਨਿਰਧਾਰਤ ਕਰਦਿਆਂ ਬੇਕਸੂਰ ਤੀਜੇ ਪੱਖ ਦੇ ਮਾਲਕਾਂ ਨੂੰ ਸਪੁਰਦਾਰੀਨਾਮੇ ਉੱਤੇ ਵਾਹਨ ਛੱਡਣ ਨੂੰ ਤਰਜੀਹ ਦਿੱਤੀ ਗਈ.',
    hi: 'सर्वोच्च न्यायालय (2025 INSC 32) ने स्पष्ट किया कि NDPS अधिनियम में जब्त वाहन की अंतरिम सुपुर्दगी पर कोई विशिष्ट रोक नहीं है और निर्दोष तृतीय-पक्ष मालिकों हेतु चार परिस्थितियां निर्धारित कीं।',
  },
  'prec-sci-denash-2025-insc-1258': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2025 INSC 1258) ਨੇ ਫੈਸਲਾ ਦਿੱਤਾ ਕਿ NDPS ਨਿਯਮ 2022 (Drug Disposal Committee) ਮੂਲ NDPS ਐਕਟ ਦੀਆਂ ਧਾਰਾਵਾਂ 60(3) ਤੇ 63 ਅਤੇ ਧਾਰਾਵਾਂ 497 ਤੇ 503 BNSS (451/457 CrPC) ਤੋਂ ਉੱਪਰ ਨਹੀਂ ਜਾ ਸਕਦੇ; ਵਿਸ਼ੇਸ਼ ਅਦਾਲਤ/ਮੈਜਿਸਟ੍ਰੇਟ ਕੋਲ ਵਾਹਨ ਸਪੁਰਦਾਰੀ ਦਾ ਪੂਰਾ ਅਧਿਕਾਰ ਹੈ.',
    hi: 'सर्वोच्च न्यायालय (2025 INSC 1258) ने निर्णय दिया कि NDPS नियम 2022 (ड्रग डिस्पोजल कमेटी) मूल अधिनियम की धारा 60(3)/63 और धारा 497/503 BNSS को अधिरोहित नहीं कर सकते।',
  },
  'prec-sci-parvinder-singh-2026-insc-519': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2026 INSC 519) ਨੇ ਧਾਰਾ 223(1) BNSS ਦੇ ਪਹਿਲੇ ਪਰੰਤੂਕ ਨੂੰ ਧਾਰਾ 21 ਅਧੀਨ ਮੂਲ ਨਿਰਪੱਖ ਸੁਣਵਾਈ ਅਧਿਕਾਰ ਕਰਾਰ ਦਿੱਤਾ; ਸੁਣਵਾਈ ਤੋਂ ਬਿਨਾਂ ਲਿਆ ਗਿਆ ਸੰਘਿਆਨ ਸ਼ੁਰੂ ਤੋਂ ਹੀ ਰੱਦ (void ab initio) ਹੈ ਅਤੇ ਧਾਰਾ 531(2)(a) ਅਧੀਨ ਜਾਂਚ ਅਦਾਲਤੀ ਮਨ ਲਾਗੂ ਹੋਣ ਉੱਤੇ ਹੀ ਸ਼ੁਰੂ ਹੁੰਦੀ ਹੈ.',
    hi: 'सर्वोच्च न्यायालय (2026 INSC 519) ने धारा 223(1) BNSS के प्रथम परंतुक को अनुच्छेद 21 के अंतर्गत सारवान अधिकार माना; सुनवाई के बिना लिया गया संज्ञान आरंभ से ही शून्य (void ab initio) है।',
  },
  'prec-sci-kushal-kumar-agarwal-2025-insc-760': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2025 INSC 760) ਨੇ ਫੈਸਲਾ ਦਿੱਤਾ ਕਿ 1 ਜੁਲਾਈ 2024 ਤੋਂ ਬਾਅਦ ਦਾਇਰ ਸ਼ਿਕਾਇਤਾਂ ਉੱਤੇ ਅਧਿਆਇ XVI BNSS ਲਾਗੂ ਹੁੰਦਾ ਹੈ ਅਤੇ ਧਾਰਾ 223(1) ਪਰੰਤੂਕ ਮੁਲਜ਼ਮ ਨੂੰ ਸੁਣਵਾਈ ਦਾ ਮੌਕਾ ਦਿੱਤੇ ਬਿਨਾਂ ਸੰਘਿਆਨ ਲੈਣ ਉੱਤੇ ਸਪਸ਼ਟ ਕਾਨੂੰਨੀ ਰੋਕ ਲਗਾਉਂਦਾ ਹੈ.',
    hi: 'सर्वोच्च न्यायालय (2025 INSC 760) ने निर्धारित किया कि 1 जुलाई 2024 के पश्चात दायर परिवादों पर धारा 223(1) BNSS का प्रथम परंतुक अभियुक्त को सुने बिना संज्ञान लेने पर स्पष्ट वैधानिक रोक लगाता है।',
  },
  'prec-sci-sanjabij-tari-2025-insc-1158': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2025 INSC 1158) ਨੇ ਧਾਰਾ 138 NI Act ਸ਼ਿਕਾਇਤਾਂ ਨੂੰ ਧਾਰਾ 223(1) BNSS ਪੂਰਵ-ਸੰਘਿਆਨ ਸੁਣਵਾਈ ਤੋਂ ਬਾਹਰ ਰੱਖਿਆ, Damodar S. Prabhu ਸਮਝੌਤਾ-ਖ਼ਰਚ ਸੂਚੀ (0%/5%/7.5%/10%) ਵਿੱਚ ਸੋਧ ਕੀਤੀ ਅਤੇ ਲਾਜ਼ਮੀ Synopsis ਤੇ ਇਲੈਕਟ੍ਰਾਨਿਕ/ਦਸਤੀ ਸੰਮਨ ਨਿਰਦੇਸ਼ ਦਿੱਤੇ.',
    hi: 'सर्वोच्च न्यायालय (2025 INSC 1158) ने धारा 138 NI Act परिवादों को धारा 223(1) BNSS पूर्व-संज्ञान सुनवाई से बाहर रखा, समझौता शुल्क दर (0%/5%/7.5%/10%) संशोधित की और अनिवार्य सार-संक्षेप (Synopsis) का निर्देश दिया।',
  },
  'prec-sci-rakesh-ranjan-shrivastava-2024-insc-205': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2024 INSC 205) ਨੇ ਸਪਸ਼ਟ ਕੀਤਾ ਕਿ ਧਾਰਾ 143A NI Act ਅਧੀਨ 20% ਤੱਕ ਅੰਤਰਿਮ ਮੁਆਵਜ਼ਾ ਲਾਜ਼ਮੀ ਨਹੀਂ ਸਗੋਂ ਵਿਵੇਕਾਧੀਨ ਹੈ; ਮੈਜਿਸਟ੍ਰੇਟ ਨੂੰ ਮੁੱਢਲੇ ਕੇਸ, ਬਚਾਅ ਦੀ ਸੰਭਾਵਨਾ ਅਤੇ ਵਿੱਤੀ ਸਮਰੱਥਾ ਦਾ ਤਰਕਪੂਰਨ ਮੁਲਾਂਕਣ ਕਰਨਾ ਲਾਜ਼ਮੀ ਹੈ.',
    hi: 'सर्वोच्च न्यायालय (2024 INSC 205) ने स्पष्ट किया कि धारा 143A NI Act के अंतर्गत अंतरिम मुआवजा अनिवार्य नहीं बल्कि विवेकाधीन है और इसके लिए सकारण आदेश आवश्यक है।',
  },
  'prec-sci-srikant-upadhyay-2024-insc-202': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2024 INSC 202) ਨੇ ਫੈਸਲਾ ਦਿੱਤਾ ਕਿ ਧਾਰਾ 82 CrPC (ਹੁਣ ਧਾਰਾ 84 BNSS) ਅਧੀਨ ਇਸ਼ਤਿਹਾਰੀ ਕਾਰਵਾਈ ਸ਼ੁਰੂ ਹੋਣ ਅਤੇ ਭਗੌੜਾ ਘੋਸ਼ਿਤ ਹੋਣ ਉਪਰੰਤ ਧਾਰਾ 438 CrPC / 482 BNSS ਅਧੀਨ ਅਗਾਊਂ ਜ਼ਮਾਨਤ ਆਮ ਤੌਰ ਉੱਤੇ ਵਰਜਿਤ ਹੈ; ਪਹਿਲਾਂ PO ਹੁਕਮ ਨੂੰ ਸਿੱਧੀ ਚੁਣੌਤੀ ਦੇਣੀ ਚਾਹੀਦੀ ਹੈ.',
    hi: 'सर्वोच्च न्यायालय (2024 INSC 202) ने निर्णय दिया कि धारा 82 CrPC (अब धारा 84 BNSS) के तहत उद्घोषणा जारी होने के बाद अग्रिम जमानत सामान्यतः वर्जित है; पहले उद्घोषणा आदेश को चुनौती देनी चाहिए।',
  },
  'prec-sci-daljit-singh-2025-insc-21': {
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ (2025 INSC 21) ਨੇ ਧਾਰਾ 174A IPC (ਹੁਣ ਧਾਰਾ 209 BNS) ਦੇ ਸੁਤੰਤਰ ਅਪਰਾਧ ਹੋਣ ਅਤੇ ਨੁਕਸਦਾਰ PO ਹੁਕਮ ਜਾਂ ਮੂਲ ਧਾਰਾ 138 NI Act ਵਿਵਾਦ ਦੇ ਸਮਝੌਤੇ ਉਪਰੰਤ consequential FIR ਰੱਦ ਕਰਨ ਦੇ ਮਾਪਦੰਡ ਸਪਸ਼ਟ ਕੀਤੇ.',
    hi: 'सर्वोच्च न्यायालय (2025 INSC 21) ने धारा 174A IPC (अब धारा 209 BNS) की स्वतंत्र प्रकृति तथा त्रुटिपूर्ण उद्घोषणा या मूल विवाद के समझौते पर FIR निरस्तीकरण के मानदंड स्पष्ट किए।',
  },
};

const FROM_DRAFT_SCI_RECORDS_UNVERIFIED: IndexedJudgmentRecord[] = DRAFT_UNVERIFIED_PRECEDENT_RECORDS.map((p) => {
  const localized = DRAFT_SCI_BILINGUAL_HEADNOTES_UNVERIFIED[p.precedentId] ?? {
    pa: `[ਡਰਾਫਟ — ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਬਾਕੀ] ${p.ratio}`,
    hi: `[ड्राफ्ट — कानूनी सत्यापन लंबित] ${p.ratio}`,
  };
  const citationLabel =
    p.neutralCitation && !p.neutralCitation.startsWith('VERIFICATION PENDING')
      ? p.neutralCitation
      : p.reportedCitation && !p.reportedCitation.startsWith('VERIFICATION PENDING')
        ? p.reportedCitation
        : p.caseTypeNumberYear;

  return {
    id: p.precedentId,
    slug: p.slug,
    sourceDataset: 'draft_sci_brief_unverified',
    caseTitle: p.title,
    citation: citationLabel,
    neutralCitation: p.neutralCitation,
    courtKey: classifyCourtKey(p.court),
    courtName: p.court,
    benchLabel: p.coram,
    benchStrength: classifyBenchStrength(p.coram),
    decisionDate: p.decisionDate,
    decisionYear: extractYear(p.decisionDate),
    statutes: p.applicableLaw,
    linkedStatutoryMappingIds: inferLinkedStatutoryMappingIds(p.applicableLaw, `${p.title} ${p.ratio}`),
    headnote: {
      en: p.ratio,
      pa: localized.pa,
      hi: localized.hi,
    },
    summary: `${p.facts} ${p.reasoning} [Draft — checking still pending; based on the official Supreme Court PDF and awaiting owner review.]`,
    officialSourceUrl: p.officialUrl || 'https://www.sci.gov.in/',
    editorialStage: 'draft',
    precedentTreatment: 'unverified',
    treatmentScopeNote:
      'Draft — checking still pending. Based on the official Supreme Court PDF; it must be checked before publication.',
    fourPartVerification: makeUnverifiedFourPart(p.officialUrl || 'https://www.sci.gov.in/'),
    precedentRelationships: [],
    syntheticDemoRecord: false,
    punjabRelevance: p.punjabRelevance,
  };
});

export const INDEXED_JUDGMENT_RECORDS: IndexedJudgmentRecord[] = [
  ...FROM_SAMPLE_JUDGMENTS,
  ...FROM_PRECEDENT_RECORDS,
  ...SYNTHETIC_FACET_FIXTURES,
  ...FROM_DRAFT_SCI_RECORDS_UNVERIFIED,
];

export function assertJudgmentSearchStorageSafety(): JudgmentSearchStoragePolicy {
  const clientNoteCheck = canPersistToUnencryptedLocalStorage({
    recordType: 'client_note',
    containsConfidentialClientData: true,
    isEncrypted: false,
  });
  const bookmarkCheck = canPersistToUnencryptedLocalStorage({
    recordType: 'public_bookmark',
    containsConfidentialClientData: false,
    isEncrypted: false,
  });

  return {
    unencryptedClientNotesAllowed: false,
    publicUiBookmarksAllowed: bookmarkCheck.allowed,
    clientNoteGuardReason: clientNoteCheck.reason,
    bookmarkGuardReason: bookmarkCheck.reason,
  };
}

function buildFacetCounts(records: ReadonlyArray<IndexedJudgmentRecord>): JudgmentFacetCounts {
  const courts: Record<CourtFacetKey, number> = {
    supreme_court: 0,
    phhc: 0,
    district_sessions: 0,
  };
  const benches: Record<BenchStrengthKey, number> = {
    single_bench: 0,
    division_bench: 0,
    full_constitution_bench: 0,
    unspecified: 0,
  };
  const treatments: Record<PrecedentTreatmentStatus, number> = {
    unverified: 0,
    no_negative_treatment_found: 0,
    positively_verified_with_evidence: 0,
    distinguished: 0,
    doubted: 0,
    overruled_in_part: 0,
    overruled: 0,
  };
  // Mapping ids are caller-controlled strings: count in Maps and build
  // plain objects with Object.fromEntries so '__proto__'/'constructor'
  // are ordinary own keys, never prototype access or silent loss.
  const yearCounts = new Map<string, number>();
  const mappingCounts = new Map<string, number>();

  for (const r of records) {
    courts[r.courtKey] = (courts[r.courtKey] ?? 0) + 1;
    benches[r.benchStrength] = (benches[r.benchStrength] ?? 0) + 1;
    treatments[r.precedentTreatment] = (treatments[r.precedentTreatment] ?? 0) + 1;
    const yKey = String(r.decisionYear);
    yearCounts.set(yKey, (yearCounts.get(yKey) ?? 0) + 1);
    for (const mId of r.linkedStatutoryMappingIds) {
      mappingCounts.set(mId, (mappingCounts.get(mId) ?? 0) + 1);
    }
  }

  return {
    courts, benches, treatments,
    years: Object.fromEntries(yearCounts),
    statuteMappings: Object.fromEntries(mappingCounts),
  };
}

export function searchJudgments(
  options: JudgmentSearchOptions = {},
  corpus: ReadonlyArray<IndexedJudgmentRecord> = INDEXED_JUDGMENT_RECORDS
): JudgmentSearchResult {
  const storagePolicy = assertJudgmentSearchStorageSafety();
  const corpusSnapshot = snapshotArray(corpus, MAX_CORPUS_RECORDS);
  const seenIds = new Set<string>();
  const records: IndexedJudgmentRecord[] = [];
  if (corpusSnapshot) {
    for (const raw of corpusSnapshot) {
      const record = sanitizeIndexedRecord(raw);
      if (!record || seenIds.has(record.id)) continue;
      seenIds.add(record.id);
      records.push(record);
    }
  }
  const facets = buildFacetCounts(records);
  const fail = (error: string): JudgmentSearchResult => ({
    ok: false,
    error,
    results: [],
    totalCount: 0,
    facets,
    storagePolicy,
  });

  if (!corpusSnapshot) return fail('Judgment corpus is malformed or too large.');
  const opts = ownSnapshot(options, [
    'q', 'court', 'bench', 'yearFrom', 'yearTo', 'statute', 'treatment', 'editorialStage',
  ]);
  if (!opts) return fail('Judgment search options are malformed.');
  const { q, court, bench, yearFrom, yearTo, statute, treatment, editorialStage } = opts;

  if (q !== undefined && (typeof q !== 'string' || q.length > MAX_SEARCH_QUERY_CHARS)) {
    return fail('Search query is malformed or too long.');
  }
  if (statute !== undefined && (typeof statute !== 'string' || statute.length > MAX_SEARCH_QUERY_CHARS)) {
    return fail('Statute filter is malformed or too long.');
  }
  if (court !== undefined && court !== 'all' && (typeof court !== 'string' || !COURT_KEYS.includes(court))) {
    return fail(`Unsupported court filter "${String(court).slice(0, 64)}".`);
  }
  if (bench !== undefined && bench !== 'all' && (typeof bench !== 'string' || !BENCH_KEYS.includes(bench))) {
    return fail(`Unsupported bench filter "${String(bench).slice(0, 64)}".`);
  }
  for (const year of [yearFrom, yearTo]) {
    if (
      year !== undefined &&
      (typeof year !== 'number' || !Number.isSafeInteger(year) || year < 1000 || year > 9999)
    ) {
      return fail('Year filters must be whole years between 1000 and 9999.');
    }
  }
  // Enforce Correction #1: strictly reject good_law or unsupported treatment filters
  if (treatment !== undefined && treatment !== 'all') {
    if (treatment === 'good_law') {
      return fail('That treatment filter is not available. Please choose one of the treatment options shown.');
    }
    if (typeof treatment !== 'string' || !(PRECEDENT_TREATMENT_STATUSES as readonly string[]).includes(treatment)) {
      return fail(`Unsupported precedent treatment filter "${String(treatment).slice(0, 64)}".`);
    }
  }
  if (editorialStage !== undefined && editorialStage !== 'all') {
    if (
      typeof editorialStage !== 'string' ||
      !(EDITORIAL_STAGES as readonly string[]).includes(editorialStage)
    ) {
      return fail(`Unsupported editorialStage filter "${String(editorialStage).slice(0, 64)}".`);
    }
  }
  if (typeof yearFrom === 'number' && typeof yearTo === 'number' && yearFrom > yearTo) {
    return fail(`Invalid year range: yearFrom (${yearFrom}) cannot exceed yearTo (${yearTo}).`);
  }

  const normalizedQuery = (typeof q === 'string' ? q : '').trim().toLowerCase();
  const queryTerms = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];
  if (queryTerms.length > MAX_SEARCH_TERMS) return fail('Search query has too many terms.');
  const normalizedStatute = (typeof statute === 'string' ? statute : '').trim().toLowerCase();

  const filtered = records.filter((record) => {
    if (court && court !== 'all' && record.courtKey !== court) return false;
    if (bench && bench !== 'all' && record.benchStrength !== bench) return false;
    if (typeof yearFrom === 'number' && record.decisionYear < yearFrom) return false;
    if (typeof yearTo === 'number' && record.decisionYear > yearTo) return false;
    if (treatment && treatment !== 'all' && record.precedentTreatment !== treatment) return false;
    if (editorialStage && editorialStage !== 'all' && record.editorialStage !== editorialStage) {
      return false;
    }
    if (normalizedStatute && normalizedStatute !== 'all') {
      const mappingMatch = record.linkedStatutoryMappingIds.some(
        (id) => id.toLowerCase() === normalizedStatute
      );
      const statuteTextMatch = record.statutes.some((st) =>
        st.toLowerCase().includes(normalizedStatute)
      );
      if (!mappingMatch && !statuteTextMatch) return false;
    }
    if (queryTerms.length > 0) {
      const haystack = [
        record.caseTitle,
        record.citation,
        record.neutralCitation ?? '',
        record.courtName,
        record.benchLabel,
        record.statutes.join(' '),
        record.headnote.en,
        record.headnote.pa,
        record.headnote.hi,
        record.summary,
        record.punjabRelevance ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!queryTerms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });

  return {
    ok: true,
    results: filtered,
    totalCount: filtered.length,
    facets,
    storagePolicy,
  };
}

export function getLinkedJudgmentStatutoryMappings(
  record: IndexedJudgmentRecord
): StatutoryMappingRecord[] {
  const snap = ownSnapshot(record, ['linkedStatutoryMappingIds']);
  const ids = snap ? stringArraySnapshot(snap.linkedStatutoryMappingIds, 256) : null;
  if (!ids) return [];
  const seen = new Set<string>();
  const out: StatutoryMappingRecord[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const found = STATUTORY_MAPPINGS.find((m) => m.id === id);
    if (found) out.push(found);
  }
  return out;
}

export interface JudgmentVerificationSubmission {
  recordId: string;
  fromStage: EditorialStage;
  toStage: EditorialStage;
  actorIsSoleOwner: boolean;
  precedentTreatment: string;
  verification?: Partial<FourPartVerificationRecord>;
  precedentRelationships: PrecedentRelationshipInput[];
}

export function validateJudgmentVerificationSubmission(
  input: JudgmentVerificationSubmission
): { ok: boolean; isPositivelyVerified: boolean; errors: string[] } {
  const errors: string[] = [];
  const snap = ownSnapshot(input, [
    'recordId', 'fromStage', 'toStage', 'actorIsSoleOwner',
    'precedentTreatment', 'verification', 'precedentRelationships',
  ]);
  if (!snap) {
    return { ok: false, isPositivelyVerified: false, errors: ['Verification submission is malformed.'] };
  }
  const relationships = snapshotArray(snap.precedentRelationships, 256);
  if (!isNonBlankString(snap.recordId)) {
    errors.push('recordId is required.');
  }
  if (!relationships) {
    errors.push('precedentRelationships must be an array.');
  }

  // 1. Validate editorial stage transition (blocks non-owner verify & incomplete 4-part proof)
  const stageCheck = canTransitionEditorialStage({
    from: snap.fromStage as EditorialStage,
    to: snap.toStage as EditorialStage,
    // Only a strict boolean true counts as sole-owner authority.
    actorIsSoleOwner: snap.actorIsSoleOwner === true,
    verification: snap.verification as FourPartVerificationRecord | undefined,
  });
  if (!stageCheck.allowed) {
    errors.push(...stageCheck.reasons);
  }

  // 2. Validate every precedent relationship has complete evidence metadata
  const relationshipList = relationships ?? [];
  for (let i = 0; i < relationshipList.length; i += 1) {
    const relCheck = validatePrecedentRelationship(
      relationshipList[i] as PrecedentRelationshipInput
    );
    if (!relCheck.ok) {
      errors.push(...relCheck.errors.map((e) => `precedentRelationships[${i}].${e}`));
    }
  }

  // 3. Validate precedent treatment status (rejects good_law & unverified positive claims)
  const treatmentCheck = validatePrecedentTreatment({
    status: snap.precedentTreatment as string,
    evidenceCount: relationshipList.length,
    verification: snap.verification as FourPartVerificationRecord | undefined,
  });
  if (!treatmentCheck.ok) {
    errors.push(...treatmentCheck.errors);
  }

  // 4. Explicit 4-part check whenever verification is provided for verified stage
  if (snap.toStage === 'verified') {
    const fourPart = validateFourPartVerification(snap.verification as FourPartVerificationRecord | undefined);
    if (!fourPart.ok) {
      for (const err of fourPart.errors) {
        if (!errors.includes(err)) errors.push(err);
      }
    }
  }

  return {
    ok: errors.length === 0,
    isPositivelyVerified: treatmentCheck.isPositivelyVerified && errors.length === 0,
    errors,
  };
}

export interface JudgmentSearchUiStrings {
  pageTitle: string;
  subtitle: string;
  searchPlaceholder: string;
  courtLabel: string;
  benchLabel: string;
  yearFromLabel: string;
  yearToLabel: string;
  statuteLabel: string;
  treatmentLabel: string;
  resetFiltersLabel: string;
  resultsSummary: string;
  noResultsTitle: string;
  noResultsBody: string;
  verificationBreakdownLabel: string;
  statutoryCrossLinksLabel: string;
  precedentEvidenceLabel: string;
  storageNoticeLabel: string;
  disclaimerHeading: string;
  disclaimerBody: string;
  breadcrumbTitle: string;
  phaseBadge: string;
  verificationGate: string;
  allCourts: string;
  allBenches: string;
  allTreatmentStatuses: string;
  allStatutes: string;
  anyYear: string;
  newlyIntroduced: string;
  repealed: string;
  stage: string;
  syntheticDemo: string;
  redacted: string;
  decisionDate: string;
  precedentChain: string;
  officialPortal: string;
  pillarDocument: string;
  pillarIdentity: string;
  pillarParagraphs: string;
  pillarTreatment: string;
  complete: string;
  pendingReview: string;
  typeLabel: string;
  citingLabel: string;
  targetLabel: string;
  excerptLabel: string;
  sourceLabel: string;
  verificationIdLabel: string;
  reviewerLabel: string;
  languageSwitcherAria: string;
  filtersAria: string;
  searchInputAria: string;
  resultsAria: string;
}

const UI_STRINGS: Record<'en' | 'pa' | 'hi', JudgmentSearchUiStrings> = {
  en: {
    pageTitle: 'Advanced Judgment & Citation Search',
    subtitle: 'Search judgments by court, bench, year and statute, and see how later courts have treated them',
    searchPlaceholder: 'Search case title, neutral/reporter citation, headnote, or section (e.g. 52A NDPS, 531 BNSS, 63 BSA)...',
    courtLabel: 'Court',
    benchLabel: 'Bench Strength',
    yearFromLabel: 'Year From',
    yearToLabel: 'Year To',
    statuteLabel: 'Statutory Link',
    treatmentLabel: 'How Later Courts Treated It',
    resetFiltersLabel: 'Reset Filters',
    resultsSummary: 'Indexed Records',
    noResultsTitle: 'No matching judgment records',
    noResultsBody: 'Adjust your search query or facet filters to view available draft/sample academy records.',
    verificationBreakdownLabel: 'Checking Details',
    statutoryCrossLinksLabel: 'Related Statutory Provisions',
    precedentEvidenceLabel: 'Evidence-Backed Precedent Links',
    storageNoticeLabel: 'Privacy: confidential client research notes are never saved in this browser without encryption.',
    disclaimerHeading: 'Please Check Before Relying on a Judgment',
    disclaimerBody: JUDGMENT_SEARCH_DISCLAIMER.en,
    breadcrumbTitle: 'Judgment & Citation Search',
    phaseBadge: 'Legal Research',
    verificationGate: 'Not Yet Checked Against Official Records',
    allCourts: 'All Courts',
    allBenches: 'All Benches',
    allTreatmentStatuses: 'All later-court outcomes',
    allStatutes: 'All Statutes',
    anyYear: 'Any Year',
    newlyIntroduced: 'Newly Introduced',
    repealed: 'Repealed',
    stage: 'Status:',
    syntheticDemo: 'SYNTHETIC DEMO — NOT A REAL JUDGMENT',
    redacted: 'Redacted / Statutory Confidentiality',
    decisionDate: 'Decision Date:',
    precedentChain: 'See Related Judgments',
    officialPortal: 'Official Portal Reference',
    pillarDocument: '1. Document Checked',
    pillarIdentity: '2. Case Identity Checked',
    pillarParagraphs: '3. Relevant Paragraphs Checked',
    pillarTreatment: '4. Later court decisions checked',
    complete: 'Complete',
    pendingReview: 'Checking Still Pending',
    typeLabel: 'Type:',
    citingLabel: 'Citing:',
    targetLabel: 'Target:',
    excerptLabel: 'Excerpt:',
    sourceLabel: 'Source:',
    verificationIdLabel: 'Verification ID:',
    reviewerLabel: 'Reviewer:',
    languageSwitcherAria: 'Language switcher',
    filtersAria: 'Judgment search and facet filters',
    searchInputAria: 'Search judgments and citations',
    resultsAria: 'Judgment search results',
  },
  pa: {
    pageTitle: 'ਐਡਵਾਂਸਡ ਫੈਸਲੇ ਅਤੇ ਹਵਾਲਾ ਖੋਜ',
    subtitle: 'ਅਦਾਲਤ, ਬੈਂਚ, ਸਾਲ ਅਤੇ ਕਾਨੂੰਨ ਅਨੁਸਾਰ ਫੈਸਲੇ ਖੋਜੋ ਅਤੇ ਵੇਖੋ ਕਿ ਬਾਅਦ ਦੀਆਂ ਅਦਾਲਤਾਂ ਨੇ ਉਨ੍ਹਾਂ ਨੂੰ ਕਿਵੇਂ ਲਿਆ',
    searchPlaceholder: 'ਕੇਸ ਦਾ ਨਾਮ, ਸਾਈਟੇਸ਼ਨ, ਹੈੱਡਨੋਟ ਜਾਂ ਧਾਰਾ ਖੋਜੋ (ਜਿਵੇਂ 52A NDPS, 531 BNSS, 63 BSA)...',
    courtLabel: 'ਅਦਾਲਤ',
    benchLabel: 'ਬੈਂਚ ਦੀ ਤਾਕਤ',
    yearFromLabel: 'ਸਾਲ ਤੋਂ',
    yearToLabel: 'ਸਾਲ ਤੱਕ',
    statuteLabel: 'ਕਾਨੂੰਨੀ ਧਾਰਾ ਲਿੰਕ',
    treatmentLabel: 'ਬਾਅਦ ਦੀਆਂ ਅਦਾਲਤਾਂ ਨੇ ਕਿਵੇਂ ਲਿਆ',
    resetFiltersLabel: 'ਫਿਲਟਰ ਰੀਸੈੱਟ ਕਰੋ',
    resultsSummary: 'ਸੂਚੀਬੱਧ ਰਿਕਾਰਡ',
    noResultsTitle: 'ਕੋਈ ਮਿਲਦਾ-ਜੁਲਦਾ ਫੈਸਲਾ ਰਿਕਾਰਡ ਨਹੀਂ ਮਿਲਿਆ',
    noResultsBody: 'ਉਪਲਬਧ ਡਰਾਫ਼ਟ/ਨਮੂਨਾ ਅਕੈਡਮੀ ਰਿਕਾਰਡ ਵੇਖਣ ਲਈ ਖੋਜ ਜਾਂ ਫਿਲਟਰ ਬਦਲੋ।',
    verificationBreakdownLabel: 'ਜਾਂਚ ਦਾ ਵੇਰਵਾ',
    statutoryCrossLinksLabel: 'ਸੰਬੰਧਿਤ ਕਾਨੂੰਨੀ ਧਾਰਾਵਾਂ',
    precedentEvidenceLabel: 'ਸਬੂਤ-ਅਧਾਰਤ ਪੂਰਵ-ਨਿਰਣਾ ਲਿੰਕ',
    storageNoticeLabel: 'ਗੋਪਨੀਯਤਾ: ਗੁਪਤ ਕਲਾਇੰਟ ਨੋਟਸ ਇਸ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ ਬਿਨਾਂ ਇਨਕ੍ਰਿਪਸ਼ਨ ਕਦੇ ਸੇਵ ਨਹੀਂ ਕੀਤੇ ਜਾਂਦੇ।',
    disclaimerHeading: 'ਫੈਸਲੇ ਉੱਤੇ ਭਰੋਸਾ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਜਾਂਚੋ',
    disclaimerBody: JUDGMENT_SEARCH_DISCLAIMER.pa,
    breadcrumbTitle: 'ਫ਼ੈਸਲਾ ਅਤੇ ਹਵਾਲਾ ਖੋਜ',
    phaseBadge: 'ਕਾਨੂੰਨੀ ਖੋਜ',
    verificationGate: 'ਅਧਿਕਾਰਤ ਰਿਕਾਰਡ ਨਾਲ ਜਾਂਚ ਬਾਕੀ ਹੈ',
    allCourts: 'ਸਾਰੀਆਂ ਅਦਾਲਤਾਂ',
    allBenches: 'ਸਾਰੇ ਬੈਂਚ',
    allTreatmentStatuses: 'ਬਾਅਦ ਦੀਆਂ ਅਦਾਲਤਾਂ ਦੇ ਸਾਰੇ ਨਤੀਜੇ',
    allStatutes: 'ਸਾਰੇ ਕਾਨੂੰਨ',
    anyYear: 'ਕੋਈ ਵੀ ਸਾਲ',
    newlyIntroduced: 'ਨਵਾਂ ਪੇਸ਼ ਕੀਤਾ',
    repealed: 'ਰੱਦ ਕੀਤਾ',
    stage: 'ਸਥਿਤੀ:',
    syntheticDemo: 'ਨਮੂਨਾ ਡੈਮੋ — ਅਸਲ ਫ਼ੈਸਲਾ ਨਹੀਂ',
    redacted: 'ਛੁਪਾਇਆ / ਕਾਨੂੰਨੀ ਗੋਪਨੀਯਤਾ',
    decisionDate: 'ਫ਼ੈਸਲੇ ਦੀ ਤਾਰੀਖ਼:',
    precedentChain: 'ਸੰਬੰਧਿਤ ਫੈਸਲੇ ਵੇਖੋ',
    officialPortal: 'ਅਧਿਕਾਰਤ ਪੋਰਟਲ ਹਵਾਲਾ',
    pillarDocument: '1. ਦਸਤਾਵੇਜ਼ ਜਾਂਚਿਆ',
    pillarIdentity: '2. ਕੇਸ ਪਛਾਣ ਜਾਂਚੀ',
    pillarParagraphs: '3. ਸੰਬੰਧਿਤ ਪੈਰੇ ਜਾਂਚੇ',
    pillarTreatment: '4. ਬਾਅਦ ਦੇ ਅਦਾਲਤੀ ਫ਼ੈਸਲੇ ਜਾਂਚੇ',
    complete: 'ਪੂਰਾ',
    pendingReview: 'ਜਾਂਚ ਬਾਕੀ ਹੈ',
    typeLabel: 'ਕਿਸਮ:',
    citingLabel: 'ਹਵਾਲਾ ਦੇਣ ਵਾਲਾ:',
    targetLabel: 'ਨਿਸ਼ਾਨਾ:',
    excerptLabel: 'ਅੰਸ਼:',
    sourceLabel: 'ਸਰੋਤ:',
    verificationIdLabel: 'ਤਸਦੀਕ ID:',
    reviewerLabel: 'ਸਮੀਖਿਅਕ:',
    // TODO(Sim review): new PA aria translations, i18n audit 2026-12-24.
    languageSwitcherAria: 'ਭਾਸ਼ਾ ਚੁਣੋ',
    filtersAria: 'ਫ਼ੈਸਲਾ ਖੋਜ ਅਤੇ ਫਿਲਟਰ',
    searchInputAria: 'ਫ਼ੈਸਲੇ ਅਤੇ ਹਵਾਲੇ ਖੋਜੋ',
    resultsAria: 'ਫ਼ੈਸਲਾ ਖੋਜ ਨਤੀਜੇ',
  },
  hi: {
    pageTitle: 'उन्नत निर्णय एवं उद्धरण खोज',
    subtitle: 'न्यायालय, पीठ, वर्ष और क़ानून के अनुसार निर्णय खोजें और देखें कि बाद के न्यायालयों ने उन्हें कैसे लिया',
    searchPlaceholder: 'केस शीर्षक, उद्धरण, हेडनोट या धारा खोजें (जैसे 52A NDPS, 531 BNSS, 63 BSA)...',
    courtLabel: 'न्यायालय',
    benchLabel: 'पीठ की संरचना',
    yearFromLabel: 'वर्ष से',
    yearToLabel: 'वर्ष तक',
    statuteLabel: 'वैधानिक लिंक',
    treatmentLabel: 'बाद के न्यायालयों ने कैसे लिया',
    resetFiltersLabel: 'फ़िल्टर रीसेट करें',
    resultsSummary: 'सूचीबद्ध अभिलेख',
    noResultsTitle: 'कोई मेल खाता निर्णय अभिलेख नहीं मिला',
    noResultsBody: 'उपलब्ध ड्राफ्ट/नमूना अकादमी अभिलेख देखने के लिए खोज या फ़िल्टर बदलें।',
    verificationBreakdownLabel: 'जाँच का विवरण',
    statutoryCrossLinksLabel: 'संबंधित वैधानिक प्रावधान',
    precedentEvidenceLabel: 'साक्ष्य-आधारित पूर्वनिर्णय लिंक',
    storageNoticeLabel: 'गोपनीयता: गोपनीय क्लाइंट नोट्स इस ब्राउज़र में बिना एन्क्रिप्शन कभी सहेजे नहीं जाते।',
    disclaimerHeading: 'निर्णय पर भरोसा करने से पहले जाँचें',
    disclaimerBody: JUDGMENT_SEARCH_DISCLAIMER.hi,
    breadcrumbTitle: 'निर्णय एवं उद्धरण खोज',
    phaseBadge: 'कानूनी शोध',
    verificationGate: 'आधिकारिक अभिलेख से जाँच अभी बाकी है',
    allCourts: 'सभी न्यायालय',
    allBenches: 'सभी पीठें',
    allTreatmentStatuses: 'बाद के न्यायालयों के सभी परिणाम',
    allStatutes: 'सभी क़ानून',
    anyYear: 'कोई भी वर्ष',
    newlyIntroduced: 'नया प्रस्तुत',
    repealed: 'निरसित',
    stage: 'स्थिति:',
    syntheticDemo: 'नमूना डेमो — वास्तविक निर्णय नहीं',
    redacted: 'छिपाया गया / वैधानिक गोपनीयता',
    decisionDate: 'निर्णय तिथि:',
    precedentChain: 'संबंधित निर्णय देखें',
    officialPortal: 'आधिकारिक पोर्टल संदर्भ',
    pillarDocument: '1. दस्तावेज़ जाँचा गया',
    pillarIdentity: '2. केस पहचान जाँची गई',
    pillarParagraphs: '3. प्रासंगिक पैरे जाँचे गए',
    pillarTreatment: '4. बाद के न्यायालय निर्णय जाँचे गए',
    complete: 'पूर्ण',
    pendingReview: 'जाँच अभी बाकी है',
    typeLabel: 'प्रकार:',
    citingLabel: 'उद्धरण देने वाला:',
    targetLabel: 'लक्ष्य:',
    excerptLabel: 'अंश:',
    sourceLabel: 'स्रोत:',
    verificationIdLabel: 'सत्यापन ID:',
    reviewerLabel: 'समीक्षक:',
    // TODO(Sim review): new HI aria translations, i18n audit 2026-12-24.
    languageSwitcherAria: 'भाषा चुनें',
    filtersAria: 'निर्णय खोज एवं फ़िल्टर',
    searchInputAria: 'निर्णय एवं उद्धरण खोजें',
    resultsAria: 'निर्णय खोज परिणाम',
  },
};

export function getLocalizedJudgmentSearchStrings(mode: LanguageMode): JudgmentSearchUiStrings {
  if (mode === 'bilingual') {
    const en = UI_STRINGS.en;
    const pa = UI_STRINGS.pa;
    return {
      pageTitle: `${en.pageTitle} · ${pa.pageTitle}`,
      subtitle: `${en.subtitle} / ${pa.subtitle}`,
      searchPlaceholder: en.searchPlaceholder,
      courtLabel: `${en.courtLabel} / ${pa.courtLabel}`,
      benchLabel: `${en.benchLabel} / ${pa.benchLabel}`,
      yearFromLabel: `${en.yearFromLabel} / ${pa.yearFromLabel}`,
      yearToLabel: `${en.yearToLabel} / ${pa.yearToLabel}`,
      statuteLabel: `${en.statuteLabel} / ${pa.statuteLabel}`,
      treatmentLabel: `${en.treatmentLabel} / ${pa.treatmentLabel}`,
      resetFiltersLabel: `${en.resetFiltersLabel} / ${pa.resetFiltersLabel}`,
      resultsSummary: `${en.resultsSummary} / ${pa.resultsSummary}`,
      noResultsTitle: `${en.noResultsTitle} / ${pa.noResultsTitle}`,
      noResultsBody: en.noResultsBody,
      verificationBreakdownLabel: `${en.verificationBreakdownLabel} / ${pa.verificationBreakdownLabel}`,
      statutoryCrossLinksLabel: `${en.statutoryCrossLinksLabel} / ${pa.statutoryCrossLinksLabel}`,
      precedentEvidenceLabel: `${en.precedentEvidenceLabel} / ${pa.precedentEvidenceLabel}`,
      storageNoticeLabel: `${en.storageNoticeLabel} / ${pa.storageNoticeLabel}`,
      disclaimerHeading: `${en.disclaimerHeading} / ${pa.disclaimerHeading}`,
      disclaimerBody: `${en.disclaimerBody} | ${pa.disclaimerBody}`,
      breadcrumbTitle: `${en.breadcrumbTitle} / ${pa.breadcrumbTitle} `,
      phaseBadge: `${en.phaseBadge} / ${pa.phaseBadge} `,
      verificationGate: `${en.verificationGate} / ${pa.verificationGate} `,
      allCourts: `${en.allCourts} / ${pa.allCourts} `,
      allBenches: `${en.allBenches} / ${pa.allBenches} `,
      allTreatmentStatuses: `${en.allTreatmentStatuses} / ${pa.allTreatmentStatuses} `,
      allStatutes: `${en.allStatutes} / ${pa.allStatutes} `,
      anyYear: `${en.anyYear} / ${pa.anyYear} `,
      newlyIntroduced: `${en.newlyIntroduced} / ${pa.newlyIntroduced} `,
      repealed: `${en.repealed} / ${pa.repealed} `,
      stage: `${en.stage} / ${pa.stage} `,
      syntheticDemo: `${en.syntheticDemo} / ${pa.syntheticDemo} `,
      redacted: `${en.redacted} / ${pa.redacted} `,
      decisionDate: `${en.decisionDate} / ${pa.decisionDate} `,
      precedentChain: `${en.precedentChain} / ${pa.precedentChain} `,
      officialPortal: `${en.officialPortal} / ${pa.officialPortal} `,
      pillarDocument: `${en.pillarDocument} / ${pa.pillarDocument} `,
      pillarIdentity: `${en.pillarIdentity} / ${pa.pillarIdentity} `,
      pillarParagraphs: `${en.pillarParagraphs} / ${pa.pillarParagraphs} `,
      pillarTreatment: `${en.pillarTreatment} / ${pa.pillarTreatment} `,
      complete: `${en.complete} / ${pa.complete} `,
      pendingReview: `${en.pendingReview} / ${pa.pendingReview} `,
      typeLabel: `${en.typeLabel} / ${pa.typeLabel} `,
      citingLabel: `${en.citingLabel} / ${pa.citingLabel} `,
      targetLabel: `${en.targetLabel} / ${pa.targetLabel} `,
      excerptLabel: `${en.excerptLabel} / ${pa.excerptLabel} `,
      sourceLabel: `${en.sourceLabel} / ${pa.sourceLabel} `,
      verificationIdLabel: `${en.verificationIdLabel} / ${pa.verificationIdLabel} `,
      reviewerLabel: `${en.reviewerLabel} / ${pa.reviewerLabel} `,
      languageSwitcherAria: `${en.languageSwitcherAria} / ${pa.languageSwitcherAria}`,
      filtersAria: `${en.filtersAria} / ${pa.filtersAria}`,
      searchInputAria: `${en.searchInputAria} / ${pa.searchInputAria}`,
      resultsAria: `${en.resultsAria} / ${pa.resultsAria}`,
    };
  }
  if (mode === 'pa' || mode === 'hi') return UI_STRINGS[mode];
  return UI_STRINGS.en;
}

export function formatJudgmentLocalizedText(text: LocalizedText, mode: LanguageMode): string {
  const snap = ownSnapshot(text, ['en', 'pa', 'hi']);
  if (!snap) return '';
  const en = typeof snap.en === 'string' ? snap.en : '';
  const pa = typeof snap.pa === 'string' ? snap.pa : '';
  const hi = typeof snap.hi === 'string' ? snap.hi : '';
  if (mode === 'bilingual') return `${en} — ${pa}`;
  if (mode === 'en') return en;
  if (mode === 'pa') return pa;
  if (mode === 'hi') return hi;
  return '';
}

export const COURT_FACET_LABELS: Record<CourtFacetKey, LocalizedText> = {
  supreme_court: {
    en: 'Supreme Court of India',
    pa: 'ਸੁਪਰੀਮ ਕੋਰਟ ਆਫ਼ ਇੰਡੀਆ',
    hi: 'भारत का सर्वोच्च न्यायालय',
  },
  phhc: {
    en: 'Punjab & Haryana High Court',
    pa: 'ਪੰਜਾਬ ਅਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ',
    hi: 'पंजाब एवं हरियाणा उच्च न्यायालय',
  },
  district_sessions: {
    en: 'District & Sessions (Sangrur / Sunam)',
    pa: 'ਜ਼ਿਲ੍ਹਾ ਅਤੇ ਸੈਸ਼ਨ ਕੋਰਟ (ਸੰਗਰੂਰ / ਸੁਨਾਮ)',
    hi: 'जिला एवं सत्र न्यायालय (संगरूर / सुनाम)',
  },
};

export const BENCH_FACET_LABELS: Record<BenchStrengthKey, LocalizedText> = {
  single_bench: {
    en: 'Single Bench',
    pa: 'ਸਿੰਗਲ ਬੈਂਚ',
    hi: 'एकल पीठ',
  },
  division_bench: {
    en: 'Division Bench',
    pa: 'ਡਿਵੀਜ਼ਨ ਬੈਂਚ',
    hi: 'खंड पीठ (डिवीजन बेंच)',
  },
  full_constitution_bench: {
    en: 'Full / Constitution Bench',
    pa: 'ਫੁੱਲ / ਸੰਵਿਧਾਨਕ ਬੈਂਚ',
    hi: 'पूर्ण / संविधान पीठ',
  },
  unspecified: {
    en: 'Unspecified (Sample Placeholder)',
    pa: 'ਅਣ-ਨਿਰਧਾਰਤ (ਨਮੂਨਾ)',
    hi: 'अनिर्दिष्ट (नमूना)',
  },
};

export const TREATMENT_BADGE_LABELS: Record<PrecedentTreatmentStatus, LocalizedText> = {
  unverified: {
    en: 'Not checked yet (draft)',
    pa: 'ਅਜੇ ਜਾਂਚ ਨਹੀਂ ਹੋਈ (ਡਰਾਫ਼ਟ)',
    hi: 'अभी जाँच नहीं हुई (ड्राफ्ट)',
  },
  no_negative_treatment_found: {
    en: 'No criticism by a later court found in the checked records',
    pa: 'ਜਾਂਚੇ ਰਿਕਾਰਡਾਂ ਵਿੱਚ ਬਾਅਦ ਦੀ ਕਿਸੇ ਅਦਾਲਤ ਦੀ ਆਲੋਚਨਾ ਨਹੀਂ ਮਿਲੀ',
    hi: 'जाँचे गए अभिलेखों में बाद के न्यायालय की कोई आलोचना नहीं मिली',
  },
  positively_verified_with_evidence: {
    en: 'Verified, with evidence on record',
    pa: 'ਤਸਦੀਕ ਕੀਤਾ, ਸਬੂਤ ਰਿਕਾਰਡ ’ਤੇ ਹੈ',
    hi: 'सत्यापित, साक्ष्य रिकॉर्ड पर है',
  },
  distinguished: {
    en: 'Later court said its facts differ (distinguished) — evidence on record',
    pa: 'ਬਾਅਦ ਦੀ ਅਦਾਲਤ ਨੇ ਕਿਹਾ ਤੱਥ ਵੱਖਰੇ ਹਨ (distinguished) — ਸਬੂਤ ਰਿਕਾਰਡ ’ਤੇ',
    hi: 'बाद के न्यायालय ने कहा तथ्य भिन्न हैं (distinguished) — साक्ष्य रिकॉर्ड पर',
  },
  doubted: {
    en: 'Later court questioned it (doubted) — evidence on record',
    pa: 'ਬਾਅਦ ਦੀ ਅਦਾਲਤ ਨੇ ਇਸ ’ਤੇ ਸਵਾਲ ਚੁੱਕਿਆ (doubted) — ਸਬੂਤ ਰਿਕਾਰਡ ’ਤੇ',
    hi: 'बाद के न्यायालय ने इस पर प्रश्न उठाया (doubted) — साक्ष्य रिकॉर्ड पर',
  },
  overruled_in_part: {
    en: 'Partly set aside by a later court (overruled in part) — evidence on record',
    pa: 'ਬਾਅਦ ਦੀ ਅਦਾਲਤ ਨੇ ਅੰਸ਼ਕ ਰੂਪ ਵਿੱਚ ਰੱਦ ਕੀਤਾ (overruled in part) — ਸਬੂਤ ਰਿਕਾਰਡ ’ਤੇ',
    hi: 'बाद के न्यायालय ने आंशिक रूप से निरस्त किया (overruled in part) — साक्ष्य रिकॉर्ड पर',
  },
  overruled: {
    en: 'Set aside by a later court (overruled) — evidence on record',
    pa: 'ਬਾਅਦ ਦੀ ਅਦਾਲਤ ਨੇ ਰੱਦ ਕੀਤਾ (overruled) — ਸਬੂਤ ਰਿਕਾਰਡ ’ਤੇ',
    hi: 'बाद के न्यायालय ने निरस्त किया (overruled) — साक्ष्य रिकॉर्ड पर',
  },
};

// Shared constants/index are read-only: no caller may mutate the
// disclaimer, facet labels, UI strings or indexed records in place.
deepFreeze(JUDGMENT_SEARCH_DISCLAIMER);
deepFreeze(INDEXED_JUDGMENT_RECORDS);
deepFreeze(UI_STRINGS);
deepFreeze(COURT_FACET_LABELS);
deepFreeze(BENCH_FACET_LABELS);
deepFreeze(TREATMENT_BADGE_LABELS);
