'use client';

import React from 'react';
import { useAcademy } from '@/components/AcademyProvider';
import { SiteHeader } from '@/components/SiteHeader';
import { DesktopSidebar } from '@/components/DesktopSidebar';
import { MobileNavigation } from '@/components/MobileNavigation';
import { SiteFooter } from '@/components/SiteFooter';
import dynamic from 'next/dynamic';
import { getUiStrings } from '@/lib/i18n/ui-strings';

// Lazy-load global search (and its slim generated index,
// lib/global-search-index.ts) only when first opened, keeping the search
// chunk out of every page's initial bundle.
const GlobalSearchDialog = dynamic(
  () => import('@/components/ui/AccessibleDialog').then((m) => m.GlobalSearchDialog),
  { ssr: false },
);

export function AppShell({ children }: { children: React.ReactNode }) {
  const { searchOpen, setSearchOpen, language } = useAcademy();
  const strings = getUiStrings(language);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Keyboard Skip Link (P02.03 Accessibility) */}
      <a
        href="#main-content"
        onClick={(e) => {
          // Anchor jump alone does not move keyboard focus in every browser;
          // focus the (tabIndex=-1) main landmark explicitly.
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:items-center focus:min-h-11 focus:px-4 focus:py-2 focus:bg-[var(--accent-burgundy)] focus:text-white focus:text-xs focus:font-semibold"
      >
        {strings.chrome.skipToContent}
      </a>

      <SiteHeader />

      <div className="flex-1 flex min-w-0">
        <DesktopSidebar />
        <div className="flex-1 flex flex-col min-w-0 pb-mobile-nav">
          <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 scroll-mt-20 focus:outline-none">
            {children}
          </main>
          <SiteFooter />
        </div>
      </div>

      <MobileNavigation />

      {searchOpen ? (
        <GlobalSearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      ) : null}
    </div>
  );
}
