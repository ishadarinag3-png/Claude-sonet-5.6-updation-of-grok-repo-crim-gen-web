import { getUiStrings } from '@/lib/i18n/ui-strings';

export type LanguageCode = 'en' | 'pa' | 'hi' | 'bilingual';

export type NavigationGroupId =
  | 'core-academy'
  | 'research-intelligence'
  | 'practice-courtroom'
  | 'governance-readiness';

export type NavigationIconId =
  | 'home'
  | 'compass'
  | 'gavel'
  | 'book-open'
  | 'scale'
  | 'newspaper'
  | 'search'
  | 'git-branch'
  | 'file-signature'
  | 'file-search'
  | 'calendar-days'
  | 'clipboard-check'
  | 'languages'
  | 'layers'
  | 'bookmark'
  | 'folder-kanban'
  | 'graduation-cap'
  | 'settings'
  | 'palette'
  | 'shield-check';

export interface NavigationItem {
  href: string;
  label: string;
  mobileLabel: string;
  icon: NavigationIconId;
  matchExact?: boolean;
  matchPrefix?: readonly string[];
  status: 'available';
}

export interface NavigationGroup {
  id: NavigationGroupId;
  title: string;
  description: string;
  items: NavigationItem[];
}

export const NAVIGATION_GROUP_IDS: readonly NavigationGroupId[] = Object.freeze([
  'core-academy',
  'research-intelligence',
  'practice-courtroom',
  'governance-readiness',
] as const);

const GROUP_HEADINGS: Record<
  'en' | 'pa' | 'hi',
  Record<NavigationGroupId, { title: string; description: string }>
> = {
  en: {
    'core-academy': {
      title: 'Core Academy',
      description: 'Curriculum modules, roadmap, saved notebook, and display preferences',
    },
    'research-intelligence': {
      title: 'Legal Research & Intelligence',
      description: 'Statutes, judgments, precedent tracking, updates, and unified search',
    },
    'practice-courtroom': {
      title: 'Practice & Courtroom Tools',
      description: 'Drafting studio, diary, chamber workspace, simulator, and tutor',
    },
    'governance-readiness': {
      title: 'Governance & Readiness',
      description: 'Legal verification audit, release readiness, design system, and notices',
    },
  },
  pa: {
    'core-academy': {
      title: 'ਮੂਲ ਅਕੈਡਮੀ',
      description: 'ਪਾਠਕ੍ਰਮ ਮਾਡਿਊਲ, ਰੋਡਮੈਪ, ਸੁਰੱਖਿਅਤ ਨੋਟਬੁੱਕ ਅਤੇ ਸੈਟਿੰਗਾਂ',
    },
    'research-intelligence': {
      title: 'ਕਾਨੂੰਨੀ ਖੋਜ ਅਤੇ ਇੰਟੈਲੀਜੈਂਸ',
      description: 'ਕਾਨੂੰਨ, ਫ਼ੈਸਲੇ, ਨਜ਼ੀਰਾਂ, ਅਪਡੇਟਸ ਅਤੇ ਸਾਂਝੀ ਖੋਜ',
    },
    'practice-courtroom': {
      title: 'ਅਭਿਆਸ ਅਤੇ ਅਦਾਲਤੀ ਸੰਦ',
      description: 'ਡਰਾਫ਼ਟਿੰਗ ਸਟੂਡੀਓ, ਡਾਇਰੀ, ਚੈਂਬਰ, ਸਿਮੂਲੇਟਰ ਅਤੇ ਟਿਊਟਰ',
    },
    'governance-readiness': {
      title: 'ਪ੍ਰਸ਼ਾਸਨ ਅਤੇ ਤਿਆਰੀ',
      description: 'ਤਸਦੀਕ ਆਡਿਟ, ਰਿਲੀਜ਼ ਤਿਆਰੀ, ਡਿਜ਼ਾਈਨ ਸਿਸਟਮ ਅਤੇ ਨੋਟਿਸ',
    },
  },
  hi: {
    'core-academy': {
      title: 'मूल अकादमी',
      description: 'पाठ्यक्रम मॉड्यूल, रोडमैप, सहेजी गई नोटबुक और सेटिंग्स',
    },
    'research-intelligence': {
      title: 'कानूनी शोध एवं इंटेलिजेंस',
      description: 'क़ानून, निर्णय, नज़ीरें, अपडेट और एकीकृत खोज',
    },
    'practice-courtroom': {
      title: 'अभ्यास एवं न्यायालय उपकरण',
      description: 'ड्राफ्टिंग स्टूडियो, डायरी, चैंबर, सिम्युलेटर और ट्यूटर',
    },
    'governance-readiness': {
      title: 'शासन एवं तत्परता',
      description: 'सत्यापन ऑडिट, रिलीज़ तत्परता, डिज़ाइन सिस्टम और सूचनाएं',
    },
  },
};

for (const byGroup of Object.values(GROUP_HEADINGS)) {
  for (const heading of Object.values(byGroup)) Object.freeze(heading);
  Object.freeze(byGroup);
}
Object.freeze(GROUP_HEADINGS);

export function getGroupedNavigation(language: LanguageCode = 'en'): NavigationGroup[] {
  // Fail-closed: bogus locales (incl. '__proto__'/'constructor' keys and
  // non-string values) fall back to English; never widen or throw.
  const mode: LanguageCode =
    language === 'pa' || language === 'hi' || language === 'bilingual' ? language : 'en';
  const strings = getUiStrings(mode);
  const headings = mode === 'bilingual' ? GROUP_HEADINGS.en : GROUP_HEADINGS[mode];

  return [
    {
      id: 'core-academy',
      title: headings['core-academy'].title,
      description: headings['core-academy'].description,
      items: [
        {
          href: '/',
          label: strings.nav.home,
          mobileLabel: strings.nav.home,
          icon: 'home',
          matchExact: true,
          status: 'available',
        },
        {
          href: '/courses',
          label: strings.nav.criminalPractice,
          mobileLabel: strings.navMobile.criminalPracticeModules,
          icon: 'gavel',
          matchPrefix: ['/courses'],
          status: 'available',
        },
        {
          href: '/#roadmap',
          label: strings.nav.caseRoadmap,
          mobileLabel: strings.navMobile.caseRoadmap,
          icon: 'compass',
          status: 'available',
        },
        {
          href: '/development-roadmap',
          label: strings.nav.developmentRoadmap,
          mobileLabel: strings.navMobile.developmentRoadmap,
          icon: 'compass',
          matchPrefix: ['/development-roadmap'],
          status: 'available',
        },
        {
          href: '/advanced-practice',
          label: strings.nav.advancedPractice,
          mobileLabel: strings.navMobile.advancedPractice,
          icon: 'graduation-cap',
          matchPrefix: ['/advanced-practice'],
          status: 'available',
        },
        {
          href: '/#continue-learning',
          label: strings.nav.myLearning,
          mobileLabel: strings.nav.myLearning,
          icon: 'graduation-cap',
          status: 'available',
        },
        {
          href: '/notebook',
          label: strings.nav.savedMaterials,
          mobileLabel: strings.nav.savedMaterials,
          icon: 'bookmark',
          matchPrefix: ['/notebook'],
          status: 'available',
        },
        {
          href: '/settings',
          label: strings.nav.settings,
          mobileLabel: strings.navMobile.displaySettings,
          icon: 'settings',
          matchPrefix: ['/settings'],
          status: 'available',
        },
      ],
    },
    {
      id: 'research-intelligence',
      title: headings['research-intelligence'].title,
      description: headings['research-intelligence'].description,
      items: [
        {
          href: '/practice-hub',
          label: strings.nav.practiceHub,
          mobileLabel: strings.navMobile.practiceHub,
          icon: 'layers',
          matchPrefix: ['/practice-hub'],
          status: 'available',
        },
        {
          href: '/law-comparison',
          label: strings.nav.criminalStatutes,
          mobileLabel: strings.navMobile.statuteComparison,
          icon: 'book-open',
          matchPrefix: ['/law-comparison'],
          status: 'available',
        },
        {
          href: '/special-statutes',
          label: strings.nav.specialStatutes,
          mobileLabel: strings.navMobile.specialStatutes,
          icon: 'compass',
          matchPrefix: ['/special-statutes'],
          status: 'available',
        },
        {
          href: '/judgment-search',
          label: strings.nav.judgmentSearch,
          mobileLabel: strings.navMobile.judgmentSearch,
          icon: 'search',
          matchPrefix: ['/judgment-search'],
          status: 'available',
        },
        {
          href: '/precedent-intelligence',
          label: strings.nav.precedentIntelligence,
          mobileLabel: strings.navMobile.precedentIntelligence,
          icon: 'git-branch',
          matchPrefix: ['/precedent-intelligence'],
          status: 'available',
        },
        {
          href: '/daily-judgments',
          label: strings.nav.judgments,
          mobileLabel: strings.navMobile.dailyJudgments,
          icon: 'newspaper',
          matchPrefix: ['/daily-judgments'],
          status: 'available',
        },
        {
          href: '/judgments',
          label: strings.nav.judgmentsArchive,
          mobileLabel: strings.navMobile.judgmentsArchive,
          icon: 'newspaper',
          matchPrefix: ['/judgments'],
          status: 'available',
        },
        {
          href: '/precedents',
          label: strings.nav.precedentsSources,
          mobileLabel: strings.navMobile.precedentsSources,
          icon: 'scale',
          matchPrefix: ['/precedents'],
          status: 'available',
        },
        {
          href: '/legal-updates',
          label: strings.nav.legalUpdates,
          mobileLabel: strings.navMobile.legalUpdates,
          icon: 'newspaper',
          matchPrefix: ['/legal-updates'],
          status: 'available',
        },
        {
          href: '/legal-digests',
          label: strings.nav.digestsBilingual,
          mobileLabel: strings.navMobile.digestsBilingual,
          icon: 'languages',
          matchPrefix: ['/legal-digests'],
          status: 'available',
        },
        {
          href: '/#glossary',
          label: strings.nav.terminology,
          mobileLabel: strings.navMobile.terminology,
          icon: 'languages',
          status: 'available',
        },
      ],
    },
    {
      id: 'practice-courtroom',
      title: headings['practice-courtroom'].title,
      description: headings['practice-courtroom'].description,
      items: [
        {
          href: '/practice-lab',
          label: strings.nav.practiceLab,
          mobileLabel: strings.navMobile.practiceLab,
          icon: 'file-signature',
          matchPrefix: ['/practice-lab'],
          status: 'available',
        },
        {
          href: '/drafting-studio',
          label: strings.nav.draftingStudio,
          mobileLabel: strings.navMobile.draftingStudio,
          icon: 'file-signature',
          matchPrefix: ['/drafting-studio'],
          status: 'available',
        },
        {
          href: '/advocate-diary',
          label: strings.nav.advocateDiary,
          mobileLabel: strings.navMobile.advocateDiary,
          icon: 'calendar-days',
          matchPrefix: ['/advocate-diary'],
          status: 'available',
        },
        {
          href: '/chamber-workspace',
          label: strings.nav.chamberFolders,
          mobileLabel: strings.navMobile.chamberFolders,
          icon: 'folder-kanban',
          matchPrefix: ['/chamber-workspace'],
          status: 'available',
        },
        {
          href: '/courtroom-simulator',
          label: strings.nav.courtroomSimulator,
          mobileLabel: strings.navMobile.courtroomSimulator,
          icon: 'gavel',
          matchPrefix: ['/courtroom-simulator'],
          status: 'available',
        },
        {
          href: '/evidence-workbench',
          label: strings.nav.evidenceAcademy,
          mobileLabel: strings.navMobile.evidenceWorkbench,
          icon: 'scale',
          matchPrefix: ['/evidence-workbench'],
          status: 'available',
        },
        {
          href: '/fir-evidence-analysis',
          label: strings.nav.firEvidence,
          mobileLabel: strings.navMobile.firEvidence,
          icon: 'file-search',
          matchPrefix: ['/fir-evidence-analysis'],
          status: 'available',
        },
        {
          href: '/court-workflows',
          label: strings.nav.alertsWorkflows,
          mobileLabel: strings.navMobile.alertsWorkflows,
          icon: 'clipboard-check',
          matchPrefix: ['/court-workflows'],
          status: 'available',
        },
        {
          href: '/practice-tutor',
          label: strings.nav.practiceTutor,
          mobileLabel: strings.navMobile.practiceTutor,
          icon: 'graduation-cap',
          matchPrefix: ['/practice-tutor'],
          status: 'available',
        },
      ],
    },
    {
      id: 'governance-readiness',
      title: headings['governance-readiness'].title,
      description: headings['governance-readiness'].description,
      items: [
        {
          href: '/verification-audit',
          label: strings.nav.verificationAudit,
          mobileLabel: strings.navMobile.verificationAudit,
          icon: 'shield-check',
          matchPrefix: ['/verification-audit'],
          status: 'available',
        },
        {
          href: '/release-readiness',
          label: strings.nav.releaseReadiness,
          mobileLabel: strings.navMobile.releaseReadiness,
          icon: 'shield-check',
          matchPrefix: ['/release-readiness'],
          status: 'available',
        },
        {
          href: '/design-system',
          label: strings.nav.designSystem,
          mobileLabel: strings.navMobile.designSystem,
          icon: 'palette',
          matchPrefix: ['/design-system'],
          status: 'available',
        },
        {
          href: '/legal/notices',
          label: strings.nav.noticesPrivacy,
          mobileLabel: strings.navMobile.noticesPrivacy,
          icon: 'shield-check',
          matchPrefix: ['/legal/notices'],
          status: 'available',
        },
      ],
    },
  ];
}

export function getAllPrimaryNavigationHrefs(): string[] {
  return getGroupedNavigation('en').flatMap((group) =>
    group.items.map((item) => item.href)
  );
}
