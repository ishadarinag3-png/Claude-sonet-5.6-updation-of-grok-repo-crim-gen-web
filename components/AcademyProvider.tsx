'use client';

import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import type { User } from 'firebase/auth';
import {
  createInitialProgressSyncState,
  enqueueProgressRetry,
  flushProgressRetryQueue,
  markProgressWriteSaved,
  rollbackProgressMapEntry,
  type ProgressSaveStatus,
  type ProgressSyncState,
} from '@/lib/progress-sync';
import { safeSetLocalStorageItem } from '@/lib/storage-privacy-guard';
import type {
  DocumentData,
  Query,
  QueryDocumentSnapshot,
  QuerySnapshot,
} from 'firebase/firestore';
import type { LanguageMode, ThemeMode } from '@/lib/legal-data';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { parseLangParam } from '@/lib/lang-param';
import {
  parseLastVisitedRecord,
  type LastVisitedRecord,
} from '@/lib/navigation/last-visited';
import type { AcademyFirebaseClient } from '@/lib/academy-firebase-client';

export type { LastVisitedRecord };

/**
 * Firebase Auth + Firestore are loaded lazily, never statically: this
 * provider wraps every route from the root layout, so a static import put
 * ~400 kB (raw) of Firebase into the First Load JS of every guest page
 * (measured 2026-12-25: /pricing 348 kB First Load for a server page).
 * The auth subscription starts on browser idle (bounded at 2 s) so guest
 * first paint/hydration does not wait on Firebase; explicit sign-in,
 * sign-out and progress writes load it on demand through the same cached
 * promise. Behaviour after load is unchanged.
 */
async function loadFirebaseClient(): Promise<AcademyFirebaseClient> {
  const { academyFirebaseClient } = await import('@/lib/academy-firebase-client');
  return academyFirebaseClient;
}

let firebaseClientPromise: Promise<AcademyFirebaseClient> | null = null;

function getFirebaseClient(): Promise<AcademyFirebaseClient> {
  firebaseClientPromise ??= loadFirebaseClient().catch((error) => {
    // Allow a later explicit action (e.g. sign-in) to retry a failed chunk load.
    firebaseClientPromise = null;
    throw error;
  });
  return firebaseClientPromise;
}


export type ReadingWidthMode = 'narrow' | 'standard' | 'wide';
export type ReadingFontSizeMode = 'normal' | 'large' | 'xlarge';

export interface LessonProgressMap {
  [lessonId: string]: {
    completed: boolean;
    mcqScore: number;
    mcqTotal: number;
    courseSlug: string;
  };
}

interface AcademyContextValue {
  user: User | null;
  authReady: boolean;
  isOwner: boolean;
  language: LanguageMode;
  theme: ThemeMode;
  readingWidth: ReadingWidthMode;
  readingFontSize: ReadingFontSizeMode;
  scalesMotionEnabled: boolean;
  prefersReducedMotion: boolean;
  sidebarCollapsed: boolean;
  searchOpen: boolean;
  exploreSheetOpen: boolean;
  lastVisited: LastVisitedRecord | null;
  setLanguage: (lang: LanguageMode) => void;
  setTheme: (theme: ThemeMode) => void;
  setReadingWidth: (width: ReadingWidthMode) => void;
  setReadingFontSize: (size: ReadingFontSizeMode) => void;
  toggleScalesMotion: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setExploreSheetOpen: (open: boolean) => void;
  recordVisit: (visit: Omit<LastVisitedRecord, 'visitedAt'>) => void;
  signIn: () => Promise<void>;
  logOut: () => Promise<void>;
  authError: string | null;
  progressMap: LessonProgressMap;
  progressLoading: boolean;
  progressComplete: boolean;
  progressSaveStatus: ProgressSaveStatus;
  progressSaveError: string | null;
  pendingProgressRetries: number;
  retryPendingProgressWrites: () => Promise<{ succeeded: number; failed: number }>;
  saveLessonProgress: (
    lessonId: string,
    courseSlug: string,
    completed: boolean,
    mcqScore: number,
    mcqTotal: number
  ) => Promise<void>;
}

const GUEST_PROGRESS_STORAGE_KEY = 'clpa_guest_progress_v1';
const PROGRESS_PAGE_SIZE = 50;
const PROGRESS_MAX_PAGES = 20;

function readGuestProgressFromStorage(): LessonProgressMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(GUEST_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: LessonProgressMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Record<string, unknown>;
      const safeId = key.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
      if (!safeId) continue;
      const mcqTotal = Math.max(0, Math.min(Number(entry.mcqTotal || 0), 100));
      const mcqScore = Math.max(0, Math.min(Number(entry.mcqScore || 0), mcqTotal));
      clean[safeId] = {
        completed: Boolean(entry.completed),
        mcqScore,
        mcqTotal,
        courseSlug: typeof entry.courseSlug === 'string' ? entry.courseSlug.slice(0, 120) : '',
      };
    }
    return clean;
  } catch {
    return {};
  }
}

function writeGuestProgressToStorage(map: LessonProgressMap): void {
  safeSetLocalStorageItem({
    key: GUEST_PROGRESS_STORAGE_KEY,
    value: JSON.stringify(map),
    dataKind: 'bookmark_metadata',
  });
}

const AcademyContext = createContext<AcademyContextValue | undefined>(undefined);

// The error boundary wraps AcademyProvider, so the language context is not
// available inside it. It reads the same stored preference ('clpa_lang')
// that the provider hydrates from, guarded for SSR/storage failures.
function readStoredLanguage(): LanguageMode {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem('clpa_lang');
    if (saved === 'pa' || saved === 'hi' || saved === 'bilingual' || saved === 'en') {
      return saved;
    }
  } catch {
    // Ignore unavailable storage; fall back to English chrome.
  }
  return 'en';
}

class AcademyErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  // Deliberately discards the raw error: messages/stacks can carry internal
  // details or secrets and must never be rendered to guests. The view shows
  // the localised generic body copy instead (monkey/infra-error-boundary).
  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      const boundaryStrings = getUiStrings(readStoredLanguage()).sharedChrome.errorBoundary;
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
          <div className="max-w-lg w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8">
            <p className="text-xs font-medium text-[var(--link-color)] mb-2">
              Criminal Law Practice Academy · Developed by Shergill
            </p>
            <h2 className="font-display text-2xl font-semibold mb-3">
              {boundaryStrings.applicationNotice}
            </h2>
            <p className="text-sm text-[var(--ink-secondary)] mb-5">
              {boundaryStrings.body}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                if (typeof window !== 'undefined') window.location.reload();
              }}
              className="inline-flex min-h-11 items-center px-4 py-2 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy)] focus-visible:ring-offset-2"
            >
              {boundaryStrings.reloadAcademy}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function AcademyProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [language, setLanguageState] = useState<LanguageMode>('en');
  const [theme, setThemeState] = useState<ThemeMode>('classical');
  const [readingWidth, setReadingWidthState] = useState<ReadingWidthMode>('standard');
  const [readingFontSize, setReadingFontSizeState] = useState<ReadingFontSizeMode>('normal');
  const [scalesMotionEnabled, setScalesMotionEnabled] = useState<boolean>(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(false);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [exploreSheetOpen, setExploreSheetOpen] = useState<boolean>(false);
  const [lastVisited, setLastVisited] = useState<LastVisitedRecord | null>(null);
  const [prefsHydrated, setPrefsHydrated] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<LessonProgressMap>({});
  const [progressLoading, setProgressLoading] = useState(false);
  const [progressComplete, setProgressComplete] = useState(true);
  const [progressSync, setProgressSync] = useState<ProgressSyncState>(() =>
    createInitialProgressSyncState()
  );
  const progressMapRef = useRef<LessonProgressMap>({});
  const progressSyncRef = useRef<ProgressSyncState>(progressSync);
  const authGenerationRef = useRef(0);
  const activeUidRef = useRef<string | null>(null);

  useEffect(() => {
    progressMapRef.current = progressMap;
  }, [progressMap]);

  useEffect(() => {
    progressSyncRef.current = progressSync;
  }, [progressSync]);

  // Apply theme, reading width, and font size classes/attributes to <html> only after persisted preferences hydrate
  useEffect(() => {
    if (!prefsHydrated) return;
    const root = document.documentElement;
    root.classList.remove('dark', 'reading-mode');
    if (theme === 'imperial') {
      root.classList.add('dark');
    } else if (theme === 'reading') {
      root.classList.add('reading-mode');
    }
    root.dataset.theme = theme;
  }, [theme, prefsHydrated]);

  useEffect(() => {
    if (!prefsHydrated) return;
    const root = document.documentElement;
    root.dataset.readingWidth = readingWidth;
    root.dataset.readingSize = readingFontSize;
  }, [readingWidth, readingFontSize, prefsHydrated]);

  // Update html lang attribute for proper screen-reader & script shaping (E02.07)
  useEffect(() => {
    if (!prefsHydrated) return;
    const root = document.documentElement;
    root.lang = language === 'pa' ? 'pa' : language === 'hi' ? 'hi' : 'en';
  }, [language, prefsHydrated]);

  // Hydrate persisted client preferences & reduced-motion media listener
  useEffect(() => {
    let cancelled = false;
    const mediaQuery =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const handleMotionChange = () => {
      if (cancelled || !mediaQuery) return;
      setPrefersReducedMotion(mediaQuery.matches);
      if (mediaQuery.matches) {
        setScalesMotionEnabled(false);
      }
    };

    void Promise.resolve().then(() => {
      if (cancelled) return;
      const reduced = Boolean(mediaQuery?.matches);
      setPrefersReducedMotion(reduced);

      try {
        const savedTheme = localStorage.getItem('clpa_theme') as ThemeMode | null;
        if (savedTheme === 'classical' || savedTheme === 'imperial' || savedTheme === 'reading') {
          setThemeState(savedTheme);
        }
        // Hreflang locale URLs (?lang=pa|hi) win over the stored preference
        // so an alternate-language landing actually renders that language.
        const urlLang = parseLangParam(window.location.search);
        const savedLang = localStorage.getItem('clpa_lang') as LanguageMode | null;
        const initialLang = urlLang ?? savedLang;
        if (initialLang === 'en' || initialLang === 'pa' || initialLang === 'hi' || initialLang === 'bilingual') {
          setLanguageState(initialLang);
          if (urlLang) {
            safeSetLocalStorageItem({ key: 'clpa_lang', value: urlLang, dataKind: 'ui_preference' });
          }
        }
        const savedWidth = localStorage.getItem('clpa_reading_width') as ReadingWidthMode | null;
        if (savedWidth === 'narrow' || savedWidth === 'standard' || savedWidth === 'wide') {
          setReadingWidthState(savedWidth);
        }
        const savedSize = localStorage.getItem('clpa_reading_size') as ReadingFontSizeMode | null;
        if (savedSize === 'normal' || savedSize === 'large' || savedSize === 'xlarge') {
          setReadingFontSizeState(savedSize);
        }
        const savedMotion = localStorage.getItem('clpa_scales_motion');
        if (reduced) {
          setScalesMotionEnabled(false);
        } else if (savedMotion === 'paused') {
          setScalesMotionEnabled(false);
        } else if (savedMotion === 'running') {
          setScalesMotionEnabled(true);
        }
        const savedSidebar = localStorage.getItem('clpa_sidebar_collapsed');
        if (savedSidebar === 'true') {
          setSidebarCollapsedState(true);
        }
        // Persisted record is untrusted input: fail closed on any
        // malformed field or non-internal href (see lib/navigation/last-visited).
        const parsed = parseLastVisitedRecord(localStorage.getItem('clpa_last_visited'));
        if (parsed) {
          setLastVisited(parsed);
        }
      } catch {
        // Ignore malformed localStorage
      } finally {
        setPrefsHydrated(true);
      }
    });

    if (mediaQuery && mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleMotionChange);
    }

    return () => {
      cancelled = true;
      if (mediaQuery && mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener('change', handleMotionChange);
      }
    };
  }, []);

  // Global keyboard shortcut Ctrl/Cmd + K for Search Foundation (E02.06)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (event.repeat || event.isComposing) return;
        const target = event.target as HTMLElement | null;
        const editing = target?.closest?.(
          'input, textarea, select, [contenteditable="true"]',
        );
        // Do not hijack Ctrl+K while editing; still allow toggle-close
        // from inside the search dialog itself.
        if (editing && !searchOpen) return;
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen]);

  // Subscribe to Firebase Auth with monotonic generation token to eliminate async cross-user races (Findings #6, #11, #14)
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    const startAuthSubscription = () => {
      void getFirebaseClient()
        .then((fb) => {
          if (cancelled) return;
          const {
            auth,
            db,
            doc,
            getDoc,
            setDoc,
            collection,
            query,
            where,
            limit,
            orderBy,
            documentId,
            startAfter,
            getDocs,
            serverTimestamp,
            isSoleOwnerUser,
            onAuthStateChanged,
          } = fb;
          unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const generation = ++authGenerationRef.current;
      const nextUid = currentUser?.uid ?? null;
      activeUidRef.current = nextUid;
      const isCurrentGeneration = () =>
        authGenerationRef.current === generation && activeUidRef.current === nextUid;

      setUser(currentUser);
      setIsOwner(isSoleOwnerUser(currentUser));
      setAuthReady(true);

      if (!currentUser) {
        const localGuestMap = readGuestProgressFromStorage();
        setProgressMap(localGuestMap);
        setProgressLoading(false);
        setProgressComplete(true);
        return;
      }

      const userPath = `users/${currentUser.uid}`;
      setProgressLoading(true);
      setProgressComplete(false);

      try {
        const userRef = doc(db, 'users', currentUser.uid);
        const snap = await getDoc(userRef);
        if (!isCurrentGeneration()) return;

        if (!snap.exists()) {
          if (currentUser.emailVerified && currentUser.email) {
            await setDoc(userRef, {
              uid: currentUser.uid,
              displayName: (currentUser.displayName || 'Advocate Learner').slice(0, 120),
              email: currentUser.email.slice(0, 200),
              preferredLanguage: 'en',
              themeMode: 'classical',
              role: isSoleOwnerUser(currentUser) ? 'admin' : 'student',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (!isCurrentGeneration()) return;
          }
        } else {
          const data = snap.data();
          if (
            data.preferredLanguage === 'en' ||
            data.preferredLanguage === 'pa' ||
            data.preferredLanguage === 'hi' ||
            data.preferredLanguage === 'bilingual'
          ) {
            setLanguageState(data.preferredLanguage);
          }
          if (
            data.themeMode === 'classical' ||
            data.themeMode === 'imperial' ||
            data.themeMode === 'reading'
          ) {
            setThemeState(data.themeMode);
          }
          if (data.role === 'admin' && currentUser.emailVerified && isSoleOwnerUser(currentUser)) {
            setIsOwner(true);
          }
        }
      } catch (err) {
        if (!isCurrentGeneration()) return;
        console.error('Profile sync notice:');
      }

      if (!currentUser.emailVerified) {
        if (isCurrentGeneration()) {
          setProgressMap(readGuestProgressFromStorage());
          setProgressLoading(false);
          setProgressComplete(true);
        }
        return;
      }

      try {
        const nextMap: LessonProgressMap = {};
        let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
        let pagesFetched = 0;
        let reachedEnd = false;

        while (pagesFetched < PROGRESS_MAX_PAGES) {
          const progQuery: Query<DocumentData> = lastDoc
            ? query(
                collection(db, userPath, 'progress'),
                where('ownerId', '==', currentUser.uid),
                orderBy(documentId()),
                startAfter(lastDoc),
                limit(PROGRESS_PAGE_SIZE)
              )
            : query(
                collection(db, userPath, 'progress'),
                where('ownerId', '==', currentUser.uid),
                orderBy(documentId()),
                limit(PROGRESS_PAGE_SIZE)
              );

          const progSnap: QuerySnapshot<DocumentData> = await getDocs(progQuery);
          if (!isCurrentGeneration()) return;

          progSnap.forEach((docSnap) => {
            const d = docSnap.data();
            nextMap[docSnap.id] = {
              completed: Boolean(d.completed),
              mcqScore: Number(d.mcqScore || 0),
              mcqTotal: Number(d.mcqTotal || 0),
              courseSlug: String(d.courseSlug || ''),
            };
          });

          pagesFetched += 1;
          if (progSnap.docs.length < PROGRESS_PAGE_SIZE) {
            reachedEnd = true;
            break;
          }
          lastDoc = progSnap.docs[progSnap.docs.length - 1];
        }

        // Merge any guest progress accumulated locally before sign-in
        const pendingGuestMap = readGuestProgressFromStorage();
        const guestEntries = Object.entries(pendingGuestMap);
        if (guestEntries.length > 0) {
          const syncedIds: string[] = [];
          for (const [lessonId, guestEntry] of guestEntries) {
            const remoteEntry = nextMap[lessonId];
            const shouldPush =
              !remoteEntry ||
              (guestEntry.completed && !remoteEntry.completed) ||
              guestEntry.mcqScore > remoteEntry.mcqScore;
            if (shouldPush) {
              const safeLessonId = lessonId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
              if (!safeLessonId) continue;
              nextMap[safeLessonId] = guestEntry;
              try {
                await setDoc(doc(db, 'users', currentUser.uid, 'progress', safeLessonId), {
                  ownerId: currentUser.uid,
                  lessonId: safeLessonId,
                  courseSlug: guestEntry.courseSlug.slice(0, 120),
                  completed: guestEntry.completed,
                  mcqScore: Math.max(0, Math.min(guestEntry.mcqScore, guestEntry.mcqTotal)),
                  mcqTotal: Math.max(0, Math.min(guestEntry.mcqTotal, 100)),
                  updatedAt: serverTimestamp(),
                });
                syncedIds.push(lessonId);
              } catch {
                // Retain un-synced entry in localStorage for retry
              }
            } else {
              syncedIds.push(lessonId);
            }
            if (!isCurrentGeneration()) return;
          }

          if (syncedIds.length > 0) {
            const remaining: LessonProgressMap = { ...pendingGuestMap };
            for (const id of syncedIds) {
              delete remaining[id];
            }
            writeGuestProgressToStorage(remaining);
          }
        }

        if (!isCurrentGeneration()) return;
        setProgressMap(nextMap);
        setProgressComplete(reachedEnd);
      } catch (err) {
        if (!isCurrentGeneration()) return;
        console.error('Progress load notice:');
      } finally {
        if (isCurrentGeneration()) {
          setProgressLoading(false);
        }
      }
          });
        })
        .catch((err) => {
          if (cancelled) return;
          // Firebase chunk failed to load: stay a guest with local progress
          // instead of leaving authReady false (header/admin spinners) forever.
          console.error('Auth load notice:');
          setUser(null);
          setIsOwner(false);
          setAuthReady(true);
          setProgressMap(readGuestProgressFromStorage());
          setProgressLoading(false);
          setProgressComplete(true);
        });
    };
    const idleId =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? window.requestIdleCallback(startAuthSubscription, { timeout: 2000 })
        : null;
    const timerId = idleId === null ? setTimeout(startAuthSubscription, 0) : null;

    return () => {
      cancelled = true;
      authGenerationRef.current += 1;
      if (idleId !== null) window.cancelIdleCallback(idleId);
      if (timerId !== null) clearTimeout(timerId);
      unsubscribe?.();
    };
  }, []);

  const setLanguage = useCallback(
    (nextLang: LanguageMode) => {
      setLanguageState(nextLang);
      safeSetLocalStorageItem({ key: 'clpa_lang', value: nextLang, dataKind: 'ui_preference' });
      if (user && user.emailVerified) {
        const uid = user.uid;
        void getFirebaseClient()
          .then(({ doc, db, updateDoc, serverTimestamp }) =>
            updateDoc(doc(db, 'users', uid), {
              preferredLanguage: nextLang,
              updatedAt: serverTimestamp(),
            })
          )
          .catch(() => {});
      }
    },
    [user]
  );

  const setTheme = useCallback(
    (nextTheme: ThemeMode) => {
      setThemeState(nextTheme);
      safeSetLocalStorageItem({ key: 'clpa_theme', value: nextTheme, dataKind: 'ui_preference' });
      if (user && user.emailVerified) {
        const uid = user.uid;
        void getFirebaseClient()
          .then(({ doc, db, updateDoc, serverTimestamp }) =>
            updateDoc(doc(db, 'users', uid), {
              themeMode: nextTheme,
              updatedAt: serverTimestamp(),
            })
          )
          .catch(() => {});
      }
    },
    [user]
  );

  const setReadingWidth = useCallback((width: ReadingWidthMode) => {
    setReadingWidthState(width);
    safeSetLocalStorageItem({ key: 'clpa_reading_width', value: width, dataKind: 'ui_preference' });
  }, []);

  const setReadingFontSize = useCallback((size: ReadingFontSizeMode) => {
    setReadingFontSizeState(size);
    safeSetLocalStorageItem({ key: 'clpa_reading_size', value: size, dataKind: 'ui_preference' });
  }, []);

  const toggleScalesMotion = useCallback(() => {
    setScalesMotionEnabled((prev) => {
      const next = !prev;
      safeSetLocalStorageItem({ key: 'clpa_scales_motion', value: next ? 'running' : 'paused', dataKind: 'ui_preference' });
      return next;
    });
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    safeSetLocalStorageItem({ key: 'clpa_sidebar_collapsed', value: String(collapsed), dataKind: 'ui_preference' });
  }, []);

  const recordVisit = useCallback((visit: Omit<LastVisitedRecord, 'visitedAt'>) => {
    // Validate at the write boundary too, so a bad caller can never
    // persist a record the read path would have to reject.
    const entry = parseLastVisitedRecord({
      ...visit,
      visitedAt: new Date().toISOString(),
    });
    if (!entry) return;
    setLastVisited(entry);
    safeSetLocalStorageItem({ key: 'clpa_last_visited', value: JSON.stringify(entry), dataKind: 'bookmark_metadata' });
  }, []);

  const signIn = useCallback(async () => {
    setAuthError(null);
    try {
      const { signInWithGoogle } = await getFirebaseClient();
      await signInWithGoogle();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in could not be completed.';
      setAuthError(msg);
    }
  }, []);

  const logOut = useCallback(async () => {
    setAuthError(null);
    setProgressSync(createInitialProgressSyncState());
    const { signOutUser } = await getFirebaseClient();
    await signOutUser();
  }, []);

  const saveLessonProgress = useCallback(
    async (
      lessonId: string,
      courseSlug: string,
      completed: boolean,
      mcqScore: number,
      mcqTotal: number
    ) => {
      const safeLessonId = lessonId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
      if (!safeLessonId) return;

      const normalizedTotal = Math.max(0, Math.min(mcqTotal, 100));
      const normalizedScore = Math.max(0, Math.min(mcqScore, normalizedTotal));
      const nextEntry = {
        completed,
        mcqScore: normalizedScore,
        mcqTotal: normalizedTotal,
        courseSlug: courseSlug.slice(0, 120),
      };

      if (!user || !user.emailVerified) {
        const guest = { ...readGuestProgressFromStorage(), [safeLessonId]: nextEntry };
        writeGuestProgressToStorage(guest);
        setProgressMap(guest);
        setProgressSync((prev) => ({
          ...prev,
          status: 'saved',
          lastSavedLessonId: safeLessonId,
          lastError: null,
        }));
        return;
      }
      const targetUid = user.uid;
      const previousEntry = progressMapRef.current[safeLessonId];
      const path = `users/${targetUid}/progress/${safeLessonId}`;

      setProgressSync((prev) => ({ ...prev, status: 'saving', lastError: null }));
      setProgressMap((prev) => ({ ...prev, [safeLessonId]: nextEntry }));

      let fb: AcademyFirebaseClient | null = null;
      try {
        fb = await getFirebaseClient();
        await fb.setDoc(fb.doc(fb.db, 'users', targetUid, 'progress', safeLessonId), {
          ownerId: targetUid,
          lessonId: safeLessonId,
          courseSlug: nextEntry.courseSlug,
          completed: nextEntry.completed,
          mcqScore: nextEntry.mcqScore,
          mcqTotal: nextEntry.mcqTotal,
          updatedAt: fb.serverTimestamp(),
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unable to save progress to Chamber account.';
        if (fb && fb.auth.currentUser?.uid === targetUid) {
          setProgressMap((prev) => rollbackProgressMapEntry(prev, safeLessonId, previousEntry));
          setProgressSync((prev) =>
            enqueueProgressRetry(
              prev,
              targetUid,
              {
                lessonId: safeLessonId,
                courseSlug: nextEntry.courseSlug,
                completed: nextEntry.completed,
                mcqScore: nextEntry.mcqScore,
                mcqTotal: nextEntry.mcqTotal,
              },
              message
            )
          );
        }
        if (fb) fb.handleFirestoreError(error, fb.OperationType.WRITE, path);
        throw error;
      }
      if (fb && fb.auth.currentUser?.uid === targetUid) {
        setProgressMap((prev) => ({ ...prev, [safeLessonId]: nextEntry }));
        setProgressSync((prev) => markProgressWriteSaved(prev, targetUid, safeLessonId));
      }
    },
    [user]
  );

  const retryPendingProgressWrites = useCallback(async () => {
    if (!user || !user.emailVerified) {
      return { succeeded: 0, failed: 0 };
    }
    const targetUid = user.uid;
    setProgressSync((prev) => ({ ...prev, status: 'saving', lastError: null }));
    const fb = await getFirebaseClient();
    const result = await flushProgressRetryQueue(progressSyncRef.current, targetUid, async (payload) => {
      await fb.setDoc(fb.doc(fb.db, 'users', targetUid, 'progress', payload.lessonId), {
        ownerId: targetUid,
        lessonId: payload.lessonId,
        courseSlug: payload.courseSlug,
        completed: payload.completed,
        mcqScore: payload.mcqScore,
        mcqTotal: payload.mcqTotal,
        updatedAt: fb.serverTimestamp(),
      });
    });

    if (fb.auth.currentUser?.uid === targetUid) {
      if (result.succeededPayloads.length > 0) {
        setProgressMap((prev) => {
          const next = { ...prev };
          for (const p of result.succeededPayloads) {
            next[p.lessonId] = {
              completed: p.completed,
              mcqScore: p.mcqScore,
              mcqTotal: p.mcqTotal,
              courseSlug: p.courseSlug,
            };
          }
          return next;
        });
      }
      setProgressSync(result.nextState);
    }

    return {
      succeeded: result.succeededPayloads.length,
      failed: result.failedCount + result.exhaustedCount,
    };
  }, [user]);

  return (
    <AcademyErrorBoundary>
      <AcademyContext.Provider
        value={{
          user,
          authReady,
          isOwner,
          language,
          theme,
          readingWidth,
          readingFontSize,
          scalesMotionEnabled,
          prefersReducedMotion,
          sidebarCollapsed,
          searchOpen,
          exploreSheetOpen,
          lastVisited,
          setLanguage,
          setTheme,
          setReadingWidth,
          setReadingFontSize,
          toggleScalesMotion,
          setSidebarCollapsed,
          setSearchOpen,
          setExploreSheetOpen,
          recordVisit,
          signIn,
          logOut,
          authError,
          progressMap,
          progressLoading,
          progressComplete,
          progressSaveStatus: progressSync.status,
          progressSaveError: progressSync.lastError,
          pendingProgressRetries: user
            ? progressSync.pendingQueue.filter((item) => item.uid === user.uid).length
            : 0,
          retryPendingProgressWrites,
          saveLessonProgress,
        }}
      >
        {children}
      </AcademyContext.Provider>
    </AcademyErrorBoundary>
  );
}

export function useAcademy() {
  const ctx = useContext(AcademyContext);
  if (!ctx) {
    throw new Error('useAcademy must be used inside AcademyProvider');
  }
  return ctx;
}
