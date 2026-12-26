import { z } from 'zod';

/**
 * Priority #1 — Verified Legal-Data Core & Editorial Approval Engine
 * Enforces all 7 Owner-mandated architecture corrections for CLPAV4 Phases 41–55:
 * 1. Never assume good_law from absence of negative treatment.
 * 2. Require explicit evidence metadata on every precedent relationship.
 * 3. Official-domain URL alone never establishes correctness (4-part verification required).
 * 4. Block confidential client notes from unencrypted localStorage.
 * 5. Enforce 4-way statutory correspondence (equivalent, partial_correspondence, newly_introduced, repealed).
 * 6. Never treat generated courtroom briefs as filing-ready (mandatory advocate-verification gate).
 * 7. Reconciled cleanly with Phases 41–55 without duplicating existing Phase 07/08 governance.
 */

export const EDITORIAL_STAGES = Object.freeze(['draft', 'legal_review', 'verified'] as const);
export type EditorialStage = (typeof EDITORIAL_STAGES)[number];

export const PRECEDENT_TREATMENT_STATUSES = Object.freeze([
  'unverified',
  'no_negative_treatment_found',
  'positively_verified_with_evidence',
  'distinguished',
  'doubted',
  'overruled_in_part',
  'overruled',
] as const);
export type PrecedentTreatmentStatus = (typeof PRECEDENT_TREATMENT_STATUSES)[number];

export const STATUTORY_CORRESPONDENCE_CATEGORIES = Object.freeze([
  'equivalent',
  'partial_correspondence',
  'newly_introduced',
  'repealed',
] as const);
export type StatutoryCorrespondenceCategory =
  (typeof STATUTORY_CORRESPONDENCE_CATEGORIES)[number];

export const OFFICIAL_LEGAL_DOMAINS = Object.freeze([
  'main.sci.gov.in',
  'sci.gov.in',
  'highcourtchd.gov.in',
  'ecourts.gov.in',
  'services.ecourts.gov.in',
  'indiacode.nic.in',
  'egazette.gov.in',
  'legislative.gov.in',
] as const);

export interface FourPartVerificationRecord {
  officialSourceUrl: string;
  documentVerified: boolean;
  caseIdentityVerified: boolean;
  relevantParagraphsVerified: boolean;
  subsequentTreatmentChecked: boolean;
  verifiedParagraphRefs: string[];
  reviewerId: string;
  reviewedAt: string;
}

export interface PrecedentRelationshipInput {
  citingCaseId: string;
  targetCaseId: string;
  relationshipType: Exclude<
    PrecedentTreatmentStatus,
    'unverified' | 'no_negative_treatment_found'
  >;
  sourceReference: string;
  paragraphOrExcerptRef: string;
  verificationRecordId: string;
  reviewerId: string;
  reviewedAt: string;
}

export type OfflineStorageRecordType =
  | 'public_bookmark'
  | 'folder_id'
  | 'ui_preference'
  | 'client_note'
  | 'case_file_note';

export interface BriefCandidateItem {
  id: string;
  title: string;
  editorialStage: EditorialStage;
  verification?: FourPartVerificationRecord;
}

export interface BriefExportReadiness {
  filingReady: false;
  requiresAdvocateVerification: true;
  disclaimer: string;
  mandatoryChecklist: string[];
  includedItemIds: string[];
  excludedUnverifiedIds: string[];
}

const nonEmptyTrimmed = z.string().trim().min(1);

export const FourPartVerificationSchema = z.object({
  officialSourceUrl: z.string().url(),
  documentVerified: z.boolean(),
  caseIdentityVerified: z.boolean(),
  relevantParagraphsVerified: z.boolean(),
  subsequentTreatmentChecked: z.boolean(),
  verifiedParagraphRefs: z.array(nonEmptyTrimmed),
  reviewerId: nonEmptyTrimmed,
  reviewedAt: nonEmptyTrimmed,
});

export const PrecedentRelationshipSchema = z.object({
  citingCaseId: nonEmptyTrimmed,
  targetCaseId: nonEmptyTrimmed,
  relationshipType: z.enum([
    'positively_verified_with_evidence',
    'distinguished',
    'doubted',
    'overruled_in_part',
    'overruled',
  ]),
  sourceReference: nonEmptyTrimmed,
  paragraphOrExcerptRef: nonEmptyTrimmed,
  verificationRecordId: nonEmptyTrimmed,
  reviewerId: nonEmptyTrimmed,
  reviewedAt: nonEmptyTrimmed,
});

/**
 * Declared-claim keys that must never widen a verification outcome:
 * a payload asserting its own verified / good-law / Level A status is
 * rejected outright rather than trusted or silently ignored. Only the
 * 4-part record itself can establish verification (Level A count is 0
 * and Gate 0 is open; no declaration in these payloads grants it).
 */
const BOGUS_CLAIM_KEYS = [
  'level',
  'verificationLevel',
  'evidenceLevel',
  'levelA',
  'isLevelA',
  'officialVerified',
  'officiallyVerified',
  'isVerified',
  'verified',
  'goodLaw',
  'good_law',
] as const;

export function hasBogusVerificationClaim(record: unknown): boolean {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return false;
  try {
    const candidate = record as Record<string, unknown>;
    for (const key of BOGUS_CLAIM_KEYS) {
      const value = candidate[key];
      if (value !== undefined && value !== null && value !== false && value !== '') return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Read each named field exactly once into a plain snapshot. Flipping
 * or throwing getters can neither widen a gate between the check and
 * the use nor crash validation: a throwing read yields null.
 */
export function snapshotFields(
  record: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return null;
  try {
    const source = record as Record<string, unknown>;
    const snapshot: Record<string, unknown> = {};
    for (const key of keys) {
      const value = source[key];
      snapshot[key] = Array.isArray(value) ? [...value] : value;
    }
    return snapshot;
  } catch {
    return null;
  }
}

/**
 * Strict ISO review timestamp: real calendar date, real time of day,
 * not in the future (5-minute clock skew), not before 1970. Anything
 * else — free text, rolled-over dates like 2026-02-30, future-dated
 * reviews — fails closed.
 */
export function isValidReviewTimestamp(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      value.trim()
    );
  if (!match) return false;
  const [, y, mo, d, h, mi, sec] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dateCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    return false;
  }
  if (h !== undefined && (Number(h) > 23 || Number(mi) > 59 || (sec !== undefined && Number(sec) > 59))) {
    return false;
  }
  const instant = Date.parse(value.trim());
  return Number.isFinite(instant) && instant <= Date.now() + 5 * 60_000;
}

export function isOfficialLegalDomainUrl(rawUrl: string): boolean {
  try {
    if (typeof rawUrl !== 'string') return false;
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return false;
    const host = parsed.hostname.toLowerCase();
    return OFFICIAL_LEGAL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

/**
 * Correction #3: Official-domain URL alone NEVER establishes legal correctness.
 * Requires all 4 verification pillars + paragraph refs + reviewer identity.
 */
export function validateFourPartVerification(
  record: Partial<FourPartVerificationRecord> | undefined
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const snapshot = snapshotFields(record, [
    'officialSourceUrl',
    'documentVerified',
    'caseIdentityVerified',
    'relevantParagraphsVerified',
    'subsequentTreatmentChecked',
    'verifiedParagraphRefs',
    'reviewerId',
    'reviewedAt',
  ]);
  if (!snapshot) {
    return { ok: false, errors: ['Missing 4-part structured verification record.'] };
  }
  if (hasBogusVerificationClaim(record)) {
    errors.push('Declared verified/good-law/Level A claims are rejected; only the 4-part record establishes verification.');
  }

  const parsed = FourPartVerificationSchema.safeParse(snapshot);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`${issue.path.join('.') || 'record'}: ${issue.message}`);
    }
  }

  if (typeof snapshot.officialSourceUrl !== 'string' || !isOfficialLegalDomainUrl(snapshot.officialSourceUrl)) {
    errors.push('officialSourceUrl must be an HTTPS URL on an approved official court/statute domain.');
  }
  if (snapshot.documentVerified !== true) {
    errors.push('Document verification (pillar 1 of 4) is incomplete.');
  }
  if (snapshot.caseIdentityVerified !== true) {
    errors.push('Case identity verification (pillar 2 of 4) is incomplete.');
  }
  if (
    snapshot.relevantParagraphsVerified !== true ||
    !Array.isArray(snapshot.verifiedParagraphRefs) ||
    !snapshot.verifiedParagraphRefs.length ||
    !snapshot.verifiedParagraphRefs.every((r) => typeof r === 'string' && r.trim().length > 0)
  ) {
    errors.push('Relevant paragraphs verification (pillar 3 of 4) requires checked paragraph references.');
  }
  if (snapshot.subsequentTreatmentChecked !== true) {
    errors.push('Subsequent treatment check (pillar 4 of 4) is incomplete.');
  }
  if (!isValidReviewTimestamp(snapshot.reviewedAt)) {
    errors.push('reviewedAt must be a valid, non-future ISO review timestamp.');
  }

  return { ok: errors.length === 0, errors };
}

/**
 * 3-stage sole-owner editorial state machine: draft -> legal_review -> verified.
 * Blocks skipping legal_review, non-owner verification, or incomplete 4-part proof.
 */
export function canTransitionEditorialStage(input: {
  from: EditorialStage;
  to: EditorialStage;
  actorIsSoleOwner: boolean;
  verification?: FourPartVerificationRecord;
}): { allowed: boolean; reasons: string[] } {
  const snapshot = snapshotFields(input, ['from', 'to', 'actorIsSoleOwner', 'verification']);
  if (!snapshot) return { allowed: false, reasons: ['Invalid editorial transition input.'] };
  const from = snapshot.from as EditorialStage;
  const to = snapshot.to as EditorialStage;
  const reasons: string[] = [];

  if (!EDITORIAL_STAGES.includes(from) || !EDITORIAL_STAGES.includes(to)) {
    return { allowed: false, reasons: ['Invalid editorial stage.'] };
  }
  if (from === to && to !== 'verified') {
    return { allowed: true, reasons: [] };
  }

  const allowedTransitions: Record<EditorialStage, EditorialStage[]> = {
    draft: ['legal_review'],
    legal_review: ['draft', 'verified'],
    verified: ['legal_review', 'draft'],
  };

  if (from !== to && !allowedTransitions[from].includes(to)) {
    reasons.push(`Invalid stage transition from "${from}" to "${to}". Must pass through legal_review.`);
  }

  if (to === 'verified') {
    if (snapshot.actorIsSoleOwner !== true) {
      reasons.push('Only the Sole Owner may transition a legal record to verified.');
    }
    const check = validateFourPartVerification(
      snapshot.verification as FourPartVerificationRecord | undefined
    );
    if (!check.ok) {
      reasons.push(...check.errors);
    }
  }

  return { allowed: reasons.length === 0, reasons };
}

/**
 * Correction #1: Forbids assumed good_law and distinguishes no_negative_treatment_found
 * from positively_verified_with_evidence.
 */
export function validatePrecedentTreatment(input: {
  status: string;
  evidenceCount: number;
  verification?: FourPartVerificationRecord;
}): { ok: boolean; isPositivelyVerified: boolean; errors: string[] } {
  const snapshot = snapshotFields(input, ['status', 'evidenceCount', 'verification']);
  if (!snapshot || typeof snapshot.status !== 'string') {
    return { ok: false, isPositivelyVerified: false, errors: ['Invalid precedent treatment input.'] };
  }
  const statusValue = snapshot.status;
  const evidenceCount = snapshot.evidenceCount;
  const errors: string[] = [];

  if (statusValue === 'good_law') {
    return {
      ok: false,
      isPositivelyVerified: false,
      errors: [
        'Status "good_law" is forbidden; use "no_negative_treatment_found" or "positively_verified_with_evidence".',
      ],
    };
  }

  if (!(PRECEDENT_TREATMENT_STATUSES as readonly string[]).includes(statusValue)) {
    return {
      ok: false,
      isPositivelyVerified: false,
      errors: [`Unsupported precedent treatment status "${statusValue.slice(0, 64)}".`],
    };
  }

  // A malformed count (NaN/Infinity/fraction/string) is never evidence.
  if (!Number.isInteger(evidenceCount) || (evidenceCount as number) < 0) {
    return {
      ok: false,
      isPositivelyVerified: false,
      errors: ['evidenceCount must be a non-negative integer.'],
    };
  }

  const status = statusValue as PrecedentTreatmentStatus;
  const count = evidenceCount as number;

  if (status === 'positively_verified_with_evidence') {
    if (count < 1) {
      errors.push('positively_verified_with_evidence requires at least one verified supporting evidence record.');
    }
    const check = validateFourPartVerification(
      snapshot.verification as FourPartVerificationRecord | undefined
    );
    if (!check.ok) {
      errors.push(...check.errors);
    }
  }

  if (
    status === 'distinguished' ||
    status === 'doubted' ||
    status === 'overruled_in_part' ||
    status === 'overruled'
  ) {
    if (count < 1) {
      errors.push(`Treatment status "${status}" requires at least one linked precedent relationship record.`);
    }
  }

  return {
    ok: errors.length === 0,
    isPositivelyVerified: status === 'positively_verified_with_evidence' && errors.length === 0,
    errors,
  };
}

/**
 * Correction #2: Every precedent relationship requires citing case ID, source reference,
 * paragraph/excerpt reference, verification record ID, and reviewer identity.
 */
export function validatePrecedentRelationship(
  rel: PrecedentRelationshipInput
): { ok: boolean; errors: string[] } {
  const snapshot = snapshotFields(rel, [
    'citingCaseId',
    'targetCaseId',
    'relationshipType',
    'sourceReference',
    'paragraphOrExcerptRef',
    'verificationRecordId',
    'reviewerId',
    'reviewedAt',
  ]);
  if (!snapshot) return { ok: false, errors: ['Invalid precedent relationship input.'] };
  if (hasBogusVerificationClaim(rel)) {
    return { ok: false, errors: ['Declared verified/good-law/Level A claims are rejected.'] };
  }
  const parsed = PrecedentRelationshipSchema.safeParse(snapshot);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'relationship'}: ${i.message}`),
    };
  }
  if (parsed.data.citingCaseId.trim() === parsed.data.targetCaseId.trim()) {
    return { ok: false, errors: ['citingCaseId and targetCaseId must reference distinct cases.'] };
  }
  if (!isValidReviewTimestamp(snapshot.reviewedAt)) {
    return { ok: false, errors: ['reviewedAt must be a valid, non-future ISO review timestamp.'] };
  }
  return { ok: true, errors: [] };
}

/**
 * Correction #5: Strictly enforces the 4 statutory correspondence categories.
 */
export function validateStatutoryCorrespondence(
  category: string
): { ok: boolean; category?: StatutoryCorrespondenceCategory; error?: string } {
  if (
    typeof category === 'string' &&
    (STATUTORY_CORRESPONDENCE_CATEGORIES as readonly string[]).includes(category)
  ) {
    return { ok: true, category: category as StatutoryCorrespondenceCategory };
  }
  return {
    ok: false,
    error: `Invalid statutory correspondence${typeof category === 'string' ? ` "${category.slice(0, 64)}"` : ''}. Must be one of: ${STATUTORY_CORRESPONDENCE_CATEGORIES.join(', ')}.`,
  };
}

/**
 * Correction #4: Never store confidential client notes in unencrypted localStorage.
 */
export function canPersistToUnencryptedLocalStorage(input: {
  recordType: OfflineStorageRecordType;
  containsConfidentialClientData: boolean;
  isEncrypted: boolean;
}): { allowed: boolean; reason: string } {
  const snapshot = snapshotFields(input, [
    'recordType',
    'containsConfidentialClientData',
    'isEncrypted',
  ]);
  if (!snapshot) {
    return { allowed: false, reason: 'Invalid storage-policy input; persistence refused.' };
  }
  const knownTypes: readonly string[] = [
    'public_bookmark',
    'folder_id',
    'ui_preference',
    'client_note',
    'case_file_note',
  ];
  if (typeof snapshot.recordType !== 'string' || !knownTypes.includes(snapshot.recordType)) {
    return { allowed: false, reason: 'Unknown record type; persistence refused.' };
  }
  // Only strict booleans count: a truthy "yes"/1 encryption declaration
  // never widens storage, and a non-false confidentiality flag is
  // treated as confidential.
  const confidential = snapshot.containsConfidentialClientData !== false;
  const encrypted = snapshot.isEncrypted === true;
  const sensitiveType =
    snapshot.recordType === 'client_note' || snapshot.recordType === 'case_file_note';

  if ((confidential || sensitiveType) && !encrypted) {
    return {
      allowed: false,
      reason: sensitiveType
        ? 'Client and case-file notes are blocked from unencrypted localStorage.'
        : 'Confidential client data must never be persisted to unencrypted localStorage.',
    };
  }

  return {
    allowed: true,
    reason: 'Non-sensitive UI/bookmark metadata is permitted in localStorage.',
  };
}

/**
 * Correction #6: Never treat generated courtroom briefs as automatically ready for filing.
 * Excludes draft/legal_review items by default and attaches mandatory advocate checklist.
 */
export function evaluateBriefExportReadiness(
  items: ReadonlyArray<BriefCandidateItem>
): BriefExportReadiness {
  const includedItemIds: string[] = [];
  const excludedUnverifiedIds: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(items)) {
    for (const item of items) {
      const snapshot = snapshotFields(item, ['id', 'editorialStage', 'verification']);
      if (!snapshot || typeof snapshot.id !== 'string' || !snapshot.id.trim()) continue;
      const id = snapshot.id;
      if (seen.has(id)) continue;
      seen.add(id);
      const check =
        snapshot.editorialStage === 'verified'
          ? validateFourPartVerification(snapshot.verification as FourPartVerificationRecord | undefined)
          : { ok: false, errors: [] as string[] };
      if (snapshot.editorialStage === 'verified' && check.ok) {
        includedItemIds.push(id);
      } else {
        excludedUnverifiedIds.push(id);
      }
    }
  }

  return {
    filingReady: false,
    requiresAdvocateVerification: true,
    disclaimer:
      'DRAFT RESEARCH COMPILATION — NOT READY FOR COURT FILING. Advocate must independently verify every citation, official court order, statutory section (BNS/BNSS/BSA vs. IPC/CrPC/IEA), and Punjab & Haryana High Court / District Court applicability before filing.',
    mandatoryChecklist: [
      'Confirm every cited order against the signed official court portal copy (SCI / P&H HC / eCourts).',
      'Verify subsequent judicial treatment and confirm no later overruling or statutory amendment applies.',
      'Confirm applicable statutory regime (pre-01 July 2024 IPC/CrPC/IEA vs. BNS/BNSS/BSA & Section 531 BNSS transitional savings).',
      'Verify Sangrur / Sunam / P&H High Court local procedural rules and remove all non-filing research notes.',
    ],
    includedItemIds,
    excludedUnverifiedIds,
  };
}
