'use client';

import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Info,
  Archive,
  ShieldCheck,
  ExternalLink,
  BookOpen,
} from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export type StatusKind =
  | 'verified'
  | 'unverified'
  | 'superseded'
  | 'pending'
  | 'available'
  | 'integration-pending'
  | 'source-available'
  | 'source-unavailable'
  | 'proposed'
  | 'success'
  | 'warning'
  | 'error'
  | 'info';

const STATUS_META: Record<
  StatusKind,
  { toneClass: string; icon: typeof CheckCircle2 }
> = {
  verified: {
    toneClass:
      'text-[var(--status-verified-fg)] bg-[var(--status-verified-bg)] border-[var(--status-verified-border)]',
    icon: ShieldCheck,
  },
  unverified: {
    toneClass:
      'text-[var(--status-unverified-fg)] bg-[var(--status-unverified-bg)] border-[var(--status-unverified-border)]',
    icon: AlertTriangle,
  },
  superseded: {
    toneClass:
      'text-[var(--status-superseded-fg)] bg-[var(--status-superseded-bg)] border-[var(--status-superseded-border)]',
    icon: Archive,
  },
  pending: {
    toneClass:
      'text-[var(--status-pending-fg)] bg-[var(--status-pending-bg)] border-[var(--status-pending-border)]',
    icon: Clock,
  },
  available: {
    toneClass:
      'text-[var(--status-success-fg)] bg-[var(--status-success-bg)] border-[var(--status-success-border)]',
    icon: CheckCircle2,
  },
  'integration-pending': {
    toneClass:
      'text-[var(--status-info-fg)] bg-[var(--status-info-bg)] border-[var(--status-info-border)]',
    icon: Clock,
  },
  'source-available': {
    toneClass:
      'text-[var(--status-verified-fg)] bg-[var(--status-verified-bg)] border-[var(--status-verified-border)]',
    icon: ExternalLink,
  },
  'source-unavailable': {
    toneClass:
      'text-[var(--status-warning-fg)] bg-[var(--status-warning-bg)] border-[var(--status-warning-border)]',
    icon: AlertTriangle,
  },
  proposed: {
    toneClass:
      'text-[var(--status-pending-fg)] bg-[var(--status-pending-bg)] border-[var(--status-pending-border)]',
    icon: BookOpen,
  },
  success: {
    toneClass:
      'text-[var(--status-success-fg)] bg-[var(--status-success-bg)] border-[var(--status-success-border)]',
    icon: CheckCircle2,
  },
  warning: {
    toneClass:
      'text-[var(--status-warning-fg)] bg-[var(--status-warning-bg)] border-[var(--status-warning-border)]',
    icon: AlertTriangle,
  },
  error: {
    toneClass:
      'text-[var(--status-error-fg)] bg-[var(--status-error-bg)] border-[var(--status-error-border)]',
    icon: XCircle,
  },
  info: {
    toneClass:
      'text-[var(--status-info-fg)] bg-[var(--status-info-bg)] border-[var(--status-info-border)]',
    icon: Info,
  },
};

export function StatusIndicator({
  kind,
  label,
  className = '',
}: {
  kind: StatusKind;
  label?: string;
  className?: string;
}) {
  const { language } = useAcademy();
  const statusStrings = getUiStrings(language).sharedChrome.status;
  const cfg = STATUS_META[kind];
  const Icon = cfg.icon;
  // Default labels are localised; a caller-supplied label is shown unchanged.
  const defaultLabels: Record<StatusKind, string> = {
    verified: statusStrings.verified,
    unverified: statusStrings.unverified,
    superseded: statusStrings.superseded,
    pending: statusStrings.pending,
    available: statusStrings.available,
    'integration-pending': statusStrings.integrationPending,
    'source-available': statusStrings.sourceAvailable,
    'source-unavailable': statusStrings.sourceUnavailable,
    proposed: statusStrings.proposed,
    success: statusStrings.success,
    warning: statusStrings.warning,
    error: statusStrings.error,
    info: statusStrings.info,
  };
  const text = label || defaultLabels[kind];

  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 px-2 py-0.5 text-xs font-medium border ${cfg.toneClass} ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{text}</span>
    </span>
  );
}
