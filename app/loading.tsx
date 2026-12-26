import { LoadingState } from '@/components/ui/States';

/**
 * Root loading boundary: shown instantly on navigation while the target
 * route segment renders (dynamic params / searchParams routes), instead of
 * leaving the previous page frozen. Reuses the existing Roman LoadingState
 * (aria-busy + aria-live, EN/PA/HI label via AcademyProvider in the root
 * layout); no new copy or chrome.
 */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-8">
      <LoadingState rows={3} />
    </div>
  );
}
