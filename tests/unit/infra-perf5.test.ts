import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf5: /judgments/[slug] First Load 256 kB and /notebook 229 kB at
// 55e0c7a. Both statically imported lib/phase07/precedent-data (121 kB
// source, ~23 gzip kB chunk): notebook directly, judgment detail via
// lib/judgments-archive -> DRAFT_UNVERIFIED_PRECEDENT_RECORDS, plus
// sample-judgments/course-metadata in the detail client. The server page
// already resolves the archive record, so the client receives it as a
// prop; notebook only uses precedent data after sign-in, so it loads the
// module on demand. Content/copy/design unchanged.

test('judgment detail client does not statically import archive/sample/course data', () => {
  const client = read('components/JudgmentDetailClient.tsx');
  for (const mod of ['judgments-archive', 'sample-judgments', 'course-metadata', 'precedent-data']) {
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\} from '[^']*${mod}'`, 'm').test(client),
      `static ${mod} value import pulls data into /judgments/[slug] First Load`,
    );
  }
  assert.match(client, /initialJudgment/);
  assert.match(client, /from '@\/lib\/judgment-draft-status'/);
});

test('judgment slug server page resolves the archive record', () => {
  const page = read('app/judgments/[slug]/page.tsx');
  assert.match(page, /findArchiveJudgmentBySlug/);
  assert.match(page, /initialJudgment=\{/);
  // Course metadata (connected-lesson links) and the report panel are
  // only needed conditionally, so the client lazy-loads both.
  const client = read('components/JudgmentDetailClient.tsx');
  assert.match(client, /import\('@\/lib\/course-metadata'\)/);
  assert.match(client, /dynamic\(\(\) => import\('@\/components\/phase07\/ReportErrorPanel'\)/);
});

test('draft-status predicate lives in a slim module, re-exported by archive', async () => {
  const slim = read('lib/judgment-draft-status.ts');
  assert.ok(slim.length < 2000, `slim module should stay small, saw ${slim.length}`);
  assert.ok(!/^import \{[^}]*\} from '[^']*(precedent-data|sample-judgments)'/m.test(slim));
  const archive = read('lib/judgments-archive.ts');
  assert.match(archive, /export \{ isDraftVerificationPending \} from '\.\/judgment-draft-status'/);
  const { isDraftVerificationPending } = await import('../../lib/judgment-draft-status');
  assert.equal(isDraftVerificationPending({ status: 'draft', isSample: false }), true);
  assert.equal(isDraftVerificationPending({ status: 'published', isSample: false }), false);
  assert.equal(isDraftVerificationPending({ status: 'draft', isSample: true }), false);
});

test('notebook does not statically import precedent-data', () => {
  const page = read('components/notebook/NotebookClient.tsx');
  assert.ok(
    !/^import \{[^}]*\} from '@\/lib\/phase07\/precedent-data'/m.test(page),
    'static precedent-data value import pulls 121 kB source into /notebook First Load',
  );
  assert.match(page, /import\('@\/lib\/phase07\/precedent-data'\)/);
});

test('judgment detail and notebook have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ['/judgments/[slug]/page', '/notebook/page']) {
    const m = script.match(new RegExp(`'${route.replace(/[[\]]/g, '\\$&')}': (\\d+)`));
    assert.ok(m, `${route} missing from route budgets`);
    // Were 256/229 kB First Load before the split; budgets must stay well
    // below those ceilings.
    assert.ok(Number(m[1]) <= 230, `${route} budget ${m[1]} > 230 gzip kB`);
  }
});
