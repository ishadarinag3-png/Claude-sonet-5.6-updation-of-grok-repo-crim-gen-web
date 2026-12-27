import type { KeyboardEvent } from 'react';

/**
 * WAI-APG radio group keyboard pattern (selection follows focus):
 * ArrowRight/ArrowDown -> next radio, ArrowLeft/ArrowUp -> previous
 * radio, Home -> first radio, End -> last radio. Moving focus also
 * checks the radio (click), matching the existing onClick selection
 * handlers and the tablist pattern in tablist-keyboard.ts. Attach to
 * the role="radiogroup" container; radios use roving tabindex
 * (checked 0, others -1). Space/Enter checking is native <button>
 * behaviour and needs no handling here.
 */
export function handleRadioGroupKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  const radios = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])'),
  );
  if (radios.length === 0) return;
  const current = radios.indexOf(document.activeElement as HTMLElement);
  if (current === -1) return;
  event.preventDefault();
  let next = current;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    next = (current + 1) % radios.length;
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    next = (current - 1 + radios.length) % radios.length;
  } else if (event.key === 'Home') {
    next = 0;
  } else if (event.key === 'End') {
    next = radios.length - 1;
  }
  radios[next].focus();
  radios[next].click();
}
