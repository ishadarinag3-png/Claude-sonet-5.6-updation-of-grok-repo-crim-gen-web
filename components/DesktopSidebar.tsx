'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  Compass,
  Gavel,
  BookOpen,
  Scale,
  Newspaper,
  Search,
  GitBranch,
  FileSignature,
  FileSearch,
  CalendarDays,
  ClipboardCheck,
  Languages,
  Layers,
  Bookmark,
  FolderKanban,
  GraduationCap,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import {
  getGroupedNavigation,
  type NavigationIconId,
} from '@/lib/navigation-groups';

const ICON_MAP: Record<NavigationIconId, LucideIcon> = {
  home: Home,
  compass: Compass,
  gavel: Gavel,
  'book-open': BookOpen,
  scale: Scale,
  newspaper: Newspaper,
  search: Search,
  'git-branch': GitBranch,
  'file-signature': FileSignature,
  'file-search': FileSearch,
  'calendar-days': CalendarDays,
  'clipboard-check': ClipboardCheck,
  languages: Languages,
  layers: Layers,
  bookmark: Bookmark,
  'folder-kanban': FolderKanban,
  'graduation-cap': GraduationCap,
  settings: Settings,
  palette: Palette,
  'shield-check': ShieldCheck,
};

const PRIORITY_WORKBENCH_PATHS = new Set<string>([
  '/development-roadmap',
  '/drafting-studio',
]);

export function DesktopSidebar() {
  const pathname = usePathname();
  const { language, sidebarCollapsed, setSidebarCollapsed, isOwner } = useAcademy();
  const groups = getGroupedNavigation(language);
  const strings = getUiStrings(language);

  return (
    <aside
      aria-label={strings.chrome.academyDirectoryNavAria}
      className={`hidden lg:flex flex-col shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[width] duration-200 ${
        sidebarCollapsed ? 'w-[72px]' : 'w-64'
      }`}
    >
      <div className="sticky top-16 flex flex-col justify-between h-[calc(100vh-4rem)] overflow-y-auto py-4 px-2.5">
        <div className="space-y-3">
          <div className="flex items-center justify-between px-2 pb-2 border-b border-[var(--border-hairline)]">
            {!sidebarCollapsed && (
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                {strings.chrome.navigation}
              </span>
            )}
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              aria-expanded={!sidebarCollapsed}
              aria-controls="clpa-desktop-sidebar-nav"
              aria-label={sidebarCollapsed ? strings.chrome.expandSidebar : strings.chrome.collapseSidebar}
              className="inline-flex items-center justify-center w-11 h-11 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors ml-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav id="clpa-desktop-sidebar-nav" aria-label={strings.chrome.sidebarNavAria} className="space-y-4">
            {groups.map((group, groupIndex) => {
              const headingId = `clpa-sidebar-group-${group.id}`;
              return (
                <div
                  key={group.id}
                  role="group"
                  aria-labelledby={headingId}
                  className={
                    groupIndex > 0
                      ? 'pt-3 border-t border-[var(--border-hairline)]/80 space-y-0.5'
                      : 'space-y-0.5'
                  }
                >
                  <p
                    id={headingId}
                    className={
                      sidebarCollapsed
                        ? 'sr-only'
                        : 'px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]'
                    }
                  >
                    {group.title}
                  </p>
                  {group.items.map((item) => {
                    const Icon = ICON_MAP[item.icon];
                    const isActive = item.matchExact
                      ? pathname === '/'
                      : item.matchPrefix
                        ? item.matchPrefix.some((p) => pathname.startsWith(p))
                        : false;

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        title={sidebarCollapsed ? item.label : undefined}
                        aria-label={sidebarCollapsed ? item.label : undefined}
                        aria-current={isActive ? 'page' : undefined}
                        data-priority-route={PRIORITY_WORKBENCH_PATHS.has(item.href) ? 'true' : undefined}
                        className={`flex items-center gap-3 px-2.5 py-2 text-xs font-medium transition-colors min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)] focus-visible:ring-inset ${
                          isActive
                            ? 'bg-[var(--accent-burgundy)] text-white'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]/65'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </div>

        {isOwner && (
          <div className="pt-3 mt-3 border-t border-[var(--border-hairline)] space-y-1">
            <Link
              href="/admin"
              title={sidebarCollapsed ? strings.chrome.ownerAdminStudio : undefined}
              aria-label={sidebarCollapsed ? strings.chrome.ownerAdminStudio : undefined}
              aria-current={pathname === '/admin' ? 'page' : undefined}
              className={`flex items-center gap-3 px-2.5 py-2 text-xs font-medium transition-colors min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-burgundy-ink)] focus-visible:ring-inset ${
                pathname === '/admin'
                  ? 'bg-[var(--accent-burgundy)] text-white'
                  : 'text-[var(--link-color)] hover:bg-[var(--bg-subtle)]/65'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span className="truncate">{strings.chrome.ownerStudio}</span>}
            </Link>
          </div>
        )}
      </div>
    </aside>
  );
}
