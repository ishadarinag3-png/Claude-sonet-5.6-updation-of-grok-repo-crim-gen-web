/**
 * Criminal Law Practice Academy (CLPA) — UI Localisation Resources (E02.04)
 * Interface labels prepared cleanly for English (en), Punjabi Gurmukhi (pa),
 * and Hindi Devanagari (hi). Substantive legal commentary remains verified separately.
 */

import type { LanguageMode } from '@/lib/legal-data';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export interface UiStrings {
  brandTitle: string;
  tagline: string;
  credit: string;
  nav: {
    home: string;
    explore: string;
    criminalPractice: string;
    criminalStatutes: string;
    evidenceAcademy: string;
    judgments: string;
    practicalTraining: string;
    terminology: string;
    savedMaterials: string;
    myLearning: string;
    settings: string;
    search: string;
    designSystem: string;
    practice: string;
    roadmap: string;
    notebook: string;
    caseRoadmap: string;
    developmentRoadmap: string;
    advancedPractice: string;
    practiceHub: string;
    specialStatutes: string;
    judgmentSearch: string;
    precedentIntelligence: string;
    judgmentsArchive: string;
    precedentsSources: string;
    legalUpdates: string;
    digestsBilingual: string;
    practiceLab: string;
    draftingStudio: string;
    advocateDiary: string;
    chamberFolders: string;
    courtroomSimulator: string;
    firEvidence: string;
    alertsWorkflows: string;
    practiceTutor: string;
    verificationAudit: string;
    releaseReadiness: string;
    noticesPrivacy: string;
  };
  themes: {
    classical: string;
    imperial: string;
    reading: string;
  };
  actions: {
    startLearning: string;
    explorePractice: string;
    searchPlaceholder: string;
    signIn: string;
    signOut: string;
    pauseMotion: string;
    resumeMotion: string;
    back: string;
    upToParent: string;
    showSection: string;
    hideSection: string;
  };
  navMobile: {
    criminalPracticeModules: string;
    caseRoadmap: string;
    developmentRoadmap: string;
    advancedPractice: string;
    displaySettings: string;
    practiceHub: string;
    statuteComparison: string;
    specialStatutes: string;
    judgmentSearch: string;
    precedentIntelligence: string;
    dailyJudgments: string;
    judgmentsArchive: string;
    precedentsSources: string;
    legalUpdates: string;
    digestsBilingual: string;
    terminology: string;
    practiceLab: string;
    draftingStudio: string;
    advocateDiary: string;
    chamberFolders: string;
    courtroomSimulator: string;
    evidenceWorkbench: string;
    firEvidence: string;
    alertsWorkflows: string;
    practiceTutor: string;
    verificationAudit: string;
    releaseReadiness: string;
    designSystem: string;
    noticesPrivacy: string;
  };
  chrome: {
    ownerStudio: string;
    ownerAdminStudio: string;
    account: string;
    advocateLearner: string;
    savedNotebook: string;
    appearanceSettings: string;
    exploreAcademy: string;
    exploreAcademySub: string;
    closeExploreDrawer: string;
    saved: string;
    learning: string;
    navigation: string;
    expandSidebar: string;
    collapseSidebar: string;
    openGlobalSearch: string;
    toggleExploreDrawer: string;
    primaryNavAria: string;
    skipToContent: string;
    academyDirectoryNavAria: string;
    sidebarNavAria: string;
    exploreGroupsAria: string;
    mobileNavAria: string;
    brandHomeAria: string;
  };
  footer: {
    noticeHeading: string;
    noticeBody: string;
    focusLine: string;
    navGovernanceHeading: string;
    practiceModulesLink: string;
    caseRoadmapLink: string;
    displaySettingsLink: string;
    dailyJudgmentsLink: string;
    designSystemLink: string;
    legalNoticesLink: string;
    officialSourcesHeading: string;
    feedbackLine: string;
  };
  courses: {
    practiceDirectories: string;
    canonicalCurriculum: string;
    eyebrow: string;
    title: string;
    canonicalProgress: string;
    lessons: string;
    modulesActiveFree: string;
    jumpToSubject: string;
    filterPlaceholder: string;
    filterAria: string;
    trackFilterAria: string;
    trackAll: string;
    trackPreTrial: string;
    trackSpecialProperty: string;
    trackTrialEvidence: string;
    trackAppellate: string;
    noMatchStatus: string;
    noMatchTitle: string;
    noMatchBody: string;
    roadmapAction: string;
    module: string;
    chapter: string;
    chapters: string;
    jurisdiction: string;
    completed: string;
    done: string;
    overview: string;
    start: string;
    completedAria: string;
    loadingModule: string;
  };
  practiceHub: {
    phaseBadge: string;
    indexedRecords: string;
    domains: string;
    crossAcademyHeading: string;
    showing: string;
    of: string;
    academyRecords: string;
    filteredToHub: string;
    clearFilters: string;
    searchSrLabel: string;
    searchPlaceholder: string;
    quickQueries: string;
    domainFilterAria: string;
    all: string;
    noMatchBefore: string;
    noMatchAfter: string;
    noMatchHint: string;
    status: string;
    openModule: string;
    showingFirstBefore: string;
    showingFirstAfter: string;
    topicHubsHeading: string;
    topicHubsIntro: string;
    linkedResources: string;
    draftDemo: string;
    viewingHub: string;
    openTopicHub: string;
    filterSearch: string;
    activeTopicHub: string;
    compileStudyPack: string;
    launchPrimaryModule: string;
    verificationChecklistHeading: string;
    linkedResourcesHeading: string;
    printableStudyPack: string;
    printStudyPack: string;
  };
  notices: {
    educationalHeading: string;
    educationalBody: string;
  };
  groupedSearch: {
    sectionAria: string;
    heading: string;
    noBadgeNotice: string;
    searchLabel: string;
    searchPlaceholder: string;
    searchButton: string;
    searchingButton: string;
    searchFailedHeading: string;
    requestFailed: string;
    emptyStatus: string;
    levelLabel: string;
    sampleRecord: string;
  };
  homeAria: {
    draftLessonCompletion: string;
    filterPracticeDirectories: string;
    filterStatuteComparison: string;
    scrollableReferenceTable: string;
    filterTerminologyGlossary: string;
    filterCaseLifecyclePhases: string;
    compiledDraftPreview: string;
    aiChamberTools: string;
    studyPathways: string;
  };
  homeHero: {
    eyebrow: string;
    title: string;
    body: string;
    statLifecycleLabel: string;
    statBoundaryLabel: string;
    statScriptsValue: string;
    statScriptsLabel: string;
    statProgressLabel: string;
  };
  homeCards: {
    advancedTitle: string;
    advancedSub: string;
    advancedBody: string;
    advancedAction: string;
    roadmapTitle: string;
    roadmapSub: string;
    roadmapBody: string;
    roadmapAction: string;
    figureAlt: string;
    figureCaption: string;
    sectionLifecycle: string;
    sectionDirectories: string;
    sectionEvidence: string;
    sectionJudgments: string;
    sectionTerminology: string;
    sectionDashboard: string;
    sectionStatuteTransition: string;
    sectionAiChamber: string;
    sectionDiagrams: string;
    sectionDrafting: string;
  };
  homeSections: {
    launcherKicker: string; launcherHeading: string; launcherBody: string;
    labStatus: string; labMatter: string; labHeading: string; labBody: string;
    labOpenTracker: string; labEvidenceWorkbench: string; labSpecialStatutes: string;
    draftModuleReview: string; contentPending: string; officePath: string;
    evidenceKicker: string; evidenceHeading: string; evidenceBody: string;
    evidenceModulesStatus: string; draftChapterReview: string; pending: string;
    openDraftChapter: string; inspectScope: string;
  };
  sharedChrome: {
    dialog: {
      closeDialog: string;
      globalSearchTitle: string;
      globalSearchDescription: string;
      searchAcademyContentAria: string;
      globalSearchPlaceholder: string;
      sampleMaterialHeading: string;
      sampleMaterialSummary: string;
      noIndexedMatch: string;
      contentPending: string;
    };
    breadcrumbs: {
      breadcrumbAria: string;
      upToParent: string;
      returnToRoadmap: string;
      academyHome: string;
    };
    status: {
      verified: string;
      unverified: string;
      superseded: string;
      pending: string;
      available: string;
      integrationPending: string;
      sourceAvailable: string;
      sourceUnavailable: string;
      proposed: string;
      success: string;
      warning: string;
      error: string;
      info: string;
    };
    states: {
      loadingRecords: string;
      unableToLoadRecords: string;
      tryAgain: string;
    };
    errorBoundary: {
      applicationNotice: string;
      reloadAcademy: string;
      heading: string;
      body: string;
      retry: string;
      returnHome: string;
      referenceLabel: string;
    };
  };
  readingToolbar: {
    displayModeSelectorAria: string;
    themeShortLabels: {
      classical: string;
      imperial: string;
      reading: string;
    };
    readingLanguageSelectorAria: string;
    readingLanguage: string;
    jurisdictionLine: string;
    readingControlsLine: string;
    focusedReadingActive: string;
    readingColumnWidthAria: string;
    widthNarrow: string;
    widthStandard: string;
    widthWide: string;
    readingFontSizeAria: string;
  };
  dailyJudgments: {
    breadcrumbCurrent: string;
    statusLinksToOfficialPortals: string;
    statusAutoUpdatesOffCheckedByHand: string;
    heading: string;
    intro: string;
    courtDeskNavAria: string;
    courtDeskTabs: {
      all: string;
      sci: string;
      phhc: string;
      sangrur: string;
      statutes: string;
    };
    primaryPortalsHeading: string;
    statusAutoUpdatesOff: string;
    statusNoReviewedJudgments: string;
    judgmentDateLabel: string;
    judgmentDateValue: string;
    uploadDateLabel: string;
    uploadDateValue: string;
    lastSourceCheckLabel: string;
    openOfficialPortal: string;
    directOrderSearchFallback: string;
    connectorHeading: string;
    connectorIntro: string;
    reviewedFeedHeading: string;
    reviewedFeedIntro: string;
    openSearchableArchive: string;
    emptyStatusLabel: string;
    emptyTitle: string;
    emptyDescription: string;
    openJudgmentsArchive: string;
    statutoryHeading: string;
  };
  legalNotices: {
    breadcrumbCurrent: string;
    statusGovernance: string;
    heading: string;
    draftTranslationNotice: string;
    educationalPurposeHeading: string;
    privacyHeading: string;
    termsHeading: string;
    accessibilityHeading: string;
  };
  // Deep-research chrome only (steps/status, form, memo headings, errors).
  // The research report itself stays authoritative English. PA/HI are
  // drafts for Sim one-pass review (not approved).
  // {count} is substituted by the client; sourcesReceivedOne/Many mirror
  // groundingSourcesStep() wording in lib/grounding-sources.ts.
  deepResearch: {
    liveStepsHeading: string;
    statusRunning: string;
    statusCompleted: string;
    statusFailed: string;
    steps: {
      submitting: string;
      agentStarted: string;
      planningQueries: string;
      agentInProgress: string;
      parsedScope: string;
      queriedWeb: string;
      sourcesReceivedOne: string;
      sourcesReceivedMany: string;
      synthesizedMemo: string;
    };
    form: {
      engineLabel: string;
      engineGrounded: string;
      engineAgent: string;
      briefLabel: string;
      briefPlaceholder: string;
      runButton: string;
      runningButton: string;
    };
    memoHeading: string;
    saveMemo: string;
    webSourcesHeading: string;
    emptyHeading: string;
    emptyBody: string;
    errors: {
      signInRequired: string;
      requestFailed: string;
      noPollingToken: string;
      sessionEnded: string;
      pollingFailed: string;
      agentFailed: string;
      connectionInterrupted: string;
      networkError: string;
    };
  };
  // Judgments archive (/judgments) header, primary toolbar and advanced
  // drawer chrome only. Judgment records/headnotes, results,
  // alerts and owner surfaces are unchanged. PA/HI are drafts for Sim
  // one-pass review (not approved). {count} is substituted by the client;
  // 'All Courts' stays the court filter value, only its label localises.
  judgmentsArchive: {
    breadcrumbAria: string;
    breadcrumbHome: string;
    breadcrumbDailyPortal: string;
    breadcrumbCurrent: string;
    upToPortals: string;
    eyebrow: string;
    heading: string;
    intro: string;
    hideCourtLinks: string;
    showCourtLinks: string;
    chooseCourtAria: string;
    searchSectionAria: string;
    keywordAria: string;
    keywordPlaceholder: string;
    clearKeywordAria: string;
    filterCourtAria: string;
    allCourts: string;
    filterStatuteAria: string;
    allStatutes: string;
    filterVerificationAria: string;
    verificationAll: string;
    verificationOwnerReviewed: string;
    verificationSample: string;
    hideAdvanced: string;
    showAdvanced: string;
    resetAll: string;
    sortBy: string;
    sortAria: string;
    sort: {
      dateDesc: string;
      publicationDesc: string;
      dateAsc: string;
      relevance: string;
      titleAsc: string;
    };
    // Advanced multi-field/date drawer labels, placeholders and presets.
    // Preset ids and filter values stay unchanged; only labels localise.
    advanced: {
      heading: string;
      hint: string;
      fields: {
        caseTitle: string;
        caseTitlePlaceholder: string;
        citation: string;
        citationPlaceholder: string;
        caseNumber: string;
        caseNumberPlaceholder: string;
        bench: string;
        benchPlaceholder: string;
        statute: string;
        statutePlaceholder: string;
        documentClass: string;
        allDocumentClasses: string;
        headnote: string;
        headnotePlaceholder: string;
      };
      dateHeading: string;
      dateBoundaryNote: string;
      dateFrom: string;
      dateTo: string;
      pdfOnly: string;
      presetsAria: string;
      presets: {
        all: string;
        preBns: string;
        postBns: string;
        last30Days: string;
        last90Days: string;
        currentYear: string;
      };
      swapDates: string;
      clearDates: string;
    };
    // Results list chrome only: summary, active-filter chips, empty /
    // invalid-range states, card meta labels. Judgment records, court
    // names, citations, headnotes and filter values stay authoritative
    // as entered. {shown}/{total}/{label}/{value}/{date}/{bench}/
    // {numbers}/{fields}/{from}/{to} are substituted by the client.
    results: {
      showing: string;
      clearAllFilters: string;
      activeFiltersAria: string;
      removeFilterAria: string;
      archiveIncomplete: string;
      invalidRangeHeading: string;
      clearDateRange: string;
      emptyHeading: string;
      emptyBody: string;
      resetFilters: string;
      decidedOn: string;
      samplePreview: string;
      draftPending: string;
      publishedUnrecorded: string;
      pdfAttached: string;
      benchAuthority: string;
      caseNos: string;
      academyPublished: string;
      matchedIn: string;
      openDigest: string;
      filterLabels: {
        courtTab: string;
        query: string;
        titleQuery: string;
        citationQuery: string;
        caseNumberQuery: string;
        benchQuery: string;
        statuteQuery: string;
        headnoteQuery: string;
        courtFilter: string;
        statuteFilter: string;
        docClassFilter: string;
        verificationFilter: string;
        dateRange: string;
        hasPdfOnly: string;
      };
      filterValues: {
        pdfOnly: string;
        dateAny: string;
        datePresent: string;
        dateRange: string;
      };
      documentClasses: {
        judgment: string;
        daily_order: string;
        circular: string;
        statutory_amendment: string;
        commencement_notification: string;
      };
      matchedFields: {
        caseTitle: string;
        citation: string;
        caseNumber: string;
        bench: string;
        statutes: string;
        headnoteEn: string;
        headnotePa: string;
        headnoteHi: string;
      };
      dateErrors: {
        startInvalid: string;
        endInvalid: string;
        startAfterEnd: string;
      };
    };
  };
  // Judgment detail (/judgments/[slug]) chrome only: breadcrumbs,
  // status labels, meta/date-grid labels, action buttons, section
  // headings, not-found state. The judgment record itself (case title,
  // court, citation, headnote, full summary, withdrawal reason) stays
  // authoritative as entered. PA/HI are drafts for Sim one-pass review
  // (not approved). {date}/{bench}/{numbers}/{series}/{statutes}/
  // {number} are substituted by the client. The document-class chip
  // reuses judgmentsArchive.results.documentClasses.
  judgmentDetail: {
    notFoundHeading: string;
    notFoundBody: string;
    backToPortal: string;
    breadcrumbHome: string;
    breadcrumbDaily: string;
    breadcrumbArchive: string;
    statusSample: string;
    statusDraftPending: string;
    statusPublishedUnrecorded: string;
    decidedOn: string;
    benchAuthority: string;
    caseNos: string;
    series: string;
    keyStatutes: string;
    dates: {
      decision: string;
      sourcePosting: string;
      academyPublished: string;
      gazette: string;
      commencement: string;
      effective: string;
      revision: string;
      revisionValue: string;
    };
    withdrawalHeading: string;
    saveToNotebook: string;
    bookmarked: string;
    openOfficialPdf: string;
    verifyOnPortal: string;
    reportCorrection: string;
    headnoteHeading: string;
    fullAnalysisHeading: string;
    connectedLessonsHeading: string;
  };
  settings: {
    breadcrumbHome: string;
    breadcrumbCurrent: string;
    parentLabel: string;
    heading: string;
    intro: string;
    displayModeHeading: string;
    activeLabel: string;
    displayModeBody: string;
    languageHeading: string;
    languageBody: string;
    ergonomicsHeading: string;
    readingMeasureLabel: string;
    widthNarrow: string;
    widthStandard: string;
    widthWide: string;
    fontSizeLabel: string;
    fontNormal: string;
    fontLarge: string;
    fontExtraLarge: string;
    motionHeading: string;
    scalesMotionHeading: string;
    reducedMotionBody: string;
    scalesMotionBody: string;
    pauseScalesMotion: string;
    resumeScalesMotion: string;
    sidebarHeading: string;
    sidebarBody: string;
    expandSidebar: string;
    collapseSidebar: string;
  };
  notebook: {
    formErrorMissing: string;
    formErrorSave: string;
    exportSummary: string;
    signInEyebrow: string;
    signInHeading: string;
    signInBody: string;
    signInButton: string;
    workspaceEyebrow: string;
    notebookHeading: string;
    advocateFallback: string;
    progressLine: string;
    curriculumHeading: string;
    moduleLabel: string;
    completedMcq: string;
    inProgress: string;
    researchEyebrow: string;
    researchHeading: string;
    researchIntro: string;
    exportFormatAria: string;
    markdownOption: string;
    plainTextOption: string;
    exportButton: string;
    browsePrecedents: string;
    closeExportPreview: string;
    exportPreviewAria: string;
    noCardsBefore: string;
    noCardsLink: string;
    noCardsAfter: string;
    locatorLine: string;
    deleteCardAria: string;
    withdrawnAlert: string;
    restrictedAlert: string;
    correctionAlert: string;
    propositionHeading: string;
    learnerCommentHeading: string;
    editComment: string;
    saveComment: string;
    cancel: string;
    noComment: string;
    verifySource: string;
    addNoteHeading: string;
    titleLabel: string;
    titlePlaceholder: string;
    categoryLabel: string;
    categoryNote: string;
    categoryBookmark: string;
    categoryDraft: string;
    categoryChecklist: string;
    detailsLabel: string;
    detailsPlaceholder: string;
    saving: string;
    saveNote: string;
    savedHeading: string;
    filterAll: string;
    filterNote: string;
    filterBookmark: string;
    filterDraft: string;
    filterChecklist: string;
    noEntries: string;
    deleteNoteAria: string;
  };
  // Precedent inspector panel (judgments portal) chrome only: aria labels,
  // eyebrow/heading/intro, checklist counter, input/button labels, result
  // year/verify labels, protocol heading/hint, basis label. Checklist step
  // data and inspection result data stay as authored in
  // lib/punjab-criminal-laws. PA/HI are drafts for Sim review (not
  // approved). {completed}/{total}/{year}/{portal}/{basis} are substituted
  // by the client; the mono citation-format examples sit between
  // introBefore/introBetween/introAfter.
  precedentInspector: {
    sectionAria: string;
    eyebrow: string;
    heading: string;
    introBefore: string;
    introBetween: string;
    introAfter: string;
    checklistCount: string;
    libraryLink: string;
    inputAria: string;
    inputPlaceholder: string;
    inspectButton: string;
    yearLabel: string;
    verifyLive: string;
    protocolHeading: string;
    inspectFirstHint: string;
    basisLabel: string;
  };
  // Public court status desk (judgments portal + daily judgments) chrome
  // only: health/mode badges, stat labels, filter-archive link. Adapter
  // record data (courtName, jurisdiction, directSearchLabel,
  // neverAssumeEmptyNotice, lastAttemptAt) stays as authored in
  // lib/phase08/court-adapter-constants / Firestore. PA/HI are drafts for
  // Sim review (not approved). {status} is substituted by the client.
  publicCourtStatus: {
    connectorHealthy: string;
    circuitOpen: string;
    healthLabel: string;
    manualLinkDesk: string;
    manifestStaging: string;
    officialFeed: string;
    reviewedPublished: string;
    lastCheck: string;
    filterArchive: string;
  };
  // Read-aloud control (course stage panels, bilingual-audio parity,
  // advanced tutor) chrome only: transport buttons, speed control, aria
  // labels, aria-live status line, unsupported-browser fallback, plus the
  // caller-passed label props (course stage, parity selected narration,
  // tutor Socratic prompt / glossary term). Narration segment text stays
  // as authored by callers. PA/HI are drafts for Sim review (not
  // approved). {label}/{rate}/{term} are substituted by the client.
  readAloud: {
    defaultLabel: string;
    controlsAria: string;
    play: string;
    resume: string;
    pause: string;
    stop: string;
    speed: string;
    rateAria: string;
    playAria: string;
    resumeAria: string;
    pauseAria: string;
    stopAria: string;
    statusReady: string;
    statusStoppedSelection: string;
    statusUnavailable: string;
    statusResumed: string;
    statusNoScript: string;
    statusFinished: string;
    statusError: string;
    statusPlaying: string;
    statusPaused: string;
    statusStopped: string;
    fallback: string;
    stageLabel: string;
    selectedNarrationLabel: string;
    socraticPromptLabel: string;
    readTermLabel: string;
  };
  // Advanced-practice progress + private study-timer widgets chrome
  // only: buttons, count line, privacy/timer notes, storage errors.
  // Exercise content, storage keys and timing unchanged. PA/HI are
  // drafts for Sim review (not approved). {count} substituted by client.
  advancedPracticeWidgets: {
    practisedUndo: string;
    markPractised: string;
    markedSuffix: string;
    clearHistory: string;
    progressPrivacyNote: string;
    storageUnavailable: string;
    clearHistoryError: string;
    timerTitle: string;
    optIn: string;
    today: string;
    last7Days: string;
    streak: string;
    streakDays: string;
    timerNote: string;
    clearTimer: string;
    clearTimerError: string;
    timerNotRecordedError: string;
  };
  // Evidence learning bench (home evidence spotlight) chrome only:
  // image alt, caption, habit note, title, intro, step titles/questions,
  // footer note. Step hrefs/PA subtitles stay in LEARNING_BENCH_STEPS.
  // PA/HI are drafts for Sim review (not approved).
  evidenceLearningBench: {
    imageAlt: string;
    figureCaption: string;
    habitNote: string;
    title: string;
    intro: string;
    step1Title: string;
    step1Question: string;
    step2Title: string;
    step2Question: string;
    step3Title: string;
    step3Question: string;
    step4Title: string;
    step4Question: string;
    footerNote: string;
  };
}

/** Step codes the deep-research API returns alongside its English steps. */
export type DeepResearchStepCode =
  | 'parsedScope'
  | 'queriedWeb'
  | 'sourcesReceived'
  | 'synthesizedMemo';

const EN_STRINGS: UiStrings = {
  brandTitle: 'Criminal Law Practice Academy',
  tagline: 'Learn the Law. Understand the Courts. Practise Independently.',
  credit: 'Developed by Shergill',
  nav: {
    home: 'Home',
    explore: 'Explore',
    criminalPractice: 'Criminal Practice',
    criminalStatutes: 'Criminal Statutes',
    evidenceAcademy: 'Evidence Academy',
    judgments: 'Judgments',
    practicalTraining: 'Practical Training',
    terminology: 'Legal Terminology',
    savedMaterials: 'Saved Materials',
    myLearning: 'My Learning',
    settings: 'Settings',
    search: 'Search',
    designSystem: 'Design System',
    practice: 'Practice',
    roadmap: 'Roadmap',
    notebook: 'Notebook',
    caseRoadmap: 'Case Roadmap (00–17)',
    developmentRoadmap: '65-phase Roadmap',
    advancedPractice: 'Advanced Practice 20–30',
    practiceHub: 'Practice Hub & Search',
    specialStatutes: '18 Special Statutes',
    judgmentSearch: 'Judgment Search',
    precedentIntelligence: 'Precedent Intelligence',
    judgmentsArchive: 'Judgments Archive',
    precedentsSources: 'Precedents & Sources',
    legalUpdates: 'Legal Updates',
    digestsBilingual: 'Digests & Bilingual',
    practiceLab: 'Punjab Practice Lab',
    draftingStudio: 'Drafting Studio',
    advocateDiary: 'Advocate Diary',
    chamberFolders: 'Chamber & Folders',
    courtroomSimulator: 'Courtroom Simulator',
    firEvidence: 'FIR & Evidence',
    alertsWorkflows: 'Alerts & Workflows',
    practiceTutor: 'Practice Tutor & Analytics',
    verificationAudit: 'Verification Audit',
    releaseReadiness: 'Release Readiness',
    noticesPrivacy: 'Notices & Privacy',
  },
  themes: {
    classical: 'Classical Light',
    imperial: 'Imperial Dark',
    reading: 'Focused Reading',
  },
  actions: {
    startLearning: 'Start Learning',
    explorePractice: 'Explore Criminal Practice',
    searchPlaceholder: 'Search terms, ਗੁਰਮੁਖੀ, हिन्दी, sections, or questions...',
    signIn: 'Sign In',
    signOut: 'Sign Out',
    pauseMotion: 'Pause scales motion',
    resumeMotion: 'Resume scales motion',
    back: 'Back',
    upToParent: 'Up to parent directory',
    showSection: 'Show section',
    hideSection: 'Hide section',
  },
  navMobile: {
    criminalPracticeModules: 'Criminal Practice Modules (00–10)',
    caseRoadmap: 'Criminal Case Roadmap (00–17)',
    developmentRoadmap: '65-phase Development Roadmap',
    advancedPractice: 'Advanced Punjab Practice · Phases 20–30',
    displaySettings: 'Display Modes, Language & Motion Settings',
    practiceHub: 'Unified Search & Topic Hubs (Phase 50–51)',
    statuteComparison: 'IPC/BNS · CrPC/BNSS · IEA/BSA Comparison',
    specialStatutes: 'Special Criminal Statutes (18 Subjects)',
    judgmentSearch: 'Judgment & Citation Search',
    precedentIntelligence: 'Precedent Intelligence (Phase 43)',
    dailyJudgments: 'Daily Judgments & Official Court Portals',
    judgmentsArchive: 'Judgments Digest Archive',
    precedentsSources: 'Precedent Library, Citation Inspector & Sources',
    legalUpdates: 'Punjab Legal Updates (Phase 46)',
    digestsBilingual: 'Legal Digests & Punjabi-English Hub (Phase 47–48)',
    terminology: 'Multilingual Legal Terminology Glossary',
    practiceLab: 'Punjab Practice Lab (Tracker, Drafting & Courtroom)',
    draftingStudio: 'Intelligent Legal Drafting Studio (Phase 56)',
    advocateDiary: 'Digital Advocate Diary (Phase 57)',
    chamberFolders: 'Chamber, Folders & Tiers (Phase 45/61/64)',
    courtroomSimulator: 'Virtual Courtroom Simulator (Phase 60)',
    evidenceWorkbench: 'Evidence Workbench (BSA 2023 & IEA 1872)',
    firEvidence: 'FIR & Evidence Analysis (Phase 58–59)',
    alertsWorkflows: 'Citation Alerts & Court Workflows (Phase 44 & 62)',
    practiceTutor: 'Practice Tutor & Study Analytics (Phase 63 & 52)',
    verificationAudit: 'Verification Audit & Editorial Queue (Phase 53 & 54)',
    releaseReadiness: 'Release Readiness Gate (Phase 55 & 65)',
    designSystem: 'Roman Design System Reference',
    noticesPrivacy: 'Educational Use, Privacy & Accessibility',
  },
  chrome: {
    ownerStudio: 'Owner Studio',
    ownerAdminStudio: 'Owner Administration Studio',
    account: 'Account',
    advocateLearner: 'Advocate Learner',
    savedNotebook: 'Saved Materials & Notebook',
    appearanceSettings: 'Appearance & Reading Settings',
    exploreAcademy: 'Explore the Academy',
    exploreAcademySub: 'Core Academy, Research, Practice & Governance',
    closeExploreDrawer: 'Close explore navigation drawer',
    saved: 'Saved',
    learning: 'Learning',
    navigation: 'Navigation',
    expandSidebar: 'Expand sidebar navigation',
    collapseSidebar: 'Collapse sidebar navigation',
    openGlobalSearch: 'Open global academy search',
    toggleExploreDrawer: 'Toggle explore academy navigation drawer',
    primaryNavAria: 'Primary Header Navigation',
    skipToContent: 'Skip to main content',
    academyDirectoryNavAria: 'Academy directory navigation',
    sidebarNavAria: 'Sidebar Primary Navigation',
    exploreGroupsAria: 'Explore Academy Navigation Groups',
    mobileNavAria: 'Mobile Bottom Navigation',
    brandHomeAria: 'CLPA Criminal Law Practice Academy — home',
  },
  footer: {
    noticeHeading: 'Educational Purpose & Non-Affiliation Notice:',
    noticeBody:
      'Criminal Law Practice Academy provides practical legal education for Indian law students, junior advocates, and researchers. Local court procedures in Punjab and across India may vary and require independent verification against official bare acts and court orders. Using this platform does not establish an advocate–client relationship. This academy is an independent initiative and is not officially affiliated with any court, Bar Council, or government institution.',
    focusLine:
      'Focusing on practical criminal litigation training across India with particular emphasis on Punjab, Sangrur District Courts, Sunam Court Complex, and the Punjab & Haryana High Court, Chandigarh.',
    navGovernanceHeading: 'Navigation & Governance',
    practiceModulesLink: 'Practice Modules (00–04)',
    caseRoadmapLink: 'Criminal Case Roadmap (00–17)',
    displaySettingsLink: 'Display & Accessibility Settings',
    dailyJudgmentsLink: 'Daily Judgments Portal',
    designSystemLink: 'Design System & Media Registry',
    legalNoticesLink: 'Educational Notice, Privacy, Terms & Accessibility',
    officialSourcesHeading: 'Official Legal Sources',
    feedbackLine:
      'Feedback & Legal Correction Reports: Available inside authenticated learner sessions via the Chamber Notebook and Owner review queue (no unconfigured third-party contact details displayed).',
  },
  courses: {
    practiceDirectories: 'Practice Directories',
    canonicalCurriculum: 'Canonical Curriculum (Modules 00–10)',
    eyebrow: 'Directory-First Canonical Curriculum · Modules 00 to 10',
    title: 'Criminal Law Practice Curriculum Directory',
    canonicalProgress: 'Canonical Progress',
    lessons: 'Lessons',
    modulesActiveFree: 'Modules Active · Free Educational Access',
    jumpToSubject: 'Jump to subject module:',
    filterPlaceholder: 'Filter by module, statute (BNSS, BSA, NDPS, NI Act), or Punjabi term...',
    filterAria: 'Filter canonical curriculum modules',
    trackFilterAria: 'Filter curriculum by litigation track',
    trackAll: 'All Modules (00–10)',
    trackPreTrial: 'Orientation, FIR & Bail (00–02)',
    trackSpecialProperty: 'NDPS, Forensics & Superdari (03–05)',
    trackTrialEvidence: 'Trial, BSA Evidence & Cross-Exam (06–08)',
    trackAppellate: 'Appeals, Quashing & Complaints (09–10)',
    noMatchStatus: 'No matching modules',
    noMatchTitle: 'No Curriculum Modules Match Your Filter',
    noMatchBody: 'Clear the search keyword or switch back to All Modules (00–10) to inspect the complete canonical syllabus.',
    roadmapAction: 'Inspect Criminal Case Roadmap (00–17)',
    module: 'Module',
    chapter: 'Chapter',
    chapters: 'Chapters',
    jurisdiction: 'Jurisdiction:',
    completed: 'Completed',
    done: 'done',
    overview: 'Overview',
    start: 'Start',
    completedAria: 'Completed',
    loadingModule: 'Loading module…',
  },
  practiceHub: {
    phaseBadge: 'Unified Search & Topic Hubs',
    indexedRecords: 'Indexed Records',
    domains: 'Domains',
    crossAcademyHeading: 'Cross-Academy Search (English · ਪੰਜਾਬੀ · Section Numbers)',
    showing: 'Showing',
    of: 'of',
    academyRecords: 'academy records',
    filteredToHub: '· filtered to active topic hub',
    clearFilters: 'Clear Filters',
    searchSrLabel: 'Search across all CLPAV4 modules',
    searchPlaceholder: 'Search e.g. 482, ਜ਼ਮਾਨਤ, BSA 63, 173, NDPS, Sangrur, challan, ਜਿਰਾਹ...',
    quickQueries: 'Quick queries:',
    domainFilterAria: 'Filter search results by academy domain',
    all: 'All',
    noMatchBefore: 'No academy records matched',
    noMatchAfter: 'under the current facet filter.',
    noMatchHint: 'Try clearing the domain or topic hub filter, or search by section number (482, 173, 63, 23) or Gurmukhi term (ਜ਼ਮਾਨਤ, ਜਿਰਾਹ).',
    status: 'Status:',
    openModule: 'Open Module',
    showingFirstBefore: 'Showing first 16 of',
    showingFirstAfter: 'matching records. Narrow with a query or domain pill above.',
    topicHubsHeading: '5 Punjab Criminal-Practice Topic Hubs (Sangrur · Sunam · P&H High Court)',
    topicHubsIntro: 'Select a topic hub to inspect cross-linked statutes, synthetic judgments, precedent chains, Punjab updates, Punjabi-English terminology, drafting templates, and courtroom drills.',
    linkedResources: 'Linked Resources',
    draftDemo: 'DRAFT · DEMO',
    viewingHub: 'Viewing Hub',
    openTopicHub: 'Open Topic Hub',
    filterSearch: 'Filter Search',
    activeTopicHub: 'Active Topic Hub',
    compileStudyPack: 'Compile Study Pack (Not Filing-Ready)',
    launchPrimaryModule: 'Launch Primary Module',
    verificationChecklistHeading: 'Punjab Advocate Verification Checklist (Practice Guidance — Not Legal Advice)',
    linkedResourcesHeading: 'Linked Cross-Academy Resources',
    printableStudyPack: 'Printable Study Pack:',
    printStudyPack: 'Print Study Pack',
  },
  notices: {
    educationalHeading: 'Educational Purpose & Institutional Independence Notice',
    educationalBody:
      'Criminal Law Practice Academy provides practical legal education. Local court procedures in Punjab and across India may vary and require independent verification against official bare acts and court orders. Using this platform does not establish an advocate–client relationship. The academy is an independent educational initiative by Shergill and is not officially affiliated with any court, Bar Council, or government authority.',
  },
  groupedSearch: {
    sectionAria: 'Grouped judgment search (sample records)',
    heading: 'Grouped Judgment Search — sample records only',
    noBadgeNotice: 'No official-verified badge is shown: Level A count is currently 0.',
    searchLabel: 'Search sample judgments',
    searchPlaceholder: 'bail, quashing, citation or CNR',
    searchButton: 'Search',
    searchingButton: 'Searching…',
    searchFailedHeading: 'Search failed.',
    requestFailed: 'Search request failed. This is a failure, not an empty result set. Please retry.',
    emptyStatus: 'No matching judgments in these sample records. The search completed successfully.',
    levelLabel: 'Level',
    sampleRecord: 'Sample record',
  },
  homeAria: {
    draftLessonCompletion: 'Draft lesson completion percentage',
    filterPracticeDirectories: 'Filter practice directories by availability',
    filterStatuteComparison: 'Filter statutory comparison table by legal category',
    scrollableReferenceTable: 'Scrollable reference table',
    filterTerminologyGlossary: 'Filter Punjab court terminology glossary',
    filterCaseLifecyclePhases: 'Filter case lifecycle phases',
    compiledDraftPreview: 'Compiled draft preview',
    aiChamberTools: 'AI Chamber Tools',
    studyPathways: 'Study pathways',
  },
  homeHero: {
    eyebrow: 'Criminal Law Practice Academy · Developed by Shergill',
    title: 'Learn the Law. Understand the Courts. Practise Independently.',
    body: 'An independent Indian criminal litigation academy built for law students, junior advocates, and judicial aspirants—connecting bare acts (BNS, BNSS, BSA alongside pre-2024 IPC, CrPC, IEA) with how real police stations, Sangrur District Courts, Sunam Court Complex, and the Punjab & Haryana High Court actually function.',
    statLifecycleLabel: 'Criminal Case Lifecycle Stages from DDR to High Court Remedies',
    statBoundaryLabel: 'BNS/BNSS/BSA vs IPC/CrPC/IEA Boundary (Section 531 BNSS Savings)',
    statScriptsValue: '3 Scripts',
    statScriptsLabel: 'English, Punjabi (Gurmukhi), Hindi (Devanagari) & Bilingual Mode',
    statProgressLabel: 'Draft Practice Lessons Completed (Session Progress · 0 Verified)',
  },
  homeCards: {
    advancedTitle: 'Advanced Punjab Criminal Practice',
    advancedSub: 'Punjab court practice workspaces',
    advancedBody: 'Phases 20–30 · Court offices, vernacular, case files, drafting and cross-examination · Private practice preview',
    advancedAction: 'Explore advanced workspaces',
    roadmapTitle: '65-phase development roadmap',
    roadmapSub: 'The academy in 65 phases',
    roadmapBody: 'Find academic workspaces, original engineering requirements, legal research tools and fictional professional training. Acceptance remains open.',
    roadmapAction: 'Open the roadmap and training workbenches',
    figureAlt: 'Illustrated law-study desk with open book, bound files and bronze scales beneath an imagined Punjab courtyard colonnade.',
    figureCaption: 'AI-generated fictional court-study illustration · Not a depiction of an actual court or court file.',
    sectionLifecycle: 'Criminal Case Lifecycle · Stages 00 to 17',
    sectionDirectories: 'Frequently Used Practice Directories',
    sectionEvidence: 'Criminal Evidence Academy',
    sectionJudgments: 'Landmark Judgments & Daily Judgments',
    sectionTerminology: 'Legal Terminology of the Day',
    sectionDashboard: 'Learning Dashboard Preview & Professional Practice Tools',
    sectionStatuteTransition: 'Old Law vs New Law Correspondence & Applicability Guide',
    sectionAiChamber: 'Virtual Junior Advocate’s Chamber · AI Legal Intelligence',
    sectionDiagrams: 'Inspect, Reorder & Customize Courtroom Flow Diagrams',
    sectionDrafting: 'Training Criminal Pleadings & Filing Checklists',
  },
  homeSections: {
    launcherKicker: 'Practical Question Launcher · Courtroom Orientation',
    launcherHeading: 'Where Does This File Go Next?',
    launcherBody: 'Entry points for real procedural bottlenecks faced by junior advocates in Punjab courts. Each question opens a draft module under legal review; nothing here is verified yet.',
    labStatus: 'Interactive Punjab Practice Lab',
    labMatter: 'MATTER-PB-SYN-001 · Fictional Training Matter',
    labHeading: 'Trace One File End-to-End: Application → Scrutiny Objection → Correction → Virtual Courtroom → Next-Hearing Sheet',
    labBody: 'Prepare a fictional application, encounter a real scrutiny objection, correct and resubmit without losing history across language changes or reloads, argue before a server-evaluated virtual bench, and export your educational next-hearing preparation sheet.',
    labOpenTracker: 'Open Judicial File Movement Tracker',
    labEvidenceWorkbench: 'Evidence Workbench',
    labSpecialStatutes: '18 Special Statutes',
    draftModuleReview: 'Draft module — under review',
    contentPending: 'Content pending',
    officePath: 'Office path',
    evidenceKicker: 'Evidence Law Spotlight · Navigation Foundation',
    evidenceHeading: 'Criminal Evidence Academy',
    evidenceBody: 'Draft Bharatiya Sakshya Adhiniyam (BSA 2023) & Indian Evidence Act (IEA 1872) evidence-law topics drawn from Modules 04, 07, and 08 — under legal review—electronic certificates, Sec. 23 discovery memos, Exhibits vs Marks, and structured cross-examination.',
    evidenceModulesStatus: 'Modules 04, 07 & 08 · draft',
    draftChapterReview: 'Draft chapter — under review',
    pending: 'Pending',
    openDraftChapter: 'Open draft chapter',
    inspectScope: 'Inspect Scope',
  },
  sharedChrome: {
    dialog: {
      closeDialog: 'Close dialog',
      globalSearchTitle: 'Global Academy Search Foundation',
      globalSearchDescription:
        'Search draft and sample modules, Punjab court terms (English, ਗੁਰਮੁਖੀ, हिन्दी, Roman Punjabi), BNS/BNSS/BSA sections, roadmap stages, or practical questions. Material is for study and still being reviewed — check the official source before relying on it.',
      searchAcademyContentAria: 'Search academy content',
      globalSearchPlaceholder:
        'Try: Ahlmad, ਚਲਾਨ, Excise, Register XIX, 531 BNSS, Superdari, 148 BSA...',
      sampleMaterialHeading:
        'Multilingual Curriculum, Punjab Laws & Statutory Search — draft/sample material under review',
      sampleMaterialSummary:
        'Indexes 11 modules (Modules 00–10), 15 practical chapters, 18 Criminal Case Roadmap stages, 12 transitional law entries, 6 Punjab local laws & High Court rules, 4 Police Station registers (DDR II, FIR I, Malkhana XIX, RC 21), 10 Punjab court vernacular terms, and 14 practice directories in English, Gurmukhi, and Devanagari.',
      noIndexedMatch: 'No Indexed Records Match “{query}”',
      contentPending: 'Content pending',
    },
    breadcrumbs: {
      breadcrumbAria: 'Breadcrumb',
      upToParent: 'Up to {parent}',
      returnToRoadmap: 'Return to Roadmap (00–17)',
      academyHome: 'Academy Home',
    },
    status: {
      verified: 'Verified',
      unverified: 'Awaiting legal review',
      superseded: 'Superseded law',
      pending: 'Educational content pending',
      available: 'Available',
      integrationPending: 'Integration pending',
      sourceAvailable: 'Official source available',
      sourceUnavailable: 'Source temporarily unavailable',
      proposed: 'Proposed — Not active',
      success: 'Completed',
      warning: 'Notice',
      error: 'Error',
      info: 'Information',
    },
    states: {
      loadingRecords: 'Loading academy records...',
      unableToLoadRecords: 'Unable to Load Records',
      tryAgain: 'Try Again',
    },
    errorBoundary: {
      applicationNotice: 'Application Notice',
      reloadAcademy: 'Reload Academy',
      heading: 'Something Went Wrong',
      body: 'This page could not be displayed. Please try again, or return to the Academy home page. If the problem continues, note the reference shown below when seeking help.',
      retry: 'Try Again',
      returnHome: 'Return Home',
      referenceLabel: 'Reference',
    },
  },
  readingToolbar: {
    displayModeSelectorAria: 'Display mode selector',
    themeShortLabels: {
      classical: 'Light',
      imperial: 'Dark',
      reading: 'Reading',
    },
    readingLanguageSelectorAria: 'Reading language selector',
    readingLanguage: 'Reading language',
    jurisdictionLine:
      'Jurisdiction: India · Punjab · Sangrur District Courts · Sunam Court Complex · P&H High Court',
    readingControlsLine: 'Reading Controls · Preferences persist across reloads',
    focusedReadingActive:
      'Focused Reading Mode active — reduced ornamentals & adjustable measure',
    readingColumnWidthAria: 'Reading column width',
    widthNarrow: 'Narrow',
    widthStandard: 'Standard',
    widthWide: 'Wide',
    readingFontSizeAria: 'Reading font size',
  },
  dailyJudgments: {
    breadcrumbCurrent: 'Daily Judgments Entry Portal',
    statusLinksToOfficialPortals: 'Links to official court portals',
    statusAutoUpdatesOffCheckedByHand:
      'Automatic updates not switched on — links checked by hand',
    heading: 'Daily Judgments & Official Court Sources',
    intro:
      'Direct links to official Indian judicial repositories for daily criminal orders, neutral citations, and statutory notifications. Automatic updates are not switched on — links are checked by hand; an empty Academy feed never means courts issued zero orders.',
    courtDeskNavAria: 'Configured Court Desk Links',
    courtDeskTabs: {
      all: 'All Courts',
      sci: 'Supreme Court (SCI)',
      phhc: 'Punjab & Haryana HC',
      sangrur: 'Sangrur / Sunam Courts',
      statutes: 'Statutes & Gazette',
    },
    primaryPortalsHeading: 'Primary Court Portals & Source Status',
    statusAutoUpdatesOff: 'Automatic updates not switched on',
    statusNoReviewedJudgments: 'No reviewed judgments available',
    judgmentDateLabel: 'Judgment Date',
    judgmentDateValue: 'Per Official Order',
    uploadDateLabel: 'Upload Date',
    uploadDateValue: 'Owner Review Required',
    lastSourceCheckLabel: 'Last Source Check',
    openOfficialPortal: 'Open Official Portal',
    directOrderSearchFallback: 'Direct Order Search',
    connectorHeading: 'Official Court Links & Update Status',
    connectorIntro:
      'Shows official date/direct-search portals and update status. An empty list here never means a court issued no orders.',
    reviewedFeedHeading: 'Academy-Reviewed Daily Digests',
    reviewedFeedIntro:
      'Distinguishes court judgment date, source posting date, academy publication date, and statutory commencement dates.',
    openSearchableArchive: 'Open Searchable Judgments Archive & Example Records',
    emptyStatusLabel: 'Awaiting Owner-approved official entries',
    emptyTitle: 'Daily Intake Governance Ready — awaiting owner-approved entries',
    emptyDescription:
      'Only editor-reviewed rulings, daily orders, and statutory notifications appear in the Academy feed. Use the official direct order search buttons above or browse structured records in the Judgments Archive.',
    openJudgmentsArchive: 'Open Judgments Archive',
    statutoryHeading: 'Statutory & Legal Research Repositories (official links)',
  },
  legalNotices: {
    breadcrumbCurrent: 'Educational Notices, Privacy, Terms & Accessibility',
    statusGovernance: 'Institutional Governance (P02.18)',
    heading: 'Educational Notice, Privacy, Terms & Accessibility',
    draftTranslationNotice:
      'Draft translation: headings are translated for convenience; the English text below is authoritative pending review.',
    educationalPurposeHeading: '1. Educational Purpose & Non-Affiliation',
    privacyHeading: '2. Privacy Overview',
    termsHeading: '3. Terms of Educational Use',
    accessibilityHeading: '4. Accessibility Statement (WCAG 2.2 AA Target)',
  },
  deepResearch: {
    liveStepsHeading: 'Live Research Steps',
    statusRunning: 'running',
    statusCompleted: 'completed',
    statusFailed: 'failed',
    steps: {
      submitting: 'Submitting research query to server...',
      agentStarted: 'Autonomous Deep Research task started in your verified chamber session.',
      planningQueries: 'Planning multi-step statutory & judicial verification queries...',
      agentInProgress:
        'Autonomous Deep Research in progress ({count} research stages completed)...',
      parsedScope:
        'Parsed Indian criminal statutory scope & 01 July 2024 transitional boundary',
      queriedWeb: 'Queried live web search for statutory text and official judicial rulings',
      sourcesReceivedOne:
        'Received {count} provider-returned source reference (not independently verified)',
      sourcesReceivedMany:
        'Received {count} provider-returned source references (not independently verified)',
      synthesizedMemo:
        'Synthesized structured chamber memorandum with verification checklist',
    },
    form: {
      engineLabel: 'Research Engine',
      engineGrounded:
        'Grounded Legal Web Research (Gemini 4 Hydrogen + Search · Free Tier)',
      engineAgent:
        'Autonomous Deep Research Agent (deep-research-preview-04-2026 · Paid Key)',
      briefLabel: 'Statutory or Precedent Research Brief',
      briefPlaceholder:
        'e.g., Punjab and Haryana High Court legal principles on Section 52A NDPS Act sampling compliance and default bail when FSL report is awaited.',
      runButton: 'Run Legal Research',
      runningButton: 'Conducting Legal Research...',
    },
    memoHeading: 'Cited Research Memorandum',
    saveMemo: 'Save Memo',
    webSourcesHeading: 'Cited Web Sources ({count})',
    emptyHeading: 'Grounded Statutory & Case-Law Research',
    emptyBody:
      'Generates cited research memos prioritizing India Code, Supreme Court of India, and Punjab & Haryana High Court jurisprudence.',
    errors: {
      signInRequired:
        'Please sign in with a verified Google account to run legal research.',
      requestFailed: 'Research request failed.',
      noPollingToken: 'No signed research polling token returned by server.',
      sessionEnded: 'Session ended while polling research progress.',
      pollingFailed: 'Polling error.',
      agentFailed: 'Deep Research agent failed.',
      connectionInterrupted:
        'Connection interrupted while polling research progress.',
      networkError: 'Network error.',
    },
  },
  judgmentsArchive: {
    breadcrumbAria: 'Breadcrumb',
    breadcrumbHome: 'Home',
    breadcrumbDailyPortal: 'Daily Judgments Entry Portal',
    breadcrumbCurrent: 'Judgments Archive',
    upToPortals: 'Up to Official Court Portals ↑',
    eyebrow: 'Daily Judgments · Educational summaries & official court links',
    heading: 'Indian Criminal Law Judgments & Multilingual Headnotes',
    intro:
      'Filter sample and draft judgment summaries by court, document type, case number, statutory section (BNS, BNSS, BSA, NDPS, NI Act), case title, neutral citation, bench, multilingual headnote, and decision date range. Every record shows its verification status; none is official-source-verified yet (Level A: 0). Always check the official court portal before relying on or citing any record.',
    hideCourtLinks: 'Hide official court links',
    showCourtLinks: 'Official court links & direct search',
    chooseCourtAria: 'Choose a court',
    searchSectionAria: 'Daily Judgments Archive Search and Filters',
    keywordAria: 'Keyword search across all judgment fields',
    keywordPlaceholder:
      'Search title, citation, case number, bench, or EN/PA/HI headnote (use "exact phrase")...',
    clearKeywordAria: 'Clear keyword search',
    filterCourtAria: 'Filter by court',
    allCourts: 'All Courts',
    filterStatuteAria: 'Filter by statutory section',
    allStatutes: 'All Statutory Sections',
    filterVerificationAria: 'Filter by verification status',
    verificationAll: 'All Records',
    verificationOwnerReviewed: 'Owner-Reviewed Only',
    verificationSample: 'Sample Previews Only',
    hideAdvanced: 'Hide Multi-Field & Date Filters',
    showAdvanced: 'Multi-Field Search & Date Range',
    resetAll: 'Reset All ({count})',
    sortBy: 'Sort by',
    sortAria: 'Sort judgments',
    sort: {
      dateDesc: 'Newest Decision First',
      publicationDesc: 'Latest Published / Updated First',
      dateAsc: 'Oldest Decision First',
      relevance: 'Best Match / Relevance',
      titleAsc: 'Case Title (A–Z)',
    },
    advanced: {
      heading: 'Multi-Field Legal Search',
      hint: 'All populated fields combine with AND logic; wrap phrases in quotes for exact matches.',
      fields: {
        caseTitle: 'Case Title / Parties',
        caseTitlePlaceholder: 'e.g., State of Punjab, Grounds of Arrest...',
        citation: 'Neutral / Reporter Citation',
        citationPlaceholder: 'e.g., 2024 INSC, 2025:PHHC, SCC...',
        caseNumber: 'Case Number / Appeal No.',
        caseNumberPlaceholder: 'e.g., CRM-M, CRA-S, Crl. Appeal...',
        bench: 'Bench / Coram',
        benchPlaceholder: 'e.g., Hon\'ble Justice, Division Bench...',
        statute: 'Statute / Section Free-Text',
        statutePlaceholder: 'e.g., 52A NDPS, 531 BNSS, Article 22(1)...',
        documentClass: 'Document Class',
        allDocumentClasses: 'All Document Classes',
        headnote: 'Headnote / Ratio & Full Summary (English, ਪੰਜਾਬੀ Gurmukhi, हिन्दी)',
        headnotePlaceholder: 'e.g., representative sampling, ਧਾਰਾ 531, लंबित, chain of custody...',
      },
      dateHeading: 'Decision Date Range & Statutory Era',
      dateBoundaryNote: '01 July 2024 marks the BNS / BNSS / BSA commencement boundary',
      dateFrom: 'Decision Date From',
      dateTo: 'Decision Date To',
      pdfOnly: 'Show only judgments with an attached official PDF link',
      presetsAria: 'Quick decision date range presets',
      presets: {
        all: 'All Dates',
        preBns: 'Pre-01 Jul 2024 (IPC/CrPC/IEA)',
        postBns: 'Post-01 Jul 2024 (BNS/BNSS/BSA)',
        last30Days: 'Last 30 Days',
        last90Days: 'Last 90 Days',
        currentYear: 'This Year',
      },
      swapDates: 'Swap Start & End Dates',
      clearDates: 'Clear Dates',
    },
    results: {
      showing: 'Showing {shown} of {total} records',
      clearAllFilters: 'Clear all filters',
      activeFiltersAria: 'Active search filters',
      removeFilterAria: 'Remove {label} filter: {value}',
      archiveIncomplete:
        'Complete live archive unavailable. Sample previews only; do not interpret this as an empty court archive.',
      invalidRangeHeading: 'Invalid Decision Date Range',
      clearDateRange: 'Clear Date Range',
      emptyHeading: 'No Judgments Match Your Filter',
      emptyBody:
        'An empty Academy list means no reviewed entries match your active criteria yet — never that the selected court issued zero orders. Adjust your search fields or check official court portals directly.',
      resetFilters: 'Reset Filters',
      decidedOn: 'Decided {date}',
      samplePreview: 'Sample Preview Record',
      draftPending: 'Draft — Legal Verification Pending',
      publishedUnrecorded: 'Published record — verification status not recorded',
      pdfAttached: 'PDF Attached',
      benchAuthority: 'Bench / Authority: {bench}',
      caseNos: 'Case Nos: {numbers}',
      academyPublished: 'Academy Published: {date}',
      matchedIn: 'Matched in: {fields}',
      openDigest: 'Open Full Digest & Sources →',
      filterLabels: {
        courtTab: 'Court Desk',
        query: 'Keyword',
        titleQuery: 'Case Title',
        citationQuery: 'Citation',
        caseNumberQuery: 'Case Number',
        benchQuery: 'Bench / Coram',
        statuteQuery: 'Section Query',
        headnoteQuery: 'Headnote / Ratio',
        courtFilter: 'Court',
        statuteFilter: 'Statute Tag',
        docClassFilter: 'Doc Class',
        verificationFilter: 'Verification',
        dateRange: 'Decision Date',
        hasPdfOnly: 'PDF',
      },
      filterValues: {
        pdfOnly: 'Attached PDF Only',
        dateAny: 'Any',
        datePresent: 'Present',
        dateRange: '{from} to {to}',
      },
      documentClasses: {
        judgment: 'Judgment',
        daily_order: 'Daily Order / Zimni',
        circular: 'Practice Circular',
        statutory_amendment: 'Statutory Amendment',
        commencement_notification: 'Commencement Notification',
      },
      matchedFields: {
        caseTitle: 'Case Title',
        citation: 'Citation',
        caseNumber: 'Case Number',
        bench: 'Bench / Coram',
        statutes: 'Statutes',
        headnoteEn: 'Headnote (EN)',
        headnotePa: 'Headnote (PA)',
        headnoteHi: 'Headnote (HI)',
      },
      dateErrors: {
        startInvalid: 'Start date must be a valid calendar date (YYYY-MM-DD).',
        endInvalid: 'End date must be a valid calendar date (YYYY-MM-DD).',
        startAfterEnd:
          'Start date cannot be later than end date. Adjust the decision date range to filter records.',
      },
    },
  },
  judgmentDetail: {
    notFoundHeading: 'Judgment Record Not Found',
    notFoundBody:
      'The requested judgment slug does not exist or has not been published by the Sole Owner.',
    backToPortal: 'Back to Daily Judgments Portal',
    breadcrumbHome: 'Home',
    breadcrumbDaily: 'Daily Judgments',
    breadcrumbArchive: 'Judgments Archive',
    statusSample: 'Sample preview record',
    statusDraftPending: 'Draft — Legal Verification Pending',
    statusPublishedUnrecorded: 'Published record — verification status not recorded',
    decidedOn: 'Decided {date}',
    benchAuthority: 'Bench / Authority: {bench}',
    caseNos: 'Case Nos: {numbers}',
    series: 'Series: {series}',
    keyStatutes: 'Key Statutes: {statutes}',
    dates: {
      decision: 'Decision Date',
      sourcePosting: 'Source Posting',
      academyPublished: 'Academy Published',
      gazette: 'Gazette Date',
      commencement: 'Commencement Date',
      effective: 'Effective Date',
      revision: 'Revision',
      revisionValue: 'Rev. {number}',
    },
    withdrawalHeading: 'Notice of Editorial Withdrawal / Clarification',
    saveToNotebook: 'Save to Chamber Notebook',
    bookmarked: 'Bookmarked in Notebook',
    openOfficialPdf: 'Open Official PDF',
    verifyOnPortal: 'Verify on Official Court Portal',
    reportCorrection: 'Report Citation Correction',
    headnoteHeading: 'Concise Ratio Decidendi / Headnote',
    fullAnalysisHeading: 'Full Case Analysis & Practical Takeaways',
    connectedLessonsHeading: 'Connected Academy Lessons Flagged for Review',
  },
  settings: {
    breadcrumbHome: 'Home',
    breadcrumbCurrent: 'Display, Language & Accessibility Settings',
    parentLabel: 'Academy Home',
    heading: 'Display, Language & Reading Preferences',
    intro:
      'All preferences persist automatically across browser reloads without resetting your study progress, reading location, or filters.',
    displayModeHeading: 'Display Mode',
    activeLabel: 'Active: {value}',
    displayModeBody:
      'Choose Classical Light (Marble Ivory & Biscuit), Imperial Dark (Imperial Navy & Roman Charcoal), or Focused Reading (minimal distractions).',
    languageHeading: 'Interface & Reading Language',
    languageBody:
      'Supports UTF-8 English, Punjabi (ਗੁਰਮੁਖੀ), Hindi (देवनागरी), and Parallel Bilingual reading.',
    ergonomicsHeading: 'Focused Reading Ergonomics',
    readingMeasureLabel: 'Reading Measure (Column Width)',
    widthNarrow: 'narrow',
    widthStandard: 'standard',
    widthWide: 'wide',
    fontSizeLabel: 'Legal Prose Font Size',
    fontNormal: 'Normal (16px)',
    fontLarge: 'Large (18px)',
    fontExtraLarge: 'Extra Large (20px)',
    motionHeading: 'Motion & Navigation Accessibility',
    scalesMotionHeading: 'Scales of Justice (ਤੱਕੜੀ) Motion',
    reducedMotionBody:
      'System reduced-motion setting is active; animation is automatically disabled.',
    scalesMotionBody:
      'Controls the gentle bronze scales balancing motion on the Lady Justice emblem.',
    pauseScalesMotion: 'Pause Scales Motion',
    resumeScalesMotion: 'Resume Scales Motion',
    sidebarHeading: 'Desktop Sidebar Layout',
    sidebarBody: 'Persists collapsed or expanded sidebar state on desktop screens.',
    expandSidebar: 'Expand Desktop Sidebar',
    collapseSidebar: 'Collapse Desktop Sidebar',
  },
  notebook: {
    formErrorMissing: 'Enter both a title and note content.',
    formErrorSave: 'Unable to save note. Verify you are signed in with a verified Google account.',
    exportSummary: 'Included {included} active card(s) · Blocked withdrawn: {blocked} · Redacted suppressed: {redacted}.',
    signInEyebrow: 'Private Student Dashboard & Chamber Notebook (M08)',
    signInHeading: 'Sign In to Access Your Chamber Notebook',
    signInBody: 'Your saved case digests, court-procedure checklists, drafting notes, and canonical multilingual MCQ progress are isolated strictly to your private account.',
    signInButton: 'Sign In with Google',
    workspaceEyebrow: 'Personal Chamber Workspace · Private Sync',
    notebookHeading: '{name}’s Chamber Notebook',
    advocateFallback: 'Advocate',
    progressLine: '{email} · Canonical Lesson Progress: {completed} / {total} Completed',
    curriculumHeading: 'Canonical Curriculum Progress (Shared Across All Languages)',
    moduleLabel: 'Module 0{number}',
    completedMcq: 'Completed · MCQ {score}/{total}',
    inProgress: 'In Progress',
    researchEyebrow: 'Phase 07 · Pinpoint Citation Cards & Propagation Alerts',
    researchHeading: 'Private Research Reference Cards ({count})',
    researchIntro: 'Judicial holdings are strictly separated from your personal study comments. Withdrawn or confidential sources are automatically flagged and blocked from raw export.',
    exportFormatAria: 'Citation export format',
    markdownOption: 'Markdown (.md)',
    plainTextOption: 'Plain Text (.txt)',
    exportButton: 'Export Restricted Citations',
    browsePrecedents: 'Browse Precedent Library',
    closeExportPreview: 'Close Export Preview',
    exportPreviewAria: 'Notebook export preview',
    noCardsBefore: 'No pinpoint research cards saved yet. Open the',
    noCardsLink: 'Precedent Library & Citation Inspector',
    noCardsAfter: 'to save structured propositions with passage locators and access dates.',
    locatorLine: 'Locator: {locator} · Version {version} · Accessed {date}',
    deleteCardAria: 'Delete research card {title}',
    withdrawnAlert: 'WITHDRAWN SOURCE ALERT:',
    restrictedAlert: 'RESTRICTED / REDACTED SOURCE:',
    correctionAlert: 'STUDY CORRECTION NOTICE:',
    propositionHeading: 'Judicial Proposition (Verified Source Text)',
    learnerCommentHeading: 'Learner Comment (Strictly Separate from Court Holding)',
    editComment: 'Edit Comment',
    saveComment: 'Save Comment',
    cancel: 'Cancel',
    noComment: 'No personal study note added yet.',
    verifySource: 'Verify Official Source URL',
    addNoteHeading: 'Add Private Chamber Note',
    titleLabel: 'Title',
    titlePlaceholder: 'e.g., Sunam Court Surety Bond Checklist',
    categoryLabel: 'Folder Category',
    categoryNote: 'Chamber Note',
    categoryBookmark: 'Case / Statute Bookmark',
    categoryDraft: 'Pleading Draft',
    categoryChecklist: 'Court Procedure Checklist',
    detailsLabel: 'Details',
    detailsPlaceholder: 'Write hearing reminders, cross-examination questions, or section notes...',
    saving: 'Saving...',
    saveNote: 'Save Private Note',
    savedHeading: 'Saved Briefs, Drafts & Bookmarks ({count})',
    filterAll: 'all',
    filterNote: 'note',
    filterBookmark: 'bookmark',
    filterDraft: 'draft',
    filterChecklist: 'checklist',
    noEntries: 'No saved entries in this folder yet. Save checklists from the Criminal Roadmap, drafts from the Drafting Lab, or create a note on the left.',
    deleteNoteAria: 'Delete {title}',
  },
  precedentInspector: {
    sectionAria: 'Precedent and Neutral Citation Inspector',
    eyebrow: 'Phase 05 · Precedent & Citation Inspection Workbench (M10)',
    heading:
      'Neutral Citation Format Validator & Courtroom Verification Checklist',
    introBefore: 'Inspect Indian Neutral Citation structure (',
    introBetween: ' or ',
    introAfter:
      ') and complete the 6-point advocate verification protocol before handing up any precedent in court. Format recognition is not legal verification. Manual checks do not establish binding authority or subsequent treatment.',
    checklistCount: 'Checklist: {completed}/{total} checked',
    libraryLink: 'Precedent Library & Source Registry',
    inputAria:
      'Enter Indian Neutral Citation or Law Reporter citation to inspect',
    inputPlaceholder:
      'e.g., 2024:INSC:0001 or 2025:PHHC:000123 or 2024 (2) RCR (Criminal) 100',
    inspectButton: 'Inspect Citation Format',
    yearLabel: 'Year {year}',
    verifyLive: 'Verify Live on {portal}',
    protocolHeading: '6-Point Courtroom Precedent Readiness Protocol',
    inspectFirstHint:
      'Inspect a recognized citation format before recording manual checks.',
    basisLabel: 'Basis: {basis}',
  },
  publicCourtStatus: {
    connectorHealthy: 'Connector Healthy',
    circuitOpen: 'Circuit Open (Paused)',
    healthLabel: 'Health: {status}',
    manualLinkDesk: 'Manual Link Desk',
    manifestStaging: 'Manifest Staging',
    officialFeed: 'Official Feed',
    reviewedPublished: 'Reviewed Published',
    lastCheck: 'Last Check',
    filterArchive: 'Filter Archive →',
  },
  readAloud: {
    defaultLabel: 'Read aloud',
    controlsAria: '{label} controls (local browser speech only)',
    play: 'Play',
    resume: 'Resume',
    pause: 'Pause',
    stop: 'Stop',
    speed: 'Speed',
    rateAria: 'Read-aloud speech rate',
    playAria: 'Play {label}',
    resumeAria: 'Resume {label}',
    pauseAria: 'Pause {label}',
    stopAria: 'Stop {label}',
    statusReady: 'Ready for local read-aloud.',
    statusStoppedSelection: 'Read-aloud stopped because the selection changed.',
    statusUnavailable:
      'Read-aloud unavailable: this browser does not support local speechSynthesis. The text remains readable on screen.',
    statusResumed: 'Resumed local read-aloud.',
    statusNoScript: 'No narration script selected.',
    statusFinished: 'Local read-aloud finished.',
    statusError:
      'Local read-aloud could not play on this device. The text remains readable on screen.',
    statusPlaying:
      'Playing local read-aloud at {rate}x via browser speechSynthesis (no external TTS).',
    statusPaused: 'Local read-aloud paused.',
    statusStopped: 'Local read-aloud stopped.',
    fallback:
      'Read-aloud is unavailable in this browser (local speechSynthesis not supported). Please read the text on screen.',
    stageLabel: 'Listen to Stage (Local)',
    selectedNarrationLabel: 'selected narration',
    socraticPromptLabel: 'Socratic prompt',
    readTermLabel: 'Read {term}',
  },
  advancedPracticeWidgets: {
    practisedUndo: 'Practised ✓ — undo',
    markPractised: 'Mark exercise practised · ਅਭਿਆਸ ਕੀਤਾ',
    markedSuffix: 'practice exercises marked on this device',
    clearHistory: 'Clear device history',
    progressPrivacyNote:
      'Optional anonymous exercise IDs only. Shared-device history, separate from account progress and owner acceptance. No answers or case files saved.',
    storageUnavailable: 'Device storage unavailable.',
    clearHistoryError: 'Could not clear device history.',
    timerTitle: 'Private device study timer',
    optIn: 'Opt in',
    today: 'Today',
    last7Days: 'Last 7 days',
    streak: 'Streak',
    streakDays: '{count} days',
    timerNote:
      'Approximate active practice time in 15-second intervals; IST calendar. Only counts after interaction on focused phase/chapter pages, stops after inactivity, deduplicates overlapping buckets. Last 35 days, this device only. No account sync or remote analytics.',
    clearTimer: 'Clear and turn off timer',
    clearTimerError: 'Could not clear device time',
    timerNotRecordedError: 'Device storage unavailable. Time was not recorded.',
  },
  evidenceLearningBench: {
    imageAlt:
      'Educational illustration of a forensic workbench with anonymised evidence containers and seal verification notes.',
    figureCaption:
      'Fictional evidence setting · Original Academy educational illustration (CLPA-IND-003). No real case exhibits.',
    habitNote:
      'A useful habit: separate what you can observe in an exhibit from what someone alleges and what still requires verification.',
    title: 'Evidence review study bench',
    intro:
      'Work through a fictional file using four linked study tasks. This is a learning checklist, not a statutory sequence or verified local court procedure.',
    step1Title: 'Identify the record',
    step1Question: 'Which document or exhibit is being relied on, and what is missing?',
    step2Title: 'Compare the accounts',
    step2Question:
      'Do the fictional FIR, statements and other records agree? Mark the precise difference.',
    step3Title: 'Check the governing law',
    step3Question:
      'Which statute, version and source need checking before drawing a conclusion?',
    step4Title: 'Rehearse the argument',
    step4Question:
      'Can you explain the record, its limits and unresolved questions in a fictional hearing?',
    footerNote:
      'Study only · All linked scenarios remain draft; use reviewed official sources before practical reliance.',
  },
};

const PA_STRINGS: UiStrings = {
  brandTitle: 'Criminal Law Practice Academy',
  tagline: 'ਕਾਨੂੰਨ ਸਿੱਖੋ। ਅਦਾਲਤਾਂ ਨੂੰ ਸਮਝੋ। ਸੁਤੰਤਰ ਵਕਾਲਤ ਕਰੋ।',
  credit: 'Developed by Shergill',
  nav: {
    home: 'ਮੁੱਖ ਪੰਨਾ',
    explore: 'ਵੇਖੋ',
    criminalPractice: 'ਫੌਜਦਾਰੀ ਅਭਿਆਸ',
    criminalStatutes: 'ਫੌਜਦਾਰੀ ਕਾਨੂੰਨ',
    evidenceAcademy: 'ਸਬੂਤ ਅਕੈਡਮੀ',
    judgments: 'ਫ਼ੈਸਲੇ',
    practicalTraining: 'ਅਮਲੀ ਸਿਖਲਾਈ',
    terminology: 'ਕਾਨੂੰਨੀ ਸ਼ਬਦਾਵਲੀ',
    savedMaterials: 'ਸੰਭਾਲੀ ਸਮੱਗਰੀ',
    myLearning: 'ਮੇਰੀ ਪੜ੍ਹਾਈ',
    settings: 'ਸੈਟਿੰਗਾਂ',
    search: 'ਖੋਜ',
    designSystem: 'ਡਿਜ਼ਾਈਨ ਸਿਸਟਮ',
    practice: 'ਅਭਿਆਸ',
    roadmap: 'ਰੋਡਮੈਪ',
    notebook: 'ਨੋਟਬੁੱਕ',
    caseRoadmap: 'ਕੇਸ ਰੋਡਮੈਪ (00–17)',
    developmentRoadmap: '65-ਫੇਜ਼ ਰੋਡਮੈਪ',
    advancedPractice: 'ਐਡਵਾਂਸਡ ਅਭਿਆਸ 20–30',
    practiceHub: 'ਅਭਿਆਸ ਹੱਬ ਅਤੇ ਖੋਜ',
    specialStatutes: '18 ਵਿਸ਼ੇਸ਼ ਕਾਨੂੰਨ',
    judgmentSearch: 'ਫ਼ੈਸਲਾ ਖੋਜ',
    precedentIntelligence: 'ਨਜ਼ੀਰ ਇੰਟੈਲੀਜੈਂਸ',
    judgmentsArchive: 'ਫ਼ੈਸਲਿਆਂ ਦਾ ਅਕਾਇਵ',
    precedentsSources: 'ਨਜ਼ੀਰਾਂ ਅਤੇ ਸਰੋਤ',
    legalUpdates: 'ਕਾਨੂੰਨੀ ਅਪਡੇਟਸ',
    digestsBilingual: 'ਡਾਇਜੈਸਟ ਅਤੇ ਦੁਭਾਸ਼ੀ',
    practiceLab: 'ਪੰਜਾਬ ਅਭਿਆਸ ਲੈਬ',
    draftingStudio: 'ਡਰਾਫ਼ਟਿੰਗ ਸਟੂਡੀਓ',
    advocateDiary: 'ਵਕੀਲ ਡਾਇਰੀ',
    chamberFolders: 'ਚੈਂਬਰ ਅਤੇ ਫ਼ਾਈਲਾਂ',
    courtroomSimulator: 'ਅਦਾਲਤ ਸਿਮੂਲੇਟਰ',
    firEvidence: 'FIR ਅਤੇ ਸਬੂਤ',
    alertsWorkflows: 'ਅਲਰਟ ਅਤੇ ਵਰਕਫਲੋ',
    practiceTutor: 'ਅਭਿਆਸ ਟਿਊਟਰ ਅਤੇ ਵਿਸ਼ਲੇਸ਼ਣ',
    verificationAudit: 'ਤਸਦੀਕ ਆਡਿਟ',
    releaseReadiness: 'ਰਿਲੀਜ਼ ਤਿਆਰੀ',
    noticesPrivacy: 'ਨੋਟਿਸ ਅਤੇ ਗੋਪਨੀਯਤਾ',
  },
  themes: {
    classical: 'ਕਲਾਸੀਕਲ ਲਾਈਟ',
    imperial: 'ਇੰਪੀਰੀਅਲ ਡਾਰਕ',
    reading: 'ਕੇਂਦਰਿਤ ਪੜ੍ਹਨ ਮੋਡ',
  },
  actions: {
    startLearning: 'ਸਿੱਖਣਾ ਸ਼ੁਰੂ ਕਰੋ',
    explorePractice: 'ਫੌਜਦਾਰੀ ਅਭਿਆਸ ਵੇਖੋ',
    searchPlaceholder: 'ਸ਼ਬਦ, ਗੁਰਮੁਖੀ, ਧਾਰਾ ਜਾਂ ਸਵਾਲ ਖੋਜੋ...',
    signIn: 'ਸਾਈਨ ਇਨ',
    signOut: 'ਸਾਈਨ ਆਊਟ',
    pauseMotion: 'ਤੱਕੜੀ ਦੀ ਗਤੀ ਰੋਕੋ',
    resumeMotion: 'ਤੱਕੜੀ ਦੀ ਗਤੀ ਚਲਾਓ',
    back: 'ਵਾਪਸ',
    upToParent: 'ਮੁੱਖ ਡਾਇਰੈਕਟਰੀ ਵੱਲ',
    showSection: 'ਭਾਗ ਵੇਖੋ',
    hideSection: 'ਭਾਗ ਲੁਕਾਓ',
  },
  navMobile: {
    criminalPracticeModules: 'ਫੌਜਦਾਰੀ ਅਭਿਆਸ ਮਾਡਿਊਲ (00–10)',
    caseRoadmap: 'ਫੌਜਦਾਰੀ ਕੇਸ ਰੋਡਮੈਪ (00–17)',
    developmentRoadmap: '65-ਫੇਜ਼ ਵਿਕਾਸ ਰੋਡਮੈਪ',
    advancedPractice: 'ਐਡਵਾਂਸਡ ਪੰਜਾਬ ਅਭਿਆਸ · ਫੇਜ਼ 20–30',
    displaySettings: 'ਡਿਸਪਲੇ ਮੋਡ, ਭਾਸ਼ਾ ਅਤੇ ਮੋਸ਼ਨ ਸੈਟਿੰਗਾਂ',
    practiceHub: 'ਸਾਂਝੀ ਖੋਜ ਅਤੇ ਵਿਸ਼ਾ ਹੱਬ (ਫੇਜ਼ 50–51)',
    statuteComparison: 'IPC/BNS · CrPC/BNSS · IEA/BSA ਤੁਲਨਾ',
    specialStatutes: 'ਵਿਸ਼ੇਸ਼ ਫੌਜਦਾਰੀ ਕਾਨੂੰਨ (18 ਵਿਸ਼ੇ)',
    judgmentSearch: 'ਫ਼ੈਸਲਾ ਅਤੇ ਹਵਾਲਾ ਖੋਜ',
    precedentIntelligence: 'ਨਜ਼ੀਰ ਇੰਟੈਲੀਜੈਂਸ (ਫੇਜ਼ 43)',
    dailyJudgments: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ ਅਤੇ ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਪੋਰਟਲ',
    judgmentsArchive: 'ਫ਼ੈਸਲਾ ਡਾਇਜੈਸਟ ਅਕਾਇਵ',
    precedentsSources: 'ਨਜ਼ੀਰ ਲਾਇਬ੍ਰੇਰੀ, ਹਵਾਲਾ ਜਾਂਚ ਅਤੇ ਸਰੋਤ',
    legalUpdates: 'ਪੰਜਾਬ ਕਾਨੂੰਨੀ ਅਪਡੇਟਸ (ਫੇਜ਼ 46)',
    digestsBilingual: 'ਕਾਨੂੰਨੀ ਡਾਇਜੈਸਟ ਅਤੇ ਪੰਜਾਬੀ-ਅੰਗਰੇਜ਼ੀ ਹੱਬ (ਫੇਜ਼ 47–48)',
    terminology: 'ਬਹੁਭਾਸ਼ੀ ਕਾਨੂੰਨੀ ਸ਼ਬਦਾਵਲੀ',
    practiceLab: 'ਪੰਜਾਬ ਅਭਿਆਸ ਲੈਬ (ਟ੍ਰੈਕਰ, ਡਰਾਫ਼ਟਿੰਗ ਅਤੇ ਅਦਾਲਤ)',
    draftingStudio: 'ਬੁੱਧੀਮਾਨ ਕਾਨੂੰਨੀ ਡਰਾਫ਼ਟਿੰਗ ਸਟੂਡੀਓ (ਫੇਜ਼ 56)',
    advocateDiary: 'ਡਿਜੀਟਲ ਵਕੀਲ ਡਾਇਰੀ (ਫੇਜ਼ 57)',
    chamberFolders: 'ਚੈਂਬਰ, ਫ਼ਾਈਲਾਂ ਅਤੇ ਪੱਧਰ (ਫੇਜ਼ 45/61/64)',
    courtroomSimulator: 'ਵਰਚੁਅਲ ਅਦਾਲਤ ਸਿਮੂਲੇਟਰ (ਫੇਜ਼ 60)',
    evidenceWorkbench: 'ਸਬੂਤ ਵਰਕਬੈਂਚ (BSA 2023 ਅਤੇ IEA 1872)',
    firEvidence: 'FIR ਅਤੇ ਸਬੂਤ ਵਿਸ਼ਲੇਸ਼ਣ (ਫੇਜ਼ 58–59)',
    alertsWorkflows: 'ਹਵਾਲਾ ਅਲਰਟ ਅਤੇ ਅਦਾਲਤੀ ਵਰਕਫਲੋ (ਫੇਜ਼ 44 ਅਤੇ 62)',
    practiceTutor: 'ਅਭਿਆਸ ਟਿਊਟਰ ਅਤੇ ਅਧਿਐਨ ਵਿਸ਼ਲੇਸ਼ਣ (ਫੇਜ਼ 63 ਅਤੇ 52)',
    verificationAudit: 'ਤਸਦੀਕ ਆਡਿਟ ਅਤੇ ਸੰਪਾਦਕੀ ਕਤਾਰ (ਫੇਜ਼ 53 ਅਤੇ 54)',
    releaseReadiness: 'ਰਿਲੀਜ਼ ਤਿਆਰੀ ਗੇਟ (ਫੇਜ਼ 55 ਅਤੇ 65)',
    designSystem: 'ਰੋਮਨ ਡਿਜ਼ਾਈਨ ਸਿਸਟਮ ਹਵਾਲਾ',
    noticesPrivacy: 'ਵਿਦਿਅਕ ਵਰਤੋਂ, ਗੋਪਨੀਯਤਾ ਅਤੇ ਪਹੁੰਚਯੋਗਤਾ',
  },
  chrome: {
    ownerStudio: 'ਮਾਲਕ ਸਟੂਡੀਓ',
    ownerAdminStudio: 'ਮਾਲਕ ਪ੍ਰਸ਼ਾਸਨ ਸਟੂਡੀਓ',
    account: 'ਖਾਤਾ',
    advocateLearner: 'ਵਕੀਲ ਸਿਖਿਆਰਥੀ',
    savedNotebook: 'ਸੰਭਾਲੀ ਸਮੱਗਰੀ ਅਤੇ ਨੋਟਬੁੱਕ',
    appearanceSettings: 'ਦਿੱਖ ਅਤੇ ਪੜ੍ਹਨ ਸੈਟਿੰਗਾਂ',
    exploreAcademy: 'ਅਕੈਡਮੀ ਵੇਖੋ',
    exploreAcademySub: 'ਮੁੱਖ ਅਕੈਡਮੀ, ਖੋਜ, ਅਭਿਆਸ ਅਤੇ ਪ੍ਰਸ਼ਾਸਨ',
    closeExploreDrawer: 'ਵੇਖੋ ਮੀਨੂ ਬੰਦ ਕਰੋ',
    saved: 'ਸੰਭਾਲਿਆ',
    learning: 'ਪੜ੍ਹਾਈ',
    navigation: 'ਨੇਵੀਗੇਸ਼ਨ',
    expandSidebar: 'ਸਾਈਡਬਾਰ ਨੇਵੀਗੇਸ਼ਨ ਖੋਲ੍ਹੋ',
    collapseSidebar: 'ਸਾਈਡਬਾਰ ਨੇਵੀਗੇਸ਼ਨ ਬੰਦ ਕਰੋ',
    openGlobalSearch: 'ਅਕੈਡਮੀ ਦੀ ਸਾਂਝੀ ਖੋਜ ਖੋਲ੍ਹੋ',
    toggleExploreDrawer: 'ਅਕੈਡਮੀ ਵੇਖੋ ਮੀਨੂ ਖੋਲ੍ਹੋ/ਬੰਦ ਕਰੋ',
    primaryNavAria: 'ਮੁੱਖ ਹੈੱਡਰ ਨੇਵੀਗੇਸ਼ਨ',
    skipToContent: 'ਮੁੱਖ ਸਮੱਗਰੀ ਤੇ ਜਾਓ',
    academyDirectoryNavAria: 'ਅਕੈਡਮੀ ਡਾਇਰੈਕਟਰੀ ਨੇਵੀਗੇਸ਼ਨ',
    sidebarNavAria: 'ਸਾਈਡਬਾਰ ਮੁੱਖ ਨੇਵੀਗੇਸ਼ਨ',
    exploreGroupsAria: 'ਅਕੈਡਮੀ ਨੇਵੀਗੇਸ਼ਨ ਸਮੂਹ ਵੇਖੋ',
    mobileNavAria: 'ਮੋਬਾਈਲ ਹੇਠਲੀ ਨੇਵੀਗੇਸ਼ਨ',
    brandHomeAria: 'CLPA Criminal Law Practice Academy — ਮੁੱਖ ਪੰਨਾ',
  },
  // TODO(Sim review): new PA footer/aria translations, i18n audit 2026-12-24.
  footer: {
    noticeHeading: 'ਵਿਦਿਅਕ ਉਦੇਸ਼ ਅਤੇ ਗੈਰ-ਸੰਬੰਧ ਸੂਚਨਾ:',
    noticeBody:
      'ਫੌਜਦਾਰੀ ਕਾਨੂੰਨ ਅਭਿਆਸ ਅਕੈਡਮੀ ਭਾਰਤੀ ਕਾਨੂੰਨ ਵਿਦਿਆਰਥੀਆਂ, ਨਵੇਂ ਵਕੀਲਾਂ ਅਤੇ ਖੋਜਕਰਤਾਵਾਂ ਲਈ ਅਮਲੀ ਕਾਨੂੰਨੀ ਸਿੱਖਿਆ ਦਿੰਦੀ ਹੈ। ਪੰਜਾਬ ਅਤੇ ਪੂਰੇ ਭਾਰਤ ਵਿੱਚ ਸਥਾਨਕ ਅਦਾਲਤੀ ਪ੍ਰਕਿਰਿਆਵਾਂ ਵੱਖ-ਵੱਖ ਹੋ ਸਕਦੀਆਂ ਹਨ ਅਤੇ ਅਧਿਕਾਰਤ ਕਾਨੂੰਨਾਂ ਤੇ ਅਦਾਲਤੀ ਹੁਕਮਾਂ ਤੋਂ ਸੁਤੰਤਰ ਪੁਸ਼ਟੀ ਲਾਜ਼ਮੀ ਹੈ। ਇਸ ਪਲੇਟਫਾਰਮ ਦੀ ਵਰਤੋਂ ਨਾਲ ਵਕੀਲ–ਮੁਵੱਕਿਲ ਸਬੰਧ ਨਹੀਂ ਬਣਦਾ। ਇਹ ਅਕੈਡਮੀ ਇੱਕ ਸੁਤੰਤਰ ਪਹਿਲ ਹੈ ਅਤੇ ਕਿਸੇ ਅਦਾਲਤ, ਬਾਰ ਕੌਂਸਲ ਜਾਂ ਸਰਕਾਰੀ ਸੰਸਥਾ ਨਾਲ ਅਧਿਕਾਰਤ ਤੌਰ ’ਤੇ ਜੁੜੀ ਨਹੀਂ ਹੈ।',
    focusLine:
      'ਭਾਰਤ ਭਰ ਵਿੱਚ ਅਮਲੀ ਫੌਜਦਾਰੀ ਮੁਕੱਦਮਾ ਸਿਖਲਾਈ, ਖ਼ਾਸ ਕਰਕੇ ਪੰਜਾਬ, ਸੰਗਰੂਰ ਜ਼ਿਲ੍ਹਾ ਅਦਾਲਤਾਂ, ਸੁਨਾਮ ਕੋਰਟ ਕੰਪਲੈਕਸ ਅਤੇ ਪੰਜਾਬ ਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ, ਚੰਡੀਗੜ੍ਹ ’ਤੇ ਧਿਆਨ।',
    navGovernanceHeading: 'ਨੇਵੀਗੇਸ਼ਨ ਅਤੇ ਪ੍ਰਸ਼ਾਸਨ',
    practiceModulesLink: 'ਅਭਿਆਸ ਮਾਡਿਊਲ (00–04)',
    caseRoadmapLink: 'ਫੌਜਦਾਰੀ ਕੇਸ ਰੋਡਮੈਪ (00–17)',
    displaySettingsLink: 'ਡਿਸਪਲੇ ਅਤੇ ਪਹੁੰਚਯੋਗਤਾ ਸੈਟਿੰਗਾਂ',
    dailyJudgmentsLink: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ ਪੋਰਟਲ',
    designSystemLink: 'ਡਿਜ਼ਾਈਨ ਸਿਸਟਮ ਅਤੇ ਮੀਡੀਆ ਰਜਿਸਟਰੀ',
    legalNoticesLink: 'ਵਿਦਿਅਕ ਸੂਚਨਾ, ਗੋਪਨੀਯਤਾ, ਸ਼ਰਤਾਂ ਅਤੇ ਪਹੁੰਚਯੋਗਤਾ',
    officialSourcesHeading: 'ਅਧਿਕਾਰਤ ਕਾਨੂੰਨੀ ਸਰੋਤ',
    feedbackLine:
      'ਫੀਡਬੈਕ ਅਤੇ ਕਾਨੂੰਨੀ ਸੋਧ ਰਿਪੋਰਟਾਂ: ਪ੍ਰਮਾਣਿਤ ਸਿਖਿਆਰਥੀ ਸੈਸ਼ਨਾਂ ਅੰਦਰ ਚੈਂਬਰ ਨੋਟਬੁੱਕ ਅਤੇ ਮਾਲਕ ਸਮੀਖਿਆ ਕਤਾਰ ਰਾਹੀਂ ਉਪਲਬਧ (ਕੋਈ ਅਣ-ਸੰਰਚਿਤ ਤੀਜੀ-ਧਿਰ ਸੰਪਰਕ ਵੇਰਵਾ ਨਹੀਂ ਵਿਖਾਇਆ ਜਾਂਦਾ)।',
  },
  courses: {
    practiceDirectories: 'ਅਭਿਆਸ ਡਾਇਰੈਕਟਰੀਆਂ',
    canonicalCurriculum: 'ਮੁੱਖ ਪਾਠਕ੍ਰਮ (ਮਾਡਿਊਲ 00–10)',
    eyebrow: 'ਡਾਇਰੈਕਟਰੀ-ਪਹਿਲਾਂ ਮੁੱਖ ਪਾਠਕ੍ਰਮ · ਮਾਡਿਊਲ 00 ਤੋਂ 10',
    title: 'ਫੌਜਦਾਰੀ ਕਾਨੂੰਨ ਅਭਿਆਸ ਪਾਠਕ੍ਰਮ ਡਾਇਰੈਕਟਰੀ',
    canonicalProgress: 'ਮੁੱਖ ਤਰੱਕੀ',
    lessons: 'ਪਾਠ',
    modulesActiveFree: 'ਮਾਡਿਊਲ ਸਰਗਰਮ · ਮੁਫ਼ਤ ਵਿਦਿਅਕ ਪਹੁੰਚ',
    jumpToSubject: 'ਵਿਸ਼ਾ ਮਾਡਿਊਲ \'ਤੇ ਜਾਓ:',
    filterPlaceholder: 'ਮਾਡਿਊਲ, ਕਾਨੂੰਨ (BNSS, BSA, NDPS, NI Act) ਜਾਂ ਪੰਜਾਬੀ ਸ਼ਬਦ ਨਾਲ ਫਿਲਟਰ ਕਰੋ...',
    filterAria: 'ਮੁੱਖ ਪਾਠਕ੍ਰਮ ਮਾਡਿਊਲ ਫਿਲਟਰ ਕਰੋ',
    trackFilterAria: 'ਮੁਕੱਦਮਾ ਟ੍ਰੈਕ ਅਨੁਸਾਰ ਪਾਠਕ੍ਰਮ ਫਿਲਟਰ ਕਰੋ',
    trackAll: 'ਸਾਰੇ ਮਾਡਿਊਲ (00–10)',
    trackPreTrial: 'ਜਾਣ-ਪਛਾਣ, FIR ਅਤੇ ਜ਼ਮਾਨਤ (00–02)',
    trackSpecialProperty: 'NDPS, ਫੋਰੈਂਸਿਕ ਅਤੇ ਸੁਪਰਦਾਰੀ (03–05)',
    trackTrialEvidence: 'ਮੁਕੱਦਮਾ, BSA ਸਬੂਤ ਅਤੇ ਜਿਰਾਹ (06–08)',
    trackAppellate: 'ਅਪੀਲਾਂ, ਕੁਆਸ਼ਿੰਗ ਅਤੇ ਸ਼ਿਕਾਇਤਾਂ (09–10)',
    noMatchStatus: 'ਕੋਈ ਮਿਲਦਾ-ਜੁਲਦਾ ਮਾਡਿਊਲ ਨਹੀਂ ਮਿਲਿਆ',
    noMatchTitle: 'ਤੁਹਾਡੇ ਫਿਲਟਰ ਨਾਲ ਮਿਲਦਾ ਕੋਈ ਪਾਠਕ੍ਰਮ ਮਾਡਿਊਲ ਨਹੀਂ ਮਿਲਿਆ',
    noMatchBody: 'ਖੋਜ ਸ਼ਬਦ ਸਾਫ਼ ਕਰੋ ਜਾਂ ਪੂਰਾ ਮੁੱਖ ਪਾਠਕ੍ਰਮ ਵੇਖਣ ਲਈ ਸਾਰੇ ਮਾਡਿਊਲ (00–10) \'ਤੇ ਵਾਪਸ ਜਾਓ।',
    roadmapAction: 'ਫੌਜਦਾਰੀ ਕੇਸ ਰੋਡਮੈਪ ਵੇਖੋ (00–17)',
    module: 'ਮਾਡਿਊਲ',
    chapter: 'ਅਧਿਆਇ',
    chapters: 'ਅਧਿਆਇ',
    jurisdiction: 'ਅਧਿਕਾਰ ਖੇਤਰ:',
    completed: 'ਪੂਰਾ ਹੋਇਆ',
    done: 'ਪੂਰੇ',
    overview: 'ਸੰਖੇਪ',
    start: 'ਸ਼ੁਰੂ ਕਰੋ',
    completedAria: 'ਪੂਰਾ ਹੋਇਆ',
    loadingModule: 'ਮਾਡਿਊਲ ਲੋਡ ਹੋ ਰਿਹਾ ਹੈ…',
  },
  practiceHub: {
    phaseBadge: 'ਸਾਂਝੀ ਖੋਜ ਅਤੇ ਵਿਸ਼ਾ ਹੱਬ',
    indexedRecords: 'ਸੂਚੀਬੱਧ ਰਿਕਾਰਡ',
    domains: 'ਡੋਮੇਨ',
    crossAcademyHeading: 'ਸਾਂਝੀ ਅਕੈਡਮੀ ਖੋਜ (ਅੰਗਰੇਜ਼ੀ · ਪੰਜਾਬੀ · ਧਾਰਾ ਨੰਬਰ)',
    showing: 'ਵਿਖਾਏ ਜਾ ਰਹੇ ਹਨ',
    of: 'ਵਿੱਚੋਂ',
    academyRecords: 'ਅਕੈਡਮੀ ਰਿਕਾਰਡ',
    filteredToHub: '· ਸਰਗਰਮ ਵਿਸ਼ਾ ਹੱਬ ਅਨੁਸਾਰ ਫਿਲਟਰ ਕੀਤਾ',
    clearFilters: 'ਫਿਲਟਰ ਸਾਫ਼ ਕਰੋ',
    searchSrLabel: 'ਸਾਰੇ CLPAV4 ਮਾਡਿਊਲਾਂ ਵਿੱਚ ਖੋਜੋ',
    searchPlaceholder: 'ਖੋਜੋ ਜਿਵੇਂ 482, ਜ਼ਮਾਨਤ, BSA 63, 173, NDPS, ਸੰਗਰੂਰ, ਚਲਾਨ, ਜਿਰਾਹ...',
    quickQueries: 'ਤੇਜ਼ ਖੋਜਾਂ:',
    domainFilterAria: 'ਅਕੈਡਮੀ ਡੋਮੇਨ ਅਨੁਸਾਰ ਖੋਜ ਨਤੀਜੇ ਫਿਲਟਰ ਕਰੋ',
    all: 'ਸਾਰੇ',
    noMatchBefore: 'ਮੌਜੂਦਾ ਫਿਲਟਰ ਅਧੀਨ ਕੋਈ ਅਕੈਡਮੀ ਰਿਕਾਰਡ',
    noMatchAfter: 'ਨਾਲ ਨਹੀਂ ਮਿਲਿਆ।',
    noMatchHint: 'ਡੋਮੇਨ ਜਾਂ ਵਿਸ਼ਾ ਹੱਬ ਫਿਲਟਰ ਸਾਫ਼ ਕਰੋ, ਜਾਂ ਧਾਰਾ ਨੰਬਰ (482, 173, 63, 23) ਜਾਂ ਗੁਰਮੁਖੀ ਸ਼ਬਦ (ਜ਼ਮਾਨਤ, ਜਿਰਾਹ) ਨਾਲ ਖੋਜੋ।',
    status: 'ਸਥਿਤੀ:',
    openModule: 'ਮਾਡਿਊਲ ਖੋਲ੍ਹੋ',
    showingFirstBefore: 'ਪਹਿਲੇ 16 ਵਿਖਾਏ ਜਾ ਰਹੇ ਹਨ, ਕੁੱਲ',
    showingFirstAfter: 'ਮਿਲਦੇ ਰਿਕਾਰਡ। ਉੱਪਰ ਖੋਜ ਜਾਂ ਡੋਮੇਨ ਨਾਲ ਸੀਮਤ ਕਰੋ।',
    topicHubsHeading: '5 ਪੰਜਾਬ ਫੌਜਦਾਰੀ ਅਭਿਆਸ ਵਿਸ਼ਾ ਹੱਬ (ਸੰਗਰੂਰ · ਸੁਨਾਮ · ਪੰਜਾਬ ਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ)',
    topicHubsIntro: 'ਜੁੜੇ ਕਾਨੂੰਨ, ਨਮੂਨਾ ਫ਼ੈਸਲੇ, ਨਜ਼ੀਰ ਲੜੀਆਂ, ਪੰਜਾਬ ਅਪਡੇਟਸ, ਪੰਜਾਬੀ-ਅੰਗਰੇਜ਼ੀ ਸ਼ਬਦਾਵਲੀ, ਡਰਾਫ਼ਟਿੰਗ ਨਮੂਨੇ ਅਤੇ ਅਦਾਲਤੀ ਅਭਿਆਸ ਵੇਖਣ ਲਈ ਵਿਸ਼ਾ ਹੱਬ ਚੁਣੋ।',
    linkedResources: 'ਜੁੜੇ ਸਰੋਤ',
    draftDemo: 'ਡਰਾਫ਼ਟ · ਡੈਮੋ',
    viewingHub: 'ਹੱਬ ਵੇਖ ਰਹੇ ਹੋ',
    openTopicHub: 'ਵਿਸ਼ਾ ਹੱਬ ਖੋਲ੍ਹੋ',
    filterSearch: 'ਖੋਜ ਫਿਲਟਰ ਕਰੋ',
    activeTopicHub: 'ਸਰਗਰਮ ਵਿਸ਼ਾ ਹੱਬ',
    compileStudyPack: 'ਅਧਿਐਨ ਪੈਕ ਤਿਆਰ ਕਰੋ (ਫਾਈਲਿੰਗ ਲਈ ਤਿਆਰ ਨਹੀਂ)',
    launchPrimaryModule: 'ਮੁੱਖ ਮਾਡਿਊਲ ਖੋਲ੍ਹੋ',
    verificationChecklistHeading: 'ਪੰਜਾਬ ਵਕੀਲ ਤਸਦੀਕ ਚੈੱਕਲਿਸਟ (ਅਭਿਆਸ ਮਾਰਗਦਰਸ਼ਨ — ਕਾਨੂੰਨੀ ਸਲਾਹ ਨਹੀਂ)',
    linkedResourcesHeading: 'ਜੁੜੇ ਸਾਂਝੇ ਅਕੈਡਮੀ ਸਰੋਤ',
    printableStudyPack: 'ਛਪਾਈ ਯੋਗ ਅਧਿਐਨ ਪੈਕ:',
    printStudyPack: 'ਅਧਿਐਨ ਪੈਕ ਛਾਪੋ',
  },
  notices: {
    educationalHeading: 'ਵਿਦਿਅਕ ਉਦੇਸ਼ ਅਤੇ ਸੁਤੰਤਰਤਾ ਸੂਚਨਾ',
    educationalBody:
      'ਇਹ ਪਲੇਟਫਾਰਮ ਕਾਨੂੰਨੀ ਸਿੱਖਿਆ ਲਈ ਹੈ। ਸਥਾਨਕ ਅਦਾਲਤੀ ਪ੍ਰਕਿਰਿਆਵਾਂ ਵੱਖ-ਵੱਖ ਹੋ ਸਕਦੀਆਂ ਹਨ ਅਤੇ ਅਧਿਕਾਰਤ ਸਰੋਤਾਂ ਤੋਂ ਸੁਤੰਤਰ ਪੁਸ਼ਟੀ ਲਾਜ਼ਮੀ ਹੈ। ਇਸ ਦੀ ਵਰਤੋਂ ਨਾਲ ਵਕੀਲ-ਮੁਵੱਕਿਲ ਸਬੰਧ ਨਹੀਂ ਬਣਦਾ ਅਤੇ ਇਹ ਅਕੈਡਮੀ ਕਿਸੇ ਅਦਾਲਤ ਜਾਂ ਸਰਕਾਰੀ ਸੰਸਥਾ ਨਾਲ ਅਧਿਕਾਰਤ ਤੌਰ ’ਤੇ ਜੁੜੀ ਨਹੀਂ ਹੈ।',
  },
  // TODO(Sim review): new PA grouped-search/home-aria translations, i18n aria residual 2026-12-25.
  groupedSearch: {
    sectionAria: 'ਸਮੂਹਬੱਧ ਫ਼ੈਸਲਾ ਖੋਜ (ਨਮੂਨਾ ਰਿਕਾਰਡ)',
    heading: 'ਸਮੂਹਬੱਧ ਫ਼ੈਸਲਾ ਖੋਜ — ਸਿਰਫ਼ ਨਮੂਨਾ ਰਿਕਾਰਡ',
    noBadgeNotice: 'ਕੋਈ ਅਧਿਕਾਰਤ-ਤਸਦੀਕਸ਼ੁਦਾ ਬੈਜ ਨਹੀਂ ਵਿਖਾਇਆ ਜਾਂਦਾ: ਪੱਧਰ A ਦੀ ਗਿਣਤੀ ਇਸ ਵੇਲੇ 0 ਹੈ।',
    searchLabel: 'ਨਮੂਨਾ ਫ਼ੈਸਲੇ ਖੋਜੋ',
    searchPlaceholder: 'ਜ਼ਮਾਨਤ, ਕੁਆਸ਼ਿੰਗ, ਹਵਾਲਾ ਜਾਂ CNR',
    searchButton: 'ਖੋਜੋ',
    searchingButton: 'ਖੋਜਿਆ ਜਾ ਰਿਹਾ ਹੈ…',
    searchFailedHeading: 'ਖੋਜ ਅਸਫ਼ਲ ਰਹੀ।',
    requestFailed: 'ਖੋਜ ਬੇਨਤੀ ਅਸਫ਼ਲ ਰਹੀ। ਇਹ ਅਸਫ਼ਲਤਾ ਹੈ, ਖਾਲੀ ਨਤੀਜਾ ਨਹੀਂ। ਕਿਰਪਾ ਕਰਕੇ ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
    emptyStatus: 'ਇਨ੍ਹਾਂ ਨਮੂਨਾ ਰਿਕਾਰਡਾਂ ਵਿੱਚ ਕੋਈ ਮਿਲਦਾ ਫ਼ੈਸਲਾ ਨਹੀਂ ਮਿਲਿਆ। ਖੋਜ ਸਫ਼ਲਤਾਪੂਰਵਕ ਪੂਰੀ ਹੋਈ।',
    levelLabel: 'ਪੱਧਰ',
    sampleRecord: 'ਨਮੂਨਾ ਰਿਕਾਰਡ',
  },
  homeAria: {
    draftLessonCompletion: 'ਡਰਾਫ਼ਟ ਪਾਠ ਪੂਰਾ ਹੋਣ ਦੀ ਪ੍ਰਤੀਸ਼ਤਤਾ',
    filterPracticeDirectories: 'ਉਪਲਬਧਤਾ ਅਨੁਸਾਰ ਅਭਿਆਸ ਡਾਇਰੈਕਟਰੀਆਂ ਫਿਲਟਰ ਕਰੋ',
    filterStatuteComparison: 'ਕਾਨੂੰਨੀ ਸ਼੍ਰੇਣੀ ਅਨੁਸਾਰ ਕਾਨੂੰਨੀ ਤੁਲਨਾ ਸਾਰਣੀ ਫਿਲਟਰ ਕਰੋ',
    scrollableReferenceTable: 'ਸਕ੍ਰੌਲ ਕਰਨ ਯੋਗ ਹਵਾਲਾ ਸਾਰਣੀ',
    filterTerminologyGlossary: 'ਪੰਜਾਬ ਅਦਾਲਤੀ ਸ਼ਬਦਾਵਲੀ ਫਿਲਟਰ ਕਰੋ',
    // TODO(Sim review): PA residual-aria draft translations, monkey/residual-aria2 2026-12-25.
    filterCaseLifecyclePhases: 'ਕੇਸ ਜੀਵਨ-ਚੱਕਰ ਦੇ ਪੜਾਅ ਫਿਲਟਰ ਕਰੋ',
    compiledDraftPreview: 'ਤਿਆਰ ਡਰਾਫ਼ਟ ਝਲਕ',
    aiChamberTools: 'AI ਚੈਂਬਰ ਸੰਦ',
    studyPathways: 'ਅਧਿਐਨ ਮਾਰਗ',
  },
  // TODO(Sim review): PA home hero/cards draft translations, infra-i18n-residual 2026-12-25.
  homeHero: {
    eyebrow: 'ਕ੍ਰਿਮੀਨਲ ਲਾਅ ਪ੍ਰੈਕਟਿਸ ਅਕੈਡਮੀ · ਸ਼ੇਰਗਿੱਲ ਵੱਲੋਂ ਵਿਕਸਤ',
    title: 'ਕਾਨੂੰਨ ਸਿੱਖੋ। ਅਦਾਲਤਾਂ ਨੂੰ ਸਮਝੋ। ਸੁਤੰਤਰ ਵਕਾਲਤ ਕਰੋ।',
    body: 'ਕਾਨੂੰਨ ਦੇ ਵਿਦਿਆਰਥੀਆਂ, ਜੂਨੀਅਰ ਵਕੀਲਾਂ ਅਤੇ ਨਿਆਂਇਕ ਉਮੀਦਵਾਰਾਂ ਲਈ ਬਣੀ ਇੱਕ ਸੁਤੰਤਰ ਭਾਰਤੀ ਫੌਜਦਾਰੀ ਮੁਕੱਦਮਾ ਅਕੈਡਮੀ — ਜੋ ਮੂਲ ਕਾਨੂੰਨਾਂ (BNS, BNSS, BSA ਦੇ ਨਾਲ 2024 ਤੋਂ ਪਹਿਲਾਂ ਦੇ IPC, CrPC, IEA) ਨੂੰ ਅਸਲ ਪੁਲਿਸ ਥਾਣਿਆਂ, ਸੰਗਰੂਰ ਜ਼ਿਲ੍ਹਾ ਅਦਾਲਤਾਂ, ਸੁਨਾਮ ਅਦਾਲਤੀ ਕੰਪਲੈਕਸ ਅਤੇ ਪੰਜਾਬ ਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ ਦੇ ਅਸਲ ਕੰਮਕਾਜ ਨਾਲ ਜੋੜਦੀ ਹੈ।',
    statLifecycleLabel: 'DDR ਤੋਂ ਹਾਈ ਕੋਰਟ ਉਪਾਵਾਂ ਤੱਕ ਫੌਜਦਾਰੀ ਕੇਸ ਜੀਵਨ-ਚੱਕਰ ਦੇ ਪੜਾਅ',
    statBoundaryLabel: 'BNS/BNSS/BSA ਬਨਾਮ IPC/CrPC/IEA ਸੀਮਾ (ਧਾਰਾ 531 BNSS ਬਚਤ)',
    statScriptsValue: '3 ਲਿਪੀਆਂ',
    statScriptsLabel: 'ਅੰਗਰੇਜ਼ੀ, ਪੰਜਾਬੀ (ਗੁਰਮੁਖੀ), ਹਿੰਦੀ (ਦੇਵਨਾਗਰੀ) ਅਤੇ ਦੋਭਾਸ਼ੀ ਮੋਡ',
    statProgressLabel: 'ਪੂਰੇ ਕੀਤੇ ਡਰਾਫ਼ਟ ਅਭਿਆਸ ਪਾਠ (ਸੈਸ਼ਨ ਪ੍ਰਗਤੀ · 0 ਤਸਦੀਕਸ਼ੁਦਾ)',
  },
  homeCards: {
    advancedTitle: 'ਉੱਨਤ ਪੰਜਾਬ ਫੌਜਦਾਰੀ ਪ੍ਰੈਕਟਿਸ',
    advancedSub: 'ਪੰਜਾਬ ਦੀ ਅਦਾਲਤੀ ਪ੍ਰੈਕਟਿਸ',
    advancedBody: 'ਪੜਾਅ 20–30 · ਅਦਾਲਤੀ ਦਫ਼ਤਰ, ਸਥਾਨਕ ਬੋਲੀ, ਕੇਸ ਫਾਈਲਾਂ, ਡਰਾਫਟਿੰਗ ਅਤੇ ਜਿਰ੍ਹਾ · ਨਿੱਜੀ ਪ੍ਰੈਕਟਿਸ ਝਲਕ',
    advancedAction: 'ਉੱਨਤ ਵਰਕਸਪੇਸ ਵੇਖੋ',
    roadmapTitle: '65-ਪੜਾਅ ਵਿਕਾਸ ਰੋਡਮੈਪ',
    roadmapSub: 'ਅਕੈਡਮੀ ਦੇ 65 ਪੜਾਅ',
    roadmapBody: 'ਅਕਾਦਮਿਕ ਵਰਕਸਪੇਸ, ਮੂਲ ਇੰਜੀਨੀਅਰਿੰਗ ਲੋੜਾਂ, ਕਾਨੂੰਨੀ ਖੋਜ ਸੰਦ ਅਤੇ ਕਾਲਪਨਿਕ ਪੇਸ਼ੇਵਰ ਸਿਖਲਾਈ ਲੱਭੋ। ਸਵੀਕ੍ਰਿਤੀ ਅਜੇ ਖੁੱਲ੍ਹੀ ਹੈ।',
    roadmapAction: 'ਰੋਡਮੈਪ ਅਤੇ ਸਿਖਲਾਈ ਵਰਕਬੈਂਚ ਖੋਲ੍ਹੋ',
    figureAlt: 'ਖੁੱਲ੍ਹੀ ਕਿਤਾਬ, ਬੰਨ੍ਹੀਆਂ ਫਾਈਲਾਂ ਅਤੇ ਕਾਂਸੀ ਦੀ ਤੱਕੜੀ ਵਾਲਾ ਕਾਨੂੰਨ-ਅਧਿਐਨ ਮੇਜ਼, ਕਲਪਿਤ ਪੰਜਾਬੀ ਵਿਹੜੇ ਦੇ ਥੰਮ੍ਹਾਂ ਹੇਠ।',
    figureCaption: 'AI-ਨਿਰਮਿਤ ਕਾਲਪਨਿਕ ਅਦਾਲਤੀ-ਅਧਿਐਨ ਚਿੱਤਰ · ਕਿਸੇ ਅਸਲ ਅਦਾਲਤ ਜਾਂ ਅਦਾਲਤੀ ਫਾਈਲ ਦਾ ਚਿੱਤਰ ਨਹੀਂ।',
    sectionLifecycle: 'ਫੌਜਦਾਰੀ ਕੇਸ ਜੀਵਨ-ਚੱਕਰ · ਪੜਾਅ 00 ਤੋਂ 17',
    sectionDirectories: 'ਅਕਸਰ ਵਰਤੀਆਂ ਜਾਣ ਵਾਲੀਆਂ ਅਭਿਆਸ ਡਾਇਰੈਕਟਰੀਆਂ',
    sectionEvidence: 'ਫੌਜਦਾਰੀ ਸਬੂਤ ਅਕੈਡਮੀ',
    sectionJudgments: 'ਮਹੱਤਵਪੂਰਨ ਫ਼ੈਸਲੇ ਅਤੇ ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ',
    sectionTerminology: 'ਅੱਜ ਦੀ ਕਾਨੂੰਨੀ ਸ਼ਬਦਾਵਲੀ',
    sectionDashboard: 'ਸਿੱਖਣ ਡੈਸ਼ਬੋਰਡ ਝਲਕ ਅਤੇ ਪੇਸ਼ੇਵਰ ਅਭਿਆਸ ਸੰਦ',
    sectionStatuteTransition: 'ਪੁਰਾਣਾ ਕਾਨੂੰਨ ਬਨਾਮ ਨਵਾਂ ਕਾਨੂੰਨ ਮੇਲ ਅਤੇ ਲਾਗੂਯੋਗਤਾ ਗਾਈਡ',
    sectionAiChamber: 'ਵਰਚੁਅਲ ਜੂਨੀਅਰ ਵਕੀਲ ਚੈਂਬਰ · AI ਕਾਨੂੰਨੀ ਬੁੱਧੀ',
    sectionDiagrams: 'ਅਦਾਲਤੀ ਪ੍ਰਵਾਹ ਚਿੱਤਰ ਵੇਖੋ, ਮੁੜ-ਕ੍ਰਮਬੱਧ ਅਤੇ ਅਨੁਕੂਲਿਤ ਕਰੋ',
    sectionDrafting: 'ਸਿਖਲਾਈ ਫੌਜਦਾਰੀ ਅਰਜ਼ੀਆਂ ਅਤੇ ਫਾਈਲਿੰਗ ਚੈੱਕਲਿਸਟਾਂ',
  },
  // TODO(Sim review): PA home launcher/evidence chrome drafts, monkey/sim-pricing-home 2026-12-26.
  homeSections: {
    launcherKicker: 'ਅਮਲੀ ਸਵਾਲ ਲਾਂਚਰ · ਅਦਾਲਤੀ ਦਿਸ਼ਾ-ਨਿਰਦੇਸ਼',
    launcherHeading: 'ਇਹ ਫਾਈਲ ਅੱਗੇ ਕਿੱਥੇ ਜਾਵੇਗੀ?',
    launcherBody: 'ਪੰਜਾਬ ਦੀਆਂ ਅਦਾਲਤਾਂ ਵਿੱਚ ਜੂਨੀਅਰ ਵਕੀਲਾਂ ਨੂੰ ਆਉਣ ਵਾਲੀਆਂ ਅਸਲ ਪ੍ਰਕਿਰਿਆਤਮਕ ਰੁਕਾਵਟਾਂ ਲਈ ਸ਼ੁਰੂਆਤੀ ਬਿੰਦੂ। ਹਰ ਸਵਾਲ ਕਾਨੂੰਨੀ ਸਮੀਖਿਆ ਅਧੀਨ ਡਰਾਫ਼ਟ ਮਾਡਿਊਲ ਖੋਲ੍ਹਦਾ ਹੈ; ਇੱਥੇ ਕੁਝ ਵੀ ਅਜੇ ਤਸਦੀਕਸ਼ੁਦਾ ਨਹੀਂ ਹੈ।',
    labStatus: 'ਇੰਟਰਐਕਟਿਵ ਪੰਜਾਬ ਪ੍ਰੈਕਟਿਸ ਲੈਬ',
    labMatter: 'MATTER-PB-SYN-001 · ਕਾਲਪਨਿਕ ਸਿਖਲਾਈ ਮਾਮਲਾ',
    labHeading: 'ਇੱਕ ਫਾਈਲ ਸ਼ੁਰੂ ਤੋਂ ਅੰਤ ਤੱਕ ਟਰੇਸ ਕਰੋ: ਅਰਜ਼ੀ → ਜਾਂਚ ਇਤਰਾਜ਼ → ਸੋਧ → ਵਰਚੁਅਲ ਅਦਾਲਤ → ਅਗਲੀ ਸੁਣਵਾਈ ਸ਼ੀਟ',
    labBody: 'ਕਾਲਪਨਿਕ ਅਰਜ਼ੀ ਤਿਆਰ ਕਰੋ, ਅਸਲ ਜਾਂਚ ਇਤਰਾਜ਼ ਦਾ ਸਾਹਮਣਾ ਕਰੋ, ਭਾਸ਼ਾ ਬਦਲਣ ਜਾਂ ਰੀਲੋਡ ਨਾਲ ਇਤਿਹਾਸ ਗੁਆਏ ਬਿਨਾਂ ਸੋਧ ਕੇ ਮੁੜ ਦਾਖਲ ਕਰੋ, ਸਰਵਰ-ਮੁਲਾਂਕਣ ਵਰਚੁਅਲ ਬੈਂਚ ਅੱਗੇ ਬਹਿਸ ਕਰੋ ਅਤੇ ਸਿੱਖਿਆਤਮਕ ਅਗਲੀ-ਸੁਣਵਾਈ ਤਿਆਰੀ ਸ਼ੀਟ ਨਿਰਯਾਤ ਕਰੋ।',
    labOpenTracker: 'ਨਿਆਂਇਕ ਫਾਈਲ ਗਤੀ ਟਰੈਕਰ ਖੋਲ੍ਹੋ',
    labEvidenceWorkbench: 'ਸਬੂਤ ਵਰਕਬੈਂਚ',
    labSpecialStatutes: '18 ਵਿਸ਼ੇਸ਼ ਕਾਨੂੰਨ',
    draftModuleReview: 'ਡਰਾਫ਼ਟ ਮਾਡਿਊਲ — ਸਮੀਖਿਆ ਅਧੀਨ',
    contentPending: 'ਸਮੱਗਰੀ ਬਾਕੀ ਹੈ',
    officePath: 'ਦਫ਼ਤਰ ਦਾ ਰਸਤਾ',
    evidenceKicker: 'ਸਬੂਤ ਕਾਨੂੰਨ ਸੁਰਖੀ · ਨੈਵੀਗੇਸ਼ਨ ਬੁਨਿਆਦ',
    evidenceHeading: 'ਫੌਜਦਾਰੀ ਸਬੂਤ ਅਕੈਡਮੀ',
    evidenceBody: 'ਮਾਡਿਊਲ 04, 07 ਅਤੇ 08 ਤੋਂ ਲਏ ਡਰਾਫ਼ਟ ਭਾਰਤੀ ਸਾਖਸ਼ਯ ਅਧਿਨਿਯਮ (BSA 2023) ਅਤੇ ਭਾਰਤੀ ਸਬੂਤ ਐਕਟ (IEA 1872) ਵਿਸ਼ੇ — ਕਾਨੂੰਨੀ ਸਮੀਖਿਆ ਅਧੀਨ — ਇਲੈਕਟ੍ਰਾਨਿਕ ਸਰਟੀਫਿਕੇਟ, ਧਾਰਾ 23 ਖੋਜ ਮੈਮੋ, ਪ੍ਰਦਰਸ਼ਨ ਬਨਾਮ ਨਿਸ਼ਾਨ ਅਤੇ ਸੰਰਚਿਤ ਜਿਰ੍ਹਾ।',
    evidenceModulesStatus: 'ਮਾਡਿਊਲ 04, 07 ਅਤੇ 08 · ਡਰਾਫ਼ਟ',
    draftChapterReview: 'ਡਰਾਫ਼ਟ ਅਧਿਆਇ — ਸਮੀਖਿਆ ਅਧੀਨ',
    pending: 'ਬਾਕੀ ਹੈ',
    openDraftChapter: 'ਡਰਾਫ਼ਟ ਅਧਿਆਇ ਖੋਲ੍ਹੋ',
    inspectScope: 'ਦਾਇਰਾ ਜਾਂਚੋ',
  },  // TODO(Sim review): new PA shared-chrome translations, monkey/shared-chrome-i18n 2026-12-25.
  sharedChrome: {
    dialog: {
      closeDialog: 'ਡਾਇਲਾਗ ਬੰਦ ਕਰੋ',
      globalSearchTitle: 'ਸਾਂਝੀ ਅਕੈਡਮੀ ਖੋਜ ਬੁਨਿਆਦ',
      globalSearchDescription:
        'ਡਰਾਫ਼ਟ ਅਤੇ ਨਮੂਨਾ ਮਾਡਿਊਲ, ਪੰਜਾਬ ਅਦਾਲਤੀ ਸ਼ਬਦ (ਅੰਗਰੇਜ਼ੀ, ਗੁਰਮੁਖੀ, हिन्दी, ਰੋਮਨ ਪੰਜਾਬੀ), BNS/BNSS/BSA ਧਾਰਾਵਾਂ, ਰੋਡਮੈਪ ਪੜਾਅ ਜਾਂ ਅਮਲੀ ਸਵਾਲ ਖੋਜੋ। ਸਮੱਗਰੀ ਅਧਿਐਨ ਲਈ ਹੈ ਅਤੇ ਅਜੇ ਸਮੀਖਿਆ ਅਧੀਨ ਹੈ — ਇਸ ’ਤੇ ਭਰੋਸਾ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਅਧਿਕਾਰਤ ਸਰੋਤ ਜਾਂਚੋ।',
      searchAcademyContentAria: 'ਅਕੈਡਮੀ ਸਮੱਗਰੀ ਖੋਜੋ',
      globalSearchPlaceholder:
        'ਕੋਸ਼ਿਸ਼ ਕਰੋ: Ahlmad, ਚਲਾਨ, Excise, Register XIX, 531 BNSS, Superdari, 148 BSA...',
      sampleMaterialHeading:
        'ਬਹੁਭਾਸ਼ੀ ਪਾਠਕ੍ਰਮ, ਪੰਜਾਬ ਕਾਨੂੰਨ ਅਤੇ ਕਾਨੂੰਨੀ ਖੋਜ — ਡਰਾਫ਼ਟ/ਨਮੂਨਾ ਸਮੱਗਰੀ ਸਮੀਖਿਆ ਅਧੀਨ',
      sampleMaterialSummary:
        'ਅੰਗਰੇਜ਼ੀ, ਗੁਰਮੁਖੀ ਅਤੇ ਦੇਵਨਾਗਰੀ ਵਿੱਚ 11 ਮਾਡਿਊਲ (ਮਾਡਿਊਲ 00–10), 15 ਅਮਲੀ ਅਧਿਆਇ, 18 ਫੌਜਦਾਰੀ ਕੇਸ ਰੋਡਮੈਪ ਪੜਾਅ, 12 ਤਬਦੀਲੀ ਕਾਨੂੰਨ ਇੰਦਰਾਜ਼, 6 ਪੰਜਾਬ ਸਥਾਨਕ ਕਾਨੂੰਨ ਤੇ ਹਾਈ ਕੋਰਟ ਨਿਯਮ, 4 ਪੁਲਿਸ ਸਟੇਸ਼ਨ ਰਜਿਸਟਰ (DDR II, FIR I, Malkhana XIX, RC 21), 10 ਪੰਜਾਬ ਅਦਾਲਤੀ ਸ਼ਬਦ ਅਤੇ 14 ਅਭਿਆਸ ਡਾਇਰੈਕਟਰੀਆਂ ਸੂਚੀਬੱਧ ਕਰਦਾ ਹੈ।',
      noIndexedMatch: '“{query}” ਨਾਲ ਕੋਈ ਸੂਚੀਬੱਧ ਰਿਕਾਰਡ ਨਹੀਂ ਮਿਲਿਆ',
      contentPending: 'ਸਮੱਗਰੀ ਬਾਕੀ ਹੈ',
    },
    breadcrumbs: {
      breadcrumbAria: 'ਬ੍ਰੈੱਡਕ੍ਰੰਬ ਨੇਵੀਗੇਸ਼ਨ',
      upToParent: '{parent} ਵੱਲ ਉੱਪਰ',
      returnToRoadmap: 'ਰੋਡਮੈਪ (00–17) ’ਤੇ ਵਾਪਸ ਜਾਓ',
      // TODO(Sim review): PA academy-home label, monkey/daily-legal-i18n 2026-12-25.
      academyHome: 'ਅਕੈਡਮੀ ਮੁੱਖ ਪੰਨਾ',
    },
    status: {
      verified: 'ਤਸਦੀਕਸ਼ੁਦਾ',
      unverified: 'ਕਾਨੂੰਨੀ ਸਮੀਖਿਆ ਦੀ ਉਡੀਕ',
      superseded: 'ਬਦਲਿਆ ਗਿਆ ਕਾਨੂੰਨ',
      pending: 'ਵਿਦਿਅਕ ਸਮੱਗਰੀ ਬਾਕੀ ਹੈ',
      available: 'ਉਪਲਬਧ',
      integrationPending: 'ਏਕੀਕਰਨ ਬਾਕੀ ਹੈ',
      sourceAvailable: 'ਅਧਿਕਾਰਤ ਸਰੋਤ ਉਪਲਬਧ',
      sourceUnavailable: 'ਸਰੋਤ ਅਸਥਾਈ ਤੌਰ ’ਤੇ ਉਪਲਬਧ ਨਹੀਂ',
      proposed: 'ਪ੍ਰਸਤਾਵਿਤ — ਸਰਗਰਮ ਨਹੀਂ',
      success: 'ਪੂਰਾ ਹੋਇਆ',
      warning: 'ਸੂਚਨਾ',
      error: 'ਗਲਤੀ',
      info: 'ਜਾਣਕਾਰੀ',
    },
    states: {
      loadingRecords: 'ਅਕੈਡਮੀ ਰਿਕਾਰਡ ਲੋਡ ਹੋ ਰਹੇ ਹਨ...',
      unableToLoadRecords: 'ਰਿਕਾਰਡ ਲੋਡ ਨਹੀਂ ਹੋ ਸਕੇ',
      tryAgain: 'ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ',
    },
    // TODO(Sim review): PA error-boundary draft translations,
    // monkey/infra-error-boundary 2026-12-25.
    errorBoundary: {
      applicationNotice: 'ਐਪਲੀਕੇਸ਼ਨ ਸੂਚਨਾ',
      reloadAcademy: 'ਅਕੈਡਮੀ ਮੁੜ ਲੋਡ ਕਰੋ',
      heading: 'ਕੁਝ ਗਲਤ ਹੋ ਗਿਆ',
      body: 'ਇਹ ਪੰਨਾ ਦਿਖਾਇਆ ਨਹੀਂ ਜਾ ਸਕਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ, ਜਾਂ ਅਕੈਡਮੀ ਦੇ ਮੁੱਖ ਪੰਨੇ ਵੱਲ ਵਾਪਸ ਜਾਓ। ਜੇ ਸਮੱਸਿਆ ਜਾਰੀ ਰਹੇ, ਤਾਂ ਮਦਦ ਲੈਂਦੇ ਸਮੇਂ ਹੇਠਾਂ ਦਿਖਾਇਆ ਹਵਾਲਾ ਨੋਟ ਕਰੋ।',
      retry: 'ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ',
      returnHome: 'ਮੁੱਖ ਪੰਨੇ ਵੱਲ ਵਾਪਸ',
      referenceLabel: 'ਹਵਾਲਾ',
    },
  },
  // TODO(Sim review): new PA reading-toolbar translations, monkey/reading-toolbar-i18n 2026-12-25.
  readingToolbar: {
    displayModeSelectorAria: 'ਡਿਸਪਲੇ ਮੋਡ ਚੋਣਕਰਤਾ',
    themeShortLabels: {
      classical: 'ਲਾਈਟ',
      imperial: 'ਡਾਰਕ',
      reading: 'ਪੜ੍ਹਨ',
    },
    readingLanguageSelectorAria: 'ਪੜ੍ਹਨ ਭਾਸ਼ਾ ਚੋਣਕਰਤਾ',
    readingLanguage: 'ਪੜ੍ਹਨ ਭਾਸ਼ਾ',
    jurisdictionLine:
      'ਅਧਿਕਾਰ ਖੇਤਰ: ਭਾਰਤ · ਪੰਜਾਬ · ਸੰਗਰੂਰ ਜ਼ਿਲ੍ਹਾ ਅਦਾਲਤਾਂ · ਸੁਨਾਮ ਕੋਰਟ ਕੰਪਲੈਕਸ · ਪੰਜਾਬ ਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ',
    readingControlsLine: 'ਪੜ੍ਹਨ ਕੰਟਰੋਲ · ਤਰਜੀਹਾਂ ਮੁੜ ਲੋਡ ਤੋਂ ਬਾਅਦ ਵੀ ਬਣੀਆਂ ਰਹਿੰਦੀਆਂ ਹਨ',
    focusedReadingActive:
      'ਕੇਂਦਰਿਤ ਪੜ੍ਹਨ ਮੋਡ ਸਰਗਰਮ ਹੈ — ਘੱਟ ਸਜਾਵਟ ਅਤੇ ਅਨੁਕੂਲ ਮਾਪ',
    readingColumnWidthAria: 'ਪੜ੍ਹਨ ਕਾਲਮ ਦੀ ਚੌੜਾਈ',
    widthNarrow: 'ਤੰਗ',
    widthStandard: 'ਮਿਆਰੀ',
    widthWide: 'ਚੌੜਾ',
    readingFontSizeAria: 'ਪੜ੍ਹਨ ਫੌਂਟ ਦਾ ਆਕਾਰ',
  },
  // TODO(Sim review): new PA daily-judgments/legal-notices draft translations,
  // monkey/daily-legal-i18n 2026-12-25. Legal notice body stays English-authoritative.
  dailyJudgments: {
    breadcrumbCurrent: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ ਐਂਟਰੀ ਪੋਰਟਲ',
    statusLinksToOfficialPortals: 'ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਪੋਰਟਲਾਂ ਦੇ ਲਿੰਕ',
    statusAutoUpdatesOffCheckedByHand:
      'ਆਟੋਮੈਟਿਕ ਅੱਪਡੇਟ ਚਾਲੂ ਨਹੀਂ ਹਨ — ਲਿੰਕ ਹੱਥੀਂ ਜਾਂਚੇ ਜਾਂਦੇ ਹਨ',
    heading: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ ਅਤੇ ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਸਰੋਤ',
    intro:
      'ਰੋਜ਼ਾਨਾ ਫ਼ੌਜਦਾਰੀ ਹੁਕਮਾਂ, ਨਿਊਟਰਲ ਹਵਾਲਿਆਂ ਅਤੇ ਕਾਨੂੰਨੀ ਨੋਟੀਫਿਕੇਸ਼ਨਾਂ ਲਈ ਅਧਿਕਾਰਤ ਭਾਰਤੀ ਨਿਆਂਇਕ ਭੰਡਾਰਾਂ ਦੇ ਸਿੱਧੇ ਲਿੰਕ। ਆਟੋਮੈਟਿਕ ਅੱਪਡੇਟ ਚਾਲੂ ਨਹੀਂ ਹਨ — ਲਿੰਕ ਹੱਥੀਂ ਜਾਂਚੇ ਜਾਂਦੇ ਹਨ; ਖਾਲੀ ਅਕੈਡਮੀ ਫੀਡ ਦਾ ਮਤਲਬ ਕਦੇ ਇਹ ਨਹੀਂ ਕਿ ਅਦਾਲਤਾਂ ਨੇ ਕੋਈ ਹੁਕਮ ਜਾਰੀ ਨਹੀਂ ਕੀਤਾ।',
    courtDeskNavAria: 'ਸੰਰਚਿਤ ਅਦਾਲਤੀ ਡੈਸਕ ਲਿੰਕ',
    courtDeskTabs: {
      all: 'ਸਾਰੀਆਂ ਅਦਾਲਤਾਂ',
      sci: 'ਸੁਪਰੀਮ ਕੋਰਟ (SCI)',
      phhc: 'ਪੰਜਾਬ ਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ',
      sangrur: 'ਸੰਗਰੂਰ / ਸੁਨਾਮ ਅਦਾਲਤਾਂ',
      statutes: 'ਕਾਨੂੰਨ ਅਤੇ ਗਜ਼ਟ',
    },
    primaryPortalsHeading: 'ਮੁੱਖ ਅਦਾਲਤੀ ਪੋਰਟਲ ਅਤੇ ਸਰੋਤ ਸਥਿਤੀ',
    statusAutoUpdatesOff: 'ਆਟੋਮੈਟਿਕ ਅੱਪਡੇਟ ਚਾਲੂ ਨਹੀਂ ਹਨ',
    statusNoReviewedJudgments: 'ਕੋਈ ਸਮੀਖਿਆ ਕੀਤੇ ਫ਼ੈਸਲੇ ਉਪਲਬਧ ਨਹੀਂ',
    judgmentDateLabel: 'ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ',
    judgmentDateValue: 'ਅਧਿਕਾਰਤ ਹੁਕਮ ਅਨੁਸਾਰ',
    uploadDateLabel: 'ਅੱਪਲੋਡ ਮਿਤੀ',
    uploadDateValue: 'ਮਾਲਕ ਦੀ ਸਮੀਖਿਆ ਲੋੜੀਂਦੀ ਹੈ',
    lastSourceCheckLabel: 'ਆਖਰੀ ਸਰੋਤ ਜਾਂਚ',
    openOfficialPortal: 'ਅਧਿਕਾਰਤ ਪੋਰਟਲ ਖੋਲ੍ਹੋ',
    directOrderSearchFallback: 'ਸਿੱਧੀ ਹੁਕਮ ਖੋਜ',
    connectorHeading: 'ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਲਿੰਕ ਅਤੇ ਅੱਪਡੇਟ ਸਥਿਤੀ',
    connectorIntro:
      'ਅਧਿਕਾਰਤ ਮਿਤੀ/ਸਿੱਧੀ-ਖੋਜ ਪੋਰਟਲ ਅਤੇ ਅੱਪਡੇਟ ਸਥਿਤੀ ਦਿਖਾਉਂਦਾ ਹੈ। ਇੱਥੇ ਖਾਲੀ ਸੂਚੀ ਦਾ ਮਤਲਬ ਕਦੇ ਇਹ ਨਹੀਂ ਕਿ ਕਿਸੇ ਅਦਾਲਤ ਨੇ ਕੋਈ ਹੁਕਮ ਜਾਰੀ ਨਹੀਂ ਕੀਤਾ।',
    reviewedFeedHeading: 'ਅਕੈਡਮੀ-ਸਮੀਖਿਆ ਕੀਤੇ ਰੋਜ਼ਾਨਾ ਸਾਰ',
    reviewedFeedIntro:
      'ਅਦਾਲਤੀ ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ, ਸਰੋਤ ਪੋਸਟਿੰਗ ਮਿਤੀ, ਅਕੈਡਮੀ ਪ੍ਰਕਾਸ਼ਨ ਮਿਤੀ ਅਤੇ ਕਾਨੂੰਨੀ ਸ਼ੁਰੂਆਤ ਮਿਤੀਆਂ ਵਿੱਚ ਫ਼ਰਕ ਦਰਸਾਉਂਦਾ ਹੈ।',
    openSearchableArchive: 'ਖੋਜਯੋਗ ਫ਼ੈਸਲਾ ਅਕਾਈਵ ਅਤੇ ਉਦਾਹਰਨ ਰਿਕਾਰਡ ਖੋਲ੍ਹੋ',
    emptyStatusLabel: 'ਮਾਲਕ-ਮਨਜ਼ੂਰ ਅਧਿਕਾਰਤ ਐਂਟਰੀਆਂ ਦੀ ਉਡੀਕ ਹੈ',
    emptyTitle: 'ਰੋਜ਼ਾਨਾ ਇੰਟੇਕ ਪ੍ਰਬੰਧ ਤਿਆਰ ਹੈ — ਮਾਲਕ-ਮਨਜ਼ੂਰ ਐਂਟਰੀਆਂ ਦੀ ਉਡੀਕ ਹੈ',
    emptyDescription:
      'ਅਕੈਡਮੀ ਫੀਡ ਵਿੱਚ ਸਿਰਫ਼ ਸੰਪਾਦਕ-ਸਮੀਖਿਆ ਕੀਤੇ ਫ਼ੈਸਲੇ, ਰੋਜ਼ਾਨਾ ਹੁਕਮ ਅਤੇ ਕਾਨੂੰਨੀ ਨੋਟੀਫਿਕੇਸ਼ਨ ਦਿਖਾਈ ਦਿੰਦੇ ਹਨ। ਉੱਪਰ ਦਿੱਤੇ ਅਧਿਕਾਰਤ ਸਿੱਧੇ ਹੁਕਮ ਖੋਜ ਬਟਨ ਵਰਤੋ ਜਾਂ ਫ਼ੈਸਲਾ ਅਕਾਈਵ ਵਿੱਚ ਢਾਂਚਾਗਤ ਰਿਕਾਰਡ ਵੇਖੋ।',
    openJudgmentsArchive: 'ਫ਼ੈਸਲਾ ਅਕਾਈਵ ਖੋਲ੍ਹੋ',
    statutoryHeading: 'ਵਿਧਾਨਕ ਅਤੇ ਕਾਨੂੰਨੀ ਖੋਜ ਭੰਡਾਰ (ਅਧਿਕਾਰਤ ਲਿੰਕ)',
  },
  legalNotices: {
    breadcrumbCurrent: 'ਵਿੱਦਿਅਕ ਨੋਟਿਸ, ਗੋਪਨੀਯਤਾ, ਸ਼ਰਤਾਂ ਅਤੇ ਪਹੁੰਚਯੋਗਤਾ',
    statusGovernance: 'ਸੰਸਥਾਗਤ ਪ੍ਰਬੰਧ (P02.18)',
    heading: 'ਵਿੱਦਿਅਕ ਨੋਟਿਸ, ਗੋਪਨੀਯਤਾ, ਸ਼ਰਤਾਂ ਅਤੇ ਪਹੁੰਚਯੋਗਤਾ',
    draftTranslationNotice:
      'ਡਰਾਫ਼ਟ ਅਨੁਵਾਦ: ਸਿਰਲੇਖ ਸੁਵਿਧਾ ਲਈ ਅਨੁਵਾਦ ਕੀਤੇ ਗਏ ਹਨ; ਹੇਠਾਂ ਦਿੱਤਾ ਅੰਗਰੇਜ਼ੀ ਪਾਠ ਸਮੀਖਿਆ ਤੱਕ ਅਧਿਕਾਰਤ ਹੈ।',
    educationalPurposeHeading: '1. ਵਿੱਦਿਅਕ ਉਦੇਸ਼ ਅਤੇ ਗੈਰ-ਸੰਬੰਧਤਾ',
    privacyHeading: '2. ਗੋਪਨੀਯਤਾ ਸੰਖੇਪ ਜਾਣਕਾਰੀ',
    termsHeading: '3. ਵਿੱਦਿਅਕ ਵਰਤੋਂ ਦੀਆਂ ਸ਼ਰਤਾਂ',
    accessibilityHeading: '4. ਪਹੁੰਚਯੋਗਤਾ ਬਿਆਨ (WCAG 2.2 AA ਟੀਚਾ)',
  },
  deepResearch: {
    liveStepsHeading: 'ਲਾਈਵ ਖੋਜ ਕਦਮ',
    statusRunning: 'ਚੱਲ ਰਿਹਾ ਹੈ',
    statusCompleted: 'ਪੂਰਾ ਹੋਇਆ',
    statusFailed: 'ਅਸਫਲ',
    steps: {
      submitting: 'ਖੋਜ ਪ੍ਰਸ਼ਨ ਸਰਵਰ ਨੂੰ ਭੇਜਿਆ ਜਾ ਰਿਹਾ ਹੈ...',
      agentStarted: 'ਸਵੈ-ਚਾਲਿਤ ਡੂੰਘੀ ਖੋਜ ਕਾਰਜ ਤੁਹਾਡੇ ਤਸਦੀਕਸ਼ੁਦਾ ਚੈਂਬਰ ਸੈਸ਼ਨ ਵਿੱਚ ਸ਼ੁਰੂ ਹੋਇਆ।',
      planningQueries: 'ਬਹੁ-ਕਦਮੀ ਵਿਧਾਨਕ ਅਤੇ ਨਿਆਂਇਕ ਤਸਦੀਕ ਪ੍ਰਸ਼ਨਾਂ ਦੀ ਯੋਜਨਾ ਬਣਾਈ ਜਾ ਰਹੀ ਹੈ...',
      agentInProgress: 'ਸਵੈ-ਚਾਲਿਤ ਡੂੰਘੀ ਖੋਜ ਜਾਰੀ ਹੈ ({count} ਖੋਜ ਪੜਾਅ ਪੂਰੇ ਹੋਏ)...',
      parsedScope: 'ਭਾਰਤੀ ਫ਼ੌਜਦਾਰੀ ਵਿਧਾਨਕ ਦਾਇਰਾ ਅਤੇ 01 ਜੁਲਾਈ 2024 ਦੀ ਤਬਦੀਲੀ ਸੀਮਾ ਸਮਝੀ ਗਈ',
      queriedWeb: 'ਵਿਧਾਨਕ ਪਾਠ ਅਤੇ ਅਧਿਕਾਰਤ ਨਿਆਂਇਕ ਫ਼ੈਸਲਿਆਂ ਲਈ ਲਾਈਵ ਵੈੱਬ ਖੋਜ ਕੀਤੀ ਗਈ',
      sourcesReceivedOne:
        'ਪ੍ਰਦਾਤਾ ਵੱਲੋਂ ਮਿਲਿਆ {count} ਸਰੋਤ ਹਵਾਲਾ ਪ੍ਰਾਪਤ ਹੋਇਆ (ਸੁਤੰਤਰ ਤੌਰ ’ਤੇ ਤਸਦੀਕ ਨਹੀਂ ਕੀਤਾ ਗਿਆ)',
      sourcesReceivedMany:
        'ਪ੍ਰਦਾਤਾ ਵੱਲੋਂ ਮਿਲੇ {count} ਸਰੋਤ ਹਵਾਲੇ ਪ੍ਰਾਪਤ ਹੋਏ (ਸੁਤੰਤਰ ਤੌਰ ’ਤੇ ਤਸਦੀਕ ਨਹੀਂ ਕੀਤੇ ਗਏ)',
      synthesizedMemo: 'ਤਸਦੀਕ ਚੈੱਕਲਿਸਟ ਸਮੇਤ ਢਾਂਚਾਬੱਧ ਚੈਂਬਰ ਮੈਮੋਰੈਂਡਮ ਤਿਆਰ ਕੀਤਾ ਗਿਆ',
    },
    form: {
      engineLabel: 'ਖੋਜ ਇੰਜਣ',
      engineGrounded:
        'ਸਰੋਤ-ਆਧਾਰਿਤ ਕਾਨੂੰਨੀ ਵੈੱਬ ਖੋਜ (Gemini 4 Hydrogen + Search · ਮੁਫ਼ਤ ਪੱਧਰ)',
      engineAgent:
        'ਸਵੈ-ਚਾਲਿਤ ਡੂੰਘੀ ਖੋਜ ਏਜੰਟ (deep-research-preview-04-2026 · ਭੁਗਤਾਨ ਵਾਲੀ ਕੁੰਜੀ)',
      briefLabel: 'ਵਿਧਾਨਕ ਜਾਂ ਨਜ਼ੀਰ ਖੋਜ ਸੰਖੇਪ',
      briefPlaceholder:
        'ਉਦਾਹਰਨ: Section 52A NDPS Act ਦੀ ਨਮੂਨਾ ਪਾਲਣਾ ਅਤੇ FSL ਰਿਪੋਰਟ ਦੀ ਉਡੀਕ ਦੌਰਾਨ ਡਿਫ਼ਾਲਟ ਜ਼ਮਾਨਤ ਬਾਰੇ ਪੰਜਾਬ ਅਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ ਦੇ ਕਾਨੂੰਨੀ ਸਿਧਾਂਤ।',
      runButton: 'ਕਾਨੂੰਨੀ ਖੋਜ ਚਲਾਓ',
      runningButton: 'ਕਾਨੂੰਨੀ ਖੋਜ ਕੀਤੀ ਜਾ ਰਹੀ ਹੈ...',
    },
    memoHeading: 'ਹਵਾਲਿਆਂ ਸਮੇਤ ਖੋਜ ਮੈਮੋਰੈਂਡਮ',
    saveMemo: 'ਮੈਮੋ ਸੰਭਾਲੋ',
    webSourcesHeading: 'ਹਵਾਲਾ ਦਿੱਤੇ ਵੈੱਬ ਸਰੋਤ ({count})',
    emptyHeading: 'ਸਰੋਤ-ਆਧਾਰਿਤ ਵਿਧਾਨਕ ਅਤੇ ਕੇਸ-ਕਾਨੂੰਨ ਖੋਜ',
    emptyBody:
      'India Code, ਭਾਰਤ ਦੀ ਸੁਪਰੀਮ ਕੋਰਟ, ਅਤੇ ਪੰਜਾਬ ਅਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ ਦੇ ਫ਼ੈਸਲਿਆਂ ਨੂੰ ਤਰਜੀਹ ਦੇ ਕੇ ਹਵਾਲਿਆਂ ਸਮੇਤ ਖੋਜ ਮੈਮੋ ਤਿਆਰ ਕਰਦਾ ਹੈ।',
    errors: {
      signInRequired:
        'ਕਾਨੂੰਨੀ ਖੋਜ ਚਲਾਉਣ ਲਈ ਕਿਰਪਾ ਕਰਕੇ ਤਸਦੀਕਸ਼ੁਦਾ Google ਖਾਤੇ ਨਾਲ ਸਾਈਨ ਇਨ ਕਰੋ।',
      requestFailed: 'ਖੋਜ ਬੇਨਤੀ ਅਸਫਲ ਰਹੀ।',
      noPollingToken: 'ਸਰਵਰ ਵੱਲੋਂ ਦਸਤਖ਼ਤਸ਼ੁਦਾ ਖੋਜ ਪੋਲਿੰਗ ਟੋਕਨ ਵਾਪਸ ਨਹੀਂ ਮਿਲਿਆ।',
      sessionEnded: 'ਖੋਜ ਪ੍ਰਗਤੀ ਦੀ ਪੋਲਿੰਗ ਦੌਰਾਨ ਸੈਸ਼ਨ ਖ਼ਤਮ ਹੋ ਗਿਆ।',
      pollingFailed: 'ਪੋਲਿੰਗ ਗਲਤੀ।',
      agentFailed: 'ਡੂੰਘੀ ਖੋਜ ਏਜੰਟ ਅਸਫਲ ਰਿਹਾ।',
      connectionInterrupted:
        'ਖੋਜ ਪ੍ਰਗਤੀ ਦੀ ਪੋਲਿੰਗ ਦੌਰਾਨ ਸੰਪਰਕ ਟੁੱਟ ਗਿਆ।',
      networkError: 'ਨੈੱਟਵਰਕ ਗਲਤੀ।',
    },
  },
  // TODO(Sim review): PA judgments-archive header/toolbar/advanced-drawer draft translations,
  // monkey/infra-i18n-residual2 2026-12-26.
  judgmentsArchive: {
    breadcrumbAria: 'ਰਸਤਾ-ਸੂਚਕ',
    breadcrumbHome: 'ਮੁੱਖ ਪੰਨਾ',
    breadcrumbDailyPortal: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ ਦਾਖ਼ਲਾ ਪੋਰਟਲ',
    breadcrumbCurrent: 'ਫ਼ੈਸਲਿਆਂ ਦਾ ਅਕਾਇਵ',
    upToPortals: 'ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਪੋਰਟਲਾਂ ਵੱਲ ਉੱਪਰ ↑',
    eyebrow: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ · ਵਿਦਿਅਕ ਸਾਰ ਅਤੇ ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਲਿੰਕ',
    heading: 'ਭਾਰਤੀ ਫ਼ੌਜਦਾਰੀ ਕਾਨੂੰਨ ਦੇ ਫ਼ੈਸਲੇ ਅਤੇ ਬਹੁ-ਭਾਸ਼ਾਈ ਸਿਰਲੇਖ-ਸਾਰ',
    intro:
      'ਨਮੂਨਾ ਅਤੇ ਡਰਾਫ਼ਟ ਫ਼ੈਸਲਾ-ਸਾਰਾਂ ਨੂੰ ਅਦਾਲਤ, ਦਸਤਾਵੇਜ਼ ਦੀ ਕਿਸਮ, ਕੇਸ ਨੰਬਰ, ਵਿਧਾਨਕ ਧਾਰਾ (BNS, BNSS, BSA, NDPS, NI Act), ਕੇਸ ਸਿਰਲੇਖ, ਨਿਰਪੱਖ ਹਵਾਲਾ, ਬੈਂਚ, ਬਹੁ-ਭਾਸ਼ਾਈ ਸਿਰਲੇਖ-ਸਾਰ ਅਤੇ ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ-ਸੀਮਾ ਅਨੁਸਾਰ ਛਾਂਟੋ। ਹਰ ਰਿਕਾਰਡ ਆਪਣੀ ਤਸਦੀਕ ਸਥਿਤੀ ਦਿਖਾਉਂਦਾ ਹੈ; ਅਜੇ ਕੋਈ ਵੀ ਅਧਿਕਾਰਤ-ਸਰੋਤ-ਤਸਦੀਕਸ਼ੁਦਾ ਨਹੀਂ ਹੈ (Level A: 0)। ਕਿਸੇ ਰਿਕਾਰਡ ਉੱਤੇ ਭਰੋਸਾ ਕਰਨ ਜਾਂ ਉਸ ਦਾ ਹਵਾਲਾ ਦੇਣ ਤੋਂ ਪਹਿਲਾਂ ਹਮੇਸ਼ਾ ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਪੋਰਟਲ ਵੇਖੋ।',
    hideCourtLinks: 'ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਲਿੰਕ ਲੁਕਾਓ',
    showCourtLinks: 'ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਲਿੰਕ ਅਤੇ ਸਿੱਧੀ ਖੋਜ',
    chooseCourtAria: 'ਅਦਾਲਤ ਚੁਣੋ',
    searchSectionAria: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲਿਆਂ ਦੇ ਅਕਾਇਵ ਦੀ ਖੋਜ ਅਤੇ ਛਾਂਟੀਆਂ',
    keywordAria: 'ਫ਼ੈਸਲੇ ਦੇ ਸਾਰੇ ਖੇਤਰਾਂ ਵਿੱਚ ਸ਼ਬਦ-ਖੋਜ',
    keywordPlaceholder:
      'ਸਿਰਲੇਖ, ਹਵਾਲਾ, ਕੇਸ ਨੰਬਰ, ਬੈਂਚ, ਜਾਂ EN/PA/HI ਸਿਰਲੇਖ-ਸਾਰ ਖੋਜੋ ("ਠੀਕ ਵਾਕੰਸ਼" ਵਰਤੋ)...',
    clearKeywordAria: 'ਸ਼ਬਦ-ਖੋਜ ਸਾਫ਼ ਕਰੋ',
    filterCourtAria: 'ਅਦਾਲਤ ਅਨੁਸਾਰ ਛਾਂਟੋ',
    allCourts: 'ਸਾਰੀਆਂ ਅਦਾਲਤਾਂ',
    filterStatuteAria: 'ਵਿਧਾਨਕ ਧਾਰਾ ਅਨੁਸਾਰ ਛਾਂਟੋ',
    allStatutes: 'ਸਾਰੀਆਂ ਵਿਧਾਨਕ ਧਾਰਾਵਾਂ',
    filterVerificationAria: 'ਤਸਦੀਕ ਸਥਿਤੀ ਅਨੁਸਾਰ ਛਾਂਟੋ',
    verificationAll: 'ਸਾਰੇ ਰਿਕਾਰਡ',
    verificationOwnerReviewed: 'ਸਿਰਫ਼ ਮਾਲਕ-ਸਮੀਖਿਆ ਕੀਤੇ',
    verificationSample: 'ਸਿਰਫ਼ ਨਮੂਨਾ ਝਲਕਾਂ',
    hideAdvanced: 'ਬਹੁ-ਖੇਤਰੀ ਅਤੇ ਮਿਤੀ ਛਾਂਟੀਆਂ ਲੁਕਾਓ',
    showAdvanced: 'ਬਹੁ-ਖੇਤਰੀ ਖੋਜ ਅਤੇ ਮਿਤੀ-ਸੀਮਾ',
    resetAll: 'ਸਾਰੀਆਂ ਮੁੜ-ਸੈੱਟ ਕਰੋ ({count})',
    sortBy: 'ਕ੍ਰਮ ਅਨੁਸਾਰ',
    sortAria: 'ਫ਼ੈਸਲੇ ਕ੍ਰਮਬੱਧ ਕਰੋ',
    sort: {
      dateDesc: 'ਸਭ ਤੋਂ ਨਵਾਂ ਫ਼ੈਸਲਾ ਪਹਿਲਾਂ',
      publicationDesc: 'ਸਭ ਤੋਂ ਤਾਜ਼ਾ ਪ੍ਰਕਾਸ਼ਿਤ / ਅੱਪਡੇਟ ਕੀਤਾ ਪਹਿਲਾਂ',
      dateAsc: 'ਸਭ ਤੋਂ ਪੁਰਾਣਾ ਫ਼ੈਸਲਾ ਪਹਿਲਾਂ',
      relevance: 'ਸਭ ਤੋਂ ਵਧੀਆ ਮੇਲ / ਪ੍ਰਸੰਗਿਕਤਾ',
      titleAsc: 'ਕੇਸ ਸਿਰਲੇਖ (A–Z)',
    },
    advanced: {
      heading: 'ਬਹੁ-ਖੇਤਰੀ ਕਾਨੂੰਨੀ ਖੋਜ',
      hint: 'ਭਰੇ ਹੋਏ ਸਾਰੇ ਖੇਤਰ AND ਤਰਕ ਨਾਲ ਜੁੜਦੇ ਹਨ; ਠੀਕ ਮੇਲ ਲਈ ਵਾਕੰਸ਼ਾਂ ਨੂੰ ਹਵਾਲਾ-ਚਿੰਨ੍ਹਾਂ ਵਿੱਚ ਰੱਖੋ।',
      fields: {
        caseTitle: 'ਕੇਸ ਸਿਰਲੇਖ / ਧਿਰਾਂ',
        caseTitlePlaceholder: 'ਉਦਾਹਰਨ: State of Punjab, Grounds of Arrest...',
        citation: 'ਨਿਰਪੱਖ / ਰਿਪੋਰਟਰ ਹਵਾਲਾ',
        citationPlaceholder: 'ਉਦਾਹਰਨ: 2024 INSC, 2025:PHHC, SCC...',
        caseNumber: 'ਕੇਸ ਨੰਬਰ / ਅਪੀਲ ਨੰ.',
        caseNumberPlaceholder: 'ਉਦਾਹਰਨ: CRM-M, CRA-S, Crl. Appeal...',
        bench: 'ਬੈਂਚ / ਕੋਰਮ',
        benchPlaceholder: 'ਉਦਾਹਰਨ: ਮਾਣਯੋਗ ਜੱਜ, Division Bench...',
        statute: 'ਕਾਨੂੰਨ / ਧਾਰਾ ਮੁਫ਼ਤ-ਪਾਠ',
        statutePlaceholder: 'ਉਦਾਹਰਨ: 52A NDPS, 531 BNSS, Article 22(1)...',
        documentClass: 'ਦਸਤਾਵੇਜ਼ ਦੀ ਸ਼੍ਰੇਣੀ',
        allDocumentClasses: 'ਸਾਰੀਆਂ ਦਸਤਾਵੇਜ਼ ਸ਼੍ਰੇਣੀਆਂ',
        headnote: 'ਸਿਰਲੇਖ-ਸਾਰ / ਅਨੁਪਾਤ ਅਤੇ ਪੂਰਾ ਸਾਰ (English, ਪੰਜਾਬੀ Gurmukhi, हिन्दी)',
        headnotePlaceholder: 'ਉਦਾਹਰਨ: representative sampling, ਧਾਰਾ 531, लंबित, chain of custody...',
      },
      dateHeading: 'ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ-ਸੀਮਾ ਅਤੇ ਵਿਧਾਨਕ ਯੁੱਗ',
      dateBoundaryNote: '01 ਜੁਲਾਈ 2024 BNS / BNSS / BSA ਸ਼ੁਰੂਆਤ ਦੀ ਸੀਮਾ ਦਰਸਾਉਂਦੀ ਹੈ',
      dateFrom: 'ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ ਤੋਂ',
      dateTo: 'ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ ਤੱਕ',
      pdfOnly: 'ਸਿਰਫ਼ ਜੁੜੇ ਅਧਿਕਾਰਤ PDF ਲਿੰਕ ਵਾਲੇ ਫ਼ੈਸਲੇ ਦਿਖਾਓ',
      presetsAria: 'ਤੇਜ਼ ਫ਼ੈਸਲਾ ਮਿਤੀ-ਸੀਮਾ ਪ੍ਰੀਸੈੱਟ',
      presets: {
        all: 'ਸਾਰੀਆਂ ਮਿਤੀਆਂ',
        preBns: '01 ਜੁਲਾਈ 2024 ਤੋਂ ਪਹਿਲਾਂ (IPC/CrPC/IEA)',
        postBns: '01 ਜੁਲਾਈ 2024 ਤੋਂ ਬਾਅਦ (BNS/BNSS/BSA)',
        last30Days: 'ਪਿਛਲੇ 30 ਦਿਨ',
        last90Days: 'ਪਿਛਲੇ 90 ਦਿਨ',
        currentYear: 'ਇਸ ਸਾਲ',
      },
      swapDates: 'ਸ਼ੁਰੂਆਤ ਅਤੇ ਅੰਤ ਦੀਆਂ ਮਿਤੀਆਂ ਬਦਲੋ',
      clearDates: 'ਮਿਤੀਆਂ ਸਾਫ਼ ਕਰੋ',
    },
    // TODO(Sim review): PA judgments results-list draft translations,
    // monkey/infra-i18n-residual3 2026-12-26.
    results: {
      showing: '{total} ਰਿਕਾਰਡਾਂ ਵਿੱਚੋਂ {shown} ਦਿਖਾਏ ਜਾ ਰਹੇ ਹਨ',
      clearAllFilters: 'ਸਾਰੀਆਂ ਛਾਂਟੀਆਂ ਸਾਫ਼ ਕਰੋ',
      activeFiltersAria: 'ਸਰਗਰਮ ਖੋਜ ਛਾਂਟੀਆਂ',
      removeFilterAria: '{label} ਛਾਂਟੀ ਹਟਾਓ: {value}',
      archiveIncomplete:
        'ਪੂਰਾ ਲਾਈਵ ਅਕਾਇਵ ਉਪਲਬਧ ਨਹੀਂ ਹੈ। ਸਿਰਫ਼ ਨਮੂਨਾ ਝਲਕਾਂ; ਇਸ ਨੂੰ ਖਾਲੀ ਅਦਾਲਤੀ ਅਕਾਇਵ ਨਾ ਸਮਝੋ।',
      invalidRangeHeading: 'ਅਵੈਧ ਫ਼ੈਸਲਾ ਮਿਤੀ-ਸੀਮਾ',
      clearDateRange: 'ਮਿਤੀ-ਸੀਮਾ ਸਾਫ਼ ਕਰੋ',
      emptyHeading: 'ਤੁਹਾਡੀ ਛਾਂਟੀ ਨਾਲ ਕੋਈ ਫ਼ੈਸਲਾ ਮੇਲ ਨਹੀਂ ਖਾਂਦਾ',
      emptyBody:
        'ਖਾਲੀ ਅਕੈਡਮੀ ਸੂਚੀ ਦਾ ਮਤਲਬ ਹੈ ਕਿ ਅਜੇ ਕੋਈ ਸਮੀਖਿਆ ਕੀਤੀ ਐਂਟਰੀ ਤੁਹਾਡੇ ਸਰਗਰਮ ਮਾਪਦੰਡਾਂ ਨਾਲ ਮੇਲ ਨਹੀਂ ਖਾਂਦੀ — ਕਦੇ ਵੀ ਇਹ ਨਹੀਂ ਕਿ ਚੁਣੀ ਅਦਾਲਤ ਨੇ ਕੋਈ ਹੁਕਮ ਜਾਰੀ ਨਹੀਂ ਕੀਤਾ। ਆਪਣੇ ਖੋਜ ਖੇਤਰ ਬਦਲੋ ਜਾਂ ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਪੋਰਟਲ ਸਿੱਧੇ ਵੇਖੋ।',
      resetFilters: 'ਛਾਂਟੀਆਂ ਮੁੜ-ਸੈੱਟ ਕਰੋ',
      decidedOn: 'ਫ਼ੈਸਲਾ {date} ਨੂੰ',
      samplePreview: 'ਨਮੂਨਾ ਝਲਕ ਰਿਕਾਰਡ',
      draftPending: 'ਡਰਾਫ਼ਟ — ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਬਾਕੀ ਹੈ',
      publishedUnrecorded: 'ਪ੍ਰਕਾਸ਼ਿਤ ਰਿਕਾਰਡ — ਤਸਦੀਕ ਸਥਿਤੀ ਦਰਜ ਨਹੀਂ ਹੈ',
      pdfAttached: 'PDF ਜੁੜਿਆ ਹੈ',
      benchAuthority: 'ਬੈਂਚ / ਅਧਿਕਾਰੀ: {bench}',
      caseNos: 'ਕੇਸ ਨੰ.: {numbers}',
      academyPublished: 'ਅਕੈਡਮੀ ਪ੍ਰਕਾਸ਼ਿਤ: {date}',
      matchedIn: 'ਇਸ ਵਿੱਚ ਮੇਲ ਖਾਂਦਾ ਹੈ: {fields}',
      openDigest: 'ਪੂਰਾ ਡਾਇਜੈਸਟ ਅਤੇ ਸਰੋਤ ਖੋਲ੍ਹੋ →',
      filterLabels: {
        courtTab: 'ਅਦਾਲਤੀ ਡੈਸਕ',
        query: 'ਸ਼ਬਦ-ਖੋਜ',
        titleQuery: 'ਕੇਸ ਸਿਰਲੇਖ',
        citationQuery: 'ਹਵਾਲਾ',
        caseNumberQuery: 'ਕੇਸ ਨੰਬਰ',
        benchQuery: 'ਬੈਂਚ / ਕੋਰਮ',
        statuteQuery: 'ਧਾਰਾ ਖੋਜ',
        headnoteQuery: 'ਸਿਰਲੇਖ-ਸਾਰ / ਅਨੁਪਾਤ',
        courtFilter: 'ਅਦਾਲਤ',
        statuteFilter: 'ਕਾਨੂੰਨ ਟੈਗ',
        docClassFilter: 'ਦਸਤਾਵੇਜ਼ ਸ਼੍ਰੇਣੀ',
        verificationFilter: 'ਤਸਦੀਕ',
        dateRange: 'ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ',
        hasPdfOnly: 'PDF ਫ਼ਾਈਲ',
      },
      filterValues: {
        pdfOnly: 'ਸਿਰਫ਼ ਜੁੜਿਆ PDF',
        dateAny: 'ਕੋਈ ਵੀ',
        datePresent: 'ਵਰਤਮਾਨ',
        dateRange: '{from} ਤੋਂ {to}',
      },
      documentClasses: {
        judgment: 'ਫ਼ੈਸਲਾ',
        daily_order: 'ਰੋਜ਼ਾਨਾ ਹੁਕਮ / ਜ਼ਿਮਨੀ',
        circular: 'ਅਭਿਆਸ ਸਰਕੂਲਰ',
        statutory_amendment: 'ਵਿਧਾਨਕ ਸੋਧ',
        commencement_notification: 'ਸ਼ੁਰੂਆਤ ਨੋਟੀਫ਼ਿਕੇਸ਼ਨ',
      },
      matchedFields: {
        caseTitle: 'ਕੇਸ ਸਿਰਲੇਖ',
        citation: 'ਹਵਾਲਾ',
        caseNumber: 'ਕੇਸ ਨੰਬਰ',
        bench: 'ਬੈਂਚ / ਕੋਰਮ',
        statutes: 'ਕਾਨੂੰਨ',
        headnoteEn: 'ਸਿਰਲੇਖ-ਸਾਰ (EN)',
        headnotePa: 'ਸਿਰਲੇਖ-ਸਾਰ (PA)',
        headnoteHi: 'ਸਿਰਲੇਖ-ਸਾਰ (HI)',
      },
      dateErrors: {
        startInvalid: 'ਸ਼ੁਰੂਆਤ ਮਿਤੀ ਵੈਧ ਕੈਲੰਡਰ ਮਿਤੀ ਹੋਣੀ ਚਾਹੀਦੀ ਹੈ (YYYY-MM-DD)।',
        endInvalid: 'ਅੰਤ ਮਿਤੀ ਵੈਧ ਕੈਲੰਡਰ ਮਿਤੀ ਹੋਣੀ ਚਾਹੀਦੀ ਹੈ (YYYY-MM-DD)।',
        startAfterEnd:
          'ਸ਼ੁਰੂਆਤ ਮਿਤੀ ਅੰਤ ਮਿਤੀ ਤੋਂ ਬਾਅਦ ਦੀ ਨਹੀਂ ਹੋ ਸਕਦੀ। ਰਿਕਾਰਡ ਛਾਂਟਣ ਲਈ ਫ਼ੈਸਲਾ ਮਿਤੀ-ਸੀਮਾ ਠੀਕ ਕਰੋ।',
      },
    },
  },
  // TODO(Sim review): PA judgment-detail draft translations,
  // infra-i18n-residual4 2026-12-26. Not approved; legal body unchanged.
  judgmentDetail: {
    notFoundHeading: 'ਫ਼ੈਸਲੇ ਦਾ ਰਿਕਾਰਡ ਨਹੀਂ ਮਿਲਿਆ',
    notFoundBody:
      'ਮੰਗਿਆ ਗਿਆ ਫ਼ੈਸਲਾ ਸਲੱਗ ਮੌਜੂਦ ਨਹੀਂ ਹੈ ਜਾਂ ਇਕਲੌਤੇ ਮਾਲਕ ਵੱਲੋਂ ਪ੍ਰਕਾਸ਼ਿਤ ਨਹੀਂ ਕੀਤਾ ਗਿਆ।',
    backToPortal: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ ਪੋਰਟਲ ਵੱਲ ਵਾਪਸ',
    breadcrumbHome: 'ਮੁੱਖ ਪੰਨਾ',
    breadcrumbDaily: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ',
    breadcrumbArchive: 'ਫ਼ੈਸਲਿਆਂ ਦਾ ਅਕਾਇਵ',
    statusSample: 'ਨਮੂਨਾ ਝਲਕ ਰਿਕਾਰਡ',
    statusDraftPending: 'ਡਰਾਫ਼ਟ — ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਬਾਕੀ ਹੈ',
    statusPublishedUnrecorded: 'ਪ੍ਰਕਾਸ਼ਿਤ ਰਿਕਾਰਡ — ਤਸਦੀਕ ਸਥਿਤੀ ਦਰਜ ਨਹੀਂ ਹੈ',
    decidedOn: 'ਫ਼ੈਸਲਾ {date} ਨੂੰ',
    benchAuthority: 'ਬੈਂਚ / ਅਧਿਕਾਰੀ: {bench}',
    caseNos: 'ਕੇਸ ਨੰ.: {numbers}',
    series: 'ਲੜੀ: {series}',
    keyStatutes: 'ਮੁੱਖ ਕਾਨੂੰਨ: {statutes}',
    dates: {
      decision: 'ਫ਼ੈਸਲੇ ਦੀ ਮਿਤੀ',
      sourcePosting: 'ਸਰੋਤ ਪੋਸਟਿੰਗ',
      academyPublished: 'ਅਕੈਡਮੀ ਪ੍ਰਕਾਸ਼ਿਤ',
      gazette: 'ਗਜ਼ਟ ਮਿਤੀ',
      commencement: 'ਸ਼ੁਰੂਆਤ ਮਿਤੀ',
      effective: 'ਲਾਗੂ ਮਿਤੀ',
      revision: 'ਸੰਸ਼ੋਧਨ',
      revisionValue: 'ਸੰਸ਼ੋਧਨ {number}',
    },
    withdrawalHeading: 'ਸੰਪਾਦਕੀ ਵਾਪਸੀ / ਸਪੱਸ਼ਟੀਕਰਨ ਦਾ ਨੋਟਿਸ',
    saveToNotebook: 'ਚੈਂਬਰ ਨੋਟਬੁੱਕ ਵਿੱਚ ਸੰਭਾਲੋ',
    bookmarked: 'ਨੋਟਬੁੱਕ ਵਿੱਚ ਬੁੱਕਮਾਰਕ ਕੀਤਾ ਗਿਆ',
    openOfficialPdf: 'ਅਧਿਕਾਰਤ PDF ਖੋਲ੍ਹੋ',
    verifyOnPortal: 'ਅਧਿਕਾਰਤ ਅਦਾਲਤ ਪੋਰਟਲ ਉੱਤੇ ਤਸਦੀਕ ਕਰੋ',
    reportCorrection: 'ਹਵਾਲਾ ਸੁਧਾਰ ਦੀ ਰਿਪੋਰਟ ਕਰੋ',
    headnoteHeading: 'ਸੰਖੇਪ ਤਰਕ / ਮੁੱਖ ਨੋਟ (Ratio Decidendi / Headnote)',
    fullAnalysisHeading: 'ਪੂਰਾ ਕੇਸ ਵਿਸ਼ਲੇਸ਼ਣ ਅਤੇ ਵਿਹਾਰਕ ਸਿੱਖਿਆਵਾਂ',
    connectedLessonsHeading: 'ਸਮੀਖਿਆ ਲਈ ਨਿਸ਼ਾਨਬੱਧ ਜੁੜੇ ਅਕੈਡਮੀ ਪਾਠ',
  },
  // TODO(Sim review): PA settings draft translations,
  // infra-i18n-residual5 2026-12-26. Not approved.
  settings: {
    breadcrumbHome: 'ਮੁੱਖ ਪੰਨਾ',
    breadcrumbCurrent: 'ਦਿੱਖ, ਭਾਸ਼ਾ ਅਤੇ ਪਹੁੰਚਯੋਗਤਾ ਸੈਟਿੰਗਾਂ',
    parentLabel: 'ਅਕੈਡਮੀ ਮੁੱਖ ਪੰਨਾ',
    heading: 'ਦਿੱਖ, ਭਾਸ਼ਾ ਅਤੇ ਪੜ੍ਹਨ ਦੀਆਂ ਤਰਜੀਹਾਂ',
    intro:
      'ਸਾਰੀਆਂ ਤਰਜੀਹਾਂ ਬ੍ਰਾਊਜ਼ਰ ਮੁੜ-ਲੋਡ ਹੋਣ ਉੱਤੇ ਆਪਣੇ ਆਪ ਸੁਰੱਖਿਅਤ ਰਹਿੰਦੀਆਂ ਹਨ, ਤੁਹਾਡੀ ਅਧਿਐਨ ਪ੍ਰਗਤੀ, ਪੜ੍ਹਨ ਦੀ ਥਾਂ ਜਾਂ ਫਿਲਟਰ ਮੁੜ ਸੈੱਟ ਕੀਤੇ ਬਿਨਾਂ।',
    displayModeHeading: 'ਦਿੱਖ ਮੋਡ',
    activeLabel: 'ਸਰਗਰਮ: {value}',
    displayModeBody:
      'ਕਲਾਸੀਕਲ ਲਾਈਟ (ਸੰਗਮਰਮਰ ਹਾਥੀ-ਦੰਦ ਅਤੇ ਬਿਸਕੁਟ), ਇੰਪੀਰੀਅਲ ਡਾਰਕ (ਇੰਪੀਰੀਅਲ ਨੇਵੀ ਅਤੇ ਰੋਮਨ ਚਾਰਕੋਲ), ਜਾਂ ਕੇਂਦ੍ਰਿਤ ਪੜ੍ਹਾਈ (ਘੱਟ ਤੋਂ ਘੱਟ ਵਿਘਨ) ਚੁਣੋ।',
    languageHeading: 'ਇੰਟਰਫੇਸ ਅਤੇ ਪੜ੍ਹਨ ਦੀ ਭਾਸ਼ਾ',
    languageBody:
      'UTF-8 ਅੰਗਰੇਜ਼ੀ, ਪੰਜਾਬੀ (ਗੁਰਮੁਖੀ), ਹਿੰਦੀ (देवनागरी) ਅਤੇ ਸਮਾਨਾਂਤਰ ਦੋ-ਭਾਸ਼ੀ ਪੜ੍ਹਾਈ ਦਾ ਸਮਰਥਨ ਕਰਦਾ ਹੈ।',
    ergonomicsHeading: 'ਕੇਂਦ੍ਰਿਤ ਪੜ੍ਹਾਈ ਦੀ ਸਹੂਲਤ',
    readingMeasureLabel: 'ਪੜ੍ਹਨ ਦਾ ਮਾਪ (ਕਾਲਮ ਦੀ ਚੌੜਾਈ)',
    widthNarrow: 'ਤੰਗ',
    widthStandard: 'ਮਿਆਰੀ',
    widthWide: 'ਚੌੜਾ',
    fontSizeLabel: 'ਕਾਨੂੰਨੀ ਗੱਦ ਦਾ ਫੌਂਟ ਆਕਾਰ',
    fontNormal: 'ਆਮ (16px)',
    fontLarge: 'ਵੱਡਾ (18px)',
    fontExtraLarge: 'ਬਹੁਤ ਵੱਡਾ (20px)',
    motionHeading: 'ਗਤੀ ਅਤੇ ਨੇਵੀਗੇਸ਼ਨ ਪਹੁੰਚਯੋਗਤਾ',
    scalesMotionHeading: 'ਨਿਆਂ ਦੀ ਤੱਕੜੀ ਦੀ ਗਤੀ',
    reducedMotionBody: 'ਸਿਸਟਮ ਦੀ ਘੱਟ-ਗਤੀ ਸੈਟਿੰਗ ਸਰਗਰਮ ਹੈ; ਐਨੀਮੇਸ਼ਨ ਆਪਣੇ ਆਪ ਬੰਦ ਹੋ ਜਾਂਦੀ ਹੈ।',
    scalesMotionBody:
      'ਲੇਡੀ ਜਸਟਿਸ ਦੇ ਚਿੰਨ੍ਹ ਉੱਤੇ ਕਾਂਸੀ ਦੀ ਤੱਕੜੀ ਦੀ ਹਲਕੀ ਸੰਤੁਲਨ ਗਤੀ ਨੂੰ ਨਿਯੰਤਰਿਤ ਕਰਦਾ ਹੈ।',
    pauseScalesMotion: 'ਤੱਕੜੀ ਦੀ ਗਤੀ ਰੋਕੋ',
    resumeScalesMotion: 'ਤੱਕੜੀ ਦੀ ਗਤੀ ਮੁੜ ਚਲਾਓ',
    sidebarHeading: 'ਡੈਸਕਟਾਪ ਸਾਈਡਬਾਰ ਲੇਆਉਟ',
    sidebarBody: 'ਡੈਸਕਟਾਪ ਸਕ੍ਰੀਨਾਂ ਉੱਤੇ ਸੁੰਗੜੀ ਜਾਂ ਫੈਲੀ ਸਾਈਡਬਾਰ ਸਥਿਤੀ ਸੁਰੱਖਿਅਤ ਰੱਖਦਾ ਹੈ।',
    expandSidebar: 'ਡੈਸਕਟਾਪ ਸਾਈਡਬਾਰ ਫੈਲਾਓ',
    collapseSidebar: 'ਡੈਸਕਟਾਪ ਸਾਈਡਬਾਰ ਸੁੰਗੜਾਓ',
  },
  // TODO(Sim review): PA notebook draft translations,
  // infra-i18n-residual6 2026-12-26. Not approved.
  notebook: {
    formErrorMissing: 'ਸਿਰਲੇਖ ਅਤੇ ਨੋਟ ਸਮੱਗਰੀ ਦੋਵੇਂ ਦਰਜ ਕਰੋ।',
    formErrorSave: 'ਨੋਟ ਸੰਭਾਲਿਆ ਨਹੀਂ ਜਾ ਸਕਿਆ। ਤਸਦੀਕ ਕਰੋ ਕਿ ਤੁਸੀਂ ਤਸਦੀਕਸ਼ੁਦਾ Google ਖਾਤੇ ਨਾਲ ਸਾਈਨ ਇਨ ਹੋ।',
    exportSummary: 'ਸ਼ਾਮਲ {included} ਸਰਗਰਮ ਕਾਰਡ · ਰੋਕੇ ਵਾਪਸ ਲਏ: {blocked} · ਸੰਪਾਦਿਤ ਦਬਾਏ: {redacted}।',
    signInEyebrow: 'ਨਿੱਜੀ ਵਿਦਿਆਰਥੀ ਡੈਸ਼ਬੋਰਡ ਅਤੇ ਚੈਂਬਰ ਨੋਟਬੁੱਕ (M08)',
    signInHeading: 'ਆਪਣੀ ਚੈਂਬਰ ਨੋਟਬੁੱਕ ਤੱਕ ਪਹੁੰਚ ਲਈ ਸਾਈਨ ਇਨ ਕਰੋ',
    signInBody: 'ਤੁਹਾਡੇ ਸੰਭਾਲੇ ਕੇਸ ਸਾਰ, ਅਦਾਲਤੀ ਪ੍ਰਕਿਰਿਆ ਚੈੱਕਲਿਸਟਾਂ, ਡਰਾਫਟਿੰਗ ਨੋਟ ਅਤੇ ਮੂਲ ਬਹੁ-ਭਾਸ਼ੀ MCQ ਪ੍ਰਗਤੀ ਸਖ਼ਤੀ ਨਾਲ ਤੁਹਾਡੇ ਨਿੱਜੀ ਖਾਤੇ ਤੱਕ ਸੀਮਤ ਹਨ।',
    signInButton: 'Google ਨਾਲ ਸਾਈਨ ਇਨ ਕਰੋ',
    workspaceEyebrow: 'ਨਿੱਜੀ ਚੈਂਬਰ ਵਰਕਸਪੇਸ · ਨਿੱਜੀ ਸਿੰਕ',
    notebookHeading: '{name} ਦੀ ਚੈਂਬਰ ਨੋਟਬੁੱਕ',
    advocateFallback: 'ਵਕੀਲ',
    progressLine: '{email} · ਮੂਲ ਪਾਠ ਪ੍ਰਗਤੀ: {completed} / {total} ਪੂਰੇ',
    curriculumHeading: 'ਮੂਲ ਪਾਠਕ੍ਰਮ ਪ੍ਰਗਤੀ (ਸਾਰੀਆਂ ਭਾਸ਼ਾਵਾਂ ਵਿੱਚ ਸਾਂਝੀ)',
    moduleLabel: 'ਮੋਡੀਊਲ 0{number}',
    completedMcq: 'ਪੂਰਾ · MCQ {score}/{total}',
    inProgress: 'ਜਾਰੀ ਹੈ',
    researchEyebrow: 'ਫੇਜ਼ 07 · ਸਟੀਕ ਹਵਾਲਾ ਕਾਰਡ ਅਤੇ ਪ੍ਰਸਾਰ ਚੇਤਾਵਨੀਆਂ',
    researchHeading: 'ਨਿੱਜੀ ਖੋਜ ਹਵਾਲਾ ਕਾਰਡ ({count})',
    researchIntro: 'ਨਿਆਂਇਕ ਫ਼ੈਸਲੇ ਤੁਹਾਡੀਆਂ ਨਿੱਜੀ ਅਧਿਐਨ ਟਿੱਪਣੀਆਂ ਤੋਂ ਸਖ਼ਤੀ ਨਾਲ ਵੱਖ ਰੱਖੇ ਜਾਂਦੇ ਹਨ। ਵਾਪਸ ਲਏ ਜਾਂ ਗੁਪਤ ਸਰੋਤ ਆਪਣੇ ਆਪ ਨਿਸ਼ਾਨਬੱਧ ਹੋ ਕੇ ਕੱਚੇ ਨਿਰਯਾਤ ਤੋਂ ਰੋਕੇ ਜਾਂਦੇ ਹਨ।',
    exportFormatAria: 'ਹਵਾਲਾ ਨਿਰਯਾਤ ਫਾਰਮੈਟ',
    markdownOption: 'ਮਾਰਕਡਾਊਨ (.md)',
    plainTextOption: 'ਸਾਦਾ ਪਾਠ (.txt)',
    exportButton: 'ਪਾਬੰਦੀਸ਼ੁਦਾ ਹਵਾਲੇ ਨਿਰਯਾਤ ਕਰੋ',
    browsePrecedents: 'ਮਿਸਾਲ ਲਾਇਬ੍ਰੇਰੀ ਵੇਖੋ',
    closeExportPreview: 'ਨਿਰਯਾਤ ਝਲਕ ਬੰਦ ਕਰੋ',
    exportPreviewAria: 'ਨੋਟਬੁੱਕ ਨਿਰਯਾਤ ਝਲਕ',
    noCardsBefore: 'ਅਜੇ ਕੋਈ ਸਟੀਕ ਖੋਜ ਕਾਰਡ ਸੰਭਾਲਿਆ ਨਹੀਂ ਗਿਆ। ਖੋਲ੍ਹੋ',
    noCardsLink: 'ਮਿਸਾਲ ਲਾਇਬ੍ਰੇਰੀ ਅਤੇ ਹਵਾਲਾ ਨਿਰੀਖਕ',
    noCardsAfter: 'ਤਾਂ ਜੋ ਪਾਠ ਸਥਾਨਾਂ ਅਤੇ ਪਹੁੰਚ ਮਿਤੀਆਂ ਸਮੇਤ ਢਾਂਚਾਬੱਧ ਪ੍ਰਸਤਾਵ ਸੰਭਾਲੇ ਜਾ ਸਕਣ।',
    locatorLine: 'ਸਥਾਨ: {locator} · ਸੰਸਕਰਣ {version} · ਪਹੁੰਚ {date}',
    deleteCardAria: 'ਖੋਜ ਕਾਰਡ ਮਿਟਾਓ {title}',
    withdrawnAlert: 'ਵਾਪਸ ਲਿਆ ਸਰੋਤ ਚੇਤਾਵਨੀ:',
    restrictedAlert: 'ਪਾਬੰਦੀਸ਼ੁਦਾ / ਸੰਪਾਦਿਤ ਸਰੋਤ:',
    correctionAlert: 'ਅਧਿਐਨ ਸੁਧਾਰ ਨੋਟਿਸ:',
    propositionHeading: 'ਨਿਆਂਇਕ ਪ੍ਰਸਤਾਵ (ਤਸਦੀਕਸ਼ੁਦਾ ਸਰੋਤ ਪਾਠ)',
    learnerCommentHeading: 'ਸਿਖਿਆਰਥੀ ਟਿੱਪਣੀ (ਅਦਾਲਤੀ ਫ਼ੈਸਲੇ ਤੋਂ ਸਖ਼ਤੀ ਨਾਲ ਵੱਖ)',
    editComment: 'ਟਿੱਪਣੀ ਸੋਧੋ',
    saveComment: 'ਟਿੱਪਣੀ ਸੰਭਾਲੋ',
    cancel: 'ਰੱਦ ਕਰੋ',
    noComment: 'ਅਜੇ ਕੋਈ ਨਿੱਜੀ ਅਧਿਐਨ ਨੋਟ ਨਹੀਂ ਜੋੜਿਆ ਗਿਆ।',
    verifySource: 'ਅਧਿਕਾਰਤ ਸਰੋਤ URL ਤਸਦੀਕ ਕਰੋ',
    addNoteHeading: 'ਨਿੱਜੀ ਚੈਂਬਰ ਨੋਟ ਜੋੜੋ',
    titleLabel: 'ਸਿਰਲੇਖ',
    titlePlaceholder: 'ਉਦਾਹਰਨ: ਸੁਨਾਮ ਅਦਾਲਤ ਜ਼ਮਾਨਤ ਬਾਂਡ ਚੈੱਕਲਿਸਟ',
    categoryLabel: 'ਫੋਲਡਰ ਸ਼੍ਰੇਣੀ',
    categoryNote: 'ਚੈਂਬਰ ਨੋਟ',
    categoryBookmark: 'ਕੇਸ / ਕਾਨੂੰਨ ਬੁੱਕਮਾਰਕ',
    categoryDraft: 'ਪਲੀਡਿੰਗ ਡਰਾਫਟ',
    categoryChecklist: 'ਅਦਾਲਤੀ ਪ੍ਰਕਿਰਿਆ ਚੈੱਕਲਿਸਟ',
    detailsLabel: 'ਵੇਰਵੇ',
    detailsPlaceholder: 'ਸੁਣਵਾਈ ਯਾਦ-ਪੱਤਰ, ਜਿਰ੍ਹਾ ਸਵਾਲ ਜਾਂ ਧਾਰਾ ਨੋਟ ਲਿਖੋ...',
    saving: 'ਸੰਭਾਲਿਆ ਜਾ ਰਿਹਾ ਹੈ...',
    saveNote: 'ਨਿੱਜੀ ਨੋਟ ਸੰਭਾਲੋ',
    savedHeading: 'ਸੰਭਾਲੇ ਬ੍ਰੀਫ, ਡਰਾਫਟ ਅਤੇ ਬੁੱਕਮਾਰਕ ({count})',
    filterAll: 'ਸਭ',
    filterNote: 'ਨੋਟ',
    filterBookmark: 'ਬੁੱਕਮਾਰਕ',
    filterDraft: 'ਡਰਾਫਟ',
    filterChecklist: 'ਚੈੱਕਲਿਸਟ',
    noEntries: 'ਇਸ ਫੋਲਡਰ ਵਿੱਚ ਅਜੇ ਕੋਈ ਸੰਭਾਲੀ ਐਂਟਰੀ ਨਹੀਂ। ਫੌਜਦਾਰੀ ਰੋਡਮੈਪ ਤੋਂ ਚੈੱਕਲਿਸਟਾਂ, ਡਰਾਫਟਿੰਗ ਲੈਬ ਤੋਂ ਡਰਾਫਟ ਸੰਭਾਲੋ, ਜਾਂ ਖੱਬੇ ਪਾਸੇ ਨੋਟ ਬਣਾਓ।',
    deleteNoteAria: 'ਮਿਟਾਓ {title}',
  },
  // TODO(Sim review): PA precedent-inspector draft translations,
  // infra-i18n-residual7 2026-12-26. Not approved; checklist/result
  // data unchanged.
  precedentInspector: {
    sectionAria: 'ਮਿਸਾਲ ਅਤੇ ਨਿਊਟਰਲ ਹਵਾਲਾ ਨਿਰੀਖਕ',
    eyebrow: 'ਪੜਾਅ 05 · ਮਿਸਾਲ ਅਤੇ ਹਵਾਲਾ ਨਿਰੀਖਣ ਵਰਕਬੈਂਚ (M10)',
    heading: 'ਨਿਊਟਰਲ ਹਵਾਲਾ ਫਾਰਮੈਟ ਪ੍ਰਮਾਣਕ ਅਤੇ ਅਦਾਲਤੀ ਤਸਦੀਕ ਚੈੱਕਲਿਸਟ',
    introBefore: 'ਭਾਰਤੀ ਨਿਊਟਰਲ ਹਵਾਲੇ ਦੀ ਬਣਤਰ ਦੀ ਜਾਂਚ ਕਰੋ (',
    introBetween: ' ਜਾਂ ',
    introAfter:
      ') ਅਤੇ ਅਦਾਲਤ ਵਿੱਚ ਕੋਈ ਵੀ ਮਿਸਾਲ ਪੇਸ਼ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ 6-ਨੁਕਤੀ ਵਕੀਲ ਤਸਦੀਕ ਪ੍ਰੋਟੋਕੋਲ ਪੂਰਾ ਕਰੋ। ਫਾਰਮੈਟ ਦੀ ਪਛਾਣ ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਨਹੀਂ ਹੈ। ਹੱਥੀਂ ਜਾਂਚਾਂ ਬੰਧਨਕਾਰੀ ਅਧਿਕਾਰ ਜਾਂ ਬਾਅਦ ਦੇ ਵਿਵਹਾਰ ਨੂੰ ਸਥਾਪਤ ਨਹੀਂ ਕਰਦੀਆਂ।',
    checklistCount: 'ਚੈੱਕਲਿਸਟ: {completed}/{total} ਜਾਂਚੀਆਂ',
    libraryLink: 'ਮਿਸਾਲ ਲਾਇਬ੍ਰੇਰੀ ਅਤੇ ਸਰੋਤ ਰਜਿਸਟਰੀ',
    inputAria: 'ਜਾਂਚ ਲਈ ਭਾਰਤੀ ਨਿਊਟਰਲ ਹਵਾਲਾ ਜਾਂ ਲਾਅ ਰਿਪੋਰਟਰ ਹਵਾਲਾ ਦਾਖਲ ਕਰੋ',
    inputPlaceholder:
      'ਉਦਾਹਰਣ ਵਜੋਂ, 2024:INSC:0001 ਜਾਂ 2025:PHHC:000123 ਜਾਂ 2024 (2) RCR (Criminal) 100',
    inspectButton: 'ਹਵਾਲਾ ਫਾਰਮੈਟ ਜਾਂਚੋ',
    yearLabel: 'ਸਾਲ {year}',
    verifyLive: '{portal} ਉੱਤੇ ਲਾਈਵ ਤਸਦੀਕ ਕਰੋ',
    protocolHeading: '6-ਨੁਕਤੀ ਅਦਾਲਤੀ ਮਿਸਾਲ ਤਿਆਰੀ ਪ੍ਰੋਟੋਕੋਲ',
    inspectFirstHint:
      'ਹੱਥੀਂ ਜਾਂਚਾਂ ਦਰਜ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਪਛਾਣਿਆ ਹਵਾਲਾ ਫਾਰਮੈਟ ਜਾਂਚੋ।',
    basisLabel: 'ਅਧਾਰ: {basis}',
  },
  // TODO(Sim review): PA public-court-status draft translations,
  // infra-i18n-residual8 2026-12-26. Not approved; adapter record
  // data unchanged.
  publicCourtStatus: {
    connectorHealthy: 'ਕਨੈਕਟਰ ਸਿਹਤਮੰਦ',
    circuitOpen: 'ਸਰਕਟ ਖੁੱਲ੍ਹਾ (ਰੁਕਿਆ ਹੋਇਆ)',
    healthLabel: 'ਸਿਹਤ: {status}',
    manualLinkDesk: 'ਹੱਥੀਂ ਲਿੰਕ ਡੈਸਕ',
    manifestStaging: 'ਮੈਨੀਫੈਸਟ ਸਟੇਜਿੰਗ',
    officialFeed: 'ਅਧਿਕਾਰਤ ਫੀਡ',
    reviewedPublished: 'ਸਮੀਖਿਆ ਕੀਤੇ ਪ੍ਰਕਾਸ਼ਿਤ',
    lastCheck: 'ਆਖਰੀ ਜਾਂਚ',
    filterArchive: 'ਆਰਕਾਈਵ ਫਿਲਟਰ ਕਰੋ →',
  },
  // TODO(Sim review): PA read-aloud draft translations,
  // infra-i18n-residual9 2026-12-26. Not approved; narration segment
  // text unchanged.
  readAloud: {
    defaultLabel: 'ਉੱਚੀ ਪੜ੍ਹੋ',
    controlsAria: '{label} ਨਿਯੰਤਰਣ (ਸਿਰਫ਼ ਸਥਾਨਕ ਬ੍ਰਾਊਜ਼ਰ ਬੋਲੀ)',
    play: 'ਚਲਾਓ',
    resume: 'ਮੁੜ ਚਲਾਓ',
    pause: 'ਰੋਕੋ',
    stop: 'ਬੰਦ ਕਰੋ',
    speed: 'ਰਫ਼ਤਾਰ',
    rateAria: 'ਉੱਚੀ ਪੜ੍ਹਨ ਦੀ ਬੋਲੀ ਰਫ਼ਤਾਰ',
    playAria: '{label} ਚਲਾਓ',
    resumeAria: '{label} ਮੁੜ ਚਲਾਓ',
    pauseAria: '{label} ਰੋਕੋ',
    stopAria: '{label} ਬੰਦ ਕਰੋ',
    statusReady: 'ਸਥਾਨਕ ਉੱਚੀ ਪੜ੍ਹਨ ਲਈ ਤਿਆਰ।',
    statusStoppedSelection: 'ਚੋਣ ਬਦਲਣ ਕਾਰਨ ਉੱਚੀ ਪੜ੍ਹਨਾ ਬੰਦ ਹੋ ਗਿਆ।',
    statusUnavailable:
      'ਉੱਚੀ ਪੜ੍ਹਨਾ ਉਪਲਬਧ ਨਹੀਂ: ਇਹ ਬ੍ਰਾਊਜ਼ਰ ਸਥਾਨਕ speechSynthesis ਦਾ ਸਮਰਥਨ ਨਹੀਂ ਕਰਦਾ। ਪਾਠ ਸਕਰੀਨ ਉੱਤੇ ਪੜ੍ਹਿਆ ਜਾ ਸਕਦਾ ਹੈ।',
    statusResumed: 'ਸਥਾਨਕ ਉੱਚੀ ਪੜ੍ਹਨਾ ਮੁੜ ਚਾਲੂ ਹੋਇਆ।',
    statusNoScript: 'ਕੋਈ ਬਿਰਤਾਂਤ ਸਕ੍ਰਿਪਟ ਨਹੀਂ ਚੁਣੀ ਗਈ।',
    statusFinished: 'ਸਥਾਨਕ ਉੱਚੀ ਪੜ੍ਹਨਾ ਖਤਮ ਹੋਇਆ।',
    statusError:
      'ਇਸ ਡਿਵਾਈਸ ਉੱਤੇ ਸਥਾਨਕ ਉੱਚੀ ਪੜ੍ਹਨਾ ਨਹੀਂ ਚੱਲ ਸਕਿਆ। ਪਾਠ ਸਕਰੀਨ ਉੱਤੇ ਪੜ੍ਹਿਆ ਜਾ ਸਕਦਾ ਹੈ।',
    statusPlaying:
      'ਬ੍ਰਾਊਜ਼ਰ speechSynthesis ਰਾਹੀਂ {rate}x ਰਫ਼ਤਾਰ ਨਾਲ ਸਥਾਨਕ ਉੱਚੀ ਪੜ੍ਹਨਾ ਚੱਲ ਰਿਹਾ ਹੈ (ਕੋਈ ਬਾਹਰੀ TTS ਨਹੀਂ)।',
    statusPaused: 'ਸਥਾਨਕ ਉੱਚੀ ਪੜ੍ਹਨਾ ਰੁਕਿਆ ਹੋਇਆ ਹੈ।',
    statusStopped: 'ਸਥਾਨਕ ਉੱਚੀ ਪੜ੍ਹਨਾ ਬੰਦ ਹੋ ਗਿਆ।',
    fallback:
      'ਇਸ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ ਉੱਚੀ ਪੜ੍ਹਨਾ ਉਪਲਬਧ ਨਹੀਂ (ਸਥਾਨਕ speechSynthesis ਸਮਰਥਿਤ ਨਹੀਂ)। ਕਿਰਪਾ ਕਰਕੇ ਸਕਰੀਨ ਉੱਤੇ ਪਾਠ ਪੜ੍ਹੋ।',
    // TODO(Sim review): PA caller-label drafts, infra-i18n-residual10
    // 2026-12-26. Not approved.
    stageLabel: 'ਪੜਾਅ ਸੁਣੋ (ਸਥਾਨਕ)',
    selectedNarrationLabel: 'ਚੁਣਿਆ ਬਿਰਤਾਂਤ',
    socraticPromptLabel: 'ਸੁਕਰਾਤੀ ਸਵਾਲ',
    readTermLabel: '{term} ਪੜ੍ਹੋ',
  },
  // TODO(Sim review): PA advanced-practice widget drafts,
  // infra-i18n-residual11 2026-12-26. Not approved.
  advancedPracticeWidgets: {
    practisedUndo: 'ਅਭਿਆਸ ਕੀਤਾ ✓ — ਵਾਪਸ ਲਓ',
    markPractised: 'ਅਭਿਆਸ ਕੀਤਾ ਨਿਸ਼ਾਨ ਲਗਾਓ',
    markedSuffix: 'ਅਭਿਆਸ ਇਸ ਡਿਵਾਈਸ ਉੱਤੇ ਨਿਸ਼ਾਨ ਕੀਤੇ ਗਏ',
    clearHistory: 'ਡਿਵਾਈਸ ਇਤਿਹਾਸ ਸਾਫ਼ ਕਰੋ',
    progressPrivacyNote:
      'ਸਿਰਫ਼ ਵਿਕਲਪਿਕ ਗੁਮਨਾਮ ਅਭਿਆਸ ID। ਸਾਂਝੀ ਡਿਵਾਈਸ ਦਾ ਇਤਿਹਾਸ, ਖਾਤਾ ਤਰੱਕੀ ਅਤੇ ਮਾਲਕ ਸਵੀਕ੍ਰਿਤੀ ਤੋਂ ਵੱਖਰਾ। ਕੋਈ ਜਵਾਬ ਜਾਂ ਕੇਸ ਫਾਈਲਾਂ ਨਹੀਂ ਸੰਭਾਲੀਆਂ ਜਾਂਦੀਆਂ।',
    storageUnavailable: 'ਡਿਵਾਈਸ ਸਟੋਰੇਜ ਉਪਲਬਧ ਨਹੀਂ।',
    clearHistoryError: 'ਡਿਵਾਈਸ ਇਤਿਹਾਸ ਸਾਫ਼ ਨਹੀਂ ਹੋ ਸਕਿਆ।',
    timerTitle: 'ਨਿੱਜੀ ਡਿਵਾਈਸ ਅਧਿਐਨ ਟਾਈਮਰ',
    optIn: 'ਸ਼ਾਮਲ ਹੋਵੋ',
    today: 'ਅੱਜ',
    last7Days: 'ਪਿਛਲੇ 7 ਦਿਨ',
    streak: 'ਲਗਾਤਾਰ ਲੜੀ',
    streakDays: '{count} ਦਿਨ',
    timerNote:
      '15-ਸਕਿੰਟ ਅੰਤਰਾਲਾਂ ਵਿੱਚ ਅਨੁਮਾਨਿਤ ਸਰਗਰਮ ਅਭਿਆਸ ਸਮਾਂ; IST ਕੈਲੰਡਰ। ਸਿਰਫ਼ ਫੋਕਸ ਕੀਤੇ ਪੜਾਅ/ਅਧਿਆਇ ਪੰਨਿਆਂ ਉੱਤੇ ਗੱਲਬਾਤ ਤੋਂ ਬਾਅਦ ਗਿਣਦਾ ਹੈ, ਨਿਸ਼ਕਿਰਿਆਤਾ ਤੋਂ ਬਾਅਦ ਰੁਕਦਾ ਹੈ, ਓਵਰਲੈਪਿੰਗ ਬਕਟਾਂ ਦੀ ਦੁਹਰੀ ਗਿਣਤੀ ਰੋਕਦਾ ਹੈ। ਪਿਛਲੇ 35 ਦਿਨ, ਸਿਰਫ਼ ਇਹ ਡਿਵਾਈਸ। ਕੋਈ ਖਾਤਾ ਸਿੰਕ ਜਾਂ ਰਿਮੋਟ ਵਿਸ਼ਲੇਸ਼ਣ ਨਹੀਂ।',
    clearTimer: 'ਟਾਈਮਰ ਸਾਫ਼ ਕਰੋ ਅਤੇ ਬੰਦ ਕਰੋ',
    clearTimerError: 'ਡਿਵਾਈਸ ਸਮਾਂ ਸਾਫ਼ ਨਹੀਂ ਹੋ ਸਕਿਆ',
    timerNotRecordedError: 'ਡਿਵਾਈਸ ਸਟੋਰੇਜ ਉਪਲਬਧ ਨਹੀਂ। ਸਮਾਂ ਦਰਜ ਨਹੀਂ ਹੋਇਆ।',
  },
  // TODO(Sim review): PA evidence learning bench drafts,
  // infra-i18n-residual12 2026-12-26. Not approved.
  evidenceLearningBench: {
    imageAlt:
      'ਗੁਮਨਾਮ ਸਬੂਤ ਡੱਬਿਆਂ ਅਤੇ ਮੋਹਰ ਜਾਂਚ ਨੋਟਾਂ ਵਾਲੇ ਫੋਰੈਂਸਿਕ ਕਾਰਜ-ਮੇਜ਼ ਦਾ ਸਿੱਖਿਆਤਮਕ ਚਿੱਤਰ।',
    figureCaption:
      'ਕਾਲਪਨਿਕ ਸਬੂਤ ਸਥਿਤੀ · ਮੂਲ ਅਕੈਡਮੀ ਸਿੱਖਿਆਤਮਕ ਚਿੱਤਰ (CLPA-IND-003)। ਕੋਈ ਅਸਲ ਕੇਸ ਪ੍ਰਦਰਸ਼ਨੀ ਨਹੀਂ।',
    habitNote:
      'ਇੱਕ ਲਾਭਦਾਇਕ ਆਦਤ: ਜੋ ਤੁਸੀਂ ਕਿਸੇ ਪ੍ਰਦਰਸ਼ਨੀ ਵਿੱਚ ਦੇਖ ਸਕਦੇ ਹੋ, ਉਸ ਨੂੰ ਕਿਸੇ ਦੇ ਦੋਸ਼ ਅਤੇ ਜੋ ਅਜੇ ਜਾਂਚ ਮੰਗਦਾ ਹੈ, ਉਸ ਤੋਂ ਵੱਖ ਕਰੋ।',
    title: 'ਸਬੂਤ ਦੀ ਜਾਂਚ ਦਾ ਅਭਿਆਸ',
    intro:
      'ਚਾਰ ਜੁੜੇ ਅਧਿਐਨ ਕੰਮਾਂ ਨਾਲ ਇੱਕ ਕਾਲਪਨਿਕ ਫਾਈਲ ਵਿੱਚੋਂ ਲੰਘੋ। ਇਹ ਇੱਕ ਸਿੱਖਣ ਜਾਂਚ-ਸੂਚੀ ਹੈ, ਕੋਈ ਕਾਨੂੰਨੀ ਕ੍ਰਮ ਜਾਂ ਪ੍ਰਮਾਣਿਤ ਸਥਾਨਕ ਅਦਾਲਤੀ ਪ੍ਰਕਿਰਿਆ ਨਹੀਂ।',
    step1Title: 'ਰਿਕਾਰਡ ਦੀ ਪਛਾਣ ਕਰੋ',
    step1Question: 'ਕਿਸ ਦਸਤਾਵੇਜ਼ ਜਾਂ ਪ੍ਰਦਰਸ਼ਨੀ ਉੱਤੇ ਭਰੋਸਾ ਕੀਤਾ ਜਾ ਰਿਹਾ ਹੈ, ਅਤੇ ਕੀ ਗੁੰਮ ਹੈ?',
    step2Title: 'ਬਿਆਨਾਂ ਦੀ ਤੁਲਨਾ ਕਰੋ',
    step2Question: 'ਕੀ ਕਾਲਪਨਿਕ FIR, ਬਿਆਨ ਅਤੇ ਹੋਰ ਰਿਕਾਰਡ ਸਹਿਮਤ ਹਨ? ਸਹੀ ਅੰਤਰ ਨਿਸ਼ਾਨ ਲਗਾਓ।',
    step3Title: 'ਲਾਗੂ ਕਾਨੂੰਨ ਦੀ ਜਾਂਚ ਕਰੋ',
    step3Question: 'ਸਿੱਟਾ ਕੱਢਣ ਤੋਂ ਪਹਿਲਾਂ ਕਿਹੜਾ ਕਾਨੂੰਨ, ਸੰਸਕਰਣ ਅਤੇ ਸਰੋਤ ਜਾਂਚਣਾ ਜ਼ਰੂਰੀ ਹੈ?',
    step4Title: 'ਬਹਿਸ ਦਾ ਅਭਿਆਸ ਕਰੋ',
    step4Question: 'ਕੀ ਤੁਸੀਂ ਕਾਲਪਨਿਕ ਸੁਣਵਾਈ ਵਿੱਚ ਰਿਕਾਰਡ, ਇਸ ਦੀਆਂ ਸੀਮਾਵਾਂ ਅਤੇ ਅਣਸੁਲਝੇ ਸਵਾਲ ਸਮਝਾ ਸਕਦੇ ਹੋ?',
    footerNote:
      'ਸਿਰਫ਼ ਅਧਿਐਨ · ਸਾਰੇ ਜੁੜੇ ਦ੍ਰਿਸ਼ ਡਰਾਫਟ ਹਨ; ਵਿਹਾਰਕ ਭਰੋਸੇ ਤੋਂ ਪਹਿਲਾਂ ਸਮੀਖਿਆ ਕੀਤੇ ਅਧਿਕਾਰਤ ਸਰੋਤ ਵਰਤੋ।',
  },
};

const HI_STRINGS: UiStrings = {
  brandTitle: 'Criminal Law Practice Academy',
  tagline: 'कानून सीखें। न्यायालयों को समझें। स्वतंत्र वकालत करें।',
  credit: 'Developed by Shergill',
  nav: {
    home: 'मुख्य पृष्ठ',
    explore: 'देखें',
    criminalPractice: 'आपराधिक अभ्यास',
    criminalStatutes: 'आपराधिक संहिताएँ',
    evidenceAcademy: 'साक्ष्य अकादमी',
    judgments: 'निर्णय',
    practicalTraining: 'व्यावहारिक प्रशिक्षण',
    terminology: 'विधिक शब्दावली',
    savedMaterials: 'सहेजी सामग्री',
    myLearning: 'मेरा अध्ययन',
    settings: 'सेटिंग्स',
    search: 'खोजें',
    designSystem: 'डिज़ाइन सिस्टम',
    practice: 'अभ्यास',
    roadmap: 'रोडमैप',
    notebook: 'नोटबुक',
    caseRoadmap: 'केस रोडमैप (00–17)',
    developmentRoadmap: '65-चरण रोडमैप',
    advancedPractice: 'उन्नत अभ्यास 20–30',
    practiceHub: 'अभ्यास हब एवं खोज',
    specialStatutes: '18 विशेष क़ानून',
    judgmentSearch: 'निर्णय खोज',
    precedentIntelligence: 'पूर्वनिर्णय इंटेलिजेंस',
    judgmentsArchive: 'निर्णय अभिलेखागार',
    precedentsSources: 'पूर्वनिर्णय एवं स्रोत',
    legalUpdates: 'कानूनी अपडेट',
    digestsBilingual: 'डाइजेस्ट एवं द्विभाषी',
    practiceLab: 'पंजाब अभ्यास लैब',
    draftingStudio: 'ड्राफ्टिंग स्टूडियो',
    advocateDiary: 'अधिवक्ता डायरी',
    chamberFolders: 'चैंबर एवं फ़ोल्डर',
    courtroomSimulator: 'न्यायालय सिम्युलेटर',
    firEvidence: 'FIR व साक्ष्य',
    alertsWorkflows: 'अलर्ट एवं वर्कफ़्लो',
    practiceTutor: 'अभ्यास ट्यूटर एवं विश्लेषण',
    verificationAudit: 'सत्यापन ऑडिट',
    releaseReadiness: 'रिलीज़ तत्परता',
    noticesPrivacy: 'सूचनाएँ एवं गोपनीयता',
  },
  themes: {
    classical: 'क्लासिकल लाइट',
    imperial: 'इंपीरियल डार्क',
    reading: 'एकाग्र पठन मोड',
  },
  actions: {
    startLearning: 'अध्ययन शुरू करें',
    explorePractice: 'आपराधिक अभ्यास देखें',
    searchPlaceholder: 'शब्दावली, हिन्दी, धारा या प्रश्न खोजें...',
    signIn: 'साइन इन',
    signOut: 'साइन आउट',
    pauseMotion: 'तराज़ू की गति रोकें',
    resumeMotion: 'तराज़ू की गति चलाएँ',
    back: 'वापस',
    upToParent: 'मूल निर्देशिका पर जाएँ',
    showSection: 'भाग देखें',
    hideSection: 'भाग छिपाएँ',
  },
  navMobile: {
    criminalPracticeModules: 'आपराधिक अभ्यास मॉड्यूल (00–10)',
    caseRoadmap: 'आपराधिक केस रोडमैप (00–17)',
    developmentRoadmap: '65-चरण विकास रोडमैप',
    advancedPractice: 'उन्नत पंजाब अभ्यास · चरण 20–30',
    displaySettings: 'डिस्प्ले मोड, भाषा एवं मोशन सेटिंग्स',
    practiceHub: 'एकीकृत खोज एवं विषय हब (चरण 50–51)',
    statuteComparison: 'IPC/BNS · CrPC/BNSS · IEA/BSA तुलना',
    specialStatutes: 'विशेष आपराधिक क़ानून (18 विषय)',
    judgmentSearch: 'निर्णय एवं उद्धरण खोज',
    precedentIntelligence: 'पूर्वनिर्णय इंटेलिजेंस (चरण 43)',
    dailyJudgments: 'दैनिक निर्णय एवं आधिकारिक न्यायालय पोर्टल',
    judgmentsArchive: 'निर्णय डाइजेस्ट अभिलेखागार',
    precedentsSources: 'पूर्वनिर्णय पुस्तकालय, उद्धरण निरीक्षण एवं स्रोत',
    legalUpdates: 'पंजाब कानूनी अपडेट (चरण 46)',
    digestsBilingual: 'कानूनी डाइजेस्ट एवं पंजाबी-अंग्रेज़ी हब (चरण 47–48)',
    terminology: 'बहुभाषी विधिक शब्दावली',
    practiceLab: 'पंजाब अभ्यास लैब (ट्रैकर, ड्राफ्टिंग एवं न्यायालय)',
    draftingStudio: 'बुद्धिमान कानूनी ड्राफ्टिंग स्टूडियो (चरण 56)',
    advocateDiary: 'डिजिटल अधिवक्ता डायरी (चरण 57)',
    chamberFolders: 'चैंबर, फ़ोल्डर एवं स्तर (चरण 45/61/64)',
    courtroomSimulator: 'वर्चुअल न्यायालय सिम्युलेटर (चरण 60)',
    evidenceWorkbench: 'साक्ष्य वर्कबेंच (BSA 2023 व IEA 1872)',
    firEvidence: 'FIR व साक्ष्य विश्लेषण (चरण 58–59)',
    alertsWorkflows: 'उद्धरण अलर्ट एवं न्यायालय वर्कफ़्लो (चरण 44 व 62)',
    practiceTutor: 'अभ्यास ट्यूटर एवं अध्ययन विश्लेषण (चरण 63 व 52)',
    verificationAudit: 'सत्यापन ऑडिट एवं संपादकीय कतार (चरण 53 व 54)',
    releaseReadiness: 'रिलीज़ तत्परता गेट (चरण 55 व 65)',
    designSystem: 'रोमन डिज़ाइन सिस्टम संदर्भ',
    noticesPrivacy: 'शैक्षणिक उपयोग, गोपनीयता एवं अभिगम्यता',
  },
  chrome: {
    ownerStudio: 'स्वामी स्टूडियो',
    ownerAdminStudio: 'स्वामी प्रशासन स्टूडियो',
    account: 'खाता',
    advocateLearner: 'अधिवक्ता शिक्षार्थी',
    savedNotebook: 'सहेजी सामग्री एवं नोटबुक',
    appearanceSettings: 'रूप एवं पठन सेटिंग्स',
    exploreAcademy: 'अकादमी देखें',
    exploreAcademySub: 'मुख्य अकादमी, शोध, अभ्यास एवं शासन',
    closeExploreDrawer: 'देखें मेनू बंद करें',
    saved: 'सहेजा',
    learning: 'अध्ययन',
    navigation: 'नेविगेशन',
    expandSidebar: 'साइडबार नेविगेशन खोलें',
    collapseSidebar: 'साइडबार नेविगेशन बंद करें',
    openGlobalSearch: 'अकादमी की एकीकृत खोज खोलें',
    toggleExploreDrawer: 'अकादमी देखें मेनू खोलें/बंद करें',
    primaryNavAria: 'प्राथमिक हेडर नेविगेशन',
    skipToContent: 'मुख्य सामग्री पर जाएं',
    academyDirectoryNavAria: 'अकादमी निर्देशिका नेविगेशन',
    sidebarNavAria: 'साइडबार प्राथमिक नेविगेशन',
    exploreGroupsAria: 'अकादमी नेविगेशन समूह देखें',
    mobileNavAria: 'मोबाइल निचला नेविगेशन',
    brandHomeAria: 'CLPA Criminal Law Practice Academy — मुख्य पृष्ठ',
  },
  // TODO(Sim review): new HI footer/aria translations, i18n audit 2026-12-24.
  footer: {
    noticeHeading: 'शैक्षणिक उद्देश्य एवं असंबद्धता सूचना:',
    noticeBody:
      'आपराधिक विधि अभ्यास अकादमी भारतीय विधि छात्रों, नए अधिवक्ताओं और शोधकर्ताओं के लिए व्यावहारिक विधिक शिक्षा प्रदान करती है। पंजाब और पूरे भारत में स्थानीय न्यायालय प्रक्रियाएँ भिन्न हो सकती हैं तथा आधिकारिक अधिनियमों और न्यायालय आदेशों से स्वतंत्र सत्यापन आवश्यक है। इस मंच के उपयोग से अधिवक्ता–मुवक्किल संबंध स्थापित नहीं होता। यह अकादमी एक स्वतंत्र पहल है और किसी न्यायालय, बार काउंसिल या सरकारी संस्था से आधिकारिक रूप से संबद्ध नहीं है।',
    focusLine:
      'पूरे भारत में व्यावहारिक आपराधिक मुकदमा प्रशिक्षण, विशेष रूप से पंजाब, संगरूर जिला न्यायालयों, सुनाम कोर्ट कॉम्प्लेक्स और पंजाब एवं हरियाणा उच्च न्यायालय, चंडीगढ़ पर ध्यान।',
    navGovernanceHeading: 'नेविगेशन एवं शासन',
    practiceModulesLink: 'अभ्यास मॉड्यूल (00–04)',
    caseRoadmapLink: 'आपराधिक केस रोडमैप (00–17)',
    displaySettingsLink: 'डिस्प्ले एवं अभिगम्यता सेटिंग्स',
    dailyJudgmentsLink: 'दैनिक निर्णय पोर्टल',
    designSystemLink: 'डिज़ाइन सिस्टम एवं मीडिया रजिस्ट्री',
    legalNoticesLink: 'शैक्षणिक सूचना, गोपनीयता, शर्तें एवं अभिगम्यता',
    officialSourcesHeading: 'आधिकारिक विधिक स्रोत',
    feedbackLine:
      'फ़ीडबैक एवं विधिक सुधार रिपोर्ट: प्रमाणित शिक्षार्थी सत्रों के भीतर चैंबर नोटबुक और स्वामी समीक्षा कतार द्वारा उपलब्ध (कोई असंरचित तृतीय-पक्ष संपर्क विवरण नहीं दिखाया जाता)।',
  },
  courses: {
    practiceDirectories: 'अभ्यास निर्देशिकाएँ',
    canonicalCurriculum: 'मुख्य पाठ्यक्रम (मॉड्यूल 00–10)',
    eyebrow: 'निर्देशिका-प्रथम मुख्य पाठ्यक्रम · मॉड्यूल 00 से 10',
    title: 'आपराधिक विधि अभ्यास पाठ्यक्रम निर्देशिका',
    canonicalProgress: 'मुख्य प्रगति',
    lessons: 'पाठ',
    modulesActiveFree: 'मॉड्यूल सक्रिय · निःशुल्क शैक्षणिक पहुँच',
    jumpToSubject: 'विषय मॉड्यूल पर जाएँ:',
    filterPlaceholder: 'मॉड्यूल, क़ानून (BNSS, BSA, NDPS, NI Act) या पंजाबी शब्द से फ़िल्टर करें...',
    filterAria: 'मुख्य पाठ्यक्रम मॉड्यूल फ़िल्टर करें',
    trackFilterAria: 'मुकदमा ट्रैक के अनुसार पाठ्यक्रम फ़िल्टर करें',
    trackAll: 'सभी मॉड्यूल (00–10)',
    trackPreTrial: 'परिचय, FIR एवं ज़मानत (00–02)',
    trackSpecialProperty: 'NDPS, फोरेंसिक एवं सुपरदारी (03–05)',
    trackTrialEvidence: 'विचारण, BSA साक्ष्य एवं जिरह (06–08)',
    trackAppellate: 'अपीलें, क्वाशिंग एवं शिकायतें (09–10)',
    noMatchStatus: 'कोई मेल खाता मॉड्यूल नहीं मिला',
    noMatchTitle: 'आपके फ़िल्टर से कोई पाठ्यक्रम मॉड्यूल मेल नहीं खाता',
    noMatchBody: 'खोज शब्द साफ़ करें या पूरा मुख्य पाठ्यक्रम देखने के लिए सभी मॉड्यूल (00–10) पर वापस जाएँ।',
    roadmapAction: 'आपराधिक केस रोडमैप देखें (00–17)',
    module: 'मॉड्यूल',
    chapter: 'अध्याय',
    chapters: 'अध्याय',
    jurisdiction: 'क्षेत्राधिकार:',
    completed: 'पूर्ण',
    done: 'पूर्ण',
    overview: 'अवलोकन',
    start: 'शुरू करें',
    completedAria: 'पूर्ण',
    loadingModule: 'मॉड्यूल लोड हो रहा है…',
  },
  practiceHub: {
    phaseBadge: 'एकीकृत खोज एवं विषय हब',
    indexedRecords: 'सूचीबद्ध अभिलेख',
    domains: 'डोमेन',
    crossAcademyHeading: 'एकीकृत अकादमी खोज (अंग्रेज़ी · ਪੰਜਾਬੀ · धारा संख्या)',
    showing: 'दिखाए जा रहे हैं',
    of: 'में से',
    academyRecords: 'अकादमी अभिलेख',
    filteredToHub: '· सक्रिय विषय हब के अनुसार फ़िल्टर किया गया',
    clearFilters: 'फ़िल्टर साफ़ करें',
    searchSrLabel: 'सभी CLPAV4 मॉड्यूलों में खोजें',
    searchPlaceholder: 'खोजें जैसे 482, ज़मानत, BSA 63, 173, NDPS, संगरूर, चालान, जिरह...',
    quickQueries: 'त्वरित खोजें:',
    domainFilterAria: 'अकादमी डोमेन के अनुसार खोज परिणाम फ़िल्टर करें',
    all: 'सभी',
    noMatchBefore: 'वर्तमान फ़िल्टर के अंतर्गत कोई अकादमी अभिलेख',
    noMatchAfter: 'से मेल नहीं खाता।',
    noMatchHint: 'डोमेन या विषय हब फ़िल्टर साफ़ करें, या धारा संख्या (482, 173, 63, 23) अथवा गुरमुखी शब्द (ਜ਼ਮਾਨਤ, ਜਿਰਾਹ) से खोजें।',
    status: 'स्थिति:',
    openModule: 'मॉड्यूल खोलें',
    showingFirstBefore: 'पहले 16 दिखाए जा रहे हैं, कुल',
    showingFirstAfter: 'मेल खाते अभिलेख। ऊपर खोज या डोमेन से सीमित करें।',
    topicHubsHeading: '5 पंजाब आपराधिक अभ्यास विषय हब (संगरूर · सुनाम · पंजाब व हरियाणा उच्च न्यायालय)',
    topicHubsIntro: 'जुड़े क़ानून, नमूना निर्णय, पूर्वनिर्णय श्रृंखलाएँ, पंजाब अपडेट, पंजाबी-अंग्रेज़ी शब्दावली, ड्राफ्टिंग नमूने और न्यायालय अभ्यास देखने के लिए विषय हब चुनें।',
    linkedResources: 'जुड़े संसाधन',
    draftDemo: 'ड्राफ्ट · डेमो',
    viewingHub: 'हब देख रहे हैं',
    openTopicHub: 'विषय हब खोलें',
    filterSearch: 'खोज फ़िल्टर करें',
    activeTopicHub: 'सक्रिय विषय हब',
    compileStudyPack: 'अध्ययन पैक तैयार करें (फ़ाइलिंग हेतु तैयार नहीं)',
    launchPrimaryModule: 'प्राथमिक मॉड्यूल खोलें',
    verificationChecklistHeading: 'पंजाब अधिवक्ता सत्यापन चेकलिस्ट (अभ्यास मार्गदर्शन — विधिक सलाह नहीं)',
    linkedResourcesHeading: 'जुड़े एकीकृत अकादमी संसाधन',
    printableStudyPack: 'मुद्रण योग्य अध्ययन पैक:',
    printStudyPack: 'अध्ययन पैक छापें',
  },
  notices: {
    educationalHeading: 'शैक्षणिक उद्देश्य एवं संस्थागत स्वतंत्रता सूचना',
    educationalBody:
      'यह मंच व्यावहारिक विधिक शिक्षा प्रदान करता है। स्थानीय न्यायालय प्रक्रियाएँ भिन्न हो सकती हैं और आधिकारिक स्रोतों से स्वतंत्र सत्यापन आवश्यक है। इस मंच के उपयोग से अधिवक्ता–मुवक्किल संबंध स्थापित नहीं होता तथा यह अकादमी किसी न्यायालय या सरकारी प्राधिकरण से संबद्ध नहीं है।',
  },
  // TODO(Sim review): new HI grouped-search/home-aria translations, i18n aria residual 2026-12-25.
  groupedSearch: {
    sectionAria: 'समूहबद्ध निर्णय खोज (नमूना अभिलेख)',
    heading: 'समूहबद्ध निर्णय खोज — केवल नमूना अभिलेख',
    noBadgeNotice: 'कोई आधिकारिक-सत्यापित बैज नहीं दिखाया जाता: स्तर A की संख्या वर्तमान में 0 है।',
    searchLabel: 'नमूना निर्णय खोजें',
    searchPlaceholder: 'ज़मानत, क्वाशिंग, उद्धरण या CNR',
    searchButton: 'खोजें',
    searchingButton: 'खोजा जा रहा है…',
    searchFailedHeading: 'खोज असफल रही।',
    requestFailed: 'खोज अनुरोध असफल रहा। यह असफलता है, खाली परिणाम नहीं। कृपया पुनः प्रयास करें।',
    emptyStatus: 'इन नमूना अभिलेखों में कोई मेल खाता निर्णय नहीं मिला। खोज सफलतापूर्वक पूर्ण हुई।',
    levelLabel: 'स्तर',
    sampleRecord: 'नमूना अभिलेख',
  },
  homeAria: {
    draftLessonCompletion: 'ड्राफ्ट पाठ पूर्णता प्रतिशत',
    filterPracticeDirectories: 'उपलब्धता के अनुसार अभ्यास निर्देशिकाएँ फ़िल्टर करें',
    filterStatuteComparison: 'विधिक श्रेणी के अनुसार संविधि तुलना तालिका फ़िल्टर करें',
    scrollableReferenceTable: 'स्क्रॉल करने योग्य संदर्भ तालिका',
    filterTerminologyGlossary: 'पंजाब न्यायालय शब्दावली फ़िल्टर करें',
    // TODO(Sim review): HI residual-aria draft translations, monkey/residual-aria2 2026-12-25.
    filterCaseLifecyclePhases: 'मामले के जीवन-चक्र के चरण फ़िल्टर करें',
    compiledDraftPreview: 'तैयार ड्राफ्ट पूर्वावलोकन',
    aiChamberTools: 'AI चैंबर उपकरण',
    studyPathways: 'अध्ययन मार्ग',
  },
  // TODO(Sim review): HI home hero/cards draft translations, infra-i18n-residual 2026-12-25.
  homeHero: {
    eyebrow: 'क्रिमिनल लॉ प्रैक्टिस अकादमी · शेरगिल द्वारा विकसित',
    title: 'कानून सीखें। न्यायालयों को समझें। स्वतंत्र वकालत करें।',
    body: 'विधि छात्रों, कनिष्ठ अधिवक्ताओं और न्यायिक अभ्यर्थियों के लिए बनी एक स्वतंत्र भारतीय आपराधिक मुकदमा अकादमी — जो मूल अधिनियमों (BNS, BNSS, BSA के साथ 2024 से पहले के IPC, CrPC, IEA) को वास्तविक पुलिस थानों, संगरूर जिला न्यायालयों, सुनाम न्यायालय परिसर और पंजाब व हरियाणा उच्च न्यायालय की वास्तविक कार्यप्रणाली से जोड़ती है।',
    statLifecycleLabel: 'DDR से उच्च न्यायालय उपचारों तक आपराधिक केस जीवन-चक्र के चरण',
    statBoundaryLabel: 'BNS/BNSS/BSA बनाम IPC/CrPC/IEA सीमा (धारा 531 BNSS बचत)',
    statScriptsValue: '3 लिपियाँ',
    statScriptsLabel: 'अंग्रेज़ी, पंजाबी (गुरमुखी), हिंदी (देवनागरी) और द्विभाषी मोड',
    statProgressLabel: 'पूर्ण किए गए ड्राफ्ट अभ्यास पाठ (सत्र प्रगति · 0 सत्यापित)',
  },
  homeCards: {
    advancedTitle: 'उन्नत पंजाब आपराधिक प्रैक्टिस',
    advancedSub: 'पंजाब न्यायालय प्रैक्टिस कार्यस्थान',
    advancedBody: 'चरण 20–30 · न्यायालय कार्यालय, स्थानीय बोली, केस फ़ाइलें, ड्राफ्टिंग और जिरह · निजी प्रैक्टिस पूर्वावलोकन',
    advancedAction: 'उन्नत कार्यस्थान देखें',
    roadmapTitle: '65-चरण विकास रोडमैप',
    roadmapSub: 'अकादमी के 65 चरण',
    roadmapBody: 'शैक्षणिक कार्यस्थान, मूल इंजीनियरिंग आवश्यकताएँ, विधिक शोध उपकरण और काल्पनिक पेशेवर प्रशिक्षण खोजें। स्वीकृति अभी खुली है।',
    roadmapAction: 'रोडमैप और प्रशिक्षण वर्कबेंच खोलें',
    figureAlt: 'खुली पुस्तक, बँधी फ़ाइलों और कांस्य तराज़ू वाला विधि-अध्ययन मेज़, कल्पित पंजाबी प्रांगण स्तंभों के नीचे।',
    figureCaption: 'AI-निर्मित काल्पनिक न्यायालय-अध्ययन चित्र · किसी वास्तविक न्यायालय या न्यायालय फ़ाइल का चित्रण नहीं।',
    sectionLifecycle: 'आपराधिक केस जीवन-चक्र · चरण 00 से 17',
    sectionDirectories: 'अक्सर उपयोग होने वाली अभ्यास निर्देशिकाएँ',
    sectionEvidence: 'आपराधिक साक्ष्य अकादमी',
    sectionJudgments: 'महत्वपूर्ण निर्णय और दैनिक निर्णय',
    sectionTerminology: 'आज की विधिक शब्दावली',
    sectionDashboard: 'शिक्षण डैशबोर्ड पूर्वावलोकन और पेशेवर अभ्यास उपकरण',
    sectionStatuteTransition: 'पुराना क़ानून बनाम नया क़ानून मिलान और लागूता मार्गदर्शिका',
    sectionAiChamber: 'वर्चुअल कनिष्ठ अधिवक्ता चैंबर · AI विधिक बुद्धिमत्ता',
    sectionDiagrams: 'न्यायालय प्रवाह चित्र देखें, पुनः क्रमबद्ध और अनुकूलित करें',
    sectionDrafting: 'प्रशिक्षण आपराधिक याचिकाएँ और फ़ाइलिंग चेकलिस्ट',
  },
  // TODO(Sim review): HI home launcher/evidence chrome drafts, monkey/sim-pricing-home 2026-12-26.
  homeSections: {
    launcherKicker: 'व्यावहारिक प्रश्न लॉन्चर · न्यायालय अभिविन्यास',
    launcherHeading: 'यह फ़ाइल आगे कहाँ जाएगी?',
    launcherBody: 'पंजाब न्यायालयों में कनिष्ठ अधिवक्ताओं को आने वाली वास्तविक प्रक्रियात्मक बाधाओं के प्रवेश बिंदु। प्रत्येक प्रश्न विधिक समीक्षाधीन ड्राफ्ट मॉड्यूल खोलता है; यहाँ कुछ भी अभी सत्यापित नहीं है।',
    labStatus: 'इंटरैक्टिव पंजाब प्रैक्टिस लैब',
    labMatter: 'MATTER-PB-SYN-001 · काल्पनिक प्रशिक्षण मामला',
    labHeading: 'एक फ़ाइल आरंभ से अंत तक ट्रेस करें: आवेदन → जाँच आपत्ति → सुधार → वर्चुअल न्यायालय → अगली सुनवाई शीट',
    labBody: 'काल्पनिक आवेदन तैयार करें, वास्तविक जाँच आपत्ति का सामना करें, भाषा परिवर्तन या रीलोड से इतिहास खोए बिना सुधारकर पुनः दाखिल करें, सर्वर-मूल्यांकित वर्चुअल पीठ के समक्ष बहस करें और शैक्षणिक अगली-सुनवाई तैयारी शीट निर्यात करें।',
    labOpenTracker: 'न्यायिक फ़ाइल गति ट्रैकर खोलें',
    labEvidenceWorkbench: 'साक्ष्य वर्कबेंच',
    labSpecialStatutes: '18 विशेष क़ानून',
    draftModuleReview: 'ड्राफ्ट मॉड्यूल — समीक्षाधीन',
    contentPending: 'सामग्री लंबित है',
    officePath: 'कार्यालय मार्ग',
    evidenceKicker: 'साक्ष्य क़ानून सुर्खी · नेविगेशन आधार',
    evidenceHeading: 'आपराधिक साक्ष्य अकादमी',
    evidenceBody: 'मॉड्यूल 04, 07 और 08 से लिए गए ड्राफ्ट भारतीय साक्ष्य अधिनियम (BSA 2023) और भारतीय साक्ष्य अधिनियम (IEA 1872) विषय — विधिक समीक्षाधीन — इलेक्ट्रॉनिक प्रमाणपत्र, धारा 23 खोज ज्ञापन, प्रदर्श बनाम चिह्न और संरचित जिरह।',
    evidenceModulesStatus: 'मॉड्यूल 04, 07 और 08 · ड्राफ्ट',
    draftChapterReview: 'ड्राफ्ट अध्याय — समीक्षाधीन',
    pending: 'लंबित है',
    openDraftChapter: 'ड्राफ्ट अध्याय खोलें',
    inspectScope: 'दायरा जाँचें',
  },  // TODO(Sim review): new HI shared-chrome translations, monkey/shared-chrome-i18n 2026-12-25.
  sharedChrome: {
    dialog: {
      closeDialog: 'डायलॉग बंद करें',
      globalSearchTitle: 'एकीकृत अकादमी खोज आधार',
      globalSearchDescription:
        'ड्राफ्ट और नमूना मॉड्यूल, पंजाब न्यायालय शब्द (अंग्रेज़ी, ਗੁਰਮੁਖੀ, हिन्दी, रोमन पंजाबी), BNS/BNSS/BSA धाराएँ, रोडमैप चरण या व्यावहारिक प्रश्न खोजें। सामग्री अध्ययन हेतु है और अभी समीक्षाधीन है — इस पर भरोसा करने से पहले आधिकारिक स्रोत जाँचें।',
      searchAcademyContentAria: 'अकादमी सामग्री खोजें',
      globalSearchPlaceholder:
        'प्रयास करें: Ahlmad, ਚਲਾਨ, Excise, Register XIX, 531 BNSS, Superdari, 148 BSA...',
      sampleMaterialHeading:
        'बहुभाषी पाठ्यक्रम, पंजाब क़ानून एवं संविधि खोज — ड्राफ्ट/नमूना सामग्री समीक्षाधीन',
      sampleMaterialSummary:
        'अंग्रेज़ी, गुरमुखी और देवनागरी में 11 मॉड्यूल (मॉड्यूल 00–10), 15 व्यावहारिक अध्याय, 18 आपराधिक केस रोडमैप चरण, 12 संक्रमण विधि प्रविष्टियाँ, 6 पंजाब स्थानीय क़ानून व उच्च न्यायालय नियम, 4 पुलिस स्टेशन रजिस्टर (DDR II, FIR I, Malkhana XIX, RC 21), 10 पंजाब न्यायालय शब्द और 14 अभ्यास निर्देशिकाएँ सूचीबद्ध करता है।',
      noIndexedMatch: '“{query}” से कोई सूचीबद्ध अभिलेख मेल नहीं खाता',
      contentPending: 'सामग्री लंबित है',
    },
    breadcrumbs: {
      breadcrumbAria: 'ब्रेडक्रम्ब नेविगेशन',
      upToParent: '{parent} पर ऊपर जाएँ',
      returnToRoadmap: 'रोडमैप (00–17) पर वापस जाएँ',
      // TODO(Sim review): HI academy-home label, monkey/daily-legal-i18n 2026-12-25.
      academyHome: 'अकादमी मुख्य पृष्ठ',
    },
    status: {
      verified: 'सत्यापित',
      unverified: 'विधिक समीक्षा की प्रतीक्षा',
      superseded: 'प्रतिस्थापित विधि',
      pending: 'शैक्षणिक सामग्री लंबित है',
      available: 'उपलब्ध',
      integrationPending: 'एकीकरण लंबित है',
      sourceAvailable: 'आधिकारिक स्रोत उपलब्ध',
      sourceUnavailable: 'स्रोत अस्थायी रूप से उपलब्ध नहीं',
      proposed: 'प्रस्तावित — सक्रिय नहीं',
      success: 'पूर्ण',
      warning: 'सूचना',
      error: 'त्रुटि',
      info: 'जानकारी',
    },
    states: {
      loadingRecords: 'अकादमी अभिलेख लोड हो रहे हैं...',
      unableToLoadRecords: 'अभिलेख लोड नहीं हो सके',
      tryAgain: 'पुनः प्रयास करें',
    },
    // TODO(Sim review): HI error-boundary draft translations,
    // monkey/infra-error-boundary 2026-12-25.
    errorBoundary: {
      applicationNotice: 'एप्लिकेशन सूचना',
      reloadAcademy: 'अकादमी पुनः लोड करें',
      heading: 'कुछ गलत हो गया',
      body: 'यह पृष्ठ प्रदर्शित नहीं किया जा सका। कृपया पुनः प्रयास करें, या अकादमी के मुख्य पृष्ठ पर वापस जाएँ। यदि समस्या बनी रहे, तो सहायता लेते समय नीचे दिखाया गया संदर्भ नोट करें।',
      retry: 'पुनः प्रयास करें',
      returnHome: 'मुख्य पृष्ठ पर वापस',
      referenceLabel: 'संदर्भ',
    },
  },
  // TODO(Sim review): new HI reading-toolbar translations, monkey/reading-toolbar-i18n 2026-12-25.
  readingToolbar: {
    displayModeSelectorAria: 'डिस्प्ले मोड चयनकर्ता',
    themeShortLabels: {
      classical: 'लाइट',
      imperial: 'डार्क',
      reading: 'पठन',
    },
    readingLanguageSelectorAria: 'पठन भाषा चयनकर्ता',
    readingLanguage: 'पठन भाषा',
    jurisdictionLine:
      'क्षेत्राधिकार: भारत · पंजाब · संगरूर जिला न्यायालय · सुनाम कोर्ट कॉम्प्लेक्स · पंजाब एवं हरियाणा उच्च न्यायालय',
    readingControlsLine: 'पठन नियंत्रण · प्राथमिकताएँ पुनः लोड के बाद भी बनी रहती हैं',
    focusedReadingActive:
      'एकाग्र पठन मोड सक्रिय है — कम अलंकरण एवं समायोज्य माप',
    readingColumnWidthAria: 'पठन स्तंभ चौड़ाई',
    widthNarrow: 'संकरा',
    widthStandard: 'मानक',
    widthWide: 'चौड़ा',
    readingFontSizeAria: 'पठन फ़ॉन्ट आकार',
  },
  // TODO(Sim review): new HI daily-judgments/legal-notices draft translations,
  // monkey/daily-legal-i18n 2026-12-25. Legal notice body stays English-authoritative.
  dailyJudgments: {
    breadcrumbCurrent: 'दैनिक निर्णय एंट्री पोर्टल',
    statusLinksToOfficialPortals: 'आधिकारिक न्यायालय पोर्टलों के लिंक',
    statusAutoUpdatesOffCheckedByHand:
      'स्वचालित अपडेट चालू नहीं हैं — लिंक हाथ से जाँचे जाते हैं',
    heading: 'दैनिक निर्णय एवं आधिकारिक न्यायालय स्रोत',
    intro:
      'दैनिक आपराधिक आदेशों, तटस्थ उद्धरणों और वैधानिक अधिसूचनाओं के लिए आधिकारिक भारतीय न्यायिक भंडारों के सीधे लिंक। स्वचालित अपडेट चालू नहीं हैं — लिंक हाथ से जाँचे जाते हैं; खाली अकादमी फ़ीड का अर्थ कभी यह नहीं कि न्यायालयों ने कोई आदेश जारी नहीं किया।',
    courtDeskNavAria: 'कॉन्फ़िगर किए गए न्यायालय डेस्क लिंक',
    courtDeskTabs: {
      all: 'सभी न्यायालय',
      sci: 'सर्वोच्च न्यायालय (SCI)',
      phhc: 'पंजाब एवं हरियाणा उच्च न्यायालय',
      sangrur: 'संगरूर / सुनाम न्यायालय',
      statutes: 'विधि एवं राजपत्र',
    },
    primaryPortalsHeading: 'प्राथमिक न्यायालय पोर्टल एवं स्रोत स्थिति',
    statusAutoUpdatesOff: 'स्वचालित अपडेट चालू नहीं हैं',
    statusNoReviewedJudgments: 'कोई समीक्षित निर्णय उपलब्ध नहीं',
    judgmentDateLabel: 'निर्णय तिथि',
    judgmentDateValue: 'आधिकारिक आदेश के अनुसार',
    uploadDateLabel: 'अपलोड तिथि',
    uploadDateValue: 'स्वामी समीक्षा आवश्यक है',
    lastSourceCheckLabel: 'अंतिम स्रोत जाँच',
    openOfficialPortal: 'आधिकारिक पोर्टल खोलें',
    directOrderSearchFallback: 'सीधी आदेश खोज',
    connectorHeading: 'आधिकारिक न्यायालय लिंक एवं अपडेट स्थिति',
    connectorIntro:
      'आधिकारिक तिथि/सीधी-खोज पोर्टल और अपडेट स्थिति दिखाता है। यहाँ खाली सूची का अर्थ कभी यह नहीं कि किसी न्यायालय ने कोई आदेश जारी नहीं किया।',
    reviewedFeedHeading: 'अकादमी-समीक्षित दैनिक सारांश',
    reviewedFeedIntro:
      'न्यायालय निर्णय तिथि, स्रोत पोस्टिंग तिथि, अकादमी प्रकाशन तिथि और वैधानिक प्रारंभ तिथियों में अंतर दर्शाता है।',
    openSearchableArchive: 'खोजयोग्य निर्णय अभिलेखागार एवं उदाहरण रिकॉर्ड खोलें',
    emptyStatusLabel: 'स्वामी-अनुमोदित आधिकारिक प्रविष्टियों की प्रतीक्षा है',
    emptyTitle: 'दैनिक इंटेक शासन तैयार है — स्वामी-अनुमोदित प्रविष्टियों की प्रतीक्षा है',
    emptyDescription:
      'अकादमी फ़ीड में केवल संपादक-समीक्षित निर्णय, दैनिक आदेश और वैधानिक अधिसूचनाएँ दिखाई देती हैं। ऊपर दिए गए आधिकारिक सीधी आदेश खोज बटन उपयोग करें या निर्णय अभिलेखागार में संरचित रिकॉर्ड देखें।',
    openJudgmentsArchive: 'निर्णय अभिलेखागार खोलें',
    statutoryHeading: 'वैधानिक एवं विधिक शोध भंडार (आधिकारिक लिंक)',
  },
  legalNotices: {
    breadcrumbCurrent: 'शैक्षिक सूचनाएँ, गोपनीयता, शर्तें एवं सुगम्यता',
    statusGovernance: 'संस्थागत शासन (P02.18)',
    heading: 'शैक्षिक सूचना, गोपनीयता, शर्तें एवं सुगम्यता',
    draftTranslationNotice:
      'प्रारूप अनुवाद: शीर्षक सुविधा के लिए अनुवादित हैं; नीचे दिया गया अंग्रेज़ी पाठ समीक्षा तक आधिकारिक है।',
    educationalPurposeHeading: '1. शैक्षिक उद्देश्य एवं असंबद्धता',
    privacyHeading: '2. गोपनीयता अवलोकन',
    termsHeading: '3. शैक्षिक उपयोग की शर्तें',
    accessibilityHeading: '4. सुगम्यता कथन (WCAG 2.2 AA लक्ष्य)',
  },
  deepResearch: {
    liveStepsHeading: 'लाइव शोध चरण',
    statusRunning: 'चल रहा है',
    statusCompleted: 'पूर्ण हुआ',
    statusFailed: 'विफल',
    steps: {
      submitting: 'शोध प्रश्न सर्वर को भेजा जा रहा है...',
      agentStarted: 'स्वचालित गहन शोध कार्य आपके सत्यापित चैंबर सत्र में शुरू हुआ।',
      planningQueries: 'बहु-चरणीय वैधानिक एवं न्यायिक सत्यापन प्रश्नों की योजना बनाई जा रही है...',
      agentInProgress: 'स्वचालित गहन शोध जारी है ({count} शोध चरण पूर्ण हुए)...',
      parsedScope: 'भारतीय आपराधिक वैधानिक दायरा और 01 जुलाई 2024 की संक्रमण सीमा समझी गई',
      queriedWeb: 'वैधानिक पाठ और आधिकारिक न्यायिक निर्णयों के लिए लाइव वेब खोज की गई',
      sourcesReceivedOne:
        'प्रदाता द्वारा दिया गया {count} स्रोत संदर्भ प्राप्त हुआ (स्वतंत्र रूप से सत्यापित नहीं)',
      sourcesReceivedMany:
        'प्रदाता द्वारा दिए गए {count} स्रोत संदर्भ प्राप्त हुए (स्वतंत्र रूप से सत्यापित नहीं)',
      synthesizedMemo: 'सत्यापन चेकलिस्ट सहित संरचित चैंबर ज्ञापन तैयार किया गया',
    },
    form: {
      engineLabel: 'शोध इंजन',
      engineGrounded:
        'स्रोत-आधारित कानूनी वेब शोध (Gemini 4 Hydrogen + Search · निःशुल्क स्तर)',
      engineAgent:
        'स्वचालित गहन शोध एजेंट (deep-research-preview-04-2026 · भुगतान वाली कुंजी)',
      briefLabel: 'वैधानिक या पूर्वनिर्णय शोध संक्षेप',
      briefPlaceholder:
        'उदाहरण: Section 52A NDPS Act नमूना अनुपालन और FSL रिपोर्ट की प्रतीक्षा के दौरान डिफ़ॉल्ट ज़मानत पर पंजाब एवं हरियाणा उच्च न्यायालय के कानूनी सिद्धांत।',
      runButton: 'कानूनी शोध चलाएँ',
      runningButton: 'कानूनी शोध किया जा रहा है...',
    },
    memoHeading: 'उद्धरण सहित शोध ज्ञापन',
    saveMemo: 'ज्ञापन सहेजें',
    webSourcesHeading: 'उद्धृत वेब स्रोत ({count})',
    emptyHeading: 'स्रोत-आधारित वैधानिक एवं केस-विधि शोध',
    emptyBody:
      'India Code, भारत के सर्वोच्च न्यायालय, तथा पंजाब एवं हरियाणा उच्च न्यायालय के निर्णयों को प्राथमिकता देते हुए उद्धरण सहित शोध ज्ञापन तैयार करता है।',
    errors: {
      signInRequired:
        'कानूनी शोध चलाने के लिए कृपया सत्यापित Google खाते से साइन इन करें।',
      requestFailed: 'शोध अनुरोध विफल रहा।',
      noPollingToken: 'सर्वर से हस्ताक्षरित शोध पोलिंग टोकन वापस नहीं मिला।',
      sessionEnded: 'शोध प्रगति की पोलिंग के दौरान सत्र समाप्त हो गया।',
      pollingFailed: 'पोलिंग त्रुटि।',
      agentFailed: 'गहन शोध एजेंट विफल रहा।',
      connectionInterrupted:
        'शोध प्रगति की पोलिंग के दौरान संपर्क टूट गया।',
      networkError: 'नेटवर्क त्रुटि।',
    },
  },
  // TODO(Sim review): HI judgments-archive header/toolbar/advanced-drawer draft translations,
  // monkey/infra-i18n-residual2 2026-12-26.
  judgmentsArchive: {
    breadcrumbAria: 'पथ-सूचक',
    breadcrumbHome: 'मुख्य पृष्ठ',
    breadcrumbDailyPortal: 'दैनिक निर्णय प्रवेश पोर्टल',
    breadcrumbCurrent: 'निर्णयों का अभिलेखागार',
    upToPortals: 'आधिकारिक न्यायालय पोर्टलों की ओर ऊपर ↑',
    eyebrow: 'दैनिक निर्णय · शैक्षिक सारांश एवं आधिकारिक न्यायालय लिंक',
    heading: 'भारतीय आपराधिक कानून के निर्णय एवं बहुभाषी शीर्ष-सार',
    intro:
      'नमूना और प्रारूप निर्णय-सारांशों को न्यायालय, दस्तावेज़ के प्रकार, प्रकरण संख्या, वैधानिक धारा (BNS, BNSS, BSA, NDPS, NI Act), प्रकरण शीर्षक, तटस्थ उद्धरण, पीठ, बहुभाषी शीर्ष-सार और निर्णय तिथि-सीमा के अनुसार छाँटें। प्रत्येक रिकॉर्ड अपनी सत्यापन स्थिति दर्शाता है; अभी कोई भी आधिकारिक-स्रोत-सत्यापित नहीं है (Level A: 0)। किसी रिकॉर्ड पर भरोसा करने या उसे उद्धृत करने से पहले हमेशा आधिकारिक न्यायालय पोर्टल देखें।',
    hideCourtLinks: 'आधिकारिक न्यायालय लिंक छिपाएँ',
    showCourtLinks: 'आधिकारिक न्यायालय लिंक एवं सीधी खोज',
    chooseCourtAria: 'न्यायालय चुनें',
    searchSectionAria: 'दैनिक निर्णय अभिलेखागार खोज एवं छँटाई',
    keywordAria: 'निर्णय के सभी क्षेत्रों में शब्द-खोज',
    keywordPlaceholder:
      'शीर्षक, उद्धरण, प्रकरण संख्या, पीठ, या EN/PA/HI शीर्ष-सार खोजें ("सटीक वाक्यांश" प्रयोग करें)...',
    clearKeywordAria: 'शब्द-खोज साफ़ करें',
    filterCourtAria: 'न्यायालय के अनुसार छाँटें',
    allCourts: 'सभी न्यायालय',
    filterStatuteAria: 'वैधानिक धारा के अनुसार छाँटें',
    allStatutes: 'सभी वैधानिक धाराएँ',
    filterVerificationAria: 'सत्यापन स्थिति के अनुसार छाँटें',
    verificationAll: 'सभी रिकॉर्ड',
    verificationOwnerReviewed: 'केवल स्वामी-समीक्षित',
    verificationSample: 'केवल नमूना झलकियाँ',
    hideAdvanced: 'बहु-क्षेत्रीय एवं तिथि छँटाई छिपाएँ',
    showAdvanced: 'बहु-क्षेत्रीय खोज एवं तिथि-सीमा',
    resetAll: 'सभी पुनः सेट करें ({count})',
    sortBy: 'क्रम के अनुसार',
    sortAria: 'निर्णय क्रमबद्ध करें',
    sort: {
      dateDesc: 'सबसे नया निर्णय पहले',
      publicationDesc: 'सबसे हाल में प्रकाशित / अद्यतित पहले',
      dateAsc: 'सबसे पुराना निर्णय पहले',
      relevance: 'सर्वोत्तम मेल / प्रासंगिकता',
      titleAsc: 'प्रकरण शीर्षक (A–Z)',
    },
    advanced: {
      heading: 'बहु-क्षेत्रीय विधिक खोज',
      hint: 'भरे हुए सभी क्षेत्र AND तर्क से जुड़ते हैं; सटीक मेल के लिए वाक्यांश उद्धरण-चिह्नों में रखें।',
      fields: {
        caseTitle: 'प्रकरण शीर्षक / पक्षकार',
        caseTitlePlaceholder: 'उदाहरण: State of Punjab, Grounds of Arrest...',
        citation: 'तटस्थ / रिपोर्टर उद्धरण',
        citationPlaceholder: 'उदाहरण: 2024 INSC, 2025:PHHC, SCC...',
        caseNumber: 'प्रकरण संख्या / अपील क्र.',
        caseNumberPlaceholder: 'उदाहरण: CRM-M, CRA-S, Crl. Appeal...',
        bench: 'पीठ / कोरम',
        benchPlaceholder: 'उदाहरण: माननीय न्यायमूर्ति, Division Bench...',
        statute: 'संहिता / धारा मुक्त-पाठ',
        statutePlaceholder: 'उदाहरण: 52A NDPS, 531 BNSS, Article 22(1)...',
        documentClass: 'दस्तावेज़ वर्ग',
        allDocumentClasses: 'सभी दस्तावेज़ वर्ग',
        headnote: 'शीर्ष-सार / अनुपात एवं पूर्ण सारांश (English, ਪੰਜਾਬੀ Gurmukhi, हिन्दी)',
        headnotePlaceholder: 'उदाहरण: representative sampling, ਧਾਰਾ 531, लंबित, chain of custody...',
      },
      dateHeading: 'निर्णय तिथि-सीमा एवं वैधानिक युग',
      dateBoundaryNote: '01 जुलाई 2024 BNS / BNSS / BSA प्रारंभ की सीमा दर्शाती है',
      dateFrom: 'निर्णय तिथि से',
      dateTo: 'निर्णय तिथि तक',
      pdfOnly: 'केवल संलग्न आधिकारिक PDF लिंक वाले निर्णय दिखाएँ',
      presetsAria: 'त्वरित निर्णय तिथि-सीमा प्रीसेट',
      presets: {
        all: 'सभी तिथियाँ',
        preBns: '01 जुलाई 2024 से पहले (IPC/CrPC/IEA)',
        postBns: '01 जुलाई 2024 के बाद (BNS/BNSS/BSA)',
        last30Days: 'पिछले 30 दिन',
        last90Days: 'पिछले 90 दिन',
        currentYear: 'इस वर्ष',
      },
      swapDates: 'प्रारंभ एवं अंत तिथियाँ बदलें',
      clearDates: 'तिथियाँ साफ़ करें',
    },
    // TODO(Sim review): HI judgments results-list draft translations,
    // monkey/infra-i18n-residual3 2026-12-26.
    results: {
      showing: '{total} रिकॉर्ड में से {shown} दिखाए जा रहे हैं',
      clearAllFilters: 'सभी छँटाई साफ़ करें',
      activeFiltersAria: 'सक्रिय खोज छँटाई',
      removeFilterAria: '{label} छँटाई हटाएँ: {value}',
      archiveIncomplete:
        'पूर्ण लाइव अभिलेखागार उपलब्ध नहीं है। केवल नमूना झलकियाँ; इसे खाली न्यायालय अभिलेखागार न समझें।',
      invalidRangeHeading: 'अमान्य निर्णय तिथि-सीमा',
      clearDateRange: 'तिथि-सीमा साफ़ करें',
      emptyHeading: 'आपकी छँटाई से कोई निर्णय मेल नहीं खाता',
      emptyBody:
        'खाली अकादमी सूची का अर्थ है कि अभी कोई समीक्षित प्रविष्टि आपके सक्रिय मानदंडों से मेल नहीं खाती — कभी यह नहीं कि चुने न्यायालय ने कोई आदेश जारी नहीं किया। अपने खोज क्षेत्र बदलें या आधिकारिक न्यायालय पोर्टल सीधे देखें।',
      resetFilters: 'छँटाई पुनः सेट करें',
      decidedOn: 'निर्णय {date} को',
      samplePreview: 'नमूना झलकी रिकॉर्ड',
      draftPending: 'प्रारूप — विधिक सत्यापन शेष है',
      publishedUnrecorded: 'प्रकाशित रिकॉर्ड — सत्यापन स्थिति दर्ज नहीं है',
      pdfAttached: 'PDF संलग्न है',
      benchAuthority: 'पीठ / अधिकारी: {bench}',
      caseNos: 'प्रकरण क्र.: {numbers}',
      academyPublished: 'अकादमी प्रकाशित: {date}',
      matchedIn: 'इसमें मेल खाता है: {fields}',
      openDigest: 'पूर्ण डाइजेस्ट एवं स्रोत खोलें →',
      filterLabels: {
        courtTab: 'न्यायालय डेस्क',
        query: 'शब्द-खोज',
        titleQuery: 'प्रकरण शीर्षक',
        citationQuery: 'उद्धरण',
        caseNumberQuery: 'प्रकरण संख्या',
        benchQuery: 'पीठ / कोरम',
        statuteQuery: 'धारा खोज',
        headnoteQuery: 'शीर्ष-सार / अनुपात',
        courtFilter: 'न्यायालय',
        statuteFilter: 'संहिता टैग',
        docClassFilter: 'दस्तावेज़ वर्ग',
        verificationFilter: 'सत्यापन',
        dateRange: 'निर्णय तिथि',
        hasPdfOnly: 'PDF फ़ाइल',
      },
      filterValues: {
        pdfOnly: 'केवल संलग्न PDF',
        dateAny: 'कोई भी',
        datePresent: 'वर्तमान',
        dateRange: '{from} से {to}',
      },
      documentClasses: {
        judgment: 'निर्णय',
        daily_order: 'दैनिक आदेश / ज़िमनी',
        circular: 'अभ्यास परिपत्र',
        statutory_amendment: 'वैधानिक संशोधन',
        commencement_notification: 'प्रारंभ अधिसूचना',
      },
      matchedFields: {
        caseTitle: 'प्रकरण शीर्षक',
        citation: 'उद्धरण',
        caseNumber: 'प्रकरण संख्या',
        bench: 'पीठ / कोरम',
        statutes: 'संहिताएँ',
        headnoteEn: 'शीर्ष-सार (EN)',
        headnotePa: 'शीर्ष-सार (PA)',
        headnoteHi: 'शीर्ष-सार (HI)',
      },
      dateErrors: {
        startInvalid: 'प्रारंभ तिथि मान्य कैलेंडर तिथि होनी चाहिए (YYYY-MM-DD)।',
        endInvalid: 'अंत तिथि मान्य कैलेंडर तिथि होनी चाहिए (YYYY-MM-DD)।',
        startAfterEnd:
          'प्रारंभ तिथि अंत तिथि से बाद की नहीं हो सकती। रिकॉर्ड छाँटने के लिए निर्णय तिथि-सीमा ठीक करें।',
      },
    },
  },
  // TODO(Sim review): HI judgment-detail draft translations,
  // infra-i18n-residual4 2026-12-26. Not approved; legal body unchanged.
  judgmentDetail: {
    notFoundHeading: 'निर्णय रिकॉर्ड नहीं मिला',
    notFoundBody:
      'माँगा गया निर्णय स्लग मौजूद नहीं है या एकमात्र स्वामी द्वारा प्रकाशित नहीं किया गया है।',
    backToPortal: 'दैनिक निर्णय पोर्टल पर वापस',
    breadcrumbHome: 'मुख्य पृष्ठ',
    breadcrumbDaily: 'दैनिक निर्णय',
    breadcrumbArchive: 'निर्णयों का अभिलेखागार',
    statusSample: 'नमूना झलकी रिकॉर्ड',
    statusDraftPending: 'प्रारूप — विधिक सत्यापन शेष है',
    statusPublishedUnrecorded: 'प्रकाशित रिकॉर्ड — सत्यापन स्थिति दर्ज नहीं है',
    decidedOn: 'निर्णय {date} को',
    benchAuthority: 'पीठ / अधिकारी: {bench}',
    caseNos: 'प्रकरण क्र.: {numbers}',
    series: 'शृंखला: {series}',
    keyStatutes: 'मुख्य संहिताएँ: {statutes}',
    dates: {
      decision: 'निर्णय तिथि',
      sourcePosting: 'स्रोत पोस्टिंग',
      academyPublished: 'अकादमी प्रकाशित',
      gazette: 'राजपत्र तिथि',
      commencement: 'प्रारंभ तिथि',
      effective: 'प्रभावी तिथि',
      revision: 'संशोधन',
      revisionValue: 'संशोधन {number}',
    },
    withdrawalHeading: 'संपादकीय वापसी / स्पष्टीकरण की सूचना',
    saveToNotebook: 'चैंबर नोटबुक में सहेजें',
    bookmarked: 'नोटबुक में बुकमार्क किया गया',
    openOfficialPdf: 'आधिकारिक PDF खोलें',
    verifyOnPortal: 'आधिकारिक न्यायालय पोर्टल पर सत्यापित करें',
    reportCorrection: 'उद्धरण सुधार की रिपोर्ट करें',
    headnoteHeading: 'संक्षिप्त तर्क / शीर्ष-सार (Ratio Decidendi / Headnote)',
    fullAnalysisHeading: 'पूर्ण प्रकरण विश्लेषण और व्यावहारिक सीख',
    connectedLessonsHeading: 'समीक्षा हेतु चिह्नित जुड़े अकादमी पाठ',
  },
  // TODO(Sim review): HI settings draft translations,
  // infra-i18n-residual5 2026-12-26. Not approved.
  settings: {
    breadcrumbHome: 'मुख्य पृष्ठ',
    breadcrumbCurrent: 'प्रदर्शन, भाषा और सुगम्यता सेटिंग्स',
    parentLabel: 'अकादमी मुख्य पृष्ठ',
    heading: 'प्रदर्शन, भाषा और पठन प्राथमिकताएँ',
    intro:
      'सभी प्राथमिकताएँ ब्राउज़र पुनः लोड होने पर स्वतः बनी रहती हैं, आपके अध्ययन की प्रगति, पठन स्थान या फ़िल्टर रीसेट किए बिना।',
    displayModeHeading: 'प्रदर्शन मोड',
    activeLabel: 'सक्रिय: {value}',
    displayModeBody:
      'क्लासिकल लाइट (संगमरमर हाथीदांत और बिस्कुट), इम्पीरियल डार्क (इम्पीरियल नेवी और रोमन चारकोल), या केंद्रित पठन (न्यूनतम विकर्षण) चुनें।',
    languageHeading: 'इंटरफ़ेस और पठन भाषा',
    languageBody:
      'UTF-8 अंग्रेज़ी, पंजाबी (ਗੁਰਮੁਖੀ), हिंदी (देवनागरी) और समानांतर द्विभाषी पठन का समर्थन करता है।',
    ergonomicsHeading: 'केंद्रित पठन सुविधा',
    readingMeasureLabel: 'पठन माप (स्तंभ की चौड़ाई)',
    widthNarrow: 'संकीर्ण',
    widthStandard: 'मानक',
    widthWide: 'चौड़ा',
    fontSizeLabel: 'विधिक गद्य फ़ॉन्ट आकार',
    fontNormal: 'सामान्य (16px)',
    fontLarge: 'बड़ा (18px)',
    fontExtraLarge: 'अति बड़ा (20px)',
    motionHeading: 'गति और नेविगेशन सुगम्यता',
    scalesMotionHeading: 'न्याय के तराज़ू की गति',
    reducedMotionBody: 'सिस्टम की कम-गति सेटिंग सक्रिय है; एनिमेशन स्वतः अक्षम हो जाता है।',
    scalesMotionBody:
      'लेडी जस्टिस प्रतीक पर कांस्य तराज़ू की हल्की संतुलन गति को नियंत्रित करता है।',
    pauseScalesMotion: 'तराज़ू की गति रोकें',
    resumeScalesMotion: 'तराज़ू की गति फिर चलाएँ',
    sidebarHeading: 'डेस्कटॉप साइडबार लेआउट',
    sidebarBody: 'डेस्कटॉप स्क्रीन पर सिकुड़ी या फैली साइडबार स्थिति बनाए रखता है।',
    expandSidebar: 'डेस्कटॉप साइडबार फैलाएँ',
    collapseSidebar: 'डेस्कटॉप साइडबार सिकोड़ें',
  },
  // TODO(Sim review): HI notebook draft translations,
  // infra-i18n-residual6 2026-12-26. Not approved.
  notebook: {
    formErrorMissing: 'शीर्षक और नोट सामग्री दोनों दर्ज करें।',
    formErrorSave: 'नोट सहेजा नहीं जा सका। सत्यापित करें कि आप सत्यापित Google खाते से साइन इन हैं।',
    exportSummary: 'शामिल {included} सक्रिय कार्ड · रोके गए वापस लिए: {blocked} · संपादित दबाए: {redacted}।',
    signInEyebrow: 'निजी छात्र डैशबोर्ड और चैंबर नोटबुक (M08)',
    signInHeading: 'अपनी चैंबर नोटबुक तक पहुँच के लिए साइन इन करें',
    signInBody: 'आपके सहेजे केस सार, न्यायालय-प्रक्रिया चेकलिस्ट, ड्राफ्टिंग नोट और मूल बहुभाषी MCQ प्रगति सख्ती से आपके निजी खाते तक सीमित हैं।',
    signInButton: 'Google से साइन इन करें',
    workspaceEyebrow: 'निजी चैंबर कार्यक्षेत्र · निजी सिंक',
    notebookHeading: '{name} की चैंबर नोटबुक',
    advocateFallback: 'अधिवक्ता',
    progressLine: '{email} · मूल पाठ प्रगति: {completed} / {total} पूर्ण',
    curriculumHeading: 'मूल पाठ्यक्रम प्रगति (सभी भाषाओं में साझा)',
    moduleLabel: 'मॉड्यूल 0{number}',
    completedMcq: 'पूर्ण · MCQ {score}/{total}',
    inProgress: 'जारी है',
    researchEyebrow: 'चरण 07 · सटीक उद्धरण कार्ड और प्रसार चेतावनियाँ',
    researchHeading: 'निजी शोध संदर्भ कार्ड ({count})',
    researchIntro: 'न्यायिक निर्णय आपकी निजी अध्ययन टिप्पणियों से सख्ती से अलग रखे जाते हैं। वापस लिए या गोपनीय स्रोत स्वतः चिह्नित होकर कच्चे निर्यात से रोके जाते हैं।',
    exportFormatAria: 'उद्धरण निर्यात प्रारूप',
    markdownOption: 'मार्कडाउन (.md)',
    plainTextOption: 'सादा पाठ (.txt)',
    exportButton: 'प्रतिबंधित उद्धरण निर्यात करें',
    browsePrecedents: 'मिसाल पुस्तकालय देखें',
    closeExportPreview: 'निर्यात झलक बंद करें',
    exportPreviewAria: 'नोटबुक निर्यात झलक',
    noCardsBefore: 'अभी कोई सटीक शोध कार्ड सहेजा नहीं गया। खोलें',
    noCardsLink: 'मिसाल पुस्तकालय और उद्धरण निरीक्षक',
    noCardsAfter: 'ताकि पाठ स्थानों और पहुँच तिथियों सहित संरचित प्रस्ताव सहेजे जा सकें।',
    locatorLine: 'स्थान: {locator} · संस्करण {version} · पहुँच {date}',
    deleteCardAria: 'शोध कार्ड हटाएँ {title}',
    withdrawnAlert: 'वापस लिया स्रोत चेतावनी:',
    restrictedAlert: 'प्रतिबंधित / संपादित स्रोत:',
    correctionAlert: 'अध्ययन सुधार सूचना:',
    propositionHeading: 'न्यायिक प्रस्ताव (सत्यापित स्रोत पाठ)',
    learnerCommentHeading: 'शिक्षार्थी टिप्पणी (न्यायालय निर्णय से सख्ती से अलग)',
    editComment: 'टिप्पणी संपादित करें',
    saveComment: 'टिप्पणी सहेजें',
    cancel: 'रद्द करें',
    noComment: 'अभी कोई निजी अध्ययन नोट नहीं जोड़ा गया।',
    verifySource: 'आधिकारिक स्रोत URL सत्यापित करें',
    addNoteHeading: 'निजी चैंबर नोट जोड़ें',
    titleLabel: 'शीर्षक',
    titlePlaceholder: 'उदाहरण: सुनाम न्यायालय ज़मानत बांड चेकलिस्ट',
    categoryLabel: 'फ़ोल्डर श्रेणी',
    categoryNote: 'चैंबर नोट',
    categoryBookmark: 'केस / क़ानून बुकमार्क',
    categoryDraft: 'प्लीडिंग ड्राफ्ट',
    categoryChecklist: 'न्यायालय प्रक्रिया चेकलिस्ट',
    detailsLabel: 'विवरण',
    detailsPlaceholder: 'सुनवाई स्मरण, जिरह प्रश्न या धारा नोट लिखें...',
    saving: 'सहेजा जा रहा है...',
    saveNote: 'निजी नोट सहेजें',
    savedHeading: 'सहेजे ब्रीफ़, ड्राफ्ट और बुकमार्क ({count})',
    filterAll: 'सभी',
    filterNote: 'नोट',
    filterBookmark: 'बुकमार्क',
    filterDraft: 'ड्राफ्ट',
    filterChecklist: 'चेकलिस्ट',
    noEntries: 'इस फ़ोल्डर में अभी कोई सहेजी प्रविष्टि नहीं। आपराधिक रोडमैप से चेकलिस्ट, ड्राफ्टिंग लैब से ड्राफ्ट सहेजें, या बाईं ओर नोट बनाएँ।',
    deleteNoteAria: 'हटाएँ {title}',
  },
  // TODO(Sim review): HI precedent-inspector draft translations,
  // infra-i18n-residual7 2026-12-26. Not approved; checklist/result
  // data unchanged.
  precedentInspector: {
    sectionAria: 'पूर्व निर्णय और न्यूट्रल उद्धरण निरीक्षक',
    eyebrow: 'चरण 05 · पूर्व निर्णय और उद्धरण निरीक्षण वर्कबेंच (M10)',
    heading: 'न्यूट्रल उद्धरण प्रारूप सत्यापक और न्यायालय सत्यापन चेकलिस्ट',
    introBefore: 'भारतीय न्यूट्रल उद्धरण की संरचना का निरीक्षण करें (',
    introBetween: ' या ',
    introAfter:
      ') और न्यायालय में कोई भी पूर्व निर्णय प्रस्तुत करने से पहले 6-बिंदु अधिवक्ता सत्यापन प्रोटोकॉल पूरा करें। प्रारूप की पहचान विधिक सत्यापन नहीं है। मैनुअल जाँच बाध्यकारी अधिकार या बाद के व्यवहार को स्थापित नहीं करती।',
    checklistCount: 'चेकलिस्ट: {completed}/{total} जाँची गई',
    libraryLink: 'पूर्व निर्णय पुस्तकालय और स्रोत रजिस्ट्री',
    inputAria: 'निरीक्षण के लिए भारतीय न्यूट्रल उद्धरण या लॉ रिपोर्टर उद्धरण दर्ज करें',
    inputPlaceholder:
      'उदाहरण के लिए, 2024:INSC:0001 या 2025:PHHC:000123 या 2024 (2) RCR (Criminal) 100',
    inspectButton: 'उद्धरण प्रारूप जाँचें',
    yearLabel: 'वर्ष {year}',
    verifyLive: '{portal} पर लाइव सत्यापन करें',
    protocolHeading: '6-बिंदु न्यायालय पूर्व निर्णय तैयारी प्रोटोकॉल',
    inspectFirstHint:
      'मैनुअल जाँच दर्ज करने से पहले पहचाना गया उद्धरण प्रारूप जाँचें।',
    basisLabel: 'आधार: {basis}',
  },
  // TODO(Sim review): HI public-court-status draft translations,
  // infra-i18n-residual8 2026-12-26. Not approved; adapter record
  // data unchanged.
  publicCourtStatus: {
    connectorHealthy: 'कनेक्टर स्वस्थ',
    circuitOpen: 'सर्किट खुला (रुका हुआ)',
    healthLabel: 'स्वास्थ्य: {status}',
    manualLinkDesk: 'मैनुअल लिंक डेस्क',
    manifestStaging: 'मैनिफेस्ट स्टेजिंग',
    officialFeed: 'आधिकारिक फ़ीड',
    reviewedPublished: 'समीक्षित प्रकाशित',
    lastCheck: 'अंतिम जाँच',
    filterArchive: 'अभिलेख फ़िल्टर करें →',
  },
  // TODO(Sim review): HI read-aloud draft translations,
  // infra-i18n-residual9 2026-12-26. Not approved; narration segment
  // text unchanged.
  readAloud: {
    defaultLabel: 'ज़ोर से पढ़ें',
    controlsAria: '{label} नियंत्रण (केवल स्थानीय ब्राउज़र वाणी)',
    play: 'चलाएँ',
    resume: 'फिर चलाएँ',
    pause: 'रोकें',
    stop: 'बंद करें',
    speed: 'गति',
    rateAria: 'ज़ोर से पढ़ने की वाणी गति',
    playAria: '{label} चलाएँ',
    resumeAria: '{label} फिर चलाएँ',
    pauseAria: '{label} रोकें',
    stopAria: '{label} बंद करें',
    statusReady: 'स्थानीय ज़ोर से पढ़ने के लिए तैयार।',
    statusStoppedSelection: 'चयन बदलने के कारण ज़ोर से पढ़ना बंद हो गया।',
    statusUnavailable:
      'ज़ोर से पढ़ना उपलब्ध नहीं: यह ब्राउज़र स्थानीय speechSynthesis का समर्थन नहीं करता। पाठ स्क्रीन पर पढ़ा जा सकता है।',
    statusResumed: 'स्थानीय ज़ोर से पढ़ना फिर शुरू हुआ।',
    statusNoScript: 'कोई वर्णन स्क्रिप्ट नहीं चुनी गई।',
    statusFinished: 'स्थानीय ज़ोर से पढ़ना समाप्त हुआ।',
    statusError:
      'इस डिवाइस पर स्थानीय ज़ोर से पढ़ना नहीं चल सका। पाठ स्क्रीन पर पढ़ा जा सकता है।',
    statusPlaying:
      'ब्राउज़र speechSynthesis द्वारा {rate}x गति से स्थानीय ज़ोर से पढ़ना चल रहा है (कोई बाहरी TTS नहीं)।',
    statusPaused: 'स्थानीय ज़ोर से पढ़ना रुका हुआ है।',
    statusStopped: 'स्थानीय ज़ोर से पढ़ना बंद हो गया।',
    fallback:
      'इस ब्राउज़र में ज़ोर से पढ़ना उपलब्ध नहीं (स्थानीय speechSynthesis समर्थित नहीं)। कृपया स्क्रीन पर पाठ पढ़ें।',
    // TODO(Sim review): HI caller-label drafts, infra-i18n-residual10
    // 2026-12-26. Not approved.
    stageLabel: 'चरण सुनें (स्थानीय)',
    selectedNarrationLabel: 'चयनित वर्णन',
    socraticPromptLabel: 'सुकराती प्रश्न',
    readTermLabel: '{term} पढ़ें',
  },
  // TODO(Sim review): HI advanced-practice widget drafts,
  // infra-i18n-residual11 2026-12-26. Not approved.
  advancedPracticeWidgets: {
    practisedUndo: 'अभ्यास किया ✓ — वापस लें',
    markPractised: 'अभ्यास किया चिह्नित करें',
    markedSuffix: 'अभ्यास इस डिवाइस पर चिह्नित',
    clearHistory: 'डिवाइस इतिहास साफ़ करें',
    progressPrivacyNote:
      'केवल वैकल्पिक गुमनाम अभ्यास ID। साझा-डिवाइस इतिहास, खाता प्रगति और मालिक स्वीकृति से अलग। कोई उत्तर या केस फ़ाइलें सहेजी नहीं जातीं।',
    storageUnavailable: 'डिवाइस स्टोरेज उपलब्ध नहीं।',
    clearHistoryError: 'डिवाइस इतिहास साफ़ नहीं हो सका।',
    timerTitle: 'निजी डिवाइस अध्ययन टाइमर',
    optIn: 'शामिल हों',
    today: 'आज',
    last7Days: 'पिछले 7 दिन',
    streak: 'लगातार क्रम',
    streakDays: '{count} दिन',
    timerNote:
      '15-सेकंड अंतरालों में अनुमानित सक्रिय अभ्यास समय; IST कैलेंडर। केवल फ़ोकस किए गए चरण/अध्याय पृष्ठों पर अंतःक्रिया के बाद गिनता है, निष्क्रियता के बाद रुकता है, ओवरलैपिंग बकेटों की दोहरी गिनती रोकता है। पिछले 35 दिन, केवल यह डिवाइस। कोई खाता सिंक या रिमोट विश्लेषण नहीं।',
    clearTimer: 'टाइमर साफ़ करें और बंद करें',
    clearTimerError: 'डिवाइस समय साफ़ नहीं हो सका',
    timerNotRecordedError: 'डिवाइस स्टोरेज उपलब्ध नहीं। समय दर्ज नहीं हुआ।',
  },
  // TODO(Sim review): HI evidence learning bench drafts,
  // infra-i18n-residual12 2026-12-26. Not approved.
  evidenceLearningBench: {
    imageAlt:
      'गुमनाम साक्ष्य डिब्बों और मुहर सत्यापन नोटों वाली फोरेंसिक कार्य-मेज़ का शैक्षिक चित्र।',
    figureCaption:
      'काल्पनिक साक्ष्य स्थिति · मूल अकादमी शैक्षिक चित्र (CLPA-IND-003)। कोई वास्तविक केस प्रदर्शनी नहीं।',
    habitNote:
      'एक उपयोगी आदत: जो आप किसी प्रदर्शनी में देख सकते हैं, उसे किसी के आरोप और जो अभी सत्यापन माँगता है, उससे अलग करें।',
    title: 'साक्ष्य समीक्षा अध्ययन बेंच',
    intro:
      'चार जुड़े अध्ययन कार्यों के साथ एक काल्पनिक फ़ाइल से गुजरें। यह एक सीखने की जाँच-सूची है, कोई वैधानिक क्रम या सत्यापित स्थानीय न्यायालय प्रक्रिया नहीं।',
    step1Title: 'रिकॉर्ड की पहचान करें',
    step1Question: 'किस दस्तावेज़ या प्रदर्शनी पर भरोसा किया जा रहा है, और क्या गुम है?',
    step2Title: 'बयानों की तुलना करें',
    step2Question: 'क्या काल्पनिक FIR, बयान और अन्य रिकॉर्ड सहमत हैं? सटीक अंतर चिह्नित करें।',
    step3Title: 'लागू कानून की जाँच करें',
    step3Question: 'निष्कर्ष निकालने से पहले किस कानून, संस्करण और स्रोत की जाँच आवश्यक है?',
    step4Title: 'बहस का अभ्यास करें',
    step4Question: 'क्या आप काल्पनिक सुनवाई में रिकॉर्ड, उसकी सीमाएँ और अनसुलझे प्रश्न समझा सकते हैं?',
    footerNote:
      'केवल अध्ययन · सभी जुड़े परिदृश्य ड्राफ्ट हैं; व्यावहारिक भरोसे से पहले समीक्षित आधिकारिक स्रोत उपयोग करें।',
  },
};

deepFreeze(EN_STRINGS);
deepFreeze(PA_STRINGS);
deepFreeze(HI_STRINGS);

export function getUiStrings(mode: LanguageMode): UiStrings {
  if (mode === 'pa') return PA_STRINGS;
  if (mode === 'hi') return HI_STRINGS;
  return EN_STRINGS;
}
