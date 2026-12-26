/**
 * Feature-key catalogue for the preview-mode commercial foundation.
 *
 * Plans grant feature keys; server code checks keys, never tier names, so the
 * owner can repackage plans without code changes. This catalogue grants
 * nothing by itself: entitlement resolution lives in ./entitlements, and
 * payments / external AI remain disabled unless separately authorised.
 */

export const FEATURE_KEYS = [
  'courses.preview',
  'courses.full',
  'glossary.full',
  'judgment.search.basic',
  'judgment.search.advanced',
  'judgment.fulltext',
  'precedent.intelligence',
  'drafting.studio',
  'advocate.diary',
  'chamber.workspace',
  'evidence.workbench',
  'court.workflows',
  'ai.tutor',
  'ai.analyze_doc',
  'ai.deep_research',
  'ai.diagram',
  'ai.semantic_search',
  'exports.pdf',
  'institution.admin',
] as const;

// Shared catalogue: frozen so no caller can mint a feature key at runtime.
Object.freeze(FEATURE_KEYS);

export type FeatureKey = (typeof FEATURE_KEYS)[number];

const FEATURE_KEY_SET: ReadonlySet<string> = new Set(FEATURE_KEYS);

export function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === 'string' && FEATURE_KEY_SET.has(value);
}

/**
 * AI credit cost per request for AI-backed features. Costs are charged
 * against the plan's monthly AI-credit allowance via the usage ledger
 * (reserve -> commit/release). Non-AI features cost 0 credits.
 */
export const AI_FEATURE_CREDIT_COSTS: Readonly<Partial<Record<FeatureKey, number>>> =
  Object.freeze({
    'ai.tutor': 1,
    'ai.semantic_search': 1,
    'ai.diagram': 3,
    'ai.analyze_doc': 5,
    'ai.deep_research': 10,
  });

export function creditCostForFeature(feature: FeatureKey): number {
  // Unknown/bogus feature declarations fail closed at an unpayable cost:
  // never 0 (free) and never a prototype-chain value ('constructor').
  if (!isFeatureKey(feature)) return Number.MAX_SAFE_INTEGER;
  const cost = Object.hasOwn(AI_FEATURE_CREDIT_COSTS, feature)
    ? AI_FEATURE_CREDIT_COSTS[feature]
    : undefined;
  if (cost === undefined) return 0;
  return Number.isSafeInteger(cost) && cost >= 0 ? cost : Number.MAX_SAFE_INTEGER;
}
