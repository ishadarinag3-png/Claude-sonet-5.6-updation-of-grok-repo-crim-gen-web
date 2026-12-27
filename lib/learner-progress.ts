export interface AssessmentQuestionRef {
  id: string;
  correctIndex: number;
}

export interface AssessmentEvaluation {
  answeredCount: number;
  total: number;
  allAnswered: boolean;
  score: number;
  passingScore: number;
  passed: boolean;
  completed: boolean;
}

export interface CanonicalCourseLike {
  lessons: ReadonlyArray<{ id: string }>;
}

export interface LessonProgressEntryLike {
  completed?: boolean;
}

export interface CanonicalProgressSummary {
  totalLessons: number;
  completedLessons: number;
  remainingLessons: number;
  progressPct: number;
  status: 'active' | 'pending';
  retiredCompletedIds: string[];
}


// --- Fail-closed snapshot helpers (infra-learner2) ---
// Inputs may be caller-/storage-controlled: read each field once, own
// properties only (prototype-carried values never count), and treat a
// throwing getter as an invalid/absent value rather than crashing or
// trusting a second, flipped read.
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

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && ID_RE.test(value);
}

function ownValue(record: unknown, key: string): unknown {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return undefined;
  try {
    const source = record as Record<string, unknown>;
    return Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Evaluates a chamber self-assessment submission independently of completion.
 * Blank or incomplete submissions never pass; scoring 0 on a non-empty quiz
 * records the attempt without marking the lesson completed.
 */
export function evaluateLessonAssessment(
  mcqs: ReadonlyArray<AssessmentQuestionRef>,
  answers: Readonly<Record<string, number | undefined>>
): AssessmentEvaluation {
  const questions = snapshotArray(mcqs) ?? [];
  const total = questions.length;
  if (total === 0) {
    return {
      answeredCount: 0,
      total: 0,
      allAnswered: false,
      score: 0,
      passingScore: 1,
      passed: false,
      completed: false,
    };
  }

  let answeredCount = 0;
  let score = 0;
  const seenIds = new Set<string>();
  for (const rawQuestion of questions) {
    const question = ownSnapshot(rawQuestion, ['id', 'correctIndex']);
    // A malformed or duplicate question still counts toward the total but
    // can never be answered, so it can never inflate a pass.
    if (
      !question ||
      !isValidId(question.id) ||
      seenIds.has(question.id) ||
      !Number.isSafeInteger(question.correctIndex) ||
      (question.correctIndex as number) < 0 ||
      (question.correctIndex as number) > 1000
    ) {
      continue;
    }
    seenIds.add(question.id);
    const picked = ownValue(answers, question.id);
    if (Number.isSafeInteger(picked) && (picked as number) >= 0 && (picked as number) <= 1000) {
      answeredCount += 1;
      if (picked === question.correctIndex) {
        score += 1;
      }
    }
  }

  const allAnswered = answeredCount === total;
  const passingScore = Math.max(1, Math.ceil(total / 2));
  const passed = allAnswered && score >= passingScore;

  return {
    answeredCount,
    total,
    allAnswered,
    score,
    passingScore,
    passed,
    completed: passed,
  };
}

/**
 * Centralises canonical learner progress across distinct eligible active lesson IDs,
 * separating retired lesson completions so active progress never exceeds 100%.
 */
export function summarizeCanonicalProgress(
  courses: ReadonlyArray<CanonicalCourseLike>,
  progressMap: Readonly<Record<string, LessonProgressEntryLike | undefined>>
): CanonicalProgressSummary {
  const eligibleIds = new Set<string>();
  for (const rawCourse of snapshotArray(courses) ?? []) {
    const course = ownSnapshot(rawCourse, ['lessons']);
    if (!course) continue;
    for (const rawLesson of snapshotArray(course.lessons) ?? []) {
      const lesson = ownSnapshot(rawLesson, ['id']);
      if (lesson && isValidId(lesson.id)) {
        eligibleIds.add(lesson.id);
      }
    }
  }

  // Snapshot the progress map once: own keys only, each entry read once,
  // and only a strict boolean `completed: true` counts (truthy strings /
  // numbers and prototype-carried flags never mark a lesson complete).
  const completedIds = new Set<string>();
  if (typeof progressMap === 'object' && progressMap !== null && !Array.isArray(progressMap)) {
    let keys: string[] = [];
    try {
      keys = Object.keys(progressMap);
    } catch {
      keys = [];
    }
    for (const id of keys.slice(0, 100000)) {
      if (!isValidId(id)) continue;
      const entry = ownSnapshot(ownValue(progressMap, id), ['completed']);
      if (entry && entry.completed === true) completedIds.add(id);
    }
  }

  const totalLessons = eligibleIds.size;
  let completedLessons = 0;
  for (const id of eligibleIds) {
    if (completedIds.has(id)) completedLessons += 1;
  }

  const retiredCompletedIds = [...completedIds].filter((id) => !eligibleIds.has(id)).sort();

  const remainingLessons = Math.max(0, totalLessons - completedLessons);
  const progressPct =
    totalLessons > 0
      ? Math.min(100, Math.max(0, Math.round((completedLessons / totalLessons) * 100)))
      : 0;

  return {
    totalLessons,
    completedLessons,
    remainingLessons,
    progressPct,
    status: totalLessons > 0 ? 'active' : 'pending',
    retiredCompletedIds,
  };
}

// --- Persisted / runtime lesson-progress parsing (sec-next4) ---
// The guest progress map in localStorage and progress documents read back
// from Firestore are untrusted runtime input: a shared device, extension,
// future writer or earlier script injection could plant entries whose
// fields are rendered (score/total) and, on sign-in, merged into the
// account's Firestore progress. Coercion is not validation —
// Boolean("false") is true and Number("abc") is NaN — so entries are
// accepted only in the exact shape the writer produces, keys must already
// be writer-safe ids (never mangled into collisions, never prototype
// keys), and raw size / entry count are bounded before parsing. Anything
// malformed is discarded, never partially trusted.
export interface LessonProgressEntry {
  completed: boolean;
  mcqScore: number;
  mcqTotal: number;
  courseSlug: string;
}

export type LessonProgressMap = Record<string, LessonProgressEntry>;

// Matches the signed-in read cap (20 pages x 50) in AcademyProvider.
const MAX_PROGRESS_ENTRIES = 1000;
const MAX_PROGRESS_RAW_CHARS = 262_144;
const PROGRESS_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const COURSE_SLUG_RE = /^[A-Za-z0-9_-]{1,120}$/;
const RESERVED_PROGRESS_IDS = new Set(['__proto__', 'constructor', 'prototype']);

export function isSafeLessonProgressId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    PROGRESS_ID_RE.test(value) &&
    !RESERVED_PROGRESS_IDS.has(value)
  );
}

function clampProgressCount(value: number, max: number): number {
  // Infinity (e.g. a JSON 1e999 literal) clamps to the cap; NaN never
  // reaches here because callers require a non-NaN number first.
  return Math.max(0, Math.min(value, max));
}

/**
 * Validate one progress entry from persisted JSON or a Firestore document.
 * Returns a fresh entry with only the known fields, or null when the
 * shape is not exactly writer-shaped.
 */
export function normalizeLessonProgressEntry(
  value: unknown,
): LessonProgressEntry | null {
  const entry = ownSnapshot(value, [
    'completed',
    'mcqScore',
    'mcqTotal',
    'courseSlug',
  ]);
  if (!entry) return null;
  if (typeof entry.completed !== 'boolean') return null;
  if (
    typeof entry.mcqScore !== 'number' ||
    Number.isNaN(entry.mcqScore) ||
    typeof entry.mcqTotal !== 'number' ||
    Number.isNaN(entry.mcqTotal)
  ) {
    return null;
  }
  const mcqTotal = clampProgressCount(entry.mcqTotal, 100);
  return {
    completed: entry.completed,
    mcqScore: clampProgressCount(entry.mcqScore, mcqTotal),
    mcqTotal,
    courseSlug:
      typeof entry.courseSlug === 'string' &&
      COURSE_SLUG_RE.test(entry.courseSlug)
        ? entry.courseSlug
        : '',
  };
}

/** Parse the persisted guest-progress JSON string, failing closed to {}. */
export function parsePersistedGuestProgress(raw: unknown): LessonProgressMap {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_PROGRESS_RAW_CHARS) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length > MAX_PROGRESS_ENTRIES) return {};
  const clean: LessonProgressMap = {};
  for (const [lessonId, value] of entries) {
    if (!isSafeLessonProgressId(lessonId)) continue;
    const entry = normalizeLessonProgressEntry(value);
    if (entry) clean[lessonId] = entry;
  }
  return clean;
}
