'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { decodeHashTargetId } from '@/lib/navigation/hash-target';

/**
 * Mobile length control for below-the-fold homepage sections (Manager 34).
 *
 * - Content is never deleted: children always render into the DOM, so
 *   server-rendered HTML, no-JS visitors and desktop (>=1024px) see the
 *   full section exactly as before.
 * - Below the lg breakpoint the section starts collapsed behind a Roman
 *   title bar after hydration, unless the URL hash targets an element
 *   inside it (deep links from navigation/footer keep working and open
 *   the section). One tap expands it in place.
 * - The toggle bar itself is hidden on desktop, so the desktop homepage
 *   is visually unchanged.
 */
export function CollapsibleHomeSection({
  title,
  children,
}: {
  /** Existing section heading/eyebrow text, reused verbatim as the bar label. */
  title: string;
  children: React.ReactNode;
}) {
  const { language } = useAcademy();
  const strings = getUiStrings(language);
  const [open, setOpen] = useState(true);
  const touchedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    const hashTargetInside = () => {
      const hashId = decodeHashTargetId(window.location.hash);
      if (!hashId) return false;
      const target = document.getElementById(hashId);
      return Boolean(target && rootRef.current?.contains(target));
    };

    // Collapse on phones/tablets only, and never over a deep link.
    if (!touchedRef.current && window.matchMedia('(max-width: 1023px)').matches && !hashTargetInside()) {
      setOpen(false);
    }

    const onHashChange = () => {
      if (hashTargetInside()) setOpen(true);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <div ref={rootRef}>
      <button
        type="button"
        data-home-collapse
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          touchedRef.current = true;
          setOpen((value) => !value);
        }}
        className="flex w-full min-h-14 items-center justify-between gap-3 border-b border-l-4 border-[var(--border-hairline)] border-l-[var(--accent-burgundy)] bg-[var(--bg-surface)] px-4 py-3 text-left lg:hidden"
      >
        <span className="font-display text-base font-semibold text-[var(--ink-primary)]">{title}</span>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--link-color)]">
          {open ? strings.actions.hideSection : strings.actions.showSection}
          <ChevronDown
            className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>
      <div id={panelId} className={open ? undefined : 'hidden lg:block'}>
        {children}
      </div>
    </div>
  );
}
