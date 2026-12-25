import type { KeyboardEvent } from 'react';

/**
 * WAI-APG tabs keyboard pattern (automatic activation):
 * ArrowRight/ArrowDown -> next tab, ArrowLeft/ArrowUp -> previous tab,
 * Home -> first tab, End -> last tab. Moving focus also activates the tab
 * (click), matching the existing onClick selection handlers. Attach to the
 * role="tablist" container; tabs use roving tabindex (selected 0, others -1).
 */
export function handleTabListKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  const tabs = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])'),
  );
  if (tabs.length === 0) return;
  const current = tabs.indexOf(document.activeElement as HTMLElement);
  if (current === -1) return;
  event.preventDefault();
  let next = current;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    next = (current + 1) % tabs.length;
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    next = (current - 1 + tabs.length) % tabs.length;
  } else if (event.key === 'Home') {
    next = 0;
  } else if (event.key === 'End') {
    next = tabs.length - 1;
  }
  tabs[next].focus();
  tabs[next].click();
}
