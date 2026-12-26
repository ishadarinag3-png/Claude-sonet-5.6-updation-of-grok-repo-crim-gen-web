import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Disclosure toggles that already expose aria-expanded must also expose
// aria-controls naming the region they reveal, with a matching id on that
// region, so screen-reader users get a programmatic link to the revealed
// content (not just the state change). Ids are derived from the record /
// link / item id where several instances can render on one page.
test('judgment search verification toggle controls its region', () => {
  const src = read('components/research/JudgmentSearchClient.tsx');
  assert.match(src, /aria-expanded=\{isExpanded\}\s*\n\s*aria-controls=\{`judgment-verification-\$\{record\.id\}`\}/);
  assert.match(src, /id=\{`judgment-verification-\$\{record\.id\}`\}/);
});

test('precedent intelligence evidence toggle controls its region', () => {
  const src = read('components/research/PrecedentIntelligenceClient.tsx');
  assert.match(src, /aria-expanded=\{isExpanded\}\s*\n\s*aria-controls=\{`precedent-evidence-\$\{link\.id\}`\}/);
  assert.match(src, /id=\{`precedent-evidence-\$\{link\.id\}`\}/);
});

test('punjab legal updates audit toggle controls its region', () => {
  const src = read('components/updates/PunjabLegalUpdatesClient.tsx');
  assert.match(src, /aria-expanded=\{auditOpen\}\s*\n\s*aria-controls=\{`legal-update-audit-\$\{item\.id\}`\}/);
  assert.match(src, /id=\{`legal-update-audit-\$\{item\.id\}`\}/);
});
