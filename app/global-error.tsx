'use client';

import './globals.css';
import { ErrorBoundaryView } from '@/components/ErrorBoundaryView';

/**
 * Global error boundary (Next.js App Router). Replaces the root layout when
 * the layout itself (fonts, AcademyProvider, AppShell) throws, so it must
 * render its own <html>/<body> and import global styles directly. Font
 * variables from the root layout are unavailable here; the Roman CSS
 * variables and serif fallbacks in globals.css still apply. Only the
 * opaque digest is passed to the view — never the raw error.
 */
export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
        <main>
          <ErrorBoundaryView digest={error.digest} onRetry={reset} variant="global" />
        </main>
      </body>
    </html>
  );
}
