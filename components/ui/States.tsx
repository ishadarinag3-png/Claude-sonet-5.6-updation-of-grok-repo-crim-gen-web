'use client';

import React from 'react';
import Link from 'next/link';
import { Inbox, AlertTriangle, RefreshCw } from 'lucide-react';
import { StatusIndicator, type StatusKind } from '@/components/ui/StatusIndicator';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export function EmptyState({
  headingLevel = 3,
  title,
  description,
  statusKind = 'pending',
  statusLabel,
  actionHref,
  actionLabel,
  onAction,
}: {
  // Callers directly under the page <h1> pass 2 so the outline does not
  // skip a level; default 3 suits callers under an <h2> section heading.
  headingLevel?: 2 | 3;
  title: string;
  description: string;
  statusKind?: StatusKind;
  statusLabel?: string;
  actionHref?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div
      role="status"
      className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 flex flex-col items-start gap-3"
    >
      <div className="flex items-center gap-2.5">
        <Inbox className="w-5 h-5 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
        <StatusIndicator kind={statusKind} label={statusLabel} />
      </div>
      {headingLevel === 2 ? (
        <h2 className="font-display text-xl font-semibold text-[var(--ink-primary)]">{title}</h2>
      ) : (
        <h3 className="font-display text-xl font-semibold text-[var(--ink-primary)]">{title}</h3>
      )}
      <p className="text-sm text-[var(--ink-secondary)] leading-relaxed max-w-2xl">{description}</p>
      {actionHref && actionLabel ? (
        <Link
          href={actionHref}
          className="mt-1 inline-flex items-center px-4 py-2 text-xs font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors min-h-11"
        >
          {actionLabel}
        </Link>
      ) : onAction && actionLabel ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex items-center px-4 py-2 text-xs font-medium bg-[var(--accent-navy)] text-white hover:opacity-95 transition-opacity min-h-11"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function LoadingState({
  label,
  rows = 3,
}: {
  label?: string;
  rows?: number;
}) {
  const { language } = useAcademy();
  const text = label ?? getUiStrings(language).sharedChrome.states.loadingRecords;
  return (
    <div aria-busy="true" className="space-y-3">
      <p aria-live="polite" className="text-xs text-[var(--ink-muted)]">{text}</p>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="h-24 border border-[var(--border-hairline)] bg-[var(--bg-surface)] animate-pulse"
        />
      ))}
    </div>
  );
}

export function ErrorState({
  headingLevel = 3,
  title,
  message,
  onRetry,
}: {
  headingLevel?: 2 | 3;
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  const { language } = useAcademy();
  const stateStrings = getUiStrings(language).sharedChrome.states;
  const heading = title ?? stateStrings.unableToLoadRecords;
  return (
    <div
      role="alert"
      className="border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 space-y-3"
    >
      <div className="flex items-center gap-2 text-[var(--status-error-fg)]">
        <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
        <h3 className="font-display text-lg font-semibold">{heading}</h3>
      </div>
      <p className="text-sm text-[var(--ink-primary)] leading-relaxed">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors min-h-11"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{stateStrings.tryAgain}</span>
        </button>
      )}
    </div>
  );
}
