import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Residual UI fixes (Monkey junior 4, monkey/residual4), evidence:
// screenshot-pack/spot-2026-12-24-060b80c/checks-report.md §4–§5.
// (1) iPhone home bilingual pill rendered the cut-off word "EN+ਪੰ".
// (2) Desktop home body widened to 1468/1447/1448px vs 1440 viewport by
//     the nowrap status badge "Active — Phase 06 (Private Mechanics Test)".

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('residual4 UI overflow', () => {
  test('bilingual language pill shows the full label, never a cut-off word', () => {
    const src = read('components/ui/ReadingToolbar.tsx');
    assert.ok(
      src.includes("{ id: 'bilingual', label: 'EN + ਪੰਜਾਬੀ', shortLabel: 'EN+ਪੰਜਾਬੀ' }"),
      'bilingual short label must be the complete EN+ਪੰਜਾਬੀ',
    );
    assert.ok(!src.includes("'EN+ਪੰ'"), 'cut-off short label EN+ਪੰ must not return');
    // EN/PA/HI parity and 44px tap target are preserved.
    for (const opt of [
      "{ id: 'en', label: 'English', shortLabel: 'EN' }",
      "{ id: 'pa', label: 'ਪੰਜਾਬੀ', shortLabel: 'ਪੰਜਾਬੀ' }",
      "{ id: 'hi', label: 'हिन्दी', shortLabel: 'हिन्दी' }",
    ]) {
      assert.ok(src.includes(opt), `language option missing: ${opt}`);
    }
    assert.ok(src.includes('min-w-11'), 'pill keeps 44px minimum width');
    assert.ok(src.includes('min-h-11'), 'pill keeps 44px minimum height');
    // Accessible name must contain the visible short label (axe
    // label-content-name-mismatch at 70984cf: visible "EN", name "English").
    assert.ok(
      src.includes('`${opt.shortLabel} — ${opt.label}`'),
      'pill accessible name contains visible short label plus full label',
    );
  });

  test('status badge wraps within its container instead of widening the page', () => {
    const src = read('components/ui/StatusIndicator.tsx');
    assert.ok(!src.includes('whitespace-nowrap'), 'badge must not force one line');
    assert.ok(src.includes('inline-flex max-w-full'), 'badge is constrained to its container');
    assert.ok(src.includes('<span className="min-w-0">{text}</span>'), 'badge text may wrap');
  });
});
