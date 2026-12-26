'use client';

/**
 * Single lazy entry point for everything AcademyProvider needs from
 * Firebase. The provider dynamic-imports this module on browser idle (or
 * on explicit sign-in), so Auth + Firestore stay out of every guest
 * route's First Load JS. Named imports here (instead of dynamic-importing
 * the 'firebase/firestore' namespace in the provider) keep webpack
 * tree-shaking: a namespace dynamic import pulled the whole Firestore
 * module and grew the shared chunk for routes that import it statically.
 */
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isSoleOwnerUser,
  signInWithGoogle,
  signOutUser,
} from './firebase';

export const academyFirebaseClient = Object.freeze({
  onAuthStateChanged,
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isSoleOwnerUser,
  signInWithGoogle,
  signOutUser,
});

export type AcademyFirebaseClient = typeof academyFirebaseClient;
