'use client';

import { useEffect, useId, useRef } from 'react';
import Link from 'next/link';
import { ArrowLeft, RotateCcw, Scale } from 'lucide-react';
import { getUiStrings } from '@/lib/i18n/ui-strings';

/**
 * Shared guest-facing error view for app/error.tsx (segment boundary) and
 * app/global-error.tsx (root-layout boundary).
 *
 * Trilingual EN/PA/HI following the app/not-found.tsx guest pattern, so it
 * works even when the language provider itself has crashed. PA/HI copy is
 * draft pending Sim naturalness review (see lib/i18n/ui-strings.ts).
 *
 * Security: this view never receives or renders the raw error. Callers pass
 * only Next.js's opaque `digest`, shown as a reference after strict
 * validation; error messages, stacks and names stay server/console-side.
 */

const en = getUiStrings('en').sharedChrome.errorBoundary;
const pa = getUiStrings('pa').sharedChrome.errorBoundary;
const hi = getUiStrings('hi').sharedChrome.errorBoundary;

const tri = (enText: string, paText: string, hiText: string) => (
  <>
    {enText} · <span lang="pa">{paText}</span> · <span lang="hi">{hiText}</span>
  </>
);

// Next.js digests are opaque hashes; anything outside this shape is not a
// digest and must not be reflected to the guest.
const OPAQUE_REFERENCE = /^[A-Za-z0-9_-]{1,64}$/;

const RETRY_CLASS =
  'inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)] focus-visible:ring-offset-2';
const HOME_CLASS =
  'inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)] focus-visible:ring-offset-2';

export function ErrorBoundaryView({
  digest,
  onRetry,
  variant = 'segment',
}: {
  digest?: string;
  onRetry: () => void;
  /** 'global' renders a plain anchor: the router may be the thing that crashed. */
  variant?: 'segment' | 'global';
}) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the heading so keyboard/screen-reader users land on the
  // explanation instead of wherever focus was when the segment crashed.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const reference = digest && OPAQUE_REFERENCE.test(digest) ? digest : null;
  const homeLabel = (
    <>
      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
      <span>{tri(en.returnHome, pa.returnHome, hi.returnHome)}</span>
    </>
  );

  return (
    <div className="mx-auto max-w-[820px] px-4 sm:px-6 py-16 sm:py-24">
      <section
        role="alert"
        aria-labelledby={headingId}
        className="border border-[var(--border-ornamental)] bg-[var(--bg-surface)] p-8 sm:p-10 space-y-5"
      >
        <div className="flex items-center gap-2 text-xs font-mono-legal uppercase tracking-wider text-[var(--link-color)]">
          <Scale className="w-4 h-4" aria-hidden="true" />
          <span>{tri(en.applicationNotice, pa.applicationNotice, hi.applicationNotice)}</span>
        </div>
        <h1
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-3xl sm:text-4xl font-semibold text-[var(--ink-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)]"
        >
          {tri(en.heading, pa.heading, hi.heading)}
        </h1>
        <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">{en.body}</p>
        <p lang="pa" className="text-sm text-[var(--ink-secondary)] leading-relaxed">
          {pa.body}
        </p>
        <p lang="hi" className="text-sm text-[var(--ink-secondary)] leading-relaxed">
          {hi.body}
        </p>
        {reference ? (
          <p className="text-xs font-mono-legal text-[var(--ink-muted)]">
            {tri(en.referenceLabel, pa.referenceLabel, hi.referenceLabel)}:{' '}
            <code className="break-all">{reference}</code>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button type="button" onClick={onRetry} className={RETRY_CLASS}>
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>{tri(en.retry, pa.retry, hi.retry)}</span>
          </button>
          {variant === 'global' ? (
            // Plain anchor on purpose: in global-error the router itself may
            // have crashed, so home must be a full document navigation.
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <a href="/" className={HOME_CLASS}>
              {homeLabel}
            </a>
          ) : (
            <Link href="/" className={HOME_CLASS}>
              {homeLabel}
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
