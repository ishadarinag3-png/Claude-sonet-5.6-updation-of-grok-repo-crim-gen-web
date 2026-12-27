'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { TemplatedDateTime } from '@/components/ui/DateTimeValue';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Bell,
  Calendar,
  ExternalLink,
  FileText,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { OFFICIAL_AUTHORITATIVE_SOURCES } from '@/lib/official-sources';
import {
  SAMPLE_JUDGMENTS,
  type JudgmentDocumentClass,
  type JudgmentRecord,
} from '@/lib/sample-judgments';
import { J01_ARCHIVE_JUDGMENTS, isDraftVerificationPending } from '@/lib/judgments-archive';
import {
  BNS_CUTOFF_ISO_DATE,
  DEFAULT_JUDGMENT_FILTER,
  PRE_BNS_END_ISO_DATE,
  countAdvancedFilters,
  filterAndSortJudgments,
  getActiveFilterDescriptors,
  isStrictIsoDate,
  resolveDatePresetRange,
  serializeJudgmentFilterToSearchParams,
  type ActiveFilterDescriptor,
  type JudgmentDatePresetId,
  type JudgmentDocumentClassFilter,
  type JudgmentSearchFilter,
  type JudgmentSortOption,
  type JudgmentVerificationFilter,
} from '@/lib/judgments-search';
import {
  OFFICIAL_COURT_ADAPTERS,
  READER_ALERT_TOPIC_OPTIONS,
  filterConfiguredCourtTabs,
  type CourtDeskTabKey,
  type ReaderAlertSubscription,
} from '@/lib/phase08/court-adapter-constants';
import { PrecedentInspectorPanel } from '@/components/PrecedentInspectorPanel';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { PublicCourtStatusDesk } from '@/components/PublicCourtStatusDesk';
import { isSafeHttpUrl } from '@/lib/governance';

const BASE_COURT_FILTERS = [
  'All Courts',
  'Supreme Court of India',
  'Punjab and Haryana High Court, Chandigarh',
  'Sessions Court Sangrur',
];

// Preset ids are filter values and stay unchanged; labels localise via
// strings.advanced.presets[labelKey].
const DATE_PRESETS: Array<{
  id: JudgmentDatePresetId;
  labelKey: 'all' | 'preBns' | 'postBns' | 'last30Days' | 'last90Days' | 'currentYear';
}> = [
  { id: 'all', labelKey: 'all' },
  { id: 'pre-bns-cutoff', labelKey: 'preBns' },
  { id: 'post-bns-cutoff', labelKey: 'postBns' },
  { id: 'last-30-days', labelKey: 'last30Days' },
  { id: 'last-90-days', labelKey: 'last90Days' },
  { id: 'current-year', labelKey: 'currentYear' },
];

const CONFIGURED_COURT_TABS = filterConfiguredCourtTabs(OFFICIAL_COURT_ADAPTERS);

interface JudgmentsPortalClientProps {
  initialFilter?: Partial<JudgmentSearchFilter>;
}

function resolveInitialDatePreset(
  filter: JudgmentSearchFilter
): JudgmentDatePresetId | 'custom' {
  if (filter.dateFrom === BNS_CUTOFF_ISO_DATE && !filter.dateTo) {
    return 'post-bns-cutoff';
  }
  if (!filter.dateFrom && filter.dateTo === PRE_BNS_END_ISO_DATE) {
    return 'pre-bns-cutoff';
  }
  if (filter.dateFrom || filter.dateTo) {
    return 'custom';
  }
  return 'all';
}

async function fetchPublishedJudgmentsArchive(): Promise<JudgmentRecord[]> {
  // Lazy: Firestore stays out of /judgments First Load JS; the bundled
  // archive renders first, published live records merge in on mount.
  const { publicFirestoreClient: fs } = await import('@/lib/public-firestore-client');
  const q = fs.query(
    fs.collection(fs.db, 'judgments'),
    fs.where('status', '==', 'published'),
    fs.limit(100)
  );
  const snap = await fs.readPages(q,100);
  const liveItems: JudgmentRecord[] = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data();
    liveItems.push({
      id: docSnap.id,
      slug: String(d.slug || docSnap.id),
      caseTitle: String(d.caseTitle || ''),
      citation: String(d.citation || ''),
      courtName: String(d.courtName || ''),
      bench: String(d.bench || ''),
      decisionDate: String(d.decisionDate || ''),
      statutes: Array.isArray(d.statutes) ? d.statutes.map(String) : [],
      headnote: String(d.headnote || ''),
      headnotePa: String(d.headnotePa || ''),
      headnoteHi: String(d.headnoteHi || ''),
      fullSummary: String(d.fullSummary || ''),
      pdfUrl: d.pdfUrl ? String(d.pdfUrl) : undefined,
      officialSourceUrl: String(d.officialSourceUrl || 'https://www.sci.gov.in/'),
      documentClass: d.documentClass
        ? (String(d.documentClass) as JudgmentDocumentClass)
        : undefined,
      caseNumbers: Array.isArray(d.caseNumbers) ? d.caseNumbers.map(String) : undefined,
      orderSeries: d.orderSeries ? String(d.orderSeries) : undefined,
      sourcePostingDate: d.sourcePostingDate ? String(d.sourcePostingDate) : undefined,
      academyPublicationDate: d.academyPublicationDate
        ? String(d.academyPublicationDate)
        : undefined,
      gazettePublicationDate: d.gazettePublicationDate
        ? String(d.gazettePublicationDate)
        : undefined,
      commencementDate: d.commencementDate ? String(d.commencementDate) : undefined,
      effectiveDate: d.effectiveDate ? String(d.effectiveDate) : undefined,
      contentHash: d.contentHash ? String(d.contentHash) : undefined,
      revisionNumber: typeof d.revisionNumber === 'number' ? d.revisionNumber : undefined,
      affectedLessonSlugs: Array.isArray(d.affectedLessonSlugs)
        ? d.affectedLessonSlugs.map(String)
        : undefined,
      withdrawalReason: d.withdrawalReason ? String(d.withdrawalReason) : undefined,
      status: 'published',
      isSample: Boolean(d.isSample),
    });
  });

  const liveSlugs = new Set(liveItems.map((i) => i.slug));
  return [
    ...liveItems.sort((a, b) => b.decisionDate.localeCompare(a.decisionDate)),
    ...J01_ARCHIVE_JUDGMENTS.filter((s) => !liveSlugs.has(s.slug)),
  ];
}

async function fetchReaderSubscription(
  uid: string
): Promise<{ exists: boolean; subscription: ReaderAlertSubscription } | null> {
  const { publicFirestoreClient: fs } = await import('@/lib/public-firestore-client');
  const snap = await fs.getDoc(fs.doc(fs.db, 'readerAlertSubscriptions', uid));
  if (!snap.exists()) return null;
  const d = snap.data();
  const rawTabs = Array.isArray(d.courtTabs) ? d.courtTabs.map(String) : [];
  const validTabs = rawTabs.filter(
    (t): t is Exclude<CourtDeskTabKey, 'all'> =>
      t === 'sci' || t === 'phhc' || t === 'sangrur' || t === 'statutes'
  );
  return {
    exists: true,
    subscription: {
      ownerId: uid,
      optedIn: Boolean(d.optedIn),
      courtTabs: validTabs,
      topics: Array.isArray(d.topics) ? d.topics.map(String).slice(0, 10) : [],
      includeStatutes: Boolean(d.includeStatutes),
      frequency:
        d.frequency === 'immediate_owner_verified'
          ? 'immediate_owner_verified'
          : 'daily_digest',
    },
  };
}

export function JudgmentsPortalClient(props: JudgmentsPortalClientProps = {}) {
  const {user}=useAcademy();
  return <ReaderPortal key={user?.uid ?? 'guest'} {...props}/>;
}
function ReaderPortal({ initialFilter }: JudgmentsPortalClientProps = {}) {
  const { language, isOwner, user, signIn } = useAcademy();
  const strings = getUiStrings(language).judgmentsArchive;
  const sortLabels: Record<JudgmentSortOption, string> = {
    'date-desc': strings.sort.dateDesc,
    'publication-desc': strings.sort.publicationDesc,
    'date-asc': strings.sort.dateAsc,
    relevance: strings.sort.relevance,
    'title-asc': strings.sort.titleAsc,
  };
  const [judgments, setJudgments] = useState<JudgmentRecord[]>(J01_ARCHIVE_JUDGMENTS);
  const [loading, setLoading] = useState(true);
  const [archiveIncomplete,setArchiveIncomplete]=useState(false);
  const [filter, setFilter] = useState<JudgmentSearchFilter>(() => ({
    ...DEFAULT_JUDGMENT_FILTER,
    ...initialFilter,
  }));
  const [showAdvanced, setShowAdvanced] = useState<boolean>(
    () => countAdvancedFilters({ ...DEFAULT_JUDGMENT_FILTER, ...initialFilter }) > 0
  );
  const [showConnectorDesk, setShowConnectorDesk] = useState(false);
  const [activeDatePreset, setActiveDatePreset] = useState<JudgmentDatePresetId | 'custom'>(() =>
    resolveInitialDatePreset({ ...DEFAULT_JUDGMENT_FILTER, ...initialFilter })
  );

  // Opt-In Reader Alerts State (P08.26)
  const [hasExistingSubscription, setHasExistingSubscription] = useState(false);
  const [alertOptedIn, setAlertOptedIn] = useState(false);
  const [alertTabs, setAlertTabs] = useState<Array<Exclude<CourtDeskTabKey, 'all'>>>([
    'sci',
    'phhc',
  ]);
  const [alertTopics, setAlertTopics] = useState<string[]>(['bail-anticipatory']);
  const [alertIncludeStatutes, setAlertIncludeStatutes] = useState(true);
  const [alertFrequency, setAlertFrequency] = useState<
    'daily_digest' | 'immediate_owner_verified'
  >('daily_digest');
  const [alertSaving, setAlertSaving] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  // Keep URL query string cleanly synchronized for shareable/bookmarkable searches
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = serializeJudgmentFilterToSearchParams(filter);
    const nextSearch = params.toString();
    const currentSearch = window.location.search.replace(/^\?/, '');
    if (nextSearch === currentSearch) return;
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, [filter]);

  // Single bounded Firestore read for published judgments on mount
  useEffect(() => {
    let cancelled = false;
    void fetchPublishedJudgmentsArchive()
      .then((combined) => {
        if (!cancelled) {
          setJudgments(combined);
        }
      })
      .catch((error) => {
        if(!cancelled) setArchiveIncomplete(true);
        // Best-effort error logging; if the Firestore chunk itself
        // failed to load there is nothing to log through.
        void import('@/lib/public-firestore-client')
          .then(({ publicFirestoreClient: fs }) => {
            try {
              fs.handleFirestoreError(error, fs.OperationType.LIST, 'judgments');
            } catch {
              // Non-fatal fallback for unauthenticated preview if rules check fails
            }
          })
          .catch(() => {});
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const [preferencesReady,setPreferencesReady]=useState(false);
  // Load signed-in reader's opt-in alert preferences if present
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void fetchReaderSubscription(user.uid)
      .then((loaded) => {
        if (cancelled) return;
        setPreferencesReady(true);
        if(!loaded) return;
        setHasExistingSubscription(true);
        setAlertOptedIn(loaded.subscription.optedIn);
        setAlertTabs(loaded.subscription.courtTabs);
        setAlertTopics(loaded.subscription.topics);
        setAlertIncludeStatutes(loaded.subscription.includeStatutes);
        setAlertFrequency(loaded.subscription.frequency);
      })
      .catch(() => {
        if(!cancelled) setAlertFeedback('Preferences unavailable. Reload before saving.');
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const courtOptions = useMemo(() => {
    const set = new Set<string>(BASE_COURT_FILTERS);
    for (const j of judgments) {
      if (j.courtName.trim()) {
        set.add(j.courtName.trim());
      }
    }
    return Array.from(set);
  }, [judgments]);

  const allStatutes = useMemo(
    () =>
      Array.from(new Set(judgments.flatMap((j) => j.statutes))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [judgments]
  );

  const evaluation = useMemo(
    () => filterAndSortJudgments(judgments, filter),
    [judgments, filter]
  );

  const activeFilters = useMemo(() => getActiveFilterDescriptors(filter), [filter]);
  // Results-list chrome localisation (PA/HI drafts, Sim review pending).
  // Descriptor keys/values and record fields stay authoritative as entered;
  // only display labels localise.
  const results = strings.results;
  const localisedFilterLabel = (item: ActiveFilterDescriptor): string =>
    (results.filterLabels as Record<string, string>)[item.key] ?? item.label;
  const localisedFilterValue = (item: ActiveFilterDescriptor): string => {
    if (item.key === 'verificationFilter')
      return item.value === 'Owner-Reviewed Only'
        ? strings.verificationOwnerReviewed
        : strings.verificationSample;
    if (item.key === 'hasPdfOnly') return results.filterValues.pdfOnly;
    if (item.key === 'docClassFilter')
      return (
        (results.documentClasses as Record<string, string>)[item.value] ?? item.value
      );
    if (item.key === 'dateRange')
      return results.filterValues.dateRange
        .replace('{from}', filter.dateFrom.trim() || results.filterValues.dateAny)
        .replace('{to}', filter.dateTo.trim() || results.filterValues.datePresent);
    return item.value;
  };
  const matchedFieldLabels: Record<string, string> = {
    'Case Title': results.matchedFields.caseTitle,
    Citation: results.matchedFields.citation,
    'Case Number': results.matchedFields.caseNumber,
    'Bench / Coram': results.matchedFields.bench,
    Statutes: results.matchedFields.statutes,
    'Headnote (EN)': results.matchedFields.headnoteEn,
    'Headnote (PA)': results.matchedFields.headnotePa,
    'Headnote (HI)': results.matchedFields.headnoteHi,
  };
  const localisedDateRangeError = evaluation.dateRangeError
    ? ({
        'Start date must be a valid calendar date (YYYY-MM-DD).':
          results.dateErrors.startInvalid,
        'End date must be a valid calendar date (YYYY-MM-DD).':
          results.dateErrors.endInvalid,
        'Start date cannot be later than end date. Adjust the decision date range to filter records.':
          results.dateErrors.startAfterEnd,
      } as Record<string, string>)[evaluation.dateRangeError] ??
      evaluation.dateRangeError
    : null;
  const advancedFilterCount = useMemo(() => countAdvancedFilters(filter), [filter]);

  const updateFilter = <K extends keyof JudgmentSearchFilter>(
    key: K,
    value: JudgmentSearchFilter[K]
  ) => {
    setFilter((prev) => ({ ...prev, [key]: value }));
  };

  const applyDatePreset = (preset: JudgmentDatePresetId) => {
    const range = resolveDatePresetRange(preset);
    setActiveDatePreset(preset);
    setFilter((prev) => ({
      ...prev,
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
    }));
  };

  const handleDateInputChange = (field: 'dateFrom' | 'dateTo', value: string) => {
    setActiveDatePreset(
      value || (field === 'dateFrom' ? filter.dateTo : filter.dateFrom) ? 'custom' : 'all'
    );
    updateFilter(field, value);
  };

  const swapInvertedDates = () => {
    setFilter((prev) => ({
      ...prev,
      dateFrom: prev.dateTo,
      dateTo: prev.dateFrom,
    }));
    setActiveDatePreset('custom');
  };

  const clearSingleFilter = (descriptorKey: ActiveFilterDescriptor['key']) => {
    if (descriptorKey === 'dateRange') {
      setActiveDatePreset('all');
      setFilter((prev) => ({ ...prev, dateFrom: '', dateTo: '' }));
      return;
    }
    setFilter((prev) => ({
      ...prev,
      [descriptorKey]: DEFAULT_JUDGMENT_FILTER[descriptorKey],
    }));
  };

  const resetAllFilters = () => {
    setFilter(DEFAULT_JUDGMENT_FILTER);
    setActiveDatePreset('all');
  };

  const toggleAlertTab = (tab: Exclude<CourtDeskTabKey, 'all'>) => {
    setAlertTabs((prev) =>
      prev.includes(tab) ? prev.filter((t) => t !== tab) : [...prev, tab].slice(0, 4)
    );
  };

  const toggleAlertTopic = (topicId: string) => {
    setAlertTopics((prev) =>
      prev.includes(topicId)
        ? prev.filter((t) => t !== topicId)
        : [...prev, topicId].slice(0, 10)
    );
  };

  const handleSaveReaderAlerts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await signIn();
      return;
    }

    if(!preferencesReady) return;
    setAlertSaving(true);
    setAlertFeedback(null);
    try {
      const { publicFirestoreClient: fs } = await import('@/lib/public-firestore-client');
      const ref = fs.doc(fs.db, 'readerAlertSubscriptions', user.uid);
      if (hasExistingSubscription) {
        await fs.updateDoc(ref, {
          optedIn: alertOptedIn,
          courtTabs: alertTabs,
          topics: alertTopics,
          includeStatutes: alertIncludeStatutes,
          frequency: alertFrequency,
          updatedAt: fs.serverTimestamp(),
        });
      } else {
        await fs.setDoc(ref, {
          ownerId: user.uid,
          optedIn: alertOptedIn,
          courtTabs: alertTabs,
          topics: alertTopics,
          includeStatutes: alertIncludeStatutes,
          frequency: alertFrequency,
          createdAt: fs.serverTimestamp(),
          updatedAt: fs.serverTimestamp(),
        });
        setHasExistingSubscription(true);
      }
      setAlertFeedback(
        alertOptedIn
          ? 'Opt-in alert preferences saved. Delivery is pending activation.'
          : 'Alert subscription paused (opted out).'
      );
    } catch (error) {
      setAlertFeedback('Could not save reader alert preferences. Verify your signed-in account.');
      try {
        const { publicFirestoreClient: fs } = await import('@/lib/public-firestore-client');
        fs.handleFirestoreError(
          error,
          hasExistingSubscription ? fs.OperationType.UPDATE : fs.OperationType.CREATE,
          `readerAlertSubscriptions/${user.uid}`
        );
      } catch {
        // Logged (or Firestore chunk unavailable; feedback already set)
      }
    } finally {
      setAlertSaving(false);
    }
  };

  const canSwapDates =
    Boolean(evaluation.dateRangeError) &&
    isStrictIsoDate(filter.dateFrom) &&
    isStrictIsoDate(filter.dateTo) &&
    filter.dateFrom > filter.dateTo;

  return (
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] border-b border-[var(--border-hairline)] pb-3">
        <nav aria-label={strings.breadcrumbAria}>
          <ol className="flex items-center gap-2">
            <li className="flex items-center gap-2">
              <Link href="/" className="hover:text-[var(--link-color)]">
                {strings.breadcrumbHome}
              </Link>
            </li>
            <li className="flex items-center gap-2">
              <span aria-hidden="true">/</span>
              <Link href="/daily-judgments" className="hover:text-[var(--link-color)]">
                {strings.breadcrumbDailyPortal}
              </Link>
            </li>
            <li className="flex items-center gap-2">
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="font-medium text-[var(--ink-primary)]">
                {strings.breadcrumbCurrent}
              </span>
            </li>
          </ol>
        </nav>
        <Link
          href="/daily-judgments"
          className="font-semibold text-[var(--link-color)] hover:underline"
        >
          {strings.upToPortals}
        </Link>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[var(--border-hairline)]">
        <div className="max-w-2xl">
          <p className="text-xs font-medium tracking-wider uppercase text-[var(--link-color)] mb-2">
            {strings.eyebrow}
          </p>
          <h1 className="type-chapter-heading text-3xl sm:text-4xl lg:text-5xl">
            {strings.heading}
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[var(--ink-secondary)]">
            {strings.intro}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            aria-expanded={showConnectorDesk}
            aria-controls="judgments-connector-desk"
            onClick={() => setShowConnectorDesk((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] whitespace-nowrap"
          >
            <Activity className="w-4 h-4 text-[var(--accent-burgundy-ink)]" aria-hidden="true" />
            <span>
              {showConnectorDesk ? strings.hideCourtLinks : strings.showCourtLinks}
            </span>
          </button>

          {isOwner && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Publish Judgment in Owner Studio</span>
            </Link>
          )}
        </div>
      </div>

      {/* Phase 08 Configured Court Desk Tabs */}
      <nav
        aria-label={strings.chooseCourtAria}
        className="mt-6 flex flex-wrap items-center gap-2"
      >
        {CONFIGURED_COURT_TABS.map((tab) => {
          const isActive = filter.courtTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => updateFilter('courtTab', tab.id)}
              className={`px-3.5 py-2 text-xs font-semibold border transition-colors min-h-11 ${
                isActive
                  ? 'border-[var(--accent-navy)] bg-[var(--accent-navy)] text-white'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Collapsible Official Connector Status Desk */}
      {showConnectorDesk && (
        <section
          id="judgments-connector-desk"
          aria-label="Official court links and direct search"
          className="mt-6 p-5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                Official court links &amp; direct court websites
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Links are checked by hand, not automatically, until the academy editor switches a
                court link on. Always confirm on the official court website.
              </p>
            </div>
            <Link
              href="/daily-judgments"
              className="text-xs font-semibold text-[var(--link-color)] hover:underline"
            >
              Full Daily Portal →
            </Link>
          </div>
          <PublicCourtStatusDesk activeTab={filter.courtTab} compact />
        </section>
      )}

      {/* Primary + Advanced Multi-Field Search & Date Range Panel */}
      <section
        aria-label={strings.searchSectionAria}
        className="my-6 border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
      >
        <div className="p-5 space-y-4">
          {/* Primary Search & Facet Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="relative md:col-span-5">
              <Search
                className="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search" autoComplete="off" enterKeyHint="search"
                aria-label={strings.keywordAria}
                value={filter.query}
                onChange={(e) => updateFilter('query', e.target.value)}
                placeholder={strings.keywordPlaceholder}
                className="w-full pl-10 pr-9 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
              />
              {filter.query && (
                <button
                  type="button"
                  aria-label={strings.clearKeywordAria}
                  onClick={() => updateFilter('query', '')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="md:col-span-3">
              <select
                aria-label={strings.filterCourtAria}
                value={filter.courtFilter}
                onChange={(e) => updateFilter('courtFilter', e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] min-h-11"
              >
                {courtOptions.map((c) => (
                  <option key={c} value={c}>
                    {c === 'All Courts' ? strings.allCourts : c}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                aria-label={strings.filterStatuteAria}
                value={filter.statuteFilter}
                onChange={(e) => updateFilter('statuteFilter', e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] min-h-11"
              >
                <option value="All">{strings.allStatutes}</option>
                {allStatutes.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                aria-label={strings.filterVerificationAria}
                value={filter.verificationFilter}
                onChange={(e) =>
                  updateFilter(
                    'verificationFilter',
                    e.target.value as JudgmentVerificationFilter
                  )
                }
                className="w-full px-3.5 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] min-h-11"
              >
                <option value="all">{strings.verificationAll}</option>
                <option value="verified">{strings.verificationOwnerReviewed}</option>
                <option value="sample">{strings.verificationSample}</option>
              </select>
            </div>
          </div>

          {/* Secondary Toolbar: Advanced Search Toggle, Sort Selector & Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                aria-expanded={showAdvanced}
                aria-controls="judgments-advanced-filters"
                onClick={() => setShowAdvanced((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border transition-colors min-h-11 ${
                  showAdvanced || advancedFilterCount > 0
                    ? 'border-[var(--accent-burgundy)] bg-[var(--accent-burgundy)] text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {showAdvanced ? strings.hideAdvanced : strings.showAdvanced}
                  {advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ''}
                </span>
              </button>

              {activeFilters.length > 0 && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--accent-navy)] transition-colors min-h-11"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{strings.resetAll.replace('{count}', String(activeFilters.length))}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2">
              <ArrowUpDown
                className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0"
                aria-hidden="true"
              />
              <label
                htmlFor="judgments-sort"
                className="text-xs text-[var(--ink-muted)] whitespace-nowrap"
              >
                {strings.sortBy}
              </label>
              <select
                id="judgments-sort"
                aria-label={strings.sortAria}
                value={filter.sortBy}
                onChange={(e) => updateFilter('sortBy', e.target.value as JudgmentSortOption)}
                className="px-3 py-2 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] min-h-11"
              >
                {Object.entries(sortLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Collapsible Advanced Multi-Field Search & Decision Date Range Drawer */}
        {showAdvanced && (
          <div
            id="judgments-advanced-filters"
            className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 space-y-6"
          >
            {/* Part 1: Multi-Field Legal Criteria */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)]">
                  {strings.advanced.heading}
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  {strings.advanced.hint}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="filter-case-title"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.fields.caseTitle}
                  </label>
                  <input
                    id="filter-case-title"
                    type="search" autoComplete="off" enterKeyHint="search"
                    value={filter.titleQuery}
                    onChange={(e) => updateFilter('titleQuery', e.target.value)}
                    placeholder={strings.advanced.fields.caseTitlePlaceholder}
                    className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-citation"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.fields.citation}
                  </label>
                  <input
                    id="filter-citation"
                    type="search" autoComplete="off" enterKeyHint="search"
                    value={filter.citationQuery}
                    onChange={(e) => updateFilter('citationQuery', e.target.value)}
                    placeholder={strings.advanced.fields.citationPlaceholder}
                    className="w-full px-3 py-2 text-sm font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-case-number"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.fields.caseNumber}
                  </label>
                  <input
                    id="filter-case-number"
                    type="search" autoComplete="off" enterKeyHint="search"
                    value={filter.caseNumberQuery}
                    onChange={(e) => updateFilter('caseNumberQuery', e.target.value)}
                    placeholder={strings.advanced.fields.caseNumberPlaceholder}
                    className="w-full px-3 py-2 text-sm font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-bench"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.fields.bench}
                  </label>
                  <input
                    id="filter-bench"
                    type="search" autoComplete="off" enterKeyHint="search"
                    value={filter.benchQuery}
                    onChange={(e) => updateFilter('benchQuery', e.target.value)}
                    placeholder={strings.advanced.fields.benchPlaceholder}
                    className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-statute-query"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.fields.statute}
                  </label>
                  <input
                    id="filter-statute-query"
                    type="search" autoComplete="off" enterKeyHint="search"
                    value={filter.statuteQuery}
                    onChange={(e) => updateFilter('statuteQuery', e.target.value)}
                    placeholder={strings.advanced.fields.statutePlaceholder}
                    className="w-full px-3 py-2 text-sm font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-doc-class"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.fields.documentClass}
                  </label>
                  <select
                    id="filter-doc-class"
                    value={filter.docClassFilter}
                    onChange={(e) =>
                      updateFilter(
                        'docClassFilter',
                        e.target.value as JudgmentDocumentClassFilter
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] min-h-11"
                  >
                    <option value="all">{strings.advanced.fields.allDocumentClasses}</option>
                    {Object.entries(results.documentClasses).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label
                    htmlFor="filter-headnote"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.fields.headnote}
                  </label>
                  <input
                    id="filter-headnote"
                    type="search" autoComplete="off" enterKeyHint="search"
                    value={filter.headnoteQuery}
                    onChange={(e) => updateFilter('headnoteQuery', e.target.value)}
                    placeholder={strings.advanced.fields.headnotePlaceholder}
                    className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>
              </div>
            </div>

            {/* Part 2: Decision Date Range & Statutory Era Presets */}
            <div className="pt-5 border-t border-[var(--border-hairline)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[var(--accent-burgundy-ink)]" aria-hidden="true" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)]">
                    {strings.advanced.dateHeading}
                  </h2>
                </div>
                <span className="text-xs text-[var(--ink-muted)]">
                  {strings.advanced.dateBoundaryNote}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
                <div className="lg:col-span-3">
                  <label
                    htmlFor="filter-date-from"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.dateFrom}
                  </label>
                  <input
                    id="filter-date-from"
                    type="date"
                    aria-invalid={evaluation.dateRangeError ? true : undefined}
                    aria-describedby={evaluation.dateRangeError ? 'filter-date-range-error' : undefined}
                    value={filter.dateFrom}
                    onChange={(e) => handleDateInputChange('dateFrom', e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>

                <div className="lg:col-span-3">
                  <label
                    htmlFor="filter-date-to"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    {strings.advanced.dateTo}
                  </label>
                  <input
                    id="filter-date-to"
                    type="date"
                    aria-invalid={evaluation.dateRangeError ? true : undefined}
                    aria-describedby={evaluation.dateRangeError ? 'filter-date-range-error' : undefined}
                    value={filter.dateTo}
                    onChange={(e) => handleDateInputChange('dateTo', e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)] min-h-11"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-6 flex items-center justify-start lg:justify-end">
                  <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[var(--ink-primary)] cursor-pointer py-2 min-h-11">
                    <input
                      type="checkbox"
                      checked={filter.hasPdfOnly}
                      onChange={(e) => updateFilter('hasPdfOnly', e.target.checked)}
                      className="w-4 h-4 accent-[var(--accent-burgundy)]"
                    />
                    <span>{strings.advanced.pdfOnly}</span>
                  </label>
                </div>
              </div>

              {/* Quick Date & Era Presets */}
              <div
                role="group"
                aria-label={strings.advanced.presetsAria}
                className="flex flex-wrap items-center gap-2"
              >
                {DATE_PRESETS.map((preset) => {
                  const isActive = activeDatePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => applyDatePreset(preset.id)}
                      className={`px-3 py-1.5 text-xs font-medium border transition-colors min-h-11 ${
                        isActive
                          ? 'border-[var(--accent-navy)] bg-[var(--accent-navy)] text-white'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--accent-navy)]'
                      }`}
                    >
                      {strings.advanced.presets[preset.labelKey]}
                    </button>
                  );
                })}
              </div>

              {/* Inline Date Range Validation Alert */}
              {evaluation.dateRangeError && (
                <div
                  id="filter-date-range-error"
                  role="alert"
                  className="p-3.5 border border-[var(--accent-burgundy)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--accent-burgundy-ink)]"
                >
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{localisedDateRangeError}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {canSwapDates && (
                      <button
                        type="button"
                        onClick={swapInvertedDates}
                        className="px-3 py-1.5 text-xs font-semibold bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)]"
                      >
                        {strings.advanced.swapDates}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => clearSingleFilter('dateRange')}
                      className="px-3 py-1.5 text-xs font-medium border border-[var(--accent-burgundy)] text-[var(--accent-burgundy-ink)] hover:bg-[var(--bg-canvas)]"
                    >
                      {strings.advanced.clearDates}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Phase 05 Precedent & Neutral Citation Inspector */}
      <PrecedentInspectorPanel />

      {/* Main List + Official Links & Opt-In Alerts Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-5">
          {/* Results Summary & Removable Active Filter Controls */}
          <div className="flex flex-col gap-3 pb-3 border-b border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
              <p aria-live="polite">
                {results.showing
                  .split(/(\{shown\}|\{total\})/)
                  .map((part, index) =>
                    part === '{shown}' || part === '{total}' ? (
                      <span
                        key={index}
                        className="font-semibold text-[var(--ink-primary)]"
                      >
                        {part === '{shown}'
                          ? evaluation.items.length
                          : evaluation.totalCount}
                      </span>
                    ) : (
                      <span key={index}>{part}</span>
                    ),
                  )}
                <span aria-hidden="true"> · </span>
                <span>{sortLabels[filter.sortBy]}</span>
              </p>
              {activeFilters.length > 0 && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-xs font-semibold text-[var(--link-color)] hover:underline"
                >
                  {results.clearAllFilters}
                </button>
              )}
            </div>

            {activeFilters.length > 0 && (
              <div
                role="group"
                aria-label={results.activeFiltersAria}
                className="flex flex-wrap items-center gap-2"
              >
                {activeFilters.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => clearSingleFilter(item.key)}
                    aria-label={results.removeFilterAria
                      .replace('{label}', localisedFilterLabel(item))
                      .replace('{value}', localisedFilterValue(item))}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] hover:text-[var(--accent-burgundy-ink)] transition-colors"
                  >
                    <span className="text-[var(--ink-muted)]">{localisedFilterLabel(item)}:</span>
                    <span className="font-medium max-w-[200px] truncate">
                      {localisedFilterValue(item)}
                    </span>
                    <X className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {archiveIncomplete && <p role="alert" className="p-3 border border-[var(--accent-burgundy)] text-sm">{results.archiveIncomplete}</p>}
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-44 border border-[var(--border-hairline)] bg-[var(--bg-surface)] animate-pulse"
                />
              ))}
            </div>
          ) : evaluation.dateRangeError ? (
            <div className="p-8 border border-[var(--accent-burgundy)] bg-[var(--bg-surface)] text-center space-y-3">
              <p className="font-display text-xl text-[var(--ink-primary)]">
                {results.invalidRangeHeading}
              </p>
              <p className="text-sm text-[var(--ink-secondary)] max-w-md mx-auto">
                {localisedDateRangeError}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {canSwapDates && (
                  <button
                    type="button"
                    onClick={swapInvertedDates}
                    className="px-4 py-2 text-xs font-semibold bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)]"
                  >
                    {strings.advanced.swapDates}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => clearSingleFilter('dateRange')}
                  className="px-4 py-2 text-xs font-medium bg-[var(--accent-navy)] text-white"
                >
                  {results.clearDateRange}
                </button>
              </div>
            </div>
          ) : evaluation.items.length === 0 ? (
            <div className="p-10 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-center space-y-2">
              <p className="font-display text-xl text-[var(--ink-primary)]">
                {results.emptyHeading}
              </p>
              <p className="text-sm text-[var(--ink-muted)] mt-2 max-w-lg mx-auto">
                {results.emptyBody}
              </p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="mt-4 px-4 py-2 text-xs font-medium bg-[var(--accent-navy)] text-white"
              >
                {results.resetFilters}
              </button>
            </div>
          ) : (
            evaluation.items.map(({ judgment: j, matchedFields }) => (
              <article
                key={j.id}
                className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                  {j.documentClass && (
                    <span className="px-2 py-0.5 text-[11px] font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
                      {(results.documentClasses as Record<string, string>)[j.documentClass] ??
                        j.documentClass}
                    </span>
                  )}
                  <span>
                    {j.courtName} ·{' '}
                    <TemplatedDateTime template={results.decidedOn} value={j.decisionDate} /> · {j.citation}
                    {' · '}
                    {j.isSample
                      ? results.samplePreview
                      : isDraftVerificationPending(j)
                        ? results.draftPending
                        : results.publishedUnrecorded}
                    {j.pdfUrl ? ` · ${results.pdfAttached}` : ''}
                  </span>
                </div>
                <h2 className="font-display text-2xl font-semibold text-[var(--ink-primary)] mt-1.5 leading-snug">
                  <Link
                    href={`/judgments/${j.slug}`}
                    className="hover:text-[var(--accent-burgundy-ink)] transition-colors"
                  >
                    {j.caseTitle}
                  </Link>
                </h2>
                <p className="text-xs text-[var(--ink-muted)] mt-1">
                  {results.benchAuthority.replace('{bench}', j.bench)}
                  {j.caseNumbers && j.caseNumbers.length > 0
                    ? ` · ${results.caseNos.replace('{numbers}', j.caseNumbers.join(', '))}`
                    : ''}
                  {j.academyPublicationDate ? (
                    <>
                      {' · '}
                      <TemplatedDateTime
                        template={results.academyPublished}
                        value={j.academyPublicationDate}
                      />
                    </>
                  ) : (
                    ''
                  )}
                </p>
                <p lang={language === 'pa' && j.headnotePa ? 'pa' : language === 'hi' && j.headnoteHi ? 'hi' : 'en'} className="text-sm text-[var(--ink-secondary)] mt-3 leading-relaxed">
                  {language === 'pa' && j.headnotePa
                    ? j.headnotePa
                    : language === 'hi' && j.headnoteHi
                      ? j.headnoteHi
                      : j.headnote}
                </p>
                {language === 'bilingual' && j.headnotePa && (
                  <p lang="pa" className="text-sm text-[var(--ink-secondary)] mt-2 pt-2 border-t border-dashed border-[var(--border-hairline)] leading-relaxed font-gurmukhi">
                    {j.headnotePa}
                  </p>
                )}

                {matchedFields.length > 0 && (
                  <p className="mt-3 text-xs text-[var(--link-color)]">
                    {results.matchedIn.replace(
                      '{fields}',
                      matchedFields
                        .map((field) => matchedFieldLabels[field] ?? field)
                        .join(' · '),
                    )}
                  </p>
                )}

                <div className="mt-4 pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs font-mono-legal text-[var(--ink-muted)]">
                    {j.statutes.join(' · ')}
                  </p>
                  <div className="flex items-center gap-4">
                    {j.pdfUrl && isSafeHttpUrl(j.pdfUrl) && (
                      <a
                        href={j.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-burgundy-ink)] whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>PDF</span>
                      </a>
                    )}
                    <Link
                      href={`/judgments/${j.slug}`}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-burgundy-ink)] hover:underline whitespace-nowrap"
                    >
                      <Scale className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{results.openDigest}</span>
                    </Link>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>

        {/* Right Sidebar: Official Links (M12) + Opt-In Reader Alerts (P08.26) */}
        <aside className="lg:col-span-4 space-y-6" aria-labelledby="official-court-links-heading">
          <div className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)] mb-1">
                Official court websites
              </p>
              <h3 id="official-court-links-heading" className="font-display text-xl font-semibold text-[var(--ink-primary)]">
                Check on the official court website
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-1">
                Always cross-check daily orders, neutral citations, and cause lists on official
                Indian court websites.
              </p>
            </div>

            <ul className="divide-y divide-[var(--border-hairline)]">
              {OFFICIAL_AUTHORITATIVE_SOURCES.map((src) => (
                <li key={src.url} className="py-3">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)] hover:text-[var(--accent-burgundy-ink)]"
                  >
                    <span>{src.name}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>
                  <p className="text-xs text-[var(--ink-muted)] mt-0.5">{src.scope}</p>
                </li>
              ))}
            </ul>
          </div>

          {/* Opt-In Reader Alerts (P08.26) */}
          <form
            onSubmit={(e) => void handleSaveReaderAlerts(e)}
            aria-label="Opt-in reader alerts"
            className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
          >
            <div className="flex items-start gap-2.5">
              <Bell
                className="w-4 h-4 text-[var(--accent-burgundy-ink)] shrink-0 mt-1"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)]">
                  Only with your explicit consent
                </p>
                <h3 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
                  Opt-In Reader Alerts
                </h3>
                <p className="text-xs text-[var(--ink-muted)] mt-1">
                  Disabled by default. Alerts fire only for owner-reviewed releases matching
                  your chosen courts or statutory topics.
                </p>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs font-semibold text-[var(--ink-primary)] cursor-pointer p-2.5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
              <input
                type="checkbox"
                checked={alertOptedIn}
                onChange={(e) => setAlertOptedIn(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent-burgundy)]"
              />
              <span>Opt in to owner-reviewed judgment &amp; statute alerts</span>
            </label>

            <fieldset className="space-y-2 min-w-0">
              <legend className="text-xs font-medium text-[var(--ink-secondary)]">Courts</legend>
              <div className="grid grid-cols-2 gap-2">
                {CONFIGURED_COURT_TABS.filter(
                  (t): t is { id: Exclude<CourtDeskTabKey, 'all'>; label: string; shortLabel: string } =>
                    t.id !== 'all'
                ).map((tab) => (
                  <label
                    key={tab.id}
                    className="flex items-center gap-2 text-xs text-[var(--ink-primary)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={alertTabs.includes(tab.id)}
                      onChange={() => toggleAlertTab(tab.id)}
                      className="w-3.5 h-3.5 accent-[var(--accent-burgundy)]"
                    />
                    <span>{tab.shortLabel}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="space-y-2 min-w-0">
              <legend className="text-xs font-medium text-[var(--ink-secondary)]">Topics</legend>
              <div className="space-y-1.5">
                {READER_ALERT_TOPIC_OPTIONS.map((topic) => (
                  <label
                    key={topic.id}
                    className="flex items-center gap-2 text-xs text-[var(--ink-primary)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={alertTopics.includes(topic.id)}
                      onChange={() => toggleAlertTopic(topic.id)}
                      className="w-3.5 h-3.5 accent-[var(--accent-burgundy)]"
                    />
                    <span>{topic.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={alertIncludeStatutes}
                onChange={(e) => setAlertIncludeStatutes(e.target.checked)}
                className="w-3.5 h-3.5 accent-[var(--accent-burgundy)]"
              />
              <span>Include commencement &amp; statutory amendment notices</span>
            </label>

            <div>
              <label
                htmlFor="alert-frequency"
                className="block text-xs font-medium text-[var(--ink-secondary)] mb-1"
              >
                How often
              </label>
              <select
                id="alert-frequency"
                value={alertFrequency}
                onChange={(e) =>
                  setAlertFrequency(
                    e.target.value as 'daily_digest' | 'immediate_owner_verified'
                  )
                }
                className="w-full px-3 py-2 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
              >
                <option value="daily_digest">Daily Summary Digest</option>
                <option value="immediate_owner_verified">Immediate on Owner Review</option>
              </select>
            </div>

            {alertFeedback && (
              <p role="status" className="text-xs text-[var(--accent-navy-ink)] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] p-2.5">
                {alertFeedback}
              </p>
            )}

            <button
              type="submit"
              disabled={alertSaving || (!!user && !preferencesReady)}
              className="w-full px-4 py-2.5 text-xs font-semibold bg-[var(--accent-navy)] text-white hover:opacity-95 min-h-11"
            >
              {!user
                ? 'Sign In to Save Alert Preferences'
                : alertSaving
                  ? 'Saving Preferences...'
                  : 'Save Opt-In Alert Preferences'}
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
}
