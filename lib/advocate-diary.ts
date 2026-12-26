import { z } from 'zod';
import type { LanguageMode } from '@/lib/legal-data';
import {
  canPersistToUnencryptedLocalStorage,
  type OfflineStorageRecordType,
} from '@/lib/legal-verification';
import {
  STATUTORY_MAPPINGS,
  type LocalizedField,
  type StatutoryMappingRecord,
} from '@/lib/statutory-comparison';
import { COURT_FORUM_PROFILES, type CourtForumId, type CourtForumProfile } from '@/lib/drafting-studio';


// --- Fail-closed snapshot helpers (infra-learner2) ---
// Inputs may be caller-/storage-controlled: read each field once, own
// properties only (prototype-carried declarations never count), strict
// booleans/enums/dates only, and unknown declared fields (status, owner,
// uid, role...) are rejected rather than silently carried through.
function ownSnapshot(record: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return null;
  try {
    const source = record as Record<string, unknown>;
    const snapshot: Record<string, unknown> = {};
    for (const key of keys) {
      snapshot[key] = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function snapshotArray(value: unknown): unknown[] | null {
  if (!Array.isArray(value)) return null;
  try {
    const length = value.length;
    if (!Number.isSafeInteger(length) || length < 0 || length > 100000) return null;
    const out: unknown[] = [];
    for (let i = 0; i < length; i += 1) out.push(value[i]);
    return out;
  } catch {
    return null;
  }
}

/** Returns the first own enumerable key outside the allow-list, if any. */
function unknownKey(record: unknown, allowed: readonly string[]): string | null {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return '<invalid>';
  try {
    for (const key of Object.keys(record)) {
      if (!allowed.includes(key)) return key;
    }
    return null;
  } catch {
    return '<invalid>';
  }
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && ID_RE.test(value);
}

function cleanString(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null;
}

/** Real calendar YYYY-MM-DD only (2026-02-30 / 2026-13-01 fail closed). */
function isRealIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/** Deep-clone (JSON-safe seed data) then deep-freeze, so shared nested
 *  objects from other modules are never frozen as a side effect. */
function frozenClone<T>(value: T): T {
  return deepFreeze(JSON.parse(JSON.stringify(value)) as T);
}

const DIARY_FORUM_IDS: readonly string[] = ['sangrur-sessions', 'sunam-sdjm', 'phhc-chandigarh'];
const DIARY_STATUSES: readonly string[] = ['active', 'adjourned', 'disposed_practice'];
const TASK_CATEGORIES: readonly string[] = [
  'limitation_reminder', 'filing_prep', 'evidence_review', 'court_appearance',
];
const STORAGE_RECORD_TYPES: readonly string[] = [
  'public_bookmark', 'folder_id', 'ui_preference', 'client_note', 'case_file_note',
];

function sanitizeAdjournment(raw: unknown): AdjournmentEntry | null {
  const a = ownSnapshot(raw, ['id', 'previousDate', 'nextDate', 'courtDirection', 'updatedStage', 'recordedAt']);
  if (!a || !isValidId(a.id) || !isRealIsoDate(a.previousDate) || !isRealIsoDate(a.nextDate)) return null;
  const courtDirection = cleanString(a.courtDirection, 1, 400);
  const updatedStage = cleanString(a.updatedStage, 1, 120);
  const recordedAt = cleanString(a.recordedAt, 1, 64);
  if (!courtDirection || !updatedStage || !recordedAt || Number.isNaN(Date.parse(recordedAt))) return null;
  return { id: a.id, previousDate: a.previousDate, nextDate: a.nextDate, courtDirection, updatedStage, recordedAt };
}

function sanitizeTask(raw: unknown): PracticeTaskItem | null {
  const t = ownSnapshot(raw, ['id', 'title', 'dueDate', 'category', 'completed', 'disclaimer']);
  if (!t || !isValidId(t.id) || !isRealIsoDate(t.dueDate)) return null;
  if (typeof t.category !== 'string' || !TASK_CATEGORIES.includes(t.category)) return null;
  // Truthy non-boolean completion declarations invalidate the task.
  if (typeof t.completed !== 'boolean') return null;
  const title = cleanString(t.title, 1, 200);
  if (!title) return null;
  return {
    id: t.id,
    title,
    dueDate: t.dueDate,
    category: t.category as PracticeTaskCategory,
    completed: t.completed,
    disclaimer: PRACTICE_TASK_DISCLAIMER,
  };
}

/**
 * Validates + copies a diary matter from untrusted state. Bogus status /
 * forum / synthetic declarations, impossible dates and extra declared
 * owner/uid fields fail closed (null). Invalid nested entries are dropped.
 */
function sanitizeMatter(raw: unknown): SyntheticDiaryMatter | null {
  const m = ownSnapshot(raw, [
    'id', 'syntheticPracticeRecord', 'confidentialClientNotesBlocked', 'caseRefPlaceholder',
    'caseTitle', 'forumId', 'stage', 'status', 'nextHearingDate', 'linkedStatutoryId',
    'practiceNote', 'adjournments', 'tasks',
  ]);
  if (!m || !isValidId(m.id)) return null;
  if (m.syntheticPracticeRecord !== true || m.confidentialClientNotesBlocked !== true) return null;
  if (typeof m.forumId !== 'string' || !DIARY_FORUM_IDS.includes(m.forumId)) return null;
  if (typeof m.status !== 'string' || !DIARY_STATUSES.includes(m.status)) return null;
  if (!isRealIsoDate(m.nextHearingDate) || !isValidId(m.linkedStatutoryId)) return null;
  const caseRefPlaceholder = cleanString(m.caseRefPlaceholder, 2, 80);
  const caseTitle = cleanString(m.caseTitle, 3, 160);
  const stage = cleanString(m.stage, 2, 120);
  const practiceNote = cleanString(m.practiceNote, 0, 600);
  if (!caseRefPlaceholder || !caseTitle || !stage || practiceNote === null) return null;
  const adjournments = (snapshotArray(m.adjournments) ?? [])
    .map(sanitizeAdjournment)
    .filter((a): a is AdjournmentEntry => a !== null);
  const tasks = (snapshotArray(m.tasks) ?? [])
    .map(sanitizeTask)
    .filter((t): t is PracticeTaskItem => t !== null);
  return {
    id: m.id,
    syntheticPracticeRecord: true,
    confidentialClientNotesBlocked: true,
    caseRefPlaceholder,
    caseTitle,
    forumId: m.forumId as DiaryCourtForumId,
    stage,
    status: m.status as DiaryMatterStatus,
    nextHearingDate: m.nextHearingDate,
    linkedStatutoryId: m.linkedStatutoryId,
    practiceNote,
    adjournments,
    tasks,
  };
}

export type DiaryCourtForumId = CourtForumId;
export type DiaryMatterStatus = 'active' | 'adjourned' | 'disposed_practice';
export type PracticeTaskCategory = 'limitation_reminder' | 'filing_prep' | 'evidence_review' | 'court_appearance';

export interface AdjournmentEntry {
  id: string;
  previousDate: string;
  nextDate: string;
  courtDirection: string;
  updatedStage: string;
  recordedAt: string;
}

export interface PracticeTaskItem {
  id: string;
  title: string;
  dueDate: string;
  category: PracticeTaskCategory;
  completed: boolean;
  disclaimer: string;
}

export interface SyntheticDiaryMatter {
  id: string;
  syntheticPracticeRecord: true;
  confidentialClientNotesBlocked: true;
  caseRefPlaceholder: string;
  caseTitle: string;
  forumId: DiaryCourtForumId;
  stage: string;
  status: DiaryMatterStatus;
  nextHearingDate: string; // YYYY-MM-DD
  linkedStatutoryId: string;
  practiceNote: string;
  adjournments: AdjournmentEntry[];
  tasks: PracticeTaskItem[];
}

export interface DiaryStoragePolicy {
  unencryptedClientNotesAllowed: false;
  caseFileNotesAllowed: false;
  uiFilterPreferencesAllowed: boolean;
  memoryOnlyPracticeSession: true;
  policySummary: string;
}

export interface DiaryCourtForumMeta extends CourtForumProfile {
  shortLabel: LocalizedField;
}

export const DIARY_COURT_FORUMS: DiaryCourtForumMeta[] = frozenClone(COURT_FORUM_PROFILES.map((profile) => {
  if (profile.id === 'sangrur-sessions') {
    return {
      ...profile,
      shortLabel: {
        en: 'Sangrur Sessions Court',
        pa: 'ਸੰਗਰੂਰ ਸੈਸ਼ਨ ਕੋਰਟ',
        hi: 'संगरूर सत्र न्यायालय',
      },
    };
  }
  if (profile.id === 'sunam-sdjm') {
    return {
      ...profile,
      shortLabel: {
        en: 'Sunam SDJM Court Complex',
        pa: 'ਸੁਨਾਮ ਐਸ.ਡੀ.ਜੇ.ਐਮ. ਕੋਰਟ ਕੰਪਲੈਕਸ',
        hi: 'सुनाम एस.डी.जे.एम. कोर्ट कॉम्प्लेक्स',
      },
    };
  }
  return {
    ...profile,
    shortLabel: {
      en: 'Punjab & Haryana High Court',
      pa: 'ਪੰਜਾਬ ਅਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ',
      hi: 'पंजाब एवं हरियाणा उच्च न्यायालय',
    },
  };
}));

export const PRACTICE_TASK_DISCLAIMER =
  'Educational/practice reminder only — independently verify statutory limitation periods, remand ceilings, and official court cause lists before acting.';

export const SEEDED_DIARY_MATTERS: SyntheticDiaryMatter[] = frozenClone([
  {
    id: 'syn-diary-sangrur-01',
    syntheticPracticeRecord: true,
    confidentialClientNotesBlocked: true,
    caseRefPlaceholder: 'SYN-CNR-PBSG01-000101-2026',
    caseTitle: 'Synthetic Applicant A v. State of Punjab (Anticipatory Bail Drill)',
    forumId: 'sangrur-sessions',
    stage: 'Notice of Motion & Police Record Verification (Synthetic)',
    status: 'active',
    nextHearingDate: '2026-12-20',
    linkedStatutoryId: 'map-crpc-438-bnss-482',
    practiceNote:
      'Synthetic practice scenario: compare CrPC s. 438 and BNSS s. 482 conditions and confirm transitional applicability based on FIR date.',
    adjournments: [
      {
        id: 'adj-sangrur-01',
        previousDate: '2026-12-10',
        nextDate: '2026-12-20',
        courtDirection: 'State counsel sought time to produce synthetic police file & interim protection continued.',
        updatedStage: 'Notice of Motion & Police Record Verification (Synthetic)',
        recordedAt: '2026-12-10T10:30:00+05:30',
      },
    ],
    tasks: [
      {
        id: 'task-sangrur-01',
        title: 'Cross-check BNSS s. 482 vs CrPC s. 438 statutory correspondence notes (Synthetic)',
        dueDate: '2026-12-20',
        category: 'court_appearance',
        completed: false,
        disclaimer: PRACTICE_TASK_DISCLAIMER,
      },
    ],
  },
  {
    id: 'syn-diary-sunam-02',
    syntheticPracticeRecord: true,
    confidentialClientNotesBlocked: true,
    caseRefPlaceholder: 'SYN-CNR-PBSG03-000204-2026',
    caseTitle: 'State of Punjab v. Synthetic Accused B (Cheating Charge Drill)',
    forumId: 'sunam-sdjm',
    stage: 'Arguments on Charge & Supply of Copies (Synthetic)',
    status: 'active',
    nextHearingDate: '2026-12-24',
    linkedStatutoryId: 'map-ipc-415-420-bns-318',
    practiceNote:
      'Synthetic practice scenario: verify consolidated BNS s. 318 ingredients versus legacy IPC ss. 415–420 and check police report annexures.',
    adjournments: [
      {
        id: 'adj-sunam-01',
        previousDate: '2026-12-12',
        nextDate: '2026-12-24',
        courtDirection: 'Copy of synthetic challan supplied under BNSS s. 230; listed for arguments on charge.',
        updatedStage: 'Arguments on Charge & Supply of Copies (Synthetic)',
        recordedAt: '2026-12-12T11:15:00+05:30',
      },
    ],
    tasks: [
      {
        id: 'task-sunam-01',
        title: 'Review 60-day / 90-day statutory default bail timeline exercise (Synthetic)',
        dueDate: '2026-12-23',
        category: 'limitation_reminder',
        completed: false,
        disclaimer: PRACTICE_TASK_DISCLAIMER,
      },
    ],
  },
  {
    id: 'syn-diary-phhc-03',
    syntheticPracticeRecord: true,
    confidentialClientNotesBlocked: true,
    caseRefPlaceholder: 'SYN-CRM-M-90012-2026',
    caseTitle: 'Synthetic Petitioner C v. State of Punjab (Electronic Evidence Drill)',
    forumId: 'phhc-chandigarh',
    stage: 'Motion Hearing — Electronic Record Admissibility (Synthetic)',
    status: 'adjourned',
    nextHearingDate: '2027-01-06',
    linkedStatutoryId: 'map-iea-65b-bsa-63',
    practiceNote:
      'Synthetic High Court practice file: verify BSA s. 63 certificate hash/expert fields compared to legacy IEA s. 65B.',
    adjournments: [
      {
        id: 'adj-phhc-01',
        previousDate: '2026-12-14',
        nextDate: '2027-01-06',
        courtDirection: 'Adjourned at synthetic request to place translated Annexure P-2 on record.',
        updatedStage: 'Motion Hearing — Electronic Record Admissibility (Synthetic)',
        recordedAt: '2026-12-14T14:00:00+05:30',
      },
    ],
    tasks: [
      {
        id: 'task-phhc-01',
        title: 'Verify BSA s. 63 electronic certificate checklist against Phase 41 table (Synthetic)',
        dueDate: '2027-01-03',
        category: 'evidence_review',
        completed: false,
        disclaimer: PRACTICE_TASK_DISCLAIMER,
      },
    ],
  },
  {
    id: 'syn-diary-sangrur-04',
    syntheticPracticeRecord: true,
    confidentialClientNotesBlocked: true,
    caseRefPlaceholder: 'SYN-CNR-PBSG01-000089-2026',
    caseTitle: 'State of Punjab v. Synthetic Accused D (Zero-FIR & Remand Drill)',
    forumId: 'sangrur-sessions',
    stage: 'Follow-Up Hearing Date Update Pending (Synthetic)',
    status: 'active',
    nextHearingDate: '2026-12-15',
    linkedStatutoryId: 'map-crpc-154-bnss-173',
    practiceNote:
      'Synthetic overdue-date drill: log an adjournment to bring this fictional matter onto the upcoming cause list.',
    adjournments: [],
    tasks: [
      {
        id: 'task-sangrur-04',
        title: 'Log next hearing date & court direction after synthetic hearing (Synthetic)',
        dueDate: '2026-12-16',
        category: 'filing_prep',
        completed: false,
        disclaimer: PRACTICE_TASK_DISCLAIMER,
      },
    ],
  },
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isoDate = (label: string) =>
  z.string().regex(ISO_DATE_RE, `${label} must be YYYY-MM-DD.`).refine(isRealIsoDate, `${label} must be a real calendar date.`);

const CreateMatterSchema = z.object({
  caseRefPlaceholder: z.string().trim().min(2, 'Provide a synthetic case/CNR placeholder reference.').max(80),
  caseTitle: z.string().trim().min(3, 'Provide a fictional practice case title.').max(160),
  forumId: z.enum(['sangrur-sessions', 'sunam-sdjm', 'phhc-chandigarh']),
  stage: z.string().trim().min(2, 'Provide a current procedural stage.').max(120),
  nextHearingDate: isoDate('nextHearingDate'),
  linkedStatutoryId: z.string().trim().min(2, 'Select a linked BNS/IPC or BNSS/CrPC statutory mapping.'),
  practiceNote: z.string().trim().max(600).optional(),
  containsConfidentialClientData: z.boolean().optional(),
  persistToUnencryptedLocalStorage: z.boolean().optional(),
  syntheticPracticeRecord: z.boolean().optional(),
});

const AdjournmentSchema = z.object({
  previousDate: isoDate('previousDate'),
  nextDate: isoDate('nextDate'),
  courtDirection: z.string().trim().min(3, 'Provide a synthetic court direction or adjournment note.').max(400),
  updatedStage: z.string().trim().min(2, 'Provide the updated hearing stage.').max(120),
});

const TaskSchema = z.object({
  title: z.string().trim().min(3, 'Provide a practice task or limitation reminder title.').max(200),
  dueDate: isoDate('dueDate'),
  category: z.enum(['limitation_reminder', 'filing_prep', 'evidence_review', 'court_appearance']),
});

/**
 * Enforces lib/legal-verification.ts Correction #4:
 * Blocks confidential client notes and case-file notes from unencrypted localStorage,
 * while permitting non-sensitive UI filter preferences.
 */
export function assertDiaryStorageSafety(): DiaryStoragePolicy {
  const clientCheck = canPersistToUnencryptedLocalStorage({
    recordType: 'client_note',
    containsConfidentialClientData: true,
    isEncrypted: false,
  });
  const caseFileCheck = canPersistToUnencryptedLocalStorage({
    recordType: 'case_file_note',
    containsConfidentialClientData: false,
    isEncrypted: false,
  });
  const uiPrefCheck = canPersistToUnencryptedLocalStorage({
    recordType: 'ui_preference',
    containsConfidentialClientData: false,
    isEncrypted: false,
  });

  if (clientCheck.allowed === true || caseFileCheck.allowed === true) {
    throw new Error('Security invariant violated: unencrypted client/case-file notes must remain blocked.');
  }

  return Object.freeze({
    unencryptedClientNotesAllowed: false,
    caseFileNotesAllowed: false,
    uiFilterPreferencesAllowed: uiPrefCheck.allowed === true,
    memoryOnlyPracticeSession: true,
    policySummary:
      'Memory-only synthetic practice diary: confidential client PII and case-file notes are strictly blocked from unencrypted localStorage.',
  });
}

export function validateDiaryPersistenceRequest(input: {
  containsConfidentialClientData?: boolean;
  persistToUnencryptedLocalStorage?: boolean;
  recordType?: OfflineStorageRecordType;
  syntheticPracticeRecord?: boolean;
}): { ok: boolean; errors: string[] } {
  const snap = ownSnapshot(input, [
    'containsConfidentialClientData',
    'persistToUnencryptedLocalStorage',
    'recordType',
    'syntheticPracticeRecord',
  ]);
  if (!snap) return { ok: false, errors: ['Invalid diary persistence request.'] };
  const errors: string[] = [];

  if (
    snap.recordType !== undefined &&
    (typeof snap.recordType !== 'string' || !STORAGE_RECORD_TYPES.includes(snap.recordType))
  ) {
    errors.push('Unknown record type; persistence refused.');
  }
  const recordType = (snap.recordType as OfflineStorageRecordType | undefined) || 'client_note';

  // Anything other than strict false/undefined is treated as a
  // confidential-data declaration; truthy strings never slip through.
  const containsConfidential =
    snap.containsConfidentialClientData !== undefined &&
    snap.containsConfidentialClientData !== false;
  if (containsConfidential) {
    const check = canPersistToUnencryptedLocalStorage({
      recordType,
      containsConfidentialClientData: true,
      isEncrypted: false,
    });
    errors.push(
      check.reason ||
        'Real/confidential client data is not permitted in this synthetic Digital Advocate Diary.'
    );
  }

  const wantsPersist =
    snap.persistToUnencryptedLocalStorage !== undefined &&
    snap.persistToUnencryptedLocalStorage !== false;
  if (wantsPersist) {
    const check = canPersistToUnencryptedLocalStorage({
      recordType: (snap.recordType as OfflineStorageRecordType | undefined) || 'case_file_note',
      containsConfidentialClientData: containsConfidential,
      isEncrypted: false,
    });
    if (check.allowed !== true) {
      errors.push(check.reason);
    }
  }

  if (
    snap.syntheticPracticeRecord !== undefined &&
    snap.syntheticPracticeRecord !== true
  ) {
    errors.push('Only fictional/synthetic practice records are permitted while real client-data processing is disabled.');
  }

  return { ok: errors.length === 0, errors };
}

export function getLinkedStatutoryMapping(id: string): StatutoryMappingRecord | undefined {
  if (!isValidId(id)) return undefined;
  const found = STATUTORY_MAPPINGS.find((m) => m.id === id);
  // Return a frozen clone so callers cannot mutate the shared seed record.
  return found ? frozenClone(found) : undefined;
}

const CREATE_MATTER_KEYS = [
  'caseRefPlaceholder', 'caseTitle', 'forumId', 'stage', 'nextHearingDate',
  'linkedStatutoryId', 'practiceNote', 'containsConfidentialClientData',
  'persistToUnencryptedLocalStorage', 'syntheticPracticeRecord',
] as const;

export function createSyntheticDiaryMatter(
  input: z.input<typeof CreateMatterSchema>
): { ok: true; matter: SyntheticDiaryMatter } | { ok: false; errors: string[] } {
  const extra = unknownKey(input, CREATE_MATTER_KEYS);
  if (extra) {
    return { ok: false, errors: [`Unexpected field "${extra}" in diary matter request.`] };
  }
  const snap = ownSnapshot(input, CREATE_MATTER_KEYS);
  if (!snap) return { ok: false, errors: ['Invalid diary matter request.'] };

  const securityCheck = validateDiaryPersistenceRequest({
    containsConfidentialClientData: snap.containsConfidentialClientData as boolean | undefined,
    persistToUnencryptedLocalStorage: snap.persistToUnencryptedLocalStorage as boolean | undefined,
    syntheticPracticeRecord: snap.syntheticPracticeRecord as boolean | undefined,
    recordType: 'case_file_note',
  });
  if (!securityCheck.ok) {
    return { ok: false, errors: securityCheck.errors };
  }

  const parsed = CreateMatterSchema.safeParse(snap);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'matter'}: ${i.message}`),
    };
  }

  if (!getLinkedStatutoryMapping(parsed.data.linkedStatutoryId)) {
    return {
      ok: false,
      errors: [`Unknown statutory mapping "${parsed.data.linkedStatutoryId}". Select a Phase 41 statutory record.`],
    };
  }

  const matter: SyntheticDiaryMatter = {
    id: `syn-diary-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    syntheticPracticeRecord: true,
    confidentialClientNotesBlocked: true,
    caseRefPlaceholder: parsed.data.caseRefPlaceholder,
    caseTitle: parsed.data.caseTitle,
    forumId: parsed.data.forumId,
    stage: parsed.data.stage,
    status: 'active',
    nextHearingDate: parsed.data.nextHearingDate,
    linkedStatutoryId: parsed.data.linkedStatutoryId,
    practiceNote:
      parsed.data.practiceNote ||
      'Synthetic practice matter created in memory-only session (no real client PII).',
    adjournments: [],
    tasks: [],
  };

  return { ok: true, matter };
}

export function recordMatterAdjournment(
  matter: SyntheticDiaryMatter,
  input: z.input<typeof AdjournmentSchema>
): { ok: true; matter: SyntheticDiaryMatter } | { ok: false; errors: string[] } {
  const cleanMatter = sanitizeMatter(matter);
  if (!cleanMatter) {
    return { ok: false, errors: ['Invalid synthetic diary matter; adjournment refused.'] };
  }
  const keys = ['previousDate', 'nextDate', 'courtDirection', 'updatedStage'] as const;
  const extra = unknownKey(input, keys);
  if (extra) return { ok: false, errors: [`Unexpected field "${extra}" in adjournment request.`] };
  const snap = ownSnapshot(input, keys);
  if (!snap) return { ok: false, errors: ['Invalid adjournment request.'] };

  const parsed = AdjournmentSchema.safeParse(snap);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'adjournment'}: ${i.message}`),
    };
  }

  if (parsed.data.nextDate < parsed.data.previousDate) {
    return {
      ok: false,
      errors: ['nextDate must be on or after previousDate.'],
    };
  }

  const entry: AdjournmentEntry = {
    id: `adj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    previousDate: parsed.data.previousDate,
    nextDate: parsed.data.nextDate,
    courtDirection: parsed.data.courtDirection,
    updatedStage: parsed.data.updatedStage,
    recordedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    matter: {
      ...cleanMatter,
      status: 'adjourned',
      nextHearingDate: parsed.data.nextDate,
      stage: parsed.data.updatedStage,
      adjournments: [entry, ...cleanMatter.adjournments],
    },
  };
}

export function addPracticeTask(
  matter: SyntheticDiaryMatter,
  input: z.input<typeof TaskSchema>
): { ok: true; matter: SyntheticDiaryMatter } | { ok: false; errors: string[] } {
  const cleanMatter = sanitizeMatter(matter);
  if (!cleanMatter) {
    return { ok: false, errors: ['Invalid synthetic diary matter; task refused.'] };
  }
  const keys = ['title', 'dueDate', 'category'] as const;
  const extra = unknownKey(input, keys);
  if (extra) return { ok: false, errors: [`Unexpected field "${extra}" in task request.`] };
  const snap = ownSnapshot(input, keys);
  if (!snap) return { ok: false, errors: ['Invalid task request.'] };

  const parsed = TaskSchema.safeParse(snap);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'task'}: ${i.message}`),
    };
  }

  const task: PracticeTaskItem = {
    id: `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    title: parsed.data.title,
    dueDate: parsed.data.dueDate,
    category: parsed.data.category,
    completed: false,
    disclaimer: PRACTICE_TASK_DISCLAIMER,
  };

  return {
    ok: true,
    matter: {
      ...cleanMatter,
      tasks: [task, ...cleanMatter.tasks],
    },
  };
}

export function togglePracticeTask(
  matter: SyntheticDiaryMatter,
  taskId: string
): SyntheticDiaryMatter {
  const cleanMatter = sanitizeMatter(matter);
  if (!cleanMatter) return matter;
  if (!isValidId(taskId)) return cleanMatter;
  return {
    ...cleanMatter,
    tasks: cleanMatter.tasks.map((t) => (t.id === taskId ? { ...t, completed: !t.completed } : t)),
  };
}

export interface CauseListBuckets {
  overdue: SyntheticDiaryMatter[];
  today: SyntheticDiaryMatter[];
  upcoming: SyntheticDiaryMatter[];
}

export function groupMattersForCauseList(
  matters: ReadonlyArray<SyntheticDiaryMatter>,
  referenceDate: string
): CauseListBuckets {
  const overdue: SyntheticDiaryMatter[] = [];
  const today: SyntheticDiaryMatter[] = [];
  const upcoming: SyntheticDiaryMatter[] = [];
  if (!isRealIsoDate(referenceDate)) return { overdue, today, upcoming };

  const seen = new Set<string>();
  const clean: SyntheticDiaryMatter[] = [];
  for (const raw of snapshotArray(matters) ?? []) {
    const matter = sanitizeMatter(raw);
    if (!matter || seen.has(matter.id)) continue;
    seen.add(matter.id);
    clean.push(matter);
  }
  clean.sort(
    (a, b) =>
      a.nextHearingDate.localeCompare(b.nextHearingDate, 'en-IN') || a.id.localeCompare(b.id, 'en-IN')
  );
  for (const m of clean) {
    if (m.nextHearingDate < referenceDate) {
      overdue.push(m);
    } else if (m.nextHearingDate === referenceDate) {
      today.push(m);
    } else {
      upcoming.push(m);
    }
  }

  return { overdue, today, upcoming };
}

export function formatLocalizedField(field: LocalizedField, language: LanguageMode): string {
  const snap = ownSnapshot(field, ['en', 'pa', 'hi']);
  if (!snap) return '';
  const pick = (value: unknown) => (typeof value === 'string' ? value : '');
  if (language === 'pa') return pick(snap.pa) || pick(snap.en);
  if (language === 'hi') return pick(snap.hi) || pick(snap.en);
  if (language === 'bilingual') {
    const en = pick(snap.en);
    const pa = pick(snap.pa);
    return en && pa ? `${en} · ${pa}` : en || pa;
  }
  return pick(snap.en);
}

export interface LocalizedDiaryStrings {
  title: string;
  subtitle: string;
  privacyBanner: string;
  syntheticBadge: string;
  causeListHeading: string;
  addMatterHeading: string;
  adjournmentHeading: string;
  tasksHeading: string;
  overdueLabel: string;
  todayLabel: string;
  upcomingLabel: string;
  allForumsLabel: string;
}

const DIARY_UI_COPY: Record<keyof LocalizedDiaryStrings, LocalizedField> = deepFreeze({
  title: {
    en: 'Digital Advocate Diary',
    pa: 'ਡਿਜੀਟਲ ਵਕੀਲ ਡਾਇਰੀ',
    hi: 'डिजिटल अधिवक्ता डायरी',
  },
  subtitle: {
    en: 'Synthetic Punjab criminal-practice cause list, adjournment register, and limitation reminder workspace.',
    pa: 'ਸਿੰਥੈਟਿਕ ਪੰਜਾਬ ਫ਼ੌਜਦਾਰੀ ਅਭਿਆਸ ਕਾਜ਼-ਲਿਸਟ, ਮੁਲਤਵੀ ਰਜਿਸਟਰ, ਅਤੇ ਸਮਾਂ-ਸੀਮਾ ਯਾਦ-ਦਹਾਨੀ ਵਰਕਸਪੇਸ।',
    hi: 'सिंथेटिक पंजाब दांडिक अभ्यास कॉज़-लिस्ट, स्थगन रजिस्टर और परिसीमा अनुस्मारक कार्यक्षेत्र।',
  },
  privacyBanner: {
    en: 'Synthetic practice records only. Do NOT enter real client names, phone numbers, or confidential case notes — case notes are memory-only and strictly blocked from unencrypted localStorage.',
    pa: 'ਸਿਰਫ਼ ਸਿੰਥੈਟਿਕ ਅਭਿਆਸ ਰਿਕਾਰਡ। ਅਸਲੀ ਮੁਵੱਕਿਲ ਦਾ ਨਾਮ, ਫ਼ੋਨ ਨੰਬਰ ਜਾਂ ਗੁਪਤ ਨੋਟ ਦਰਜ ਨਾ ਕਰੋ — ਕੇਸ ਨੋਟ ਸਿਰਫ਼ ਮੈਮੋਰੀ-ਓਨਲੀ ਹਨ ਅਤੇ ਅਨ-ਐਨਕ੍ਰਿਪਟਡ localStorage ਵਿੱਚ ਸਖ਼ਤੀ ਨਾਲ ਬਲੌਕ ਹਨ।',
    hi: 'केवल सिंथेटिक अभ्यास रिकॉर्ड। वास्तविक मुवक्किल का नाम, फ़ोन नंबर या गोपनीय नोट दर्ज न करें — केस नोट केवल मेमोरी-ओनली हैं और अनएन्क्रिप्टेड localStorage में सख्ती से अवरुद्ध हैं।',
  },
  syntheticBadge: {
    en: 'SYNTHETIC PRACTICE RECORD · MEMORY-ONLY',
    pa: 'ਸਿੰਥੈਟਿਕ ਅਭਿਆਸ ਰਿਕਾਰਡ · ਸਿਰਫ਼ ਮੈਮੋਰੀ',
    hi: 'सिंथेटिक अभ्यास रिकॉर्ड · केवल मेमोरी',
  },
  causeListHeading: {
    en: 'Cause-List & Hearing Calendar',
    pa: 'ਕਾਜ਼-ਲਿਸਟ ਅਤੇ ਸੁਣਵਾਈ ਕੈਲੰਡਰ',
    hi: 'कॉज़-लिस्ट एवं सुनवाई कैलेंडर',
  },
  addMatterHeading: {
    en: 'Add Fictional Practice Matter',
    pa: 'ਕਾਲਪਨਿਕ ਅਭਿਆਸ ਮਾਮਲਾ ਜੋੜੋ',
    hi: 'काल्पनिक अभ्यास मामला जोड़ें',
  },
  adjournmentHeading: {
    en: 'Record Adjournment & Next Date',
    pa: 'ਮੁਲਤਵੀ ਅਤੇ ਅਗਲੀ ਤਾਰੀਖ਼ ਦਰਜ ਕਰੋ',
    hi: 'स्थगन व अगली तिथि दर्ज करें',
  },
  tasksHeading: {
    en: 'Practice Tasks & Limitation Reminders',
    pa: 'ਅਭਿਆਸ ਕਾਰਜ ਅਤੇ ਸਮਾਂ-ਸੀਮਾ ਯਾਦ-ਦਹਾਨੀਆਂ',
    hi: 'अभ्यास कार्य एवं परिसीमा अनुस्मारक',
  },
  overdueLabel: {
    en: 'Needs Date Update (Overdue)',
    pa: 'ਤਾਰੀਖ਼ ਅੱਪਡੇਟ ਲੋੜੀਂਦੀ (ਬੀਤ ਚੁੱਕੀ)',
    hi: 'तिथि अपडेट आवश्यक (अतिदेय)',
  },
  todayLabel: {
    en: 'Today’s Cause List',
    pa: 'ਅੱਜ ਦੀ ਕਾਜ਼-ਲਿਸਟ',
    hi: 'आज की कॉज़-लिस्ट',
  },
  upcomingLabel: {
    en: 'Upcoming Hearings',
    pa: 'ਆਉਣ ਵਾਲੀਆਂ ਸੁਣਵਾਈਆਂ',
    hi: 'आगामी सुनवाई',
  },
  allForumsLabel: {
    en: 'All Punjab Forums',
    pa: 'ਸਾਰੇ ਪੰਜਾਬ ਫੋਰਮ',
    hi: 'सभी पंजाब न्यायालय',
  },
});

export function getLocalizedDiaryStrings(language: LanguageMode): LocalizedDiaryStrings {
  return {
    title: formatLocalizedField(DIARY_UI_COPY.title, language),
    subtitle: formatLocalizedField(DIARY_UI_COPY.subtitle, language),
    privacyBanner: formatLocalizedField(DIARY_UI_COPY.privacyBanner, language),
    syntheticBadge: formatLocalizedField(DIARY_UI_COPY.syntheticBadge, language),
    causeListHeading: formatLocalizedField(DIARY_UI_COPY.causeListHeading, language),
    addMatterHeading: formatLocalizedField(DIARY_UI_COPY.addMatterHeading, language),
    adjournmentHeading: formatLocalizedField(DIARY_UI_COPY.adjournmentHeading, language),
    tasksHeading: formatLocalizedField(DIARY_UI_COPY.tasksHeading, language),
    overdueLabel: formatLocalizedField(DIARY_UI_COPY.overdueLabel, language),
    todayLabel: formatLocalizedField(DIARY_UI_COPY.todayLabel, language),
    upcomingLabel: formatLocalizedField(DIARY_UI_COPY.upcomingLabel, language),
    allForumsLabel: formatLocalizedField(DIARY_UI_COPY.allForumsLabel, language),
  };
}
