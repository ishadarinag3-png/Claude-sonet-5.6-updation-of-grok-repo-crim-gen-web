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

// Shared seed catalogue: deep-frozen so no caller can rewrite prices,
// quotas, features or status (e.g. grant the free plan AI features) by
// mutating a returned plan. Callers needing a variant clone first.
for (const plan of SEED_PLANS) {
  Object.freeze(plan.name);
  Object.freeze(plan.tagline);
  for (const price of plan.prices) Object.freeze(price);
  Object.freeze(plan.prices);
  Object.freeze(plan.features);
  Object.freeze(plan.quotas);
  Object.freeze(plan);
}
Object.freeze(SEED_PLANS);

export const FREE_PLAN: PlanConfig = SEED_PLANS[0];

export function getSeedPlan(id: string): PlanConfig | undefined {
  if (typeof id !== 'string') return undefined;
  return SEED_PLANS.find((plan) => plan.id === id);
}

/** Cheapest published seed plan granting a feature, for paywall messaging. */
export function cheapestPlanForFeature(feature: FeatureKey): PlanId | undefined {
  if (!isFeatureKey(feature)) return undefined;
  const granting = SEED_PLANS.filter(
    (plan) => plan.status === 'published' && plan.features.includes(feature)
  );
  if (granting.length === 0) return undefined;
  // A malformed (NaN/string/negative) monthly price must never win the
  // sort and present a bogus plan as cheapest; it prices as most expensive.
  const monthlyPaise = (plan: PlanConfig) => {
    const amount = plan.prices.find((p) => p.interval === 'month')?.amountPaise;
    return Number.isSafeInteger(amount) && (amount as number) >= 0
      ? (amount as number)
      : Number.MAX_SAFE_INTEGER;
  };
  return [...granting].sort((a, b) => monthlyPaise(a) - monthlyPaise(b))[0].id;
}

const PLAN_IDS: readonly string[] = ['free', 'student', 'advocate', 'chamber', 'institutional'];
const PLAN_STATUSES: readonly string[] = ['draft', 'published', 'archived'];
const QUOTA_KEYS = [
  'aiCreditsPerMonth',
  'draftingTemplates',
  'researchFolders',
  'judgmentSearchesPerDay',
  'exportsPerMonth',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate a plan declaration fail-closed: malformed shapes (non-record
 * plan/prices/quotas, bogus id/status/visibility/currency/interval,
 * truthy-string taxInclusive, NaN/string/float/negative amounts or
 * quotas, duplicate price intervals, missing locales) are errors, never
 * a TypeError and never silently accepted. Error text names fields only;
 * supplied values are not echoed beyond a well-formed plan id.
 */
export function validatePlanConfig(plan: PlanConfig): string[] {
  if (!isRecord(plan)) return ['Plan declaration is malformed: expected an object.'];
  // Snapshot every declared field exactly once, inside a guard: flipping
  // getters cannot validate as one plan and read as another, and
  // throwing getters/proxies are a malformed declaration, never a throw.
  let snap: Record<string, unknown>;
  try {
    const raw = plan as unknown as Record<string, unknown>;
    const snapshotText = (value: unknown): unknown =>
      isRecord(value) ? { en: value.en, pa: value.pa, hi: value.hi } : value;
    const prices = raw.prices;
    const features = raw.features;
    const quotas = raw.quotas;
    snap = {
      id: raw.id,
      status: raw.status,
      visibility: raw.visibility,
      version: raw.version,
      trialDays: raw.trialDays,
      seatsIncluded: raw.seatsIncluded,
      name: snapshotText(raw.name),
      tagline: snapshotText(raw.tagline),
      prices: Array.isArray(prices)
        ? prices.slice(0, 10001).map((price) =>
            isRecord(price)
              ? {
                  currency: price.currency,
                  interval: price.interval,
                  taxInclusive: price.taxInclusive,
                  amountPaise: price.amountPaise,
                }
              : price
          )
        : prices,
      features: Array.isArray(features) ? features.slice(0, 10001) : features,
      quotas: isRecord(quotas) ? { ...quotas } : quotas,
    };
  } catch {
    return ['Plan declaration is malformed: expected an object.'];
  }
  const errors: string[] = [];
  const label = typeof snap.id === 'string' && PLAN_IDS.includes(snap.id) ? snap.id : 'unknown';
  if (!PLAN_IDS.includes(snap.id as string)) {
    errors.push(`Plan ${label}: id must be one of ${PLAN_IDS.join(', ')}.`);
  }
  if (!PLAN_STATUSES.includes(snap.status as string)) {
    errors.push(`Plan ${label}: status must be draft, published or archived.`);
  }
  if (snap.visibility !== 'public' && snap.visibility !== 'hidden') {
    errors.push(`Plan ${label}: visibility must be public or hidden.`);
  }
  if (!Number.isSafeInteger(snap.version) || (snap.version as number) < 1 ||
      (snap.version as number) > 1000000) {
    errors.push(`Plan ${label}: version must be an integer in 1..1000000.`);
  }
  if (!Number.isSafeInteger(snap.trialDays) || (snap.trialDays as number) < 0 ||
      (snap.trialDays as number) > 366) {
    errors.push(`Plan ${label}: trialDays must be an integer in 0..366.`);
  }
  for (const field of ['name', 'tagline'] as const) {
    const text = snap[field] as Record<string, unknown> | undefined;
    if (
      !isRecord(text) ||
      (['en', 'pa', 'hi'] as const).some(
        (locale) => typeof text[locale] !== 'string' || !(text[locale] as string).trim() ||
          (text[locale] as string).length > 2000
      )
    ) {
      errors.push(`Plan ${label}: ${field} must carry non-empty en, pa and hi text.`);
    }
  }
  if (!Array.isArray(snap.prices) || snap.prices.length === 0 || snap.prices.length > 2) {
    errors.push(`Plan ${label}: prices must be a non-empty array of at most 2 intervals.`);
  } else {
    const intervals = new Set<string>();
    for (const price of snap.prices as unknown[]) {
      if (!isRecord(price)) {
        errors.push(`Plan ${label}: each price must be an object.`);
        continue;
      }
      if (price.currency !== 'INR') {
        errors.push(`Plan ${label}: price currency must be INR.`);
      }
      if (price.interval !== 'month' && price.interval !== 'year') {
        errors.push(`Plan ${label}: price interval must be month or year.`);
      } else if (intervals.has(price.interval)) {
        errors.push(`Plan ${label}: duplicate ${price.interval} price.`);
      } else {
        intervals.add(price.interval);
      }
      if (typeof price.taxInclusive !== 'boolean') {
        errors.push(`Plan ${label}: price taxInclusive must be a boolean.`);
      }
      // Bounded paise (Rs 1e10): a MAX_SAFE amount is a malformed
      // declaration, and downstream proration arithmetic must not round.
      if (!Number.isSafeInteger(price.amountPaise) || (price.amountPaise as number) < 0 ||
          (price.amountPaise as number) > 1_000_000_000_000) {
        errors.push(`Plan ${label}: amountPaise must be an integer in 0..1000000000000.`);
      }
    }
  }
  if (!Array.isArray(snap.features) || snap.features.length > 64) {
    errors.push(`Plan ${label}: features must be an array of at most 64 keys.`);
  } else {
    for (const feature of snap.features as unknown[]) {
      if (!isFeatureKey(feature)) errors.push(`Plan ${label}: unknown feature key.`);
    }
    if (new Set(snap.features as unknown[]).size !== (snap.features as unknown[]).length) {
      errors.push(`Plan ${label}: duplicate feature keys.`);
    }
  }
  if (!isRecord(snap.quotas)) {
    errors.push(`Plan ${label}: quotas must be an object.`);
  } else {
    for (const key of QUOTA_KEYS) {
      const value = snap.quotas[key];
      if (!Number.isSafeInteger(value) || (value as number) < 0 ||
          (value as number) > 1_000_000_000) {
        errors.push(`Plan ${label}: quota ${key} must be an integer in 0..1000000000.`);
      }
    }
    for (const key of Object.keys(snap.quotas)) {
      if (!(QUOTA_KEYS as readonly string[]).includes(key)) {
        errors.push(`Plan ${label}: unknown quota key.`);
      }
    }
  }
  if (!Number.isSafeInteger(snap.seatsIncluded) || (snap.seatsIncluded as number) < 1 ||
      (snap.seatsIncluded as number) > 100000) {
    errors.push(`Plan ${label}: seatsIncluded must be an integer in 1..100000.`);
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
const COMMERCIAL_ENV_KEYS = [
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
] as const;

export function resolveCommercialMode(
  env: Record<string, string | undefined> = process.env
): CommercialModeResolution {
  // A malformed (non-record) env declaration fails closed to off; it can
  // neither throw nor mask the process posture into an enabled state.
  if (!isRecord(env)) {
    return { mode: 'off', paymentsEnabled: false, externalAiEnabled: false };
  }
  // Inheritance direction (grant decision): an omitted key may inherit
  // only a RESTRICTIVE process declaration — mode off/preview, or an
  // enable/approval value other than strict 'true'. An enabling value
  // (mode sandbox/live, CLPA_*_ENABLED=true, owner approval=true) is
  // never inherited into a partial env object, so a partial declaration
  // can never become enabled by ambient process state. Enablement
  // requires every gate explicitly declared in the supplied env; with
  // no env argument the default is process.env itself, whose set keys
  // are the explicit declaration. Reporting/validation callers that
  // must surface a requested gate (ops-health, release-preflight, env
  // validation) resolve requested-enable inheritance themselves and
  // pass the result explicitly. An explicitly declared key — including
  // explicit undefined — always wins. Non-string values are preserved
  // and simply never satisfy the strict comparisons below.
  // Snapshot only the commercial keys, each exactly once, inside a
  // guard: flipping getters cannot declare one mode and resolve
  // another, throwing getters/proxies fail closed to off, and an
  // unrelated throwing key in the env object is never read.
  const resolved: Record<string, unknown> = {};
  try {
    for (const key of COMMERCIAL_ENV_KEYS) {
      if (key in env) resolved[key] = (env as Record<string, unknown>)[key];
    }
  } catch {
    return { mode: 'off', paymentsEnabled: false, externalAiEnabled: false };
  }
  for (const key of COMMERCIAL_ENV_KEYS) {
    if (key in resolved) continue;
    const processValue = process.env[key];
    const restrictive =
      key === 'CLPA_COMMERCIAL_MODE'
        ? typeof processValue === 'string' &&
          ['off', 'preview'].includes(processValue.trim().toLowerCase())
        : processValue !== 'true';
    if (restrictive) resolved[key] = processValue;
  }
  const rawMode = resolved.CLPA_COMMERCIAL_MODE;
  const raw = typeof rawMode === 'string' ? rawMode.trim().toLowerCase() : '';
  const mode: CommercialMode =
    raw === 'off' || raw === 'sandbox' || raw === 'live' ? raw : 'preview';
  // Strict 'true' only: truthy strings ('yes', '1', 'TRUE', ' true ') and
  // non-string truthy values never enable payments or external AI.
  const ownerLiveApproval = resolved.CLPA_OWNER_LIVE_APPROVAL === 'true';
  const paymentsEnabled =
    mode === 'live' &&
    resolved.CLPA_PAYMENTS_ENABLED === 'true' &&
    ownerLiveApproval;
  return {
    mode,
    paymentsEnabled,
    externalAiEnabled:
      resolved.CLPA_EXTERNAL_AI_ENABLED === 'true' && ownerLiveApproval,
  };
}
