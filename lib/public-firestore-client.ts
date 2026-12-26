'use client';

/**
 * Single lazy entry point for the Firestore reads/writes used by the
 * public guest routes (/judgments, /courses, /daily-judgments via
 * PublicCourtStatusDesk, lesson/course detail, /precedents,
 * /practice-lab). Those components dynamic-import this module
 * inside their mount effects / save handler, so Firestore (~200 kB gzip
 * with Auth via lib/firebase) stays out of their First Load JS; the
 * server-rendered shell and bundled fallback content paint first and
 * live data merges in exactly as before once the chunk loads.
 * Named imports here (instead of dynamic-importing the
 * 'firebase/firestore' namespace in each component) keep webpack
 * tree-shaking, mirroring lib/academy-firebase-client.ts.
 */
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';

/** Fail explicitly rather than treating a cache, failed page or budget ceiling as a complete archive. */
async function readPages(base: Query, size: number, maxPages = 20) {
  if (!Number.isInteger(size) || size < 1 || size > 100 || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 40) throw new Error('Invalid read budget');
  const docs: QueryDocumentSnapshot[] = [];
  let cursor = base;
  for (let pageNumber = 0; pageNumber < maxPages; pageNumber++) {
    const page = await getDocsFromServer(cursor);
    docs.push(...page.docs);
    if (page.size < size) return docs;
    cursor = query(base, startAfter(page.docs[page.size - 1]));
  }
  throw new Error('Archive exceeds the safe page budget. An indexed server search is required; result completeness is unknown.');
}

export const publicFirestoreClient = Object.freeze({
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  readPages,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  OperationType,
  db,
  handleFirestoreError,
});

export type PublicFirestoreClient = typeof publicFirestoreClient;
