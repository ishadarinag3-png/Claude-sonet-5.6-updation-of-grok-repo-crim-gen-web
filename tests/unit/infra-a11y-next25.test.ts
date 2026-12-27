import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next25: three residual classes from the next24 audit.
// (1) Lone custom radiogroup: Phase 16 NDPS quantity bands used
//     role="radio" buttons with no roving tabindex and no arrow-key
//     handling, so every band was a Tab stop and arrows did nothing
//     (WAI-APG radio pattern; WCAG 2.1.1 keyboard, 4.1.2). The only
//     other radiogroup (tutor Socratic options) uses native
//     <input type="radio">, which already has the pattern built in.
// (2) Ctrl/Cmd+K global-search triggers (SiteHeader, MobileNavigation)
//     had no aria-keyshortcuts, so the shortcut was conveyed only by
//     a visible <kbd> hint / aria-label text.
// (3) Displayed dates used no <time dateTime> anywhere (0 uses):
//     decision/hearing/due/prepared/commencement/verification dates
//     and audit timestamps were bare text, so no machine-readable
//     value existed (WCAG 1.3.1). Fix wraps the exact displayed
//     string in <time dateTime={iso}> via DateTimeValue /
//     TemplatedDateTime, deriving the ISO value only when the string
//     is a real calendar date/datetime (ISO, DD-MM-YYYY, DD/MM/YYYY,
//     or the admin "YYYY-MM-DD HH:MM UTC" label); non-date labels
//     ("Just now", "Timestamp recorded", localised placeholders such
//     as DailyJudgments' "Per Official Order") render unchanged with
//     no <time> element. No copy/design/language change.
// Residuals for later slices: mixed-language inline labels
// (advanced-practice, bulletin) still lack lang on the PA/HI part;
// maxLength fields (54) announce no character limit/counter.

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (rel === join('app', 'api')) continue;
      out.push(...tsxFiles(rel));
    } else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

test('next25: custom role=radio controls have roving tabindex + arrow keys', () => {
  const helperPath = 'components/ui/radiogroup-keyboard.ts';
  assert.ok(existsSync(join(process.cwd(), helperPath)), 'radiogroup keyboard helper exists');
  const helper = read(helperPath);
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']) {
    assert.ok(helper.includes(`'${key}'`), `helper handles ${key}`);
  }
  assert.ok(helper.includes('[role="radio"]'), 'helper targets radio controls');
  assert.ok(helper.includes('.focus()') && helper.includes('.click()'),
    'selection follows focus (APG radio pattern), matching tablists');

  let customRadios = 0;
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = read(file);
    if (!src.includes('role="radio"')) continue;
    customRadios += [...src.matchAll(/role="radio"/g)].length;
    assert.ok(src.includes('handleRadioGroupKeyDown'),
      `${file}: radiogroup container wires arrow-key handler`);
    assert.ok(/tabIndex=\{[^}]*\? 0 : -1\}/.test(src),
      `${file}: radios use roving tabindex (checked 0, others -1)`);
  }
  assert.ok(customRadios >= 1, `scan is load-bearing (found ${customRadios} custom radios)`);
});

test('next25: Ctrl/Cmd+K search triggers expose aria-keyshortcuts', () => {
  for (const file of ['components/SiteHeader.tsx', 'components/MobileNavigation.tsx']) {
    const src = read(file);
    assert.ok(src.includes('openGlobalSearch'), `${file} still renders the search trigger`);
    assert.ok(src.includes('aria-keyshortcuts="Control+K Meta+K"'),
      `${file}: trigger announces the shortcut programmatically`);
  }
  // The shortcut itself must still be handled for both modifiers.
  const provider = read('components/AcademyProvider.tsx');
  assert.ok(provider.includes('event.metaKey') && provider.includes('event.ctrlKey'),
    'AcademyProvider handles Ctrl+K and Cmd+K');
});

// Bare displayed-date interpolations found by the audit. Each must now
// go through DateTimeValue/TemplatedDateTime, i.e. the expression may
// only appear as a value={...} prop, never as bare JSX text {expr}.
const BARE_DATE_EXPRS = [
  'j.decisionDate',
  'judgment.decisionDate',
  'judgment.sourcePostingDate',
  'judgment.academyPublicationDate',
  'judgment.gazettePublicationDate',
  'judgment.commencementDate',
  'judgment.effectiveDate',
  'ev.createdAtLabel',
  'item.decisionDate',
  'rev.updatedAtLabel',
  'dossier.chargeSheetSummary.filingDate',
  'ws.recordedDate',
  'ev.date',
  'g.date',
  'matter.nextHearingDate',
  'selectedMatter.nextHearingDate',
  'adj.previousDate',
  'adj.nextDate',
  'task.dueDate',
  'item.draftPreparedDate',
  'm.commencementDate',
  'item.commencementDate',
  'entry.effectiveDate',
  'generatedDateLabel',
  'activeBranch.latestOrder.nextHearingDate',
  'activePrecedent.decisionDate',
  'comparison.left.decisionDate',
  'comparison.right.decisionDate',
  'src.verificationDate',
  'r.decisionDate',
  'record.decisionDate',
  'selectedChain.decisionDate',
  'upd.draftPreparedDate',
];

test('next25: displayed dates render via <time dateTime>, not bare text', () => {
  const offenders: string[] = [];
  let wrapped = 0;
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = read(file);
    wrapped += [...src.matchAll(/<(?:DateTimeValue|TemplatedDateTime)\b/g)].length;
    for (const expr of BARE_DATE_EXPRS) {
      // Bare JSX text {expr}; value={expr} props and ${expr} string
      // interpolation (e.g. saved-note text) are not displays.
      const bare = new RegExp(`(?<!value=)(?<!\\$)\\{${expr.replace(/\./g, '\\.')}\\}`);
      if (bare.test(src)) offenders.push(`${file}: {${expr}}`);
    }
    // Sentence-template dates must not use string replace into bare text.
    if (/\.replace\('\{date\}',/.test(src)) {
      offenders.push(`${file}: .replace('{date}', ...) bare template date`);
    }
  }
  assert.deepEqual(offenders, [],
    'audited date displays must use DateTimeValue/TemplatedDateTime');
  assert.ok(wrapped >= 40, `expected >=40 wrapped date displays, found ${wrapped}`);

  const component = read('components/ui/DateTimeValue.tsx');
  assert.ok(component.includes('<time') && component.includes('dateTime='),
    'DateTimeValue renders a real <time dateTime> element');
});

test('next25: isoDateTimeAttr only emits real machine-readable values', async () => {
  const { isoDateTimeAttr } = await import('../../lib/date-time-attr');
  assert.equal(isoDateTimeAttr('2025-01-15'), '2025-01-15');
  assert.equal(isoDateTimeAttr('15-01-2025'), '2025-01-15');
  assert.equal(isoDateTimeAttr('15/01/2025'), '2025-01-15');
  assert.equal(isoDateTimeAttr('2026-12-27 06:55 UTC'), '2026-12-27T06:55Z');
  assert.equal(isoDateTimeAttr('2026-12-27T06:55:29.000Z'), '2026-12-27T06:55:29.000Z');
  // Impossible / non-date labels get no dateTime attribute.
  assert.equal(isoDateTimeAttr('2024-02-30'), undefined);
  assert.equal(isoDateTimeAttr('31-02-2024'), undefined);
  assert.equal(isoDateTimeAttr('Just now'), undefined);
  assert.equal(isoDateTimeAttr('Timestamp recorded'), undefined);
  assert.equal(isoDateTimeAttr('Per Official Order'), undefined);
  assert.equal(isoDateTimeAttr(''), undefined);
});
