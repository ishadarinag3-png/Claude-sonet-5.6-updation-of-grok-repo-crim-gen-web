import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Disclosure toggles that already expose aria-expanded must also expose
// aria-controls naming the region they reveal, with a matching id on that
// region, so screen-reader users get a programmatic link to the revealed
// content (not just the state change). Ids are derived from the target /
// item id where several instances can render on one page.
test('judgments portal connector-desk toggle controls its region', () => {
  const src = read('components/JudgmentsPortalClient.tsx');
  assert.match(src, /aria-expanded=\{showConnectorDesk\}\s*\n\s*aria-controls="judgments-connector-desk"/);
  assert.match(src, /id="judgments-connector-desk"/);
});

test('report-error panel toggle controls its region', () => {
  const src = read('components/phase07/ReportErrorPanel.tsx');
  assert.match(src, /aria-expanded=\{open\}\s*\n\s*aria-controls=\{`report-error-panel-\$\{targetId\}`\}/);
  assert.match(src, /id=\{`report-error-panel-\$\{targetId\}`\}/);
});

test('course overview briefing toggle controls its region', () => {
  const src = read('components/CourseOverviewClient.tsx');
  assert.match(src, /aria-expanded=\{isOpen\}\s*\n\s*aria-controls=\{`course-briefing-\$\{item\.id\}`\}/);
  assert.match(src, /id=\{`course-briefing-\$\{item\.id\}`\}/);
});
