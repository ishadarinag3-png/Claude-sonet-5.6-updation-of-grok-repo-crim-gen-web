/**
 * Phase 04 — Owner Administration Governance, Immutable Audit Trail & Content Revision Utilities
 * Synchronized verbatim with `firebase-blueprint.json` and `firestore.rules`.
 */


/** Deep-freeze shared constants so gates/transitions cannot be rewritten at runtime. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** Read each field exactly once; flipping/throwing getters fail closed. */
function snapshotFields(input: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: Record<string, unknown> = {};
  try {
    for (const k of keys) out[k] = (input as Record<string, unknown>)[k];
  } catch { return null; }
  return out;
}
const isString = (v: unknown): v is string => typeof v === 'string';

export const AUDIT_ACTIONS = deepFreeze([
  'create',
  'update',
  'delete',
  'publish',
  'archive',
  'revert',
  'approve',
  'reject',
  'resolve',
  'withdraw',
] as const);
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITY_TYPES = deepFreeze([
  'judgment',
  'course',
  'lesson',
  'roadmapStage',
  'correction',
  'contentRevision',
  'adminGrant',
  'localityFact',
  'sourceRegistry',
  'precedent',
  'studyChangeNotice',
  'courtAdapter',
  'intakeItem',
  'publicCourtStatus',
  'readerAlertSubscription',
] as const);
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export const REVISION_TARGET_TYPES = deepFreeze([
  'judgment',
  'course',
  'lesson',
  'roadmapStage',
  'statute',
  'precedent',
  'sourceRegistry',
] as const);
export type RevisionTargetType = (typeof REVISION_TARGET_TYPES)[number];

export const REVISION_STATUSES = deepFreeze([
  'draft',
  'in_review',
  'approved',
  'rejected',
  'superseded',
] as const);
export type RevisionStatus = (typeof REVISION_STATUSES)[number];

export const FIRESTORE_ID_REGEX = Object.freeze(/^[a-zA-Z0-9_-]{1,128}$/);
export const SLUG_REGEX = Object.freeze(/^[a-z0-9-]{3,120}$/);

export const GOVERNANCE_LIMITS = deepFreeze({
  auditSummaryMin: 3,
  auditSummaryMax: 500,
  sourceUrlMax: 600,
  revisionVersionMax: 32,
  revisionTitleMin: 3,
  revisionTitleMax: 220,
  revisionSummaryMin: 10,
  revisionSummaryMax: 3000,
  reviewNotesMax: 2000,
  lessonTitleMin: 3,
  lessonTitleMax: 220,
  lessonTitleLocalizedMax: 240,
  lessonSummaryMin: 10,
  lessonSummaryMax: 2000,
  lessonContentMin: 10,
  lessonContentMax: 20000,
  lessonPillarShortMax: 400,
  lessonPillarLongMax: 1000,
} as const);

export const ALLOWED_REVISION_TRANSITIONS: Record<RevisionStatus, RevisionStatus[]> = deepFreeze({
  draft: ['in_review'],
  in_review: ['approved', 'rejected', 'draft'],
  approved: ['superseded'],
  rejected: ['draft', 'in_review'],
  superseded: [],
});

export interface AuditEventRow {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  summary: string;
  sourceUrl?: string;
  createdAtLabel: string;
}

export interface ContentRevisionRow {
  id: string;
  targetType: RevisionTargetType;
  targetId: string;
  versionLabel: string;
  title: string;
  changeSummary: string;
  authoritativeSourceUrl?: string;
  reviewNotes?: string;
  status: RevisionStatus;
  authorUid: string;
  reviewerUid?: string;
  updatedAtLabel: string;
}

export interface FirestoreLessonRow {
  id: string;
  courseId: string;
  slug: string;
  title: string;
  titlePa?: string;
  titleHi?: string;
  summary: string;
  contentEn: string;
  contentPa?: string;
  contentHi?: string;
  whoPerforms?: string;
  whichOffice?: string;
  requiredDocument?: string;
  governingStatute?: string;
  nextStep?: string;
  commonObjections?: string;
  remedyProcedure?: string;
  status: 'draft' | 'published';
}

export function slugifyLegal(input: string, maxLen = 120): string {
  // Bound before regex scans: output is at most 120 chars, so an oversized
  // input is malformed, never scanned whole.
  if (!isString(input) || input.length > 16384) return '';
  if (!Number.isSafeInteger(maxLen) || maxLen < 1) return '';
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, Math.min(maxLen, 120))
    .replace(/-+$/g, '');
}

export function sanitizeFirestoreId(input: string, fallbackPrefix = 'rec'): string {
  const cleaned = isString(input) && input.length <= 16384
    ? input.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 128).replace(/-+$/g, '')
    : '';
  if (cleaned.length >= 1 && FIRESTORE_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  const prefix = isString(fallbackPrefix) && fallbackPrefix.length <= 16384
    ? fallbackPrefix.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/g, '')
    : '';
  return `${prefix || 'rec'}-${Date.now()}`.slice(0, 128);
}

export function isSafeHttpUrl(url: string): boolean {
  if (!isString(url)) return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > GOVERNANCE_LIMITS.sourceUrlMax || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.length > 0 &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

/**
 * HTTPS-only variant for audit-event `sourceUrl`, aligned with the
 * Firestore rules for `auditEvents`. Other URL fields (e.g. a revision's
 * `authoritativeSourceUrl`) keep using {@link isSafeHttpUrl} and may
 * still be plain HTTP. Like `isSafeHttpUrl`, an empty string means
 * "absent" and is accepted; callers only store non-empty values.
 * The literal lowercase `https://` prefix, minimum length and
 * no-whitespace checks mirror the rules (`^https://[^\s]+$`, 12–600
 * chars) so a value the client accepts cannot be rejected there
 * (the URL parser alone would also accept e.g. `HTTPS://…` or a
 * space in the path).
 */
export function isSafeHttpsUrl(url: string): boolean {
  if (!isString(url)) return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length < 12 || trimmed.length > GOVERNANCE_LIMITS.sourceUrlMax) return false;
  if (!trimmed.startsWith('https://') || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0 && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function generateAuditEventId(entityType: AuditEntityType, action: AuditAction): string {
  if (!(AUDIT_ENTITY_TYPES as readonly string[]).includes(entityType) ||
      !(AUDIT_ACTIONS as readonly string[]).includes(action)) {
    throw new Error('Unknown audit entity type or action.');
  }
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeFirestoreId(`aud-${Date.now()}-${entityType}-${action}-${rand}`, 'aud');
}

export function buildAuditEventFields(input: {
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  summary: string;
  sourceUrl?: string;
}): Record<string, string> {
  const snap = snapshotFields(input, [
    'actorUid', 'actorEmail', 'action', 'entityType', 'entityId', 'summary', 'sourceUrl',
  ]);
  if (!snap) throw new Error('Invalid audit event input.');
  const { actorUid, actorEmail, action, entityType, entityId: rawEntityId, summary: rawSummary, sourceUrl } = snap;
  if (!isString(action) || !(AUDIT_ACTIONS as readonly string[]).includes(action)) {
    throw new Error('Unknown audit action.');
  }
  if (!isString(entityType) || !(AUDIT_ENTITY_TYPES as readonly string[]).includes(entityType)) {
    throw new Error('Unknown audit entity type.');
  }
  if (!isString(actorUid) || !FIRESTORE_ID_REGEX.test(actorUid.trim())) {
    throw new Error('Audit actor UID is required.');
  }
  const email = isString(actorEmail) ? actorEmail.trim().toLowerCase() : '';
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Audit actor email is required.');
  }
  if (!isString(rawEntityId) || !rawEntityId.trim()) {
    throw new Error('Audit entity ID is required.');
  }
  if (!isString(rawSummary)) throw new Error('Audit summary must be at least 3 characters.');
  const entityId = sanitizeFirestoreId(rawEntityId, entityType);
  const summary = rawSummary.trim().slice(0, GOVERNANCE_LIMITS.auditSummaryMax);
  if (summary.length < GOVERNANCE_LIMITS.auditSummaryMin) {
    throw new Error('Audit summary must be at least 3 characters.');
  }

  const fields: Record<string, string> = {
    actorUid: actorUid.trim().slice(0, 128),
    actorEmail: email,
    action,
    entityType,
    entityId,
    summary,
  };

  // Audit `sourceUrl` is HTTPS-only (rules-aligned). A non-HTTPS value is
  // omitted rather than failing the whole atomic admin write; the primary
  // entity field it was copied from (which may allow HTTP) is unaffected.
  const trimmedUrl = isString(sourceUrl) ? sourceUrl.trim() : '';
  if (trimmedUrl && isSafeHttpsUrl(trimmedUrl)) {
    fields.sourceUrl = trimmedUrl.slice(0, GOVERNANCE_LIMITS.sourceUrlMax);
  }
  return fields;
}

export function validateRevisionDraft(input: {
  targetType: RevisionTargetType;
  targetId: string;
  versionLabel: string;
  title: string;
  changeSummary: string;
  authoritativeSourceUrl?: string;
  reviewNotes?: string;
  status: 'draft' | 'in_review';
}): { ok: true; sanitized: Record<string, string> } | { ok: false; error: string } {
  const snap = snapshotFields(input, [
    'targetType', 'targetId', 'versionLabel', 'title', 'changeSummary',
    'authoritativeSourceUrl', 'reviewNotes', 'status',
  ]);
  if (!snap) return { ok: false, error: 'Invalid revision input.' };
  // A revision can never be created directly approved/verified/superseded.
  if (!isString(snap.targetType) || !(REVISION_TARGET_TYPES as readonly string[]).includes(snap.targetType)) {
    return { ok: false, error: 'Unknown revision target type.' };
  }
  if (snap.status !== 'draft' && snap.status !== 'in_review') {
    return { ok: false, error: 'Revision must start as draft or in_review.' };
  }
  const targetId = isString(snap.targetId) ? snap.targetId.trim() : '';
  if (!FIRESTORE_ID_REGEX.test(targetId)) {
    return { ok: false, error: 'Target ID must contain only letters, numbers, hyphens, or underscores.' };
  }
  if (!isString(snap.versionLabel) || !isString(snap.title) || !isString(snap.changeSummary) ||
      (snap.authoritativeSourceUrl !== undefined && !isString(snap.authoritativeSourceUrl)) ||
      (snap.reviewNotes !== undefined && !isString(snap.reviewNotes))) {
    return { ok: false, error: 'Revision fields must be text.' };
  }
  const versionLabel = snap.versionLabel.trim().slice(0, GOVERNANCE_LIMITS.revisionVersionMax);
  if (versionLabel.length < 1) {
    return { ok: false, error: 'Version label is required (e.g., v1.1 or 2026-rev1).' };
  }
  const title = snap.title.trim().slice(0, GOVERNANCE_LIMITS.revisionTitleMax);
  if (title.length < GOVERNANCE_LIMITS.revisionTitleMin) {
    return { ok: false, error: 'Revision title must be at least 3 characters.' };
  }
  const changeSummary = snap.changeSummary.trim().slice(0, GOVERNANCE_LIMITS.revisionSummaryMax);
  if (changeSummary.length < GOVERNANCE_LIMITS.revisionSummaryMin) {
    return { ok: false, error: 'Change summary must be at least 10 characters explaining the legal update.' };
  }
  const sourceUrl = (snap.authoritativeSourceUrl as string | undefined)?.trim() || '';
  if (sourceUrl && !isSafeHttpUrl(sourceUrl)) {
    return { ok: false, error: 'Authoritative source URL must start with https:// or http://.' };
  }

  const sanitized: Record<string, string> = {
    targetType: snap.targetType,
    targetId,
    versionLabel,
    title,
    changeSummary,
    status: snap.status,
  };
  if (sourceUrl) {
    sanitized.authoritativeSourceUrl = sourceUrl.slice(0, GOVERNANCE_LIMITS.sourceUrlMax);
  }
  const notes = (snap.reviewNotes as string | undefined)?.trim();
  if (notes) {
    sanitized.reviewNotes = notes.slice(0, GOVERNANCE_LIMITS.reviewNotesMax);
  }
  return { ok: true, sanitized };
}

export function validateLessonInput(input: {
  courseId: string;
  title: string;
  titlePa?: string;
  titleHi?: string;
  summary: string;
  contentEn: string;
  contentPa?: string;
  contentHi?: string;
  whoPerforms?: string;
  whichOffice?: string;
  requiredDocument?: string;
  governingStatute?: string;
  nextStep?: string;
  commonObjections?: string;
  remedyProcedure?: string;
  status: 'draft' | 'published';
}): { ok: true; slug: string; fields: Record<string, string> } | { ok: false; error: string } {
  const optionalKeys = [
    'titlePa', 'titleHi', 'contentPa', 'contentHi', 'whoPerforms', 'whichOffice',
    'requiredDocument', 'governingStatute', 'nextStep', 'commonObjections', 'remedyProcedure',
  ] as const;
  const snap = snapshotFields(input, ['courseId', 'title', 'summary', 'contentEn', 'status', ...optionalKeys]);
  if (!snap) return { ok: false, error: 'Invalid lesson input.' };
  if (snap.status !== 'draft' && snap.status !== 'published') {
    return { ok: false, error: 'Lesson status must be draft or published.' };
  }
  const courseId = isString(snap.courseId) ? snap.courseId.trim() : '';
  if (!FIRESTORE_ID_REGEX.test(courseId)) {
    return { ok: false, error: 'Course ID must contain only letters, numbers, hyphens, or underscores.' };
  }
  if (!isString(snap.title) || !isString(snap.summary) || !isString(snap.contentEn) ||
      optionalKeys.some((k) => snap[k] !== undefined && !isString(snap[k]))) {
    return { ok: false, error: 'Lesson fields must be text.' };
  }
  const slug = slugifyLegal(snap.title, 120);
  if (!SLUG_REGEX.test(slug)) {
    return { ok: false, error: 'Lesson title must produce a valid URL slug (at least 3 alphanumeric characters).' };
  }
  const title = snap.title.trim().slice(0, GOVERNANCE_LIMITS.lessonTitleMax);
  if (title.length < GOVERNANCE_LIMITS.lessonTitleMin) {
    return { ok: false, error: 'Lesson title must be at least 3 characters.' };
  }
  const summary = snap.summary.trim().slice(0, GOVERNANCE_LIMITS.lessonSummaryMax);
  if (summary.length < GOVERNANCE_LIMITS.lessonSummaryMin) {
    return { ok: false, error: 'Lesson summary must be at least 10 characters.' };
  }
  const contentEn = snap.contentEn.trim().slice(0, GOVERNANCE_LIMITS.lessonContentMax);
  if (contentEn.length < GOVERNANCE_LIMITS.lessonContentMin) {
    return { ok: false, error: 'English lesson content must be at least 10 characters.' };
  }

  const fields: Record<string, string> = {
    slug,
    courseId,
    title,
    summary,
    contentEn,
    status: snap.status,
  };

  const optionalShort: Array<[string, string | undefined, number]> = [
    ['titlePa', snap.titlePa as string | undefined, GOVERNANCE_LIMITS.lessonTitleLocalizedMax],
    ['titleHi', snap.titleHi as string | undefined, GOVERNANCE_LIMITS.lessonTitleLocalizedMax],
    ['contentPa', snap.contentPa as string | undefined, GOVERNANCE_LIMITS.lessonContentMax],
    ['contentHi', snap.contentHi as string | undefined, GOVERNANCE_LIMITS.lessonContentMax],
    ['whoPerforms', snap.whoPerforms as string | undefined, GOVERNANCE_LIMITS.lessonPillarShortMax],
    ['whichOffice', snap.whichOffice as string | undefined, GOVERNANCE_LIMITS.lessonPillarShortMax],
    ['requiredDocument', snap.requiredDocument as string | undefined, GOVERNANCE_LIMITS.lessonPillarShortMax],
    ['governingStatute', snap.governingStatute as string | undefined, GOVERNANCE_LIMITS.lessonPillarShortMax],
    ['nextStep', snap.nextStep as string | undefined, GOVERNANCE_LIMITS.lessonPillarShortMax],
    ['commonObjections', snap.commonObjections as string | undefined, GOVERNANCE_LIMITS.lessonPillarLongMax],
    ['remedyProcedure', snap.remedyProcedure as string | undefined, GOVERNANCE_LIMITS.lessonPillarLongMax],
  ];

  for (const [key, val, maxLen] of optionalShort) {
    const trimmed = val?.trim();
    if (trimmed) {
      fields[key] = trimmed.slice(0, maxLen);
    }
  }

  return { ok: true, slug, fields };
}
