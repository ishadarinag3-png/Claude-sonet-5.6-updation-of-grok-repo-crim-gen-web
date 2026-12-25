import { isFeatureKey, type FeatureKey } from './features';

/**
 * Versioned plan seed configuration (preview mode).
 *
 * These seeds mirror the existing demo tier matrix in
 * lib/chamber-workspace.ts (DEFAULT_COMMERCIAL_TIERS) so the two cannot
 * silently disagree on ids/quotas; a unit test asserts parity. Prices are
 * owner-configurable examples in integer paise, NOT approved pricing, and
 * nothing here can be purchased: see resolveCommercialMode().
 */

export type PlanId = 'free' | 'student' | 'advocate' | 'chamber' | 'institutional';
export type PlanStatus = 'draft' | 'published' | 'archived';

export interface LocalizedPlanText {
  en: string;
  pa: string;
  hi: string;
}

export interface PlanPrice {
  currency: 'INR';
  /** Integer paise. Never floats for money. */
  amountPaise: number;
  interval: 'month' | 'year';
  taxInclusive: boolean;
}

export interface PlanQuotas {
  aiCreditsPerMonth: number;
  draftingTemplates: number;
  researchFolders: number;
  judgmentSearchesPerDay: number;
  exportsPerMonth: number;
}

export interface PlanConfig {
  id: PlanId;
  version: number;
  status: PlanStatus;
  name: LocalizedPlanText;
  tagline: LocalizedPlanText;
  prices: PlanPrice[];
  trialDays: number;
  seatsIncluded: number;
  features: FeatureKey[];
  quotas: PlanQuotas;
  visibility: 'public' | 'hidden';
}

const FREE_FEATURES: FeatureKey[] = [
  'courses.preview',
  'glossary.full',
  'judgment.search.basic',
];

const STUDENT_FEATURES: FeatureKey[] = [
  ...FREE_FEATURES,
  'courses.full',
  'judgment.search.advanced',
  'ai.tutor',
  'ai.semantic_search',
  'exports.pdf',
];

const ADVOCATE_FEATURES: FeatureKey[] = [
  ...STUDENT_FEATURES,
  'judgment.fulltext',
  'precedent.intelligence',
  'drafting.studio',
  'advocate.diary',
  'evidence.workbench',
  'court.workflows',
  'ai.analyze_doc',
  'ai.diagram',
];

const CHAMBER_FEATURES: FeatureKey[] = [
  ...ADVOCATE_FEATURES,
  'chamber.workspace',
  'ai.deep_research',
];

const INSTITUTIONAL_FEATURES: FeatureKey[] = [...CHAMBER_FEATURES, 'institution.admin'];

function monthlyInr(rupees: number): PlanPrice[] {
  return [{ currency: 'INR', amountPaise: rupees * 100, interval: 'month', taxInclusive: true }];
}

export const SEED_PLANS: readonly PlanConfig[] = [
  {
    id: 'free',
    version: 1,
    status: 'published',
    name: { en: 'Free', pa: 'ਮੁਫ਼ਤ', hi: 'निःशुल्क' },
    tagline: {
      en: 'Public Academy modules, EN/PA/HI glossary, and statutory comparison preview.',
      pa: 'ਜਨਤਕ ਅਕੈਡਮੀ ਮਾਡਿਊਲ, EN/PA/HI ਸ਼ਬਦਾਵਲੀ ਅਤੇ ਕਾਨੂੰਨੀ ਤੁਲਨਾ ਪ੍ਰੀਵਿਊ।',
      hi: 'सार्वजनिक अकादमी मॉड्यूल, EN/PA/HI शब्दावली और वैधानिक तुलना पूर्वावलोकन।',
    },
    prices: monthlyInr(0),
    trialDays: 0,
    seatsIncluded: 1,
    features: FREE_FEATURES,
    quotas: {
      aiCreditsPerMonth: 0,
      draftingTemplates: 3,
      researchFolders: 2,
      judgmentSearchesPerDay: 20,
      exportsPerMonth: 0,
    },
    visibility: 'public',
  },
  {
    id: 'student',
    version: 1,
    status: 'published',
    name: { en: 'Student', pa: 'ਵਿਦਿਆਰਥੀ', hi: 'छात्र' },
    tagline: {
      en: 'Structured criminal-practice drills, fictional courtroom simulator, and assessments.',
      pa: 'ਅਪਰਾਧਿਕ ਅਭਿਆਸ ਡ੍ਰਿੱਲਾਂ, ਕਾਲਪਨਿਕ ਅਦਾਲਤ ਸਿਮੂਲੇਟਰ ਅਤੇ ਮੁਲਾਂਕਣ।',
      hi: 'आपराधिक अभ्यास ड्रिल, काल्पनिक कोर्ट सिम्युलेटर और मूल्यांकन।',
    },
    prices: monthlyInr(149),
    trialDays: 0,
    seatsIncluded: 1,
    features: STUDENT_FEATURES,
    quotas: {
      aiCreditsPerMonth: 50,
      draftingTemplates: 10,
      researchFolders: 8,
      judgmentSearchesPerDay: 100,
      exportsPerMonth: 10,
    },
    visibility: 'public',
  },
  {
    id: 'advocate',
    version: 1,
    status: 'published',
    name: { en: 'Advocate', pa: 'ਐਡਵੋਕੇਟ', hi: 'अधिवक्ता' },
    tagline: {
      en: 'Solo Punjab criminal advocate toolkit: drafting studio, diary, precedent research.',
      pa: 'ਪੰਜਾਬ ਅਪਰਾਧਿਕ ਵਕੀਲ ਟੂਲਕਿੱਟ: ਡ੍ਰਾਫਟਿੰਗ ਸਟੂਡੀਓ, ਡਾਇਰੀ ਅਤੇ ਨਜ਼ੀਰ ਖੋਜ।',
      hi: 'पंजाब आपराधिक अधिवक्ता टूलकिट: ड्राफ्टिंग स्टूडियो, डायरी और नज़ीर शोध।',
    },
    prices: monthlyInr(299),
    trialDays: 0,
    seatsIncluded: 1,
    features: ADVOCATE_FEATURES,
    quotas: {
      aiCreditsPerMonth: 200,
      draftingTemplates: 30,
      researchFolders: 25,
      judgmentSearchesPerDay: 500,
      exportsPerMonth: 50,
    },
    visibility: 'public',
  },
  {
    id: 'chamber',
    version: 1,
    status: 'published',
    name: { en: 'Chamber', pa: 'ਚੈਂਬਰ', hi: 'चैंबर' },
    tagline: {
      en: 'Multi-seat Punjab criminal chamber desk with role delegation.',
      pa: 'ਭੂਮਿਕਾ ਸੌਂਪਣ ਵਾਲਾ ਮਲਟੀ-ਸੀਟ ਪੰਜਾਬ ਅਪਰਾਧਿਕ ਚੈਂਬਰ ਡੈਸਕ।',
      hi: 'भूमिका सौंपने वाला मल्टी-सीट पंजाब आपराधिक चैंबर डेस्क।',
    },
    prices: monthlyInr(999),
    trialDays: 0,
    seatsIncluded: 6,
    features: CHAMBER_FEATURES,
    quotas: {
      aiCreditsPerMonth: 600,
      draftingTemplates: 100,
      researchFolders: 100,
      judgmentSearchesPerDay: 2000,
      exportsPerMonth: 200,
    },
    visibility: 'public',
  },
  {
    id: 'institutional',
    version: 1,
    status: 'published',
    name: { en: 'Institutional', pa: 'ਸੰਸਥਾਗਤ', hi: 'संस्थागत' },
    tagline: {
      en: 'Law colleges, bar libraries, and judicial training academies.',
      pa: 'ਲਾਅ ਕਾਲਜਾਂ, ਬਾਰ ਲਾਇਬ੍ਰੇਰੀਆਂ ਅਤੇ ਨਿਆਂਇਕ ਸਿਖਲਾਈ ਅਕੈਡਮੀਆਂ ਲਈ।',
      hi: 'विधि महाविद्यालयों, बार पुस्तकालयों और न्यायिक प्रशिक्षण अकादमियों के लिए।',
    },
    prices: monthlyInr(3999),
    trialDays: 0,
    seatsIncluded: 50,
    features: INSTITUTIONAL_FEATURES,
    quotas: {
      aiCreditsPerMonth: 2000,
      draftingTemplates: 250,
      researchFolders: 500,
      judgmentSearchesPerDay: 10000,
      exportsPerMonth: 1000,
    },
    visibility: 'public',
  },
];

export const FREE_PLAN: PlanConfig = SEED_PLANS[0];

export function getSeedPlan(id: string): PlanConfig | undefined {
  return SEED_PLANS.find((plan) => plan.id === id);
}

/** Cheapest published seed plan granting a feature, for paywall messaging. */
export function cheapestPlanForFeature(feature: FeatureKey): PlanId | undefined {
  const granting = SEED_PLANS.filter(
    (plan) => plan.status === 'published' && plan.features.includes(feature)
  );
  if (granting.length === 0) return undefined;
  const monthlyPaise = (plan: PlanConfig) =>
    plan.prices.find((p) => p.interval === 'month')?.amountPaise ?? Number.MAX_SAFE_INTEGER;
  return [...granting].sort((a, b) => monthlyPaise(a) - monthlyPaise(b))[0].id;
}

export function validatePlanConfig(plan: PlanConfig): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(plan.version) || plan.version < 1) {
    errors.push(`Plan ${plan.id}: version must be a positive integer.`);
  }
  for (const price of plan.prices) {
    if (!Number.isInteger(price.amountPaise) || price.amountPaise < 0) {
      errors.push(`Plan ${plan.id}: amountPaise must be a non-negative integer.`);
    }
  }
  for (const feature of plan.features) {
    if (!isFeatureKey(feature)) errors.push(`Plan ${plan.id}: unknown feature key "${feature}".`);
  }
  if (new Set(plan.features).size !== plan.features.length) {
    errors.push(`Plan ${plan.id}: duplicate feature keys.`);
  }
  for (const [key, value] of Object.entries(plan.quotas)) {
    if (!Number.isInteger(value) || value < 0) {
      errors.push(`Plan ${plan.id}: quota ${key} must be a non-negative integer.`);
    }
  }
  if (!Number.isInteger(plan.seatsIncluded) || plan.seatsIncluded < 1) {
    errors.push(`Plan ${plan.id}: seatsIncluded must be a positive integer.`);
  }
  return errors;
}

export type CommercialMode = 'off' | 'preview' | 'sandbox' | 'live';

export interface CommercialModeResolution {
  mode: CommercialMode;
  /** True only when every live gate is explicitly set. No provider exists yet. */
  paymentsEnabled: boolean;
  externalAiEnabled: boolean;
}

/**
 * Commercial kill-switches. Defaults are safe: preview mode, payments off,
 * external AI off. Live payments would require mode=live AND
 * CLPA_PAYMENTS_ENABLED=true AND CLPA_OWNER_LIVE_APPROVAL=true (owner +
 * professional-conduct review); this foundation ships no payment provider,
 * so even then no checkout can occur. External AI likewise requires
 * CLPA_EXTERNAL_AI_ENABLED=true AND CLPA_OWNER_LIVE_APPROVAL=true — the
 * enable flag alone never resolves AI on, in any mode (fail-closed).
 */
export function resolveCommercialMode(
  env: Record<string, string | undefined> = process.env
): CommercialModeResolution {
  const raw = (env.CLPA_COMMERCIAL_MODE ?? '').trim().toLowerCase();
  const mode: CommercialMode =
    raw === 'off' || raw === 'sandbox' || raw === 'live' ? raw : 'preview';
  const ownerLiveApproval = env.CLPA_OWNER_LIVE_APPROVAL === 'true';
  const paymentsEnabled =
    mode === 'live' &&
    env.CLPA_PAYMENTS_ENABLED === 'true' &&
    ownerLiveApproval;
  return {
    mode,
    paymentsEnabled,
    externalAiEnabled:
      env.CLPA_EXTERNAL_AI_ENABLED === 'true' && ownerLiveApproval,
  };
}
