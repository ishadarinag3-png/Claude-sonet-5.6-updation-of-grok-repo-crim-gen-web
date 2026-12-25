import { z } from 'zod';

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

const ServerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).optional(),
  APP_URL: z.string().url().optional().or(z.literal('')),
  NEXT_PUBLIC_ACADEMY_ID: z.string().optional(),
  NEXT_PUBLIC_ACADEMY_JURISDICTION: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
});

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

export function containsCivilAcademyIdentifier(value: string | undefined | null): boolean {
  if (!value) return false;
  return FORBIDDEN_CIVIL_PATTERNS.some((pattern) => pattern.test(value));
}

export function assertCriminalAcademyIsolation(
  firebaseCfg: FirebaseBindingConfig,
  envInput: Record<string, string | undefined> = process.env
): void {
  const rawAcademyId = envInput.NEXT_PUBLIC_ACADEMY_ID?.trim();
  const academyId = rawAcademyId || ACADEMY_IDENTITY.id;

  const inspectableFields: [string, string | undefined][] = [
    ['NEXT_PUBLIC_ACADEMY_ID', academyId],
    ['firebase.projectId', firebaseCfg.projectId],
    ['firebase.firestoreDatabaseId', firebaseCfg.firestoreDatabaseId],
    ['firebase.authDomain', firebaseCfg.authDomain],
    ['firebase.storageBucket', firebaseCfg.storageBucket],
    ['APP_URL', envInput.APP_URL],
  ];

  for (const [label, val] of inspectableFields) {
    if (containsCivilAcademyIdentifier(val)) {
      throw new Error(
        `[CLPA Isolation Guard] Refusing startup: ${label} appears to reference a Civil Academy resource.`
      );
    }
  }

  if (firebaseCfg.firestoreDatabaseId !== ACADEMY_IDENTITY.expectedFirestoreDatabaseId) {
    throw new Error(
      `[CLPA Isolation Guard] Unexpected Firestore database ID "${firebaseCfg.firestoreDatabaseId}". Expected "${ACADEMY_IDENTITY.expectedFirestoreDatabaseId}".`
    );
  }

  if (firebaseCfg.projectId !== ACADEMY_IDENTITY.expectedFirebaseProjectId) {
    throw new Error(
      `[CLPA Isolation Guard] Unexpected Firebase project ID "${firebaseCfg.projectId}". Expected "${ACADEMY_IDENTITY.expectedFirebaseProjectId}".`
    );
  }
}

/**
 * Public (`NEXT_PUBLIC_*`) variables are inlined into the browser bundle, so
 * a secret under that prefix is published, not configured. Only the exact
 * names below are known-public; adding a new public variable that carries a
 * secret-shaped name requires a deliberate allowlist entry here after review
 * (for example a genuinely public web API identifier), never a pattern
 * exemption. Error messages name the variable only — never its value.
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

const PUBLIC_SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b/,
];

export function findPublicEnvSecretViolations(
  envInput: Record<string, string | undefined>
): string[] {
  const violations: string[] = [];
  for (const [name, rawValue] of Object.entries(envInput)) {
    if (!name.startsWith('NEXT_PUBLIC_')) continue;
    if (PUBLIC_ENV_ALLOWLIST.has(name)) continue;
    const value = rawValue?.trim() ?? '';
    if (!value) continue;
    const suffix = name.slice('NEXT_PUBLIC_'.length);
    const nameShaped = PUBLIC_SECRET_NAME_MARKERS.some((marker) => suffix.includes(marker));
    const valueShaped = PUBLIC_SECRET_VALUE_PATTERNS.some((pattern) => pattern.test(value));
    if (nameShaped || valueShaped) {
      violations.push(
        `Security violation: ${name} must never be defined. NEXT_PUBLIC_* variables are shipped to the browser; keep secrets strictly server-side.`
      );
    }
  }
  return violations;
}

export function validateRuntimeEnvironment(
  firebaseCfg: FirebaseBindingConfig,
  envInput: Record<string, string | undefined> = process.env
): EnvValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  const parsed = ServerEnvSchema.safeParse({
    NODE_ENV: envInput.NODE_ENV,
    APP_URL: envInput.APP_URL,
    NEXT_PUBLIC_ACADEMY_ID: envInput.NEXT_PUBLIC_ACADEMY_ID,
    NEXT_PUBLIC_ACADEMY_JURISDICTION: envInput.NEXT_PUBLIC_ACADEMY_JURISDICTION,
    GEMINI_API_KEY: envInput.GEMINI_API_KEY,
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`Env validation error at ${issue.path.join('.') || 'root'}: ${issue.message}`);
    }
  }

  let isolationVerified = false;
  try {
    assertCriminalAcademyIsolation(firebaseCfg, envInput);
    isolationVerified = true;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Criminal Academy isolation check failed.');
  }

  const rawAcademyId = envInput.NEXT_PUBLIC_ACADEMY_ID?.trim();
  if (rawAcademyId && rawAcademyId !== ACADEMY_IDENTITY.id && !containsCivilAcademyIdentifier(rawAcademyId)) {
    warnings.push(
      `Custom NEXT_PUBLIC_ACADEMY_ID "${rawAcademyId}" detected; defaulting canonical identity to "${ACADEMY_IDENTITY.id}".`
    );
  }

  const geminiKeyRaw = envInput.GEMINI_API_KEY?.trim() ?? '';
  const geminiKeyConfigured =
    geminiKeyRaw.length > 0 && geminiKeyRaw !== 'MY_GEMINI_API_KEY';

  if (!geminiKeyConfigured) {
    warnings.push('GEMINI_API_KEY is not configured; server-side AI features require a runtime key.');
  }

  const externalAiEnabled = envInput.CLPA_EXTERNAL_AI_ENABLED === 'true';
  if (envInput.NODE_ENV === 'production') {
    const secret = envInput.RESEARCH_TOKEN_SECRET?.trim() ?? '';
    // A configured-but-too-short secret is misconfiguration in production
    // even while external AI is off: the research token signer fails closed
    // on it at runtime (F10), so surface it at startup instead. An absent
    // secret with external AI off stays allowed so preview deployments
    // without AI still boot; enabling AI makes it mandatory (below).
    if (secret.length > 0 && secret.length < 32) {
      errors.push('RESEARCH_TOKEN_SECRET must be at least 32 characters in production.');
    }
    const paymentsRequested =
      (envInput.CLPA_COMMERCIAL_MODE ?? '').trim().toLowerCase() === 'live' &&
      envInput.CLPA_PAYMENTS_ENABLED === 'true' &&
      envInput.CLPA_OWNER_LIVE_APPROVAL === 'true';
    if (externalAiEnabled || paymentsRequested) {
      // The durable adapter implementation exists but no live transactional
      // client is injected by this repo (see firestore-durable-store.server).
      // Naming a backend in
      // CLPA_DURABLE_STORE is not an implementation, and in-memory quota
      // state must never enforce production AI credits or subscriptions.
      errors.push(
        'Durable entitlement/quota store adapter is not wired; external AI and live payments must remain disabled in production.'
      );
    }
    if (externalAiEnabled) {
      if (secret.length === 0) {
        errors.push('RESEARCH_TOKEN_SECRET must be at least 32 characters in production when external AI is enabled.');
      }
      if (!geminiKeyConfigured) {
        errors.push('GEMINI_API_KEY must be configured in production when external AI is enabled.');
      }
    }
  }

  errors.push(...findPublicEnvSecretViolations(envInput));

  const appUrlRaw = envInput.APP_URL?.trim() ?? '';
  const appUrlConfigured = appUrlRaw.length > 0 && appUrlRaw !== 'MY_APP_URL';

  return {
    ok: errors.length === 0,
    academyId: ACADEMY_IDENTITY.id,
    jurisdiction: envInput.NEXT_PUBLIC_ACADEMY_JURISDICTION || ACADEMY_IDENTITY.jurisdiction,
    isolationVerified,
    geminiKeyConfigured,
    appUrlConfigured,
    firestoreDatabaseId: firebaseCfg.firestoreDatabaseId,
    errors,
    warnings,
  };
}
