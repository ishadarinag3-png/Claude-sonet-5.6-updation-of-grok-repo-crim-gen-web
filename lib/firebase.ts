'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { ACADEMY_IDENTITY, assertCriminalAcademyIsolation } from './env';

assertCriminalAcademyIsolation(firebaseConfig);

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const SOLE_OWNER_EMAIL = ACADEMY_IDENTITY.soleOwnerEmail;

export function isSoleOwnerUser(user: User | null): boolean {
  // Fail closed: snapshot email/emailVerified exactly once, require a
  // string email and a strict boolean true. Truthy non-booleans
  // ('false', 1, {}), non-string emails with a forged toLowerCase,
  // arrays and throwing/flipping getters never grant owner access.
  if (!user || typeof user !== 'object' || Array.isArray(user)) return false;
  try {
    const email: unknown = user.email;
    const emailVerified: unknown = user.emailVerified;
    if (typeof email !== 'string' || emailVerified !== true) return false;
    return email.toLowerCase() === SOLE_OWNER_EMAIL;
  } catch {
    return false;
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

// Shared exported constant: callers must not mutate operation names
// for every other consumer of this module.
Object.freeze(OperationType);

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const OPERATION_TYPES: ReadonlySet<string> = new Set(Object.values(OperationType));

function redactErrorText(value: string): string {
  // Error text is logged and rethrown (callers may surface it), so it
  // must not carry emails/UPI handles or user-scoped document paths.
  return value
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '[redacted]')
    .replace(/\busers\/[^/\s"']+/g, 'users/[redacted]')
    .slice(0, 500);
}

function safeErrorMessage(error: unknown): string {
  // Never let a throwing message getter / toString mask the original
  // failure or leak whatever that getter throws.
  try {
    if (error instanceof Error) {
      const message: unknown = error.message;
      return typeof message === 'string' && message
        ? redactErrorText(message)
        : 'Firestore error';
    }
    if (typeof error === 'string' && error) return redactErrorText(error);
    return 'Firestore error';
  } catch {
    return 'Firestore error';
  }
}

function safeErrorPath(path: unknown): string | null {
  if (typeof path !== 'string') return null;
  // Callers pass users/${uid}/... paths: the uid segment is a client
  // identifier and must not reach logs or a surfaced error message.
  return redactErrorText(path);
}

function safeStringField(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  // Snapshot the current user and each field exactly once; malformed
  // or throwing declarations degrade to nulls instead of propagating
  // a different error. Bogus operation types / non-string paths are
  // not echoed as trusted values.
  let authInfo: FirestoreErrorInfo['authInfo'] = {
    userId: null,
    email: null,
    emailVerified: null,
    isAnonymous: null,
    tenantId: null,
    providerInfo: [],
  };
  try {
    const currentUser: unknown = auth.currentUser;
    if (currentUser && typeof currentUser === 'object' && !Array.isArray(currentUser)) {
      const u = currentUser as Record<string, unknown>;
      const providerData: unknown = u.providerData;
      // Identifiers (uid, email, tenant, provider email) are never
      // copied into the logged/rethrown error info — only coarse
      // posture booleans and the provider name survive. The identifier
      // fields are not even read, so a throwing getter there cannot
      // mask the original failure either.
      authInfo = {
        userId: null,
        email: null,
        emailVerified: typeof u.emailVerified === 'boolean' ? u.emailVerified : null,
        isAnonymous: typeof u.isAnonymous === 'boolean' ? u.isAnonymous : null,
        tenantId: null,
        providerInfo: Array.isArray(providerData)
          ? providerData.flatMap((provider) => {
              try {
                if (!provider || typeof provider !== 'object') return [];
                const record = provider as Record<string, unknown>;
                return [{
                  providerId: safeStringField(record.providerId),
                  email: null,
                }];
              } catch {
                return [];
              }
            })
          : [],
      };
    }
  } catch {
    // Keep the null authInfo above.
  }
  const errInfo: FirestoreErrorInfo = {
    error: safeErrorMessage(error),
    authInfo,
    operationType:
      typeof operationType === 'string' && OPERATION_TYPES.has(operationType)
        ? operationType
        : OperationType.GET,
    path: safeErrorPath(path),
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
