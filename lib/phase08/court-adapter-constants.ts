import type { JudgmentDocumentClass } from '@/lib/sample-judgments';

/**
 * Slim client-reachable court-adapter constants/helpers, extracted verbatim
 * from lib/phase08/daily-judgments-adapters.ts so judgment-route client
 * surfaces do not pull that module's server-side ACADEMY_COURSES import
 * (lib/legal-data, ~1 MB graph) into First Load. The adapters module
 * re-exports everything here for existing server/other importers and keeps
 * flagAffectedLessonsForReview + ACADEMY_COURSES server-side. Content,
 * wording and behaviour are unchanged.
 */

export type AdapterExecutionMode = 'link_manual' | 'official_feed' | 'manual_manifest';
export type AdapterHealthStatus = 'healthy' | 'degraded' | 'offline' | 'circuit_open';
export type AdapterCircuitState = 'closed' | 'half_open' | 'open';
export type CourtDeskTabKey = 'all' | 'sci' | 'phhc' | 'sangrur' | 'statutes';
export interface OfficialCourtAdapter {
  adapterId: string;
  tabKey: Exclude<CourtDeskTabKey, 'all'>;
  courtCode: string;
  courtName: string;
  shortLabel: string;
  jurisdiction: string;
  baseUrl: string;
  directSearchUrl: string;
  directSearchLabel: string;
  documentClasses: JudgmentDocumentClass[];
  mode: AdapterExecutionMode;
  enabled: boolean;
  allowAutomation: boolean;
  healthStatus: AdapterHealthStatus;
  circuitState: AdapterCircuitState;
  lastAttemptAt: string;
  lastSuccessAt: string;
  consecutiveFailures: number;
  maxRetries: number;
  lookbackDays: number;
  scopeNote: string;
  neverAssumeEmptyNotice: string;
}

export interface PublicCourtStatusRecord {
  adapterId: string;
  tabKey: Exclude<CourtDeskTabKey, 'all'>;
  courtName: string;
  jurisdiction: string;
  portalUrl: string;
  directSearchUrl: string;
  directSearchLabel: string;
  mode: AdapterExecutionMode;
  enabled: boolean;
  healthStatus: AdapterHealthStatus;
  lastAttemptAt: string;
  lastSuccessAt: string;
  reviewedPublishedCount: number;
  pendingReviewCount: number;
  neverAssumeEmptyNotice: string;
}

export interface ReaderAlertSubscription {
  ownerId: string;
  optedIn: boolean;
  courtTabs: Array<Exclude<CourtDeskTabKey, 'all'>>;
  topics: string[];
  includeStatutes: boolean;
  frequency: 'daily_digest' | 'immediate_owner_verified';
}

export const OFFICIAL_COURT_DESK_TABS: ReadonlyArray<{
  id: CourtDeskTabKey;
  label: string;
  shortLabel: string;
}> = [
  { id: 'all', label: 'All Courts', shortLabel: 'All Courts' },
  { id: 'sci', label: 'Supreme Court (SCI)', shortLabel: 'SCI' },
  { id: 'phhc', label: 'Punjab & Haryana HC', shortLabel: 'P&H HC' },
  { id: 'sangrur', label: 'Sangrur / Sunam Courts', shortLabel: 'Sangrur & Sunam' },
  { id: 'statutes', label: 'Statutes & Gazette', shortLabel: 'Statutes & Gazette' },
];

export const DOCUMENT_CLASS_LABELS: Record<JudgmentDocumentClass, string> = {
  judgment: 'Judgment',
  daily_order: 'Daily Order / Zimni',
  circular: 'Practice Circular',
  statutory_amendment: 'Statutory Amendment',
  commencement_notification: 'Commencement Notification',
};

export const READER_ALERT_TOPIC_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'bail-anticipatory', label: 'Regular & Anticipatory Bail (BNSS)' },
  { id: 'ndps-52a', label: 'NDPS Act & Sec. 52A Sampling' },
  { id: 'bnss-531-transition', label: 'Sec. 531 BNSS Transitional Law' },
  { id: 'ni-act-138', label: 'Negotiable Instruments Act s. 138' },
  { id: 'superdari-property', label: 'Superdari & Seized Property' },
  { id: 'sangrur-sunam-practice', label: 'Sangrur / Sunam Court Notices' },
];

export const OFFICIAL_COURT_ADAPTERS: readonly OfficialCourtAdapter[] = [
  {
    adapterId: 'sci-daily-judgments',
    tabKey: 'sci',
    courtCode: 'SCI',
    courtName: 'Supreme Court of India',
    shortLabel: 'Supreme Court (SCI)',
    jurisdiction: 'National Constitutional & Criminal Appellate Jurisdiction',
    baseUrl: 'https://www.sci.gov.in/',
    directSearchUrl: 'https://www.sci.gov.in/judgements-judgement-date/',
    directSearchLabel: 'Search SCI Daily Judgments by Date',
    documentClasses: ['judgment', 'daily_order', 'circular'],
    mode: 'link_manual',
    enabled: false,
    allowAutomation: false,
    healthStatus: 'healthy',
    circuitState: 'closed',
    lastAttemptAt: '',
    lastSuccessAt: '',
    consecutiveFailures: 0,
    maxRetries: 3,
    lookbackDays: 2,
    scopeNote:
      'Primary official repository for Supreme Court criminal judgments, neutral citations (INSC), and daily orders.',
    neverAssumeEmptyNotice:
      'Empty Academy intake list means no reviewed SCI entries are staged or published yet — never that the Supreme Court issued zero orders.',
  },
  {
    adapterId: 'phhc-orders-judgments',
    tabKey: 'phhc',
    courtCode: 'PHHC',
    courtName: 'Punjab and Haryana High Court, Chandigarh',
    shortLabel: 'Punjab & Haryana HC',
    jurisdiction: 'Punjab, Haryana & U.T. Chandigarh High Court',
    baseUrl: 'https://highcourtchd.gov.in/',
    directSearchUrl: 'https://highcourtchd.gov.in/?trs=judgements',
    directSearchLabel: 'Search P&H HC Judgments & Orders',
    documentClasses: ['judgment', 'daily_order', 'circular'],
    mode: 'link_manual',
    enabled: false,
    allowAutomation: false,
    healthStatus: 'healthy',
    circuitState: 'closed',
    lastAttemptAt: '',
    lastSuccessAt: '',
    consecutiveFailures: 0,
    maxRetries: 3,
    lookbackDays: 2,
    scopeNote:
      'Official CRM-M bail/quashing orders, CRA-S criminal appeals, NDPS compliance rulings, and High Court Rules circulars.',
    neverAssumeEmptyNotice:
      'Empty Academy intake list means no reviewed P&H High Court orders are staged yet — never that the High Court issued zero orders.',
  },
  {
    adapterId: 'ecourts-sangrur-sunam',
    tabKey: 'sangrur',
    courtCode: 'SANGRUR_ECOURTS',
    courtName: 'District Courts, Sangrur & Sunam (eCourts)',
    shortLabel: 'Sangrur / Sunam Courts',
    jurisdiction: 'Sangrur Sessions Division & Sunam Sub-Division, Punjab',
    baseUrl: 'https://sangrur.dcourts.gov.in/',
    directSearchUrl: 'https://ecourts.gov.in/ecourts_home/',
    directSearchLabel: 'Search eCourts CNR & Daily Orders',
    documentClasses: ['daily_order', 'circular'],
    mode: 'link_manual',
    enabled: false,
    allowAutomation: false,
    healthStatus: 'healthy',
    circuitState: 'closed',
    lastAttemptAt: '',
    lastSuccessAt: '',
    consecutiveFailures: 0,
    maxRetries: 3,
    lookbackDays: 2,
    scopeNote:
      'District court notices, judicial officer postings, and official eCourts order search links for Sangrur & Sunam.',
    neverAssumeEmptyNotice:
      'Empty Academy intake list means no verified local court circulars are staged yet — consult official eCourts or Sangrur portals directly.',
  },
  {
    adapterId: 'indiacode-central-acts',
    tabKey: 'statutes',
    courtCode: 'INDIA_CODE',
    courtName: 'India Code — Central Criminal Statutes',
    shortLabel: 'India Code Statutes',
    jurisdiction: 'Union Legislation & Consolidated Criminal Codes',
    baseUrl: 'https://www.indiacode.nic.in/',
    directSearchUrl: 'https://www.indiacode.nic.in/',
    directSearchLabel: 'Search Official Consolidated Acts',
    documentClasses: ['statutory_amendment', 'commencement_notification'],
    mode: 'link_manual',
    enabled: false,
    allowAutomation: false,
    healthStatus: 'healthy',
    circuitState: 'closed',
    lastAttemptAt: '',
    lastSuccessAt: '',
    consecutiveFailures: 0,
    maxRetries: 3,
    lookbackDays: 7,
    scopeNote:
      'Consolidated authentic text of BNS 2023, BNSS 2023, BSA 2023, NDPS Act, NI Act, and state/central amendments.',
    neverAssumeEmptyNotice:
      'Empty statutory update list means no reviewed amendment bulletins are staged yet — check India Code directly for consolidated text.',
  },
  {
    adapterId: 'egazette-india-notifications',
    tabKey: 'statutes',
    courtCode: 'EGAZETTE',
    courtName: 'eGazette of India — Commencement & Notifications',
    shortLabel: 'eGazette Notifications',
    jurisdiction: 'Gazette of India Extraordinary & Commencement Dates',
    baseUrl: 'https://egazette.gov.in/',
    directSearchUrl: 'https://egazette.gov.in/',
    directSearchLabel: 'Search Official eGazette Notifications',
    documentClasses: ['commencement_notification', 'statutory_amendment'],
    mode: 'link_manual',
    enabled: false,
    allowAutomation: false,
    healthStatus: 'healthy',
    circuitState: 'closed',
    lastAttemptAt: '',
    lastSuccessAt: '',
    consecutiveFailures: 0,
    maxRetries: 3,
    lookbackDays: 7,
    scopeNote:
      'Tracks Gazette publication dates separately from statutory commencement and effective dates.',
    neverAssumeEmptyNotice:
      'Empty Gazette intake list means no reviewed notifications are staged yet — consult eGazette of India directly.',
  },
  {
    adapterId: 'mha-bns-bnss-circulars',
    tabKey: 'statutes',
    courtCode: 'MHA_INDIA',
    courtName: 'Ministry of Home Affairs — Criminal Law Notices',
    shortLabel: 'MHA Circulars',
    jurisdiction: 'Union Ministry Criminal Procedure Notifications',
    baseUrl: 'https://www.mha.gov.in/',
    directSearchUrl: 'https://www.mha.gov.in/',
    directSearchLabel: 'Browse MHA Criminal Code Notifications',
    documentClasses: ['circular', 'commencement_notification'],
    mode: 'link_manual',
    enabled: false,
    allowAutomation: false,
    healthStatus: 'healthy',
    circuitState: 'closed',
    lastAttemptAt: '',
    lastSuccessAt: '',
    consecutiveFailures: 0,
    maxRetries: 3,
    lookbackDays: 7,
    scopeNote:
      'Official implementation circulars, statutory notifications, and transitional practice advisories.',
    neverAssumeEmptyNotice:
      'Empty circular list means no reviewed MHA notifications are staged yet — check MHA directly.',
  },
];

export function filterConfiguredCourtTabs(
  adapters: readonly OfficialCourtAdapter[]
): ReadonlyArray<{ id: CourtDeskTabKey; label: string; shortLabel: string }> {
  const activeTabs = new Set(adapters.map((a) => a.tabKey));
  return OFFICIAL_COURT_DESK_TABS.filter((tab) => tab.id === 'all' || activeTabs.has(tab.id));
}

export function derivePublicAdapterStatus(
  adapter: OfficialCourtAdapter,
  counts: { reviewedPublishedCount: number; pendingReviewCount: number }
): PublicCourtStatusRecord {
  return {
    adapterId: adapter.adapterId,
    tabKey: adapter.tabKey,
    courtName: adapter.courtName,
    jurisdiction: adapter.jurisdiction,
    portalUrl: adapter.baseUrl,
    directSearchUrl: adapter.directSearchUrl,
    directSearchLabel: adapter.directSearchLabel,
    mode: adapter.mode,
    enabled: adapter.enabled,
    healthStatus: adapter.healthStatus,
    lastAttemptAt: adapter.lastAttemptAt || 'Not automated (Manual link desk)',
    lastSuccessAt: adapter.lastSuccessAt || 'Verified official link active',
    reviewedPublishedCount: Math.max(0, counts.reviewedPublishedCount),
    pendingReviewCount: Math.max(0, counts.pendingReviewCount),
    neverAssumeEmptyNotice: adapter.neverAssumeEmptyNotice,
  };
}
