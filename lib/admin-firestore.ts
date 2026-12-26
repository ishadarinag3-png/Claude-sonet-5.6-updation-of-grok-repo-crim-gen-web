'use client';

import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '@/lib/firebase';
import { ACADEMY_COURSE_METADATA } from '@/lib/course-metadata';
import {
  buildAuditEventFields,
  generateAuditEventId,
  type AuditAction,
  type AuditEntityType,
} from '@/lib/governance';

export interface AuditActor {
  uid: string;
  email: string;
}

export interface AuditEventInput {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  summary: string;
  sourceUrl?: string;
}

export function formatFirestoreTimestamp(value: unknown): string {
  if (value === null || value === undefined) return 'Just now';
  // Only genuine timestamps are echoed: a callable toDate (read once)
  // returning a valid Date, or a parseable date string. Arbitrary
  // strings/objects are never displayed as if they were timestamps.
  if (typeof value === 'object' && !Array.isArray(value)) {
    try {
      const toDate: unknown = (value as { toDate?: unknown }).toDate;
      if (typeof toDate !== 'function') return 'Timestamp recorded';
      const date: unknown = toDate.call(value);
      if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        return 'Timestamp recorded';
      }
      return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    } catch {
      return 'Timestamp recorded';
    }
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || Number.isNaN(Date.parse(trimmed))) return 'Timestamp recorded';
    return trimmed.slice(0, 19);
  }
  return 'Timestamp recorded';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Snapshot actor uid/email exactly once. Malformed declarations
 * (null/array/non-string/blank uid or email, throwing getters)
 * reject cleanly; a flipping uid getter cannot change the audited
 * attribution between validation and write.
 */
function resolveActor(actor: User | AuditActor): AuditActor {
  const invalid = () =>
    new Error('Verified actor UID and email are required for audited governance writes.');
  if (!isRecord(actor)) throw invalid();
  let uid: unknown;
  let email: unknown;
  try {
    uid = actor.uid;
    email = actor.email;
  } catch {
    throw invalid();
  }
  if (typeof uid !== 'string' || !uid.trim()) throw invalid();
  if (typeof email !== 'string' || !email.trim()) throw invalid();
  return { uid: uid.trim(), email: email.trim() };
}

/** Snapshot audit params exactly once; malformed declarations reject. */
function snapshotAuditParams(params: AuditEventInput): AuditEventInput {
  if (!isRecord(params)) throw new Error('Invalid audit event input.');
  try {
    return {
      action: params.action as AuditAction,
      entityType: params.entityType as AuditEntityType,
      entityId: params.entityId as string,
      summary: params.summary as string,
      sourceUrl: params.sourceUrl as string | undefined,
    };
  } catch {
    throw new Error('Invalid audit event input.');
  }
}

export function addAuditEventToBatch(
  batch: { set(ref: import('firebase/firestore').DocumentReference, data: Record<string,unknown>): unknown },
  actor: User | AuditActor,
  params: AuditEventInput
): string {
  const resolved = resolveActor(actor);
  const snapshot = snapshotAuditParams(params);
  // Build (and thereby validate) the audit fields before any batch
  // write, so a bogus action/entity/actor never reaches the batch.
  const fields = buildAuditEventFields({
    actorUid: resolved.uid,
    actorEmail: resolved.email,
    action: snapshot.action,
    entityType: snapshot.entityType,
    entityId: snapshot.entityId,
    summary: snapshot.summary,
    sourceUrl: snapshot.sourceUrl,
  });
  const eventId = generateAuditEventId(snapshot.entityType, snapshot.action);
  batch.set(doc(db, 'auditEvents', eventId), {
    ...fields,
    createdAt: serverTimestamp(),
  });
  return eventId;
}

export async function commitAtomicAdminWrite(
  actor: User | AuditActor,
  auditParams: AuditEventInput,
  applyMutation: (batch: WriteBatch) => void
): Promise<string> {
  // Validate actor + audit declaration (snapshotted once) BEFORE the
  // caller's mutation runs: an unauditable write must never be
  // applied to a batch, let alone committed by the mutation itself.
  if (typeof applyMutation !== 'function') {
    throw new Error('Admin write mutation must be a function.');
  }
  const resolved = resolveActor(actor);
  const snapshot = snapshotAuditParams(auditParams);
  buildAuditEventFields({
    actorUid: resolved.uid,
    actorEmail: resolved.email,
    action: snapshot.action,
    entityType: snapshot.entityType,
    entityId: snapshot.entityId,
    summary: snapshot.summary,
    sourceUrl: snapshot.sourceUrl,
  });
  const batch = writeBatch(db);
  applyMutation(batch);
  const eventId = addAuditEventToBatch(batch, resolved, snapshot);
  await batch.commit();
  return eventId;
}

export async function ensureParentCourseDoc(
  courseId: string,
  user: User,
  targetBatch?: WriteBatch
): Promise<void> {
  // Path-safety + actor validation before any Firestore call: a
  // slash-bearing id would address a nested document, and a blank
  // uid must never be written as authorUid.
  if (
    typeof courseId !== 'string' ||
    !courseId.trim() ||
    courseId.includes('/') ||
    courseId.trim() === '.' ||
    courseId.trim() === '..'
  ) {
    throw new Error('Invalid course ID for parent course bootstrap.');
  }
  if (!isRecord(user)) {
    throw new Error('Verified actor UID is required for parent course bootstrap.');
  }
  let authorUid: unknown;
  try {
    authorUid = user.uid;
  } catch {
    authorUid = undefined;
  }
  if (typeof authorUid !== 'string' || !authorUid.trim()) {
    throw new Error('Verified actor UID is required for parent course bootstrap.');
  }
  if (targetBatch !== undefined && (!isRecord(targetBatch) || typeof targetBatch.set !== 'function')) {
    throw new Error('Invalid target batch for parent course bootstrap.');
  }
  const courseRef = doc(db, 'courses', courseId);
  const existingSnap = await getDoc(courseRef);
  if (existingSnap.exists()) return;

  const canonical = ACADEMY_COURSE_METADATA.find((c) => c.id === courseId);
  if (!canonical) {
    throw new Error(`Parent course ${courseId} does not exist in Firestore.`);
  }

  const coursePayload = {
    slug: canonical.slug.slice(0, 120),
    moduleNumber: canonical.moduleNumber,
    title: canonical.title.slice(0, 200),
    titlePa: canonical.titlePa.slice(0, 240),
    titleHi: canonical.titleHi.slice(0, 240),
    subjectTag: canonical.subjectTag.slice(0, 100),
    jurisdictionFocus: canonical.jurisdictionFocus.slice(0, 160),
    summary: canonical.summary.slice(0, 2000),
    status: 'published',
    orderIndex: canonical.moduleNumber,
    authorUid: authorUid.trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (targetBatch) {
    targetBatch.set(courseRef, coursePayload);
    return;
  }

  await commitAtomicAdminWrite(
    user,
    {
      action: 'create',
      entityType: 'course',
      entityId: courseId,
      summary: `Bootstrapped parent course ${canonical.title} for lesson authoring`,
    },
    (batch) => {
      batch.set(courseRef, coursePayload);
    }
  );
}
