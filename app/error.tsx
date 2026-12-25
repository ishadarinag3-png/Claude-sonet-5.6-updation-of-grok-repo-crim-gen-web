'use client';

import { ErrorBoundaryView } from '@/components/ErrorBoundaryView';

/**
 * Segment error boundary (Next.js App Router). Catches render/runtime
 * errors below the root layout; the layout, AcademyProvider and AppShell
 * stay mounted. Only the opaque digest is passed to the view — the raw
 * error message/stack is never shown to guests.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorBoundaryView digest={error.digest} onRetry={reset} variant="segment" />;
}
