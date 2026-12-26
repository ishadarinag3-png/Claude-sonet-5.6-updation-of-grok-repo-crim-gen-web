export type ProgressSaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

export interface ProgressEntryPayload {
  lessonId: string;
  courseSlug: string;
  completed: boolean;
  mcqScore: number;
  mcqTotal: number;
}

export interface QueuedProgressWrite {
  id: string;
  uid: string;
  payload: ProgressEntryPayload;
  attempts: number;
  maxAttempts: number;
  lastError: string;
  queuedAt: number;
}

export interface ProgressSyncState {
  status: ProgressSaveStatus;
  lastSavedLessonId: string | null;
  lastError: string | null;
  pendingQueue: QueuedProgressWrite[];
  maxQueueSize: number;
}

export interface FlushRetryResult {
  nextState: ProgressSyncState;
  succeededPayloads: ProgressEntryPayload[];
  failedCount: number;
  exhaustedCount: number;
}

// --- Fail-closed snapshot helpers (infra-learner2) ---
// State/payloads may be caller- or storage-controlled: read each field
// once, own properties only, strict types only. A queued write is only
// ever flushed for the exact uid embedded in its validated id, so a
// forged/mismatched declaration can never leak one user's progress
// write into another user's session.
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

// ':' is excluded so `${uid}:${lessonId}` queue ids can never collide
// across users (uid "a:b"/lesson "c" vs uid "a"/lesson "b:c").
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && ID_RE.test(value);
}

function boundedCount(value: unknown, fallback: number, min: number, max: number): number {
  return Number.isSafeInteger(value)
    ? Math.min(max, Math.max(min, value as number))
    : fallback;
}

function cleanError(value: unknown): string {
  return typeof value === 'string' && value.trim()
    ? value.slice(0, 500)
    : 'Progress save failed';
}

function validatePayload(raw: unknown): ProgressEntryPayload | null {
  const p = ownSnapshot(raw, ['lessonId', 'courseSlug', 'completed', 'mcqScore', 'mcqTotal']);
  if (!p || !isValidId(p.lessonId) || !isValidId(p.courseSlug)) return null;
  if (typeof p.completed !== 'boolean') return null;
  if (!Number.isSafeInteger(p.mcqScore) || !Number.isSafeInteger(p.mcqTotal)) return null;
  const mcqScore = p.mcqScore as number;
  const mcqTotal = p.mcqTotal as number;
  if (mcqTotal < 0 || mcqTotal > 10000 || mcqScore < 0 || mcqScore > mcqTotal) return null;
  return {
    lessonId: p.lessonId,
    courseSlug: p.courseSlug,
    completed: p.completed,
    mcqScore,
    mcqTotal,
  };
}

function validateQueuedWrite(raw: unknown): QueuedProgressWrite | null {
  const item = ownSnapshot(raw, [
    'id', 'uid', 'payload', 'attempts', 'maxAttempts', 'lastError', 'queuedAt',
  ]);
  if (!item || !isValidId(item.uid)) return null;
  const payload = validatePayload(item.payload);
  if (!payload) return null;
  // The declared id must exactly match the validated uid + lesson.
  if (item.id !== `${item.uid}:${payload.lessonId}`) return null;
  if (!Number.isSafeInteger(item.attempts) || !Number.isSafeInteger(item.maxAttempts)) return null;
  const attempts = item.attempts as number;
  const maxAttempts = item.maxAttempts as number;
  if (attempts < 1 || attempts > 100 || maxAttempts < 1 || maxAttempts > 100) return null;
  if (typeof item.queuedAt !== 'number' || !Number.isFinite(item.queuedAt) || item.queuedAt < 0) {
    return null;
  }
  return {
    id: item.id,
    uid: item.uid,
    payload,
    attempts,
    maxAttempts,
    lastError: cleanError(item.lastError),
    queuedAt: item.queuedAt,
  };
}

const SAVE_STATUSES: readonly string[] = ['idle', 'saving', 'saved', 'failed'];

/** Normalises untrusted state: bogus status/queue entries are dropped. */
function normalizeState(raw: unknown): ProgressSyncState {
  const s = ownSnapshot(raw, [
    'status', 'lastSavedLessonId', 'lastError', 'pendingQueue', 'maxQueueSize',
  ]);
  const maxQueueSize = boundedCount(s?.maxQueueSize, 25, 1, 1000);
  const seen = new Set<string>();
  const pendingQueue: QueuedProgressWrite[] = [];
  for (const rawItem of snapshotArray(s?.pendingQueue) ?? []) {
    const item = validateQueuedWrite(rawItem);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    pendingQueue.push(item);
  }
  const boundedQueue = pendingQueue.slice(-maxQueueSize);
  let status: ProgressSaveStatus =
    s && typeof s.status === 'string' && SAVE_STATUSES.includes(s.status)
      ? (s.status as ProgressSaveStatus)
      : boundedQueue.length > 0
        ? 'failed'
        : 'idle';
  if (boundedQueue.length > 0 && status !== 'saving') status = 'failed';
  return {
    status,
    lastSavedLessonId: s && isValidId(s.lastSavedLessonId) ? s.lastSavedLessonId : null,
    lastError:
      s && typeof s.lastError === 'string' && s.lastError.trim()
        ? s.lastError.slice(0, 500)
        : boundedQueue.length > 0
          ? boundedQueue[boundedQueue.length - 1].lastError
          : null,
    pendingQueue: boundedQueue,
    maxQueueSize,
  };
}

export function createInitialProgressSyncState(maxQueueSize = 25): ProgressSyncState {
  return {
    status: 'idle',
    lastSavedLessonId: null,
    lastError: null,
    pendingQueue: [],
    maxQueueSize: boundedCount(maxQueueSize, 25, 1, 1000),
  };
}

/**
 * Restores a lesson entry in progressMap after a failed optimistic write.
 * Removes the key when no prior entry existed.
 */
export function rollbackProgressMapEntry<T>(
  progressMap: Readonly<Record<string, T>>,
  lessonId: string,
  previousEntry: T | undefined
): Record<string, T> {
  const next: Record<string, T> = {};
  if (typeof progressMap === 'object' && progressMap !== null && !Array.isArray(progressMap)) {
    let keys: string[] = [];
    try {
      keys = Object.keys(progressMap);
    } catch {
      keys = [];
    }
    for (const key of keys.slice(0, 100000)) {
      try {
        const source = progressMap as Record<string, unknown>;
        if (Object.prototype.hasOwnProperty.call(source, key)) {
          Object.defineProperty(next, key, {
            value: source[key],
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      } catch {
        // Throwing getter: drop that entry rather than trusting a re-read.
      }
    }
  }
  if (!isValidId(lessonId)) return next;
  if (previousEntry === undefined) {
    delete next[lessonId];
  } else {
    Object.defineProperty(next, lessonId, {
      value: previousEntry,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return next;
}

/**
 * Adds or updates a failed signed-in progress write in a bounded retry queue,
 * deduplicating by (uid, lessonId) and dropping oldest items beyond maxQueueSize.
 * Invalid uid/payload declarations are refused (state returned normalised).
 */
export function enqueueProgressRetry(
  state: ProgressSyncState,
  uid: string,
  payload: ProgressEntryPayload,
  errorMessage: string,
  maxAttempts = 3,
  now = Date.now()
): ProgressSyncState {
  const normalized = normalizeState(state);
  const cleanPayload = validatePayload(payload);
  if (!isValidId(uid) || !cleanPayload) return normalized;

  const id = `${uid}:${cleanPayload.lessonId}`;
  const boundedMax = boundedCount(maxAttempts, 3, 1, 100);
  const queuedAt =
    typeof now === 'number' && Number.isFinite(now) && now >= 0 ? now : Date.now();
  const lastError = cleanError(errorMessage);
  const existingIdx = normalized.pendingQueue.findIndex((item) => item.id === id);

  let nextQueue: QueuedProgressWrite[];
  if (existingIdx >= 0) {
    nextQueue = [...normalized.pendingQueue];
    nextQueue[existingIdx] = {
      ...normalized.pendingQueue[existingIdx],
      payload: cleanPayload,
      maxAttempts: boundedMax,
      lastError,
      queuedAt,
    };
  } else {
    nextQueue = [
      ...normalized.pendingQueue,
      {
        id,
        uid,
        payload: cleanPayload,
        attempts: 1,
        maxAttempts: boundedMax,
        lastError,
        queuedAt,
      },
    ];
    if (nextQueue.length > normalized.maxQueueSize) {
      nextQueue = nextQueue.slice(nextQueue.length - normalized.maxQueueSize);
    }
  }

  return { ...normalized, status: 'failed', lastError, pendingQueue: nextQueue };
}

/**
 * Removes a succeeded lesson write from the pending retry queue for a user.
 */
export function markProgressWriteSaved(
  state: ProgressSyncState,
  uid: string,
  lessonId: string
): ProgressSyncState {
  const normalized = normalizeState(state);
  if (!isValidId(uid) || !isValidId(lessonId)) return normalized;
  const id = `${uid}:${lessonId}`;
  const remaining = normalized.pendingQueue.filter(
    (item) => !(item.id === id && item.uid === uid)
  );
  const stillPending = remaining.some((item) => item.uid === uid);

  return {
    ...normalized,
    status: stillPending ? 'failed' : 'saved',
    lastSavedLessonId: lessonId,
    lastError: stillPending ? normalized.lastError : null,
    pendingQueue: remaining,
  };
}

/**
 * Flushes eligible pending retries for activeUid only, respecting each item's maxAttempts bound.
 */
export async function flushProgressRetryQueue(
  state: ProgressSyncState,
  activeUid: string,
  writer: (payload: ProgressEntryPayload) => Promise<void>
): Promise<FlushRetryResult> {
  const normalized = normalizeState(state);
  if (!isValidId(activeUid) || typeof writer !== 'function') {
    return { nextState: normalized, succeededPayloads: [], failedCount: 0, exhaustedCount: 0 };
  }

  const remaining: QueuedProgressWrite[] = [];
  const succeededPayloads: ProgressEntryPayload[] = [];
  let failedCount = 0;
  let exhaustedCount = 0;
  let lastError: string | null = null;

  for (const item of normalized.pendingQueue) {
    if (item.uid !== activeUid) {
      remaining.push(item);
      continue;
    }
    if (item.attempts >= item.maxAttempts) {
      exhaustedCount += 1;
      lastError = item.lastError;
      remaining.push(item);
      continue;
    }
    try {
      // Hand the writer a copy so it cannot mutate the queued/succeeded record.
      await writer({ ...item.payload });
      succeededPayloads.push({ ...item.payload });
    } catch (err) {
      failedCount += 1;
      let msg = 'Retry failed';
      try {
        if (err instanceof Error && typeof err.message === 'string' && err.message.trim()) {
          msg = err.message.slice(0, 500);
        }
      } catch {
        msg = 'Retry failed';
      }
      lastError = msg;
      remaining.push({ ...item, attempts: item.attempts + 1, lastError: msg });
    }
  }

  const stillPending = remaining.some((item) => item.uid === activeUid);
  const nextStatus: ProgressSaveStatus = stillPending
    ? 'failed'
    : succeededPayloads.length > 0
      ? 'saved'
      : normalized.status === 'failed'
        ? 'idle'
        : normalized.status;

  return {
    nextState: {
      ...normalized,
      status: nextStatus,
      lastSavedLessonId:
        succeededPayloads.length > 0
          ? succeededPayloads[succeededPayloads.length - 1].lessonId
          : normalized.lastSavedLessonId,
      lastError: stillPending ? lastError ?? normalized.lastError : null,
      pendingQueue: remaining,
    },
    succeededPayloads,
    failedCount,
    exhaustedCount,
  };
}

/**
 * Clears retry queue state on sign-out or account switch to prevent cross-account bleed.
 * A missing/invalid uid clears everything rather than risking leakage.
 */
export function clearUserRetryQueue(state: ProgressSyncState, uid?: string): ProgressSyncState {
  const normalized = normalizeState(state);
  if (!isValidId(uid)) {
    return createInitialProgressSyncState(normalized.maxQueueSize);
  }
  const remaining = normalized.pendingQueue.filter((item) => item.uid !== uid);
  return {
    ...normalized,
    status: remaining.length > 0 ? 'failed' : 'idle',
    lastSavedLessonId: null,
    lastError: remaining.length > 0 ? normalized.lastError : null,
    pendingQueue: remaining,
  };
}
