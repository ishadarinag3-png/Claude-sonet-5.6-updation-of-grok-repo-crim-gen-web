'use client';

/**
 * Single lazy entry point for the Firestore reads/writes used by the
 * public guest routes (/judgments, /courses, /daily-judgments via
 * PublicCourtStatusDesk, lesson/course detail, /precedents,
 * /practice-lab, /judgments/[slug], /notebook and the home
 * AiChamber/roadmap/drafting workbench sections). Those components dynamic-import this module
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
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';
// Single hardened implementation (malformed-page, duplicate-id and
// per-page timeout guards) shared with the admin reader; a weaker
// duplicate here previously trusted page.size/docs blindly.
import { readPages } from './read-pages';

export const publicFirestoreClient = Object.freeze({
  addDoc,
  collection,
  deleteDoc,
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
