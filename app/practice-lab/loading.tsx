import { LoadingState } from '@/components/ui/States';

/**
 * Practice-lab loading boundary: shown instantly on navigation while
 * this searchParams route renders. Reuses the existing Roman
 * LoadingState (aria-busy + aria-live, EN/PA/HI label via
 * AcademyProvider in the root layout); no new copy or chrome.
 *
 * This boundary deliberately does NOT live at the app root: a root
 * loading.tsx streams a 200 shell before any descendant page resolves,
 * which turned every dynamic notFound() (judgment slug, course,
 * lesson, explore, advanced-practice) into a soft-404 with HTTP 200
 * (audit P1, 2026-12-27; verified at runtime). Loading boundaries
 * belong on leaf segments without notFound() descendants.
 */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-8">
      <LoadingState rows={3} />
    </div>
  );
}
