/**
 * Permanent Criminal Law Practice Academy (CLPA) Project Identity & Isolation Constants
 * Requirement traceability: P01.05 (Project Isolation), E01.07 (Security Foundation)
 */
export const ACADEMY_IDENTITY = {
  id: 'criminal-law-practice-academy',
  shortCode: 'CLPA',
  name: 'Criminal Law Practice Academy',
  tagline: 'Learn the Law. Understand the Courts. Practise Independently.',
  credit: 'Developed by Shergill',
  jurisdiction: 'IN-PB',
  focusCourts: [
    'Sangrur District Courts',
    'Sunam Court Complex',
    'Punjab and Haryana High Court, Chandigarh',
  ],
  expectedFirebaseProjectId: 'intelligent-cosine-kghtt',
  expectedFirestoreDatabaseId: 'ai-studio-c194453a-9f2e-4abf-80c2-d86a48ee2b34',
  soleOwnerEmail: 'babbushergill73@gmail.com',
} as const;

export const FORBIDDEN_CIVIL_PATTERNS = [
  /civil[-_\s]?law[-_\s]?practice/i,
  /civil[-_\s]?academy/i,
  /civil[-_\s]?litigation/i,
  /\bcivil_db\b/i,
] as const;

export interface FirebaseBindingConfig {
  projectId: string;
  firestoreDatabaseId: string;
  authDomain?: string;
  storageBucket?: string;
  appId?: string;
}

export interface EnvValidationReport {
  ok: boolean;
  academyId: string;
  jurisdiction: string;
  isolationVerified: boolean;
  geminiKeyConfigured: boolean;
  appUrlConfigured: boolean;
  firestoreDatabaseId: string;
  errors: string[];
  warnings: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Snapshot a declaration once; a throwing getter makes it malformed. */
function snapshotRecord(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  try {
    return Object.fromEntries(Object.entries(value));
  } catch {
    return null;
  }
}

/** Env keys this module reads; omitted keys inherit the process env. */
const KNOWN_ENV_KEYS = [
  'NODE_ENV',
  'APP_URL',
  'NEXT_PUBLIC_ACADEMY_ID',
  'NEXT_PUBLIC_ACADEMY_JURISDICTION',
  'GEMINI_API_KEY',
  'RESEARCH_TOKEN_SECRET',
  'CLPA_COMMERCIAL_MODE',
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
] as const;

/**
 * Effective env fail-closed (reporting/validation only): omitted
 * known keys (and omitted NEXT_PUBLIC_* keys) inherit the actual
 * process env, so env:{} can never mask production validation, a
 * requested enable gate or a public secret — here inheritance only
 * makes the validation outcome stricter and grants nothing. Grant
 * decisions (resolveCommercialMode, resolveFeatureFlags, payment
 * provider selection, proxy trust) never inherit enabling values
 * into a partial env object. An explicitly declared key — including
 * explicit undefined — always wins. A malformed (non-record)
 * declaration resolves to null; callers fail closed on that.
 */
function resolveEnv(envInput: unknown): Record<string, unknown> | null {
  const declared = snapshotRecord(envInput);
  if (!declared) return null;
  const resolved: Record<string, unknown> = { ...declared };
  for (const key of KNOWN_ENV_KEYS) {
    if (!(key in declared)) resolved[key] = process.env[key];
  }
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('NEXT_PUBLIC_') && !(key in declared)) {
      resolved[key] = process.env[key];
    }
  }
  return resolved;
}

function stringValue(env: Record<string, unknown>, key: string): string | undefined {
  const value = env[key];
  return typeof value === 'string' ? value : undefined;
}

export function containsCivilAcademyIdentifier(value: string | undefined | null): boolean {
  if (value === undefined || value === null || value === '') return false;
  // An uninspectable (non-string) identifier fails closed: it cannot be
  // proven free of a Civil Academy reference.
  if (typeof value !== 'string') return true;
  return FORBIDDEN_CIVIL_PATTERNS.some((pattern) => pattern.test(value));
}

export function assertCriminalAcademyIsolation(
  firebaseCfg: FirebaseBindingConfig,
  envInput: Record<string, string | undefined> = process.env
): void {
  const cfg = snapshotRecord(firebaseCfg);
  const env = resolveEnv(envInput);
  if (!cfg || !env) {
    throw new Error(
      '[CLPA Isolation Guard] Refusing startup: firebase config or env declaration is malformed.'
    );
  }
  const rawAcademyId = stringValue(env, 'NEXT_PUBLIC_ACADEMY_ID')?.trim();
  const academyId = rawAcademyId || ACADEMY_IDENTITY.id;

  const inspectableFields: [string, unknown][] = [
    ['NEXT_PUBLIC_ACADEMY_ID', academyId],
    ['NEXT_PUBLIC_ACADEMY_JURISDICTION', env.NEXT_PUBLIC_ACADEMY_JURISDICTION],
    ['firebase.projectId', cfg.projectId],
    ['firebase.firestoreDatabaseId', cfg.firestoreDatabaseId],
    ['firebase.authDomain', cfg.authDomain],
    ['firebase.storageBucket', cfg.storageBucket],
    ['firebase.appId', cfg.appId],
    ['APP_URL', env.APP_URL],
  ];

  for (const [label, val] of inspectableFields) {
    if (val !== undefined && containsCivilAcademyIdentifier(val as string)) {
      throw new Error(
        `[CLPA Isolation Guard] Refusing startup: ${label} appears to reference a Civil Academy resource or is malformed.`
      );
    }
  }

  if (cfg.firestoreDatabaseId !== ACADEMY_IDENTITY.expectedFirestoreDatabaseId) {
    throw new Error(
      `[CLPA Isolation Guard] Unexpected Firestore database ID. Expected "${ACADEMY_IDENTITY.expectedFirestoreDatabaseId}".`
    );
  }

  if (cfg.projectId !== ACADEMY_IDENTITY.expectedFirebaseProjectId) {
    throw new Error(
      `[CLPA Isolation Guard] Unexpected Firebase project ID. Expected "${ACADEMY_IDENTITY.expectedFirebaseProjectId}".`
    );
  }
}

/**
 * Public (`NEXT_PUBLIC_*`) variables are inlined into the browser bundle, so
 * a secret under that prefix is published, not configured. Only the exact
 * names below are known-public; adding a new public variable that carries a
 * secret-shaped name requires a deliberate allowlist entry here after review
 * (for example a genuinely public web API identifier), never a pattern
 * exemption. The allowlist exempts the name only — a secret-shaped value
 * under an allowlisted name is still a violation. Error messages name the
 * variable only — never its value.
 */
export const PUBLIC_ENV_ALLOWLIST: ReadonlySet<string> = new Set([
  'NEXT_PUBLIC_ACADEMY_ID',
  'NEXT_PUBLIC_ACADEMY_JURISDICTION',
]);

const PUBLIC_SECRET_NAME_MARKERS = [
  'SECRET',
  'TOKEN',
  'PASSWORD',
  'PASSWD',
  'PRIVATE',
  'API_KEY',
  'APIKEY',
  'ACCESS_KEY',
  'CREDENTIAL',
  'SERVICE_ACCOUNT',
  'WEBHOOK',
  'SIGNING',
  'ENCRYPTION_KEY',
] as const;

/** Whole `_`-separated name tokens that mark a secret-bearing variable. */
const PUBLIC_SECRET_NAME_TOKENS: ReadonlySet<string> = new Set([
  'KEY',
  'AUTH',
  'BEARER',
  'SESSION',
  'COOKIE',
  'DSN',
]);

const PUBLIC_SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\b(?:sk|rk|whsec)_(?:live|test)_[A-Za-z0-9]{16,}\b/,
  /\brzp_(?:live|test)_[A-Za-z0-9]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/,
];

function isSecretShapedValue(value: string): boolean {
  return PUBLIC_SECRET_VALUE_PATTERNS.some((pattern) => pattern.test(value));
}

export function findPublicEnvSecretViolations(
  envInput: Record<string, string | undefined>
): string[] {
  const env = snapshotRecord(envInput);
  if (!env) {
    return [
      'Security violation: public env declaration is malformed; NEXT_PUBLIC_* variables cannot be verified secret-free.',
    ];
  }
  const violations: string[] = [];
  for (const [name, rawValue] of Object.entries(env)) {
    if (!name.startsWith('NEXT_PUBLIC_')) continue;
    if (rawValue === undefined || rawValue === '') continue;
    if (typeof rawValue !== 'string') {
      violations.push(
        `Security violation: ${name} has a malformed (non-string) value. NEXT_PUBLIC_* variables are shipped to the browser; keep secrets strictly server-side.`
      );
      continue;
    }
    const value = rawValue.trim();
    if (!value) continue;
    const suffix = name.slice('NEXT_PUBLIC_'.length).toUpperCase();
    const nameShaped =
      !PUBLIC_ENV_ALLOWLIST.has(name) &&
      (PUBLIC_SECRET_NAME_MARKERS.some((marker) => suffix.includes(marker)) ||
        suffix.split('_').some((token) => PUBLIC_SECRET_NAME_TOKENS.has(token)));
    if (nameShaped || isSecretShapedValue(value)) {
      violations.push(
        `Security violation: ${name} must never be defined. NEXT_PUBLIC_* variables are shipped to the browser; keep secrets strictly server-side.`
      );
    }
  }
  return violations;
}

type FlagState = 'true' | 'false' | 'absent' | 'invalid';

/** Strict boolean declaration: only exact 'true'/'false' are valid. */
function flagState(env: Record<string, unknown>, key: string): FlagState {
  const value = env[key];
  if (value === undefined || value === '') return 'absent';
  if (value === 'true') return 'true';
  if (value === 'false') return 'false';
  return 'invalid';
}

/**
 * An invalid declaration that nevertheless looks like an attempted
 * enable ('yes', '1', 'TRUE', boolean true, …). It never enables
 * anything — every gate compares strict 'true' — but production
 * validation treats it as requested so the misconfiguration surfaces
 * with the durable-store/secret errors instead of passing silently.
 */
function flagRequested(env: Record<string, unknown>, key: string): boolean {
  const value = env[key];
  if (value === 'true' || value === true || value === 1) return true;
  return (
    typeof value === 'string' &&
    ['true', 'yes', 'on', '1'].includes(value.trim().toLowerCase())
  );
}

const PLACEHOLDER_VALUES: ReadonlySet<string> = new Set([
  'my_gemini_api_key',
  'my_app_url',
  'placeholder',
  'changeme',
  'change-me',
]);

function isConfiguredValue(raw: string | undefined): boolean {
  const value = raw?.trim() ?? '';
  return value.length > 0 && !PLACEHOLDER_VALUES.has(value.toLowerCase());
}

export function validateRuntimeEnvironment(
  firebaseCfg: FirebaseBindingConfig,
  envInput: Record<string, string | undefined> = process.env
): EnvValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  const env = resolveEnv(envInput);
  if (!env) {
    errors.push('Env declaration is malformed: expected an object of string values.');
  }
  const effective: Record<string, unknown> = env ?? {};

  // Non-string declarations for known keys are misconfiguration, named
  // by key only; the values are never echoed.
  for (const key of KNOWN_ENV_KEYS) {
    const value = effective[key];
    if (value !== undefined && typeof value !== 'string') {
      errors.push(`Env validation error at ${key}: value must be a string.`);
    }
  }

  const nodeEnv = stringValue(effective, 'NODE_ENV');
  const nodeEnvInvalid =
    nodeEnv !== undefined &&
    nodeEnv !== '' &&
    !['development', 'production', 'test'].includes(nodeEnv);
  if (nodeEnvInvalid) {
    errors.push('Env validation error at NODE_ENV: must be development, production or test.');
  }
  // A bogus NODE_ENV in a production process must not skip the
  // production checks below.
  const productionChecks =
    nodeEnv === 'production' ||
    (nodeEnvInvalid && process.env.NODE_ENV === 'production') ||
    (effective.NODE_ENV !== undefined &&
      typeof effective.NODE_ENV !== 'string' &&
      process.env.NODE_ENV === 'production');

  const appUrlRaw = stringValue(effective, 'APP_URL')?.trim() ?? '';
  let appUrlConfigured = false;
  if (appUrlRaw) {
    let appUrlValid = false;
    try {
      const url = new URL(appUrlRaw);
      appUrlValid =
        (url.protocol === 'https:' || url.protocol === 'http:') &&
        !url.username &&
        !url.password;
    } catch {
      appUrlValid = false;
    }
    if (!appUrlValid) {
      errors.push(
        'Env validation error at APP_URL: must be an http(s) URL without embedded credentials.'
      );
    } else {
      appUrlConfigured = isConfiguredValue(appUrlRaw);
    }
  }

  // Strict flag/mode declarations: truthy strings and bogus modes are
  // errors here even though every gate already treats them as OFF, so
  // an operator who believes AI/payments are enabled is told otherwise
  // at startup instead of the declaration passing silently.
  for (const key of [
    'CLPA_EXTERNAL_AI_ENABLED',
    'CLPA_PAYMENTS_ENABLED',
    'CLPA_OWNER_LIVE_APPROVAL',
  ] as const) {
    if (flagState(effective, key) === 'invalid') {
      errors.push(
        `Env validation error at ${key}: must be exactly "true" or "false" when set.`
      );
    }
  }
  const rawMode = stringValue(effective, 'CLPA_COMMERCIAL_MODE');
  const mode = (rawMode ?? '').trim().toLowerCase();
  if (mode && !['off', 'preview', 'sandbox', 'live'].includes(mode)) {
    errors.push(
      'Env validation error at CLPA_COMMERCIAL_MODE: must be off, preview, sandbox or live when set.'
    );
  }

  let isolationVerified = false;
  try {
    assertCriminalAcademyIsolation(firebaseCfg, effective as Record<string, string | undefined>);
    isolationVerified = true;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Criminal Academy isolation check failed.');
  }

  const rawAcademyId = stringValue(effective, 'NEXT_PUBLIC_ACADEMY_ID')?.trim();
  if (rawAcademyId && rawAcademyId !== ACADEMY_IDENTITY.id && !containsCivilAcademyIdentifier(rawAcademyId)) {
    // Echo only an innocuous slug-shaped value; a secret-shaped or
    // malformed supplied value is never echoed back into logs/reports.
    const echoable =
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(rawAcademyId) &&
      !isSecretShapedValue(rawAcademyId);
    warnings.push(
      echoable
        ? `Custom NEXT_PUBLIC_ACADEMY_ID "${rawAcademyId}" detected; defaulting canonical identity to "${ACADEMY_IDENTITY.id}".`
        : `Custom NEXT_PUBLIC_ACADEMY_ID detected; defaulting canonical identity to "${ACADEMY_IDENTITY.id}".`
    );
  }

  const geminiKeyConfigured = isConfiguredValue(stringValue(effective, 'GEMINI_API_KEY'));
  if (!geminiKeyConfigured) {
    warnings.push('GEMINI_API_KEY is not configured; server-side AI features require a runtime key.');
  }

  const externalAiRequested = flagRequested(effective, 'CLPA_EXTERNAL_AI_ENABLED');
  if (productionChecks) {
    const secret = stringValue(effective, 'RESEARCH_TOKEN_SECRET')?.trim() ?? '';
    // A configured-but-too-short secret is misconfiguration in production
    // even while external AI is off: the research token signer fails closed
    // on it at runtime (F10), so surface it at startup instead. An absent
    // secret with external AI off stays allowed so preview deployments
    // without AI still boot; enabling AI makes it mandatory (below).
    if (secret.length > 0 && secret.length < 32) {
      errors.push('RESEARCH_TOKEN_SECRET must be at least 32 characters in production.');
    }
    const paymentsRequested =
      mode === 'live' &&
      flagRequested(effective, 'CLPA_PAYMENTS_ENABLED') &&
      flagRequested(effective, 'CLPA_OWNER_LIVE_APPROVAL');
    if (externalAiRequested || paymentsRequested) {
      // The durable adapter implementation exists but no live transactional
      // client is injected by this repo (see firestore-durable-store.server).
      // Naming a backend in
      // CLPA_DURABLE_STORE is not an implementation, and in-memory quota
      // state must never enforce production AI credits or subscriptions.
      errors.push(
        'Durable entitlement/quota store adapter is not wired; external AI and live payments must remain disabled in production.'
      );
    }
    if (externalAiRequested) {
      if (secret.length === 0) {
        errors.push('RESEARCH_TOKEN_SECRET must be at least 32 characters in production when external AI is enabled.');
      }
      if (!geminiKeyConfigured) {
        errors.push('GEMINI_API_KEY must be configured in production when external AI is enabled.');
      }
    }
  }

  errors.push(...findPublicEnvSecretViolations(effective as Record<string, string | undefined>));

  // Jurisdiction is echoed in the report, so only a well-formed,
  // non-secret-shaped jurisdiction code may pass through; anything else
  // defaults to the canonical jurisdiction without echoing the value.
  const rawJurisdiction = stringValue(effective, 'NEXT_PUBLIC_ACADEMY_JURISDICTION')?.trim();
  const jurisdiction =
    rawJurisdiction &&
    /^[A-Za-z]{2}(-[A-Za-z0-9]{1,8})*$/.test(rawJurisdiction) &&
    !isSecretShapedValue(rawJurisdiction) &&
    !containsCivilAcademyIdentifier(rawJurisdiction)
      ? rawJurisdiction
      : ACADEMY_IDENTITY.jurisdiction;
  if (rawJurisdiction && jurisdiction !== rawJurisdiction) {
    warnings.push(
      `Malformed NEXT_PUBLIC_ACADEMY_JURISDICTION detected; defaulting to "${ACADEMY_IDENTITY.jurisdiction}".`
    );
  }

  const cfg = snapshotRecord(firebaseCfg);
  return {
    ok: errors.length === 0,
    academyId: ACADEMY_IDENTITY.id,
    jurisdiction,
    isolationVerified,
    geminiKeyConfigured,
    appUrlConfigured,
    firestoreDatabaseId:
      cfg && typeof cfg.firestoreDatabaseId === 'string' ? cfg.firestoreDatabaseId : '',
    errors,
    warnings,
  };
}
