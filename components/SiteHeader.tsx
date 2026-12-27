'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Search,
  LogOut,
  ShieldCheck,
  Scale,
  Settings,
} from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const TOP_NAV_LINKS = [
  { href: '/#academy', labelKey: 'practice' },
  { href: '/#roadmap', labelKey: 'roadmap' },
  { href: '/daily-judgments', labelKey: 'judgments' },
  { href: '/notebook', labelKey: 'notebook' },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const { user, authReady, isOwner, language, signIn, logOut, setSearchOpen } = useAcademy();
  const [accountOpen, setAccountOpen] = useState(false);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const closeAccountMenu = (returnFocus: boolean) => {
    setAccountOpen(false);
    if (returnFocus) accountButtonRef.current?.focus();
  };

  const onAccountMenuKeyDown = (e: React.KeyboardEvent) => {
    const items = Array.from(
      accountMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next =
        e.key === 'Home' ? 0
        : e.key === 'End' ? items.length - 1
        : e.key === 'ArrowDown' ? (current + 1) % items.length
        : (current - 1 + items.length) % items.length;
      items[next].focus();
    } else if (e.key === 'Tab') {
      setAccountOpen(false);
    }
  };
  const strings = getUiStrings(language);

  useEffect(() => {
    if (!accountOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAccountMenu(true);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        !accountMenuRef.current?.contains(target) &&
        !accountButtonRef.current?.contains(target)
      ) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [accountOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 min-h-14 sm:min-h-16 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:gap-x-8">
        {/* Zone 1: Original Academy Logo Crest + Single-Line Brand Wordmark (P02.06-P02.08) */}
        <Link
          href="/"
          aria-label={strings.chrome.brandHomeAria}
          className="inline-flex items-center gap-2.5 text-[var(--ink-primary)] min-w-0 min-h-11"
        >
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center w-8 h-8 bg-[var(--accent-burgundy)] border border-[var(--border-ornamental)] text-[#F8F4EA] shrink-0"
          >
            <Scale className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-display text-base sm:text-xl font-semibold tracking-tight">
            <span className="sm:hidden">CLPA</span>
            <span className="hidden sm:inline">Criminal Law Practice Academy</span>
          </span>
        </Link>

        {/* Zone 2: Concise Single-Line Primary Navigation Links */}
        <nav
          aria-label={strings.chrome.primaryNavAria}
          className="hidden md:flex flex-wrap items-center gap-x-6 gap-y-1 text-sm font-medium text-[var(--ink-secondary)]"
        >
          {TOP_NAV_LINKS.map((item) => {
            const active =
              !item.href.startsWith('/#') &&
              pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center min-h-11 px-1 border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)] ${
                  active
                    ? 'border-[var(--accent-burgundy)] text-[var(--ink-primary)]'
                    : 'border-transparent hover:text-[var(--ink-primary)] hover:border-[var(--border-ornamental)]'
                }`}
              >
                {strings.nav[item.labelKey]}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: Global Search Trigger + Account / Authorised Owner Entry */}
        <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
          <button
            type="button"
            suppressHydrationWarning
            onClick={() => setSearchOpen(true)}
            aria-label={`${strings.nav.search} Ctrl K — ${strings.chrome.openGlobalSearch}`}
            aria-keyshortcuts="Control+K Meta+K"
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] transition-colors min-h-11 min-w-11 justify-center whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)]"
          >
            <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{strings.nav.search}</span>{' '}
            <kbd className="hidden xl:inline font-mono-legal text-[10px] text-[var(--ink-muted)] px-1 border border-[var(--border-hairline)]">
              Ctrl K
            </kbd>
          </button>

          {!authReady ? (
            <div className="h-11 w-20 bg-[var(--bg-subtle)] animate-pulse" aria-hidden="true" />
          ) : user ? (
            <div className="relative">
              <button
                ref={accountButtonRef}
                id="clpa-account-button"
                type="button"
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                aria-controls="clpa-account-menu"
                onClick={() => setAccountOpen((prev) => !prev)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && !accountOpen) {
                    e.preventDefault();
                    setAccountOpen(true);
                    requestAnimationFrame(() => {
                      accountMenuRef.current
                        ?.querySelector<HTMLElement>('[role="menuitem"]')
                        ?.focus();
                    });
                  }
                }}
                className="px-3.5 py-2 text-xs sm:text-sm font-medium bg-[var(--accent-navy)] text-white hover:opacity-95 transition-opacity whitespace-nowrap min-h-11"
              >
                {isOwner ? strings.chrome.ownerStudio : user.displayName?.split(' ')[0] || strings.chrome.account}
              </button>
              {accountOpen && (
                <div ref={accountMenuRef} id="clpa-account-menu" onKeyDown={onAccountMenuKeyDown} className="absolute right-0 mt-2 w-[min(16rem,calc(100vw-2rem))] border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-md p-3 z-50">
                  <p className="text-xs font-semibold text-[var(--ink-primary)] truncate">
                    {user.displayName || strings.chrome.advocateLearner}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)] truncate mb-3">
                    {user.email}
                  </p>
                  <div role="menu" aria-labelledby="clpa-account-button" className="border-t border-[var(--border-hairline)] pt-2 flex flex-col gap-1">
                    {isOwner && (
                      <Link
                        href="/admin" role="menuitem" tabIndex={-1}
                        onClick={() => setAccountOpen(false)}
                        className="flex items-center gap-2 px-2 py-2 min-h-11 text-xs font-medium text-[var(--link-color)] hover:bg-[var(--bg-subtle)] transition-colors"
                      >
                        <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{strings.chrome.ownerAdminStudio}</span>
                      </Link>
                    )}
                    <Link
                      href="/notebook" role="menuitem" tabIndex={-1}
                      onClick={() => setAccountOpen(false)}
                      className="px-2 py-2 min-h-11 text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      {strings.chrome.savedNotebook}
                    </Link>
                    <Link
                      href="/settings" role="menuitem" tabIndex={-1}
                      onClick={() => setAccountOpen(false)}
                      className="flex items-center gap-2 px-2 py-2 min-h-11 text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{strings.chrome.appearanceSettings}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        void logOut();
                      }}
                      role="menuitem" tabIndex={-1}
                      className="flex items-center gap-2 px-2 py-2 min-h-11 text-xs text-left text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{strings.actions.signOut}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => void signIn()}
              className="px-3.5 py-2 text-xs sm:text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors whitespace-nowrap min-h-11"
            >
              {strings.actions.signIn}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
