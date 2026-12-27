import {
  canPersistToUnencryptedLocalStorage,
  evaluateBriefExportReadiness,
  type BriefExportReadiness,
  type OfflineStorageRecordType,
} from '@/lib/legal-verification';

export type ClientStorageDataKind =
  | 'ui_preference'
  | 'bookmark_metadata'
  | 'client_note'
  | 'case_file_note';

export interface ClientStorageWriteInput {
  key: string;
  value: string;
  dataKind: ClientStorageDataKind;
  isEncrypted?: boolean;
}

export interface StorageLike {
  setItem(key: string, value: string): void;
}

export interface SafeStorageWriteResult {
  persisted: boolean;
  blockedByPrivacyGuard: boolean;
  reason: string;
}

const TEN_PLUS_DIGITS_RE = /\b\d{10,}\b/;
/** Digit groups separated by spaces/hyphens totalling 10+ digits
 *  (spaced phone / Aadhaar shapes a plain \d{10,} scan would miss). */
const SEPARATED_DIGITS_RE = /\b\d[\d -]*\d\b/g;
// Case-insensitive and hyphen-grouped forms are the same identifier;
// space-grouped forms are not matched (ordinary prose like
// "phase 2026 a" has that shape).
const PAN_RE = /\b[A-Z]{5}(?:\d{4}[A-Z]|-\d{4}-[A-Z])\b/i;
/** Devanagari, Gurmukhi and fullwidth digits are the same phone/Aadhaar
 *  digits in this trilingual app; fold them to ASCII before scanning. */
const INDIC_DIGIT_RE = /[\u0966-\u096F\u0A66-\u0A6F\uFF10-\uFF19]/g;
function foldIndicDigits(text: string): string {
  return text.replace(INDIC_DIGIT_RE, (ch) => {
    const code = ch.charCodeAt(0);
    const zero = code >= 0xff10 ? 0xff10 : code >= 0x0a66 ? 0x0a66 : 0x0966;
    return String(code - zero);
  });
}
/** Largest legitimate value is the study-time bucket list (35 retained
 *  days, bounded at 2.5M chars on read); anything larger is refused
 *  before the PII scan or a quota-throwing write. */
const MAX_STORAGE_VALUE_CHARS = 2_500_000;
// Bounded quantifiers (RFC local-part/domain limits): the unbounded form
// backtracks quadratically on a long non-email string (ReDoS).
const EMAIL_RE = /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}/i;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const DATA_KINDS = new Set<ClientStorageDataKind>([
  'ui_preference', 'bookmark_metadata', 'client_note', 'case_file_note',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const CONFIDENTIAL_KEYWORDS = [
  'confidential',
  'client note',
  'privileged',
  'real client',
  'accused mobile',
  'aadhaar',
  'pan card',
  'bank account',
] as const;

export function detectConfidentialOrPiiContent(text: string): {
  hasConfidentialOrPii: boolean;
  reasons: string[];
} {
  // Non-string content cannot be scanned, so it fails closed as
  // confidential rather than throwing or passing unscanned.
  if (typeof text !== 'string') {
    return { hasConfidentialOrPii: true, reasons: ['Content is not scannable text.'] };
  }
  const reasons: string[] = [];
  const lower = text.toLowerCase();
  const folded = foldIndicDigits(text);

  const separated = folded.match(SEPARATED_DIGITS_RE) ?? [];
  if (TEN_PLUS_DIGITS_RE.test(folded) ||
      separated.some((group) => group.replace(/\D/g, '').length >= 10)) {
    reasons.push('Contains 10+ digit identifier or phone/Aadhaar-like number.');
  }
  if (PAN_RE.test(folded)) {
    reasons.push('Contains PAN-like identifier.');
  }
  if (EMAIL_RE.test(text)) {
    reasons.push('Contains email address PII.');
  }
  for (const keyword of CONFIDENTIAL_KEYWORDS) {
    if (lower.includes(keyword)) {
      reasons.push(`Contains confidential client-data marker ("${keyword}").`);
      break;
    }
  }

  return {
    hasConfidentialOrPii: reasons.length > 0,
    reasons,
  };
}

function mapDataKindToRecordType(kind: ClientStorageDataKind): OfflineStorageRecordType {
  if (kind === 'bookmark_metadata') return 'public_bookmark';
  return kind;
}

interface StorageWriteSnapshot {
  key: string;
  value: string;
  dataKind: ClientStorageDataKind;
  isEncrypted: boolean;
}

/**
 * Snapshot and validate a write declaration exactly once. Bogus data
 * kinds and truthy-string encryption flags ('false', 'yes', 1) are
 * malformed declarations, never a licence to persist: only boolean
 * true means encrypted, and only the four known kinds may persist.
 */
function snapshotStorageWrite(input: unknown): StorageWriteSnapshot | { error: string } {
  if (!isRecord(input)) return { error: 'Blocked by privacy guard: malformed storage write.' };
  const key: unknown = input.key;
  const value: unknown = input.value;
  const dataKind: unknown = input.dataKind;
  const isEncryptedRaw: unknown = input.isEncrypted;
  if (typeof key !== 'string' || !key || key.length > 256 || CONTROL_RE.test(key)) {
    return { error: 'Blocked by privacy guard: malformed storage key.' };
  }
  if (typeof value !== 'string' || value.length > MAX_STORAGE_VALUE_CHARS) {
    return { error: 'Blocked by privacy guard: storage value must be bounded text.' };
  }
  if (typeof dataKind !== 'string' || !DATA_KINDS.has(dataKind as ClientStorageDataKind)) {
    return { error: 'Blocked by privacy guard: unknown storage data kind.' };
  }
  if (isEncryptedRaw !== undefined && typeof isEncryptedRaw !== 'boolean') {
    return { error: 'Blocked by privacy guard: malformed encryption declaration.' };
  }
  return {
    key, value,
    dataKind: dataKind as ClientStorageDataKind,
    isEncrypted: isEncryptedRaw === true,
  };
}

function evaluateSnapshot(snapshot: StorageWriteSnapshot): { allowed: boolean; reason: string } {
  // The key itself is persisted too: PII in the key blocks the write.
  const keyCheck = detectConfidentialOrPiiContent(snapshot.key);
  if (keyCheck.hasConfidentialOrPii) {
    return {
      allowed: false,
      reason: `Blocked by privacy guard: storage key contains confidential/PII content. ${keyCheck.reasons.join(' ')}`.trim(),
    };
  }
  const piiCheck = detectConfidentialOrPiiContent(snapshot.value);
  const decision = canPersistToUnencryptedLocalStorage({
    recordType: mapDataKindToRecordType(snapshot.dataKind),
    containsConfidentialClientData: piiCheck.hasConfidentialOrPii,
    isEncrypted: snapshot.isEncrypted,
  });
  if (!decision.allowed && piiCheck.hasConfidentialOrPii) {
    return {
      allowed: false,
      reason: `Blocked by privacy guard: ${decision.reason} ${piiCheck.reasons.join(' ')}`.trim(),
    };
  }
  return decision;
}

export function evaluateClientStorageWrite(input: ClientStorageWriteInput): {
  allowed: boolean;
  reason: string;
} {
  try {
    const snapshot = snapshotStorageWrite(input);
    if ('error' in snapshot) return { allowed: false, reason: snapshot.error };
    return evaluateSnapshot(snapshot);
  } catch {
    return { allowed: false, reason: 'Blocked by privacy guard: malformed storage write.' };
  }
}

export function safeSetLocalStorageItem(
  input: ClientStorageWriteInput & { storage?: StorageLike | null }
): SafeStorageWriteResult {
  let snapshot: StorageWriteSnapshot;
  let storageRaw: unknown;
  try {
    if (!isRecord(input)) {
      return { persisted: false, blockedByPrivacyGuard: true,
        reason: 'Blocked by privacy guard: malformed storage write.' };
    }
    storageRaw = input.storage;
    const snap = snapshotStorageWrite(input);
    if ('error' in snap) {
      return { persisted: false, blockedByPrivacyGuard: true, reason: snap.error };
    }
    snapshot = snap;
  } catch {
    return { persisted: false, blockedByPrivacyGuard: true,
      reason: 'Blocked by privacy guard: malformed storage write.' };
  }
  // Decide on, and write, the same snapshotted key/value: a flipping
  // getter cannot pass the PII check with one value and persist another.
  const decision = evaluateSnapshot(snapshot);
  if (!decision.allowed) {
    return {
      persisted: false,
      blockedByPrivacyGuard: true,
      reason: decision.reason,
    };
  }

  // Resolve the writer exactly once, inside a guard: merely accessing
  // window.localStorage throws in sandboxed frames / blocked-cookie
  // contexts, and a flipping setItem getter must not swap the writer
  // between the capability check and the write.
  let targetStorage: unknown = null;
  let setItem: unknown = null;
  try {
    targetStorage = storageRaw !== undefined
      ? storageRaw
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (isRecord(targetStorage)) setItem = targetStorage.setItem;
  } catch {
    targetStorage = null;
    setItem = null;
  }

  if (!isRecord(targetStorage) || typeof setItem !== 'function') {
    return {
      persisted: false,
      blockedByPrivacyGuard: false,
      reason: 'Browser storage unavailable in current environment.',
    };
  }

  try {
    (setItem as StorageLike['setItem']).call(targetStorage, snapshot.key, snapshot.value);
    return {
      persisted: true,
      blockedByPrivacyGuard: false,
      reason: decision.reason,
    };
  } catch {
    return {
      persisted: false,
      blockedByPrivacyGuard: false,
      reason: 'Device storage unavailable or quota exceeded.',
    };
  }
}

export function buildNonFilingReadyExportText(input: {
  itemId: string;
  title: string;
  body: string;
  editorialStage?: 'draft' | 'legal_review' | 'verified';
}): {
  text: string;
  readiness: BriefExportReadiness;
} {
  // Snapshot once; malformed declarations degrade to an untitled draft
  // export, which is still never filing-ready.
  const raw: Record<string, unknown> = isRecord(input) ? input : {};
  const itemId = typeof raw.itemId === 'string' && raw.itemId ? raw.itemId : 'untitled-export';
  const title = typeof raw.title === 'string' && raw.title ? raw.title : 'Untitled export';
  const body = typeof raw.body === 'string' ? raw.body : '';
  const editorialStage =
    raw.editorialStage === 'legal_review' || raw.editorialStage === 'verified'
      ? raw.editorialStage
      : 'draft';
  const readiness = evaluateBriefExportReadiness([
    {
      id: itemId,
      title,
      editorialStage,
      verification: {
        officialSourceUrl: '',
        documentVerified: false,
        caseIdentityVerified: false,
        relevantParagraphsVerified: false,
        subsequentTreatmentChecked: false,
        verifiedParagraphRefs: [],
        reviewerId: '',
        reviewedAt: '',
      },
    },
  ]);

  const checklistLines = readiness.mandatoryChecklist
    .map((item, idx) => `  ${idx + 1}. [ ] ${item}`)
    .join('\n');

  const text = [
    '========================================================================',
    `${readiness.disclaimer}`,
    `Export Title: ${title}`,
    `Filing Ready: ${String(readiness.filingReady)} | Requires Advocate Verification: ${String(readiness.requiresAdvocateVerification)}`,
    '========================================================================',
    '',
    body.trim(),
    '',
    '------------------------------------------------------------------------',
    'MANDATORY ADVOCATE VERIFICATION CHECKLIST (BEFORE ANY COURT USE):',
    checklistLines,
    '------------------------------------------------------------------------',
  ].join('\n');

  return { text, readiness };
}
