import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as slim from '../../lib/phase08/court-adapter-constants';
import * as adapters from '../../lib/phase08/daily-judgments-adapters';

/**
 * Judgment-route First Load slimming: the client-needed court-adapter
 * constants/helpers live in lib/phase08/court-adapter-constants.ts so
 * client-reachable judgment surfaces do not pull
 * lib/phase08/daily-judgments-adapters (and its server-side ACADEMY_COURSES
 * import from the ~1 MB lib/legal-data graph) into their bundles. The
 * adapters module re-exports them for existing server/other importers and
 * keeps flagAffectedLessonsForReview + ACADEMY_COURSES server-side. Content,
 * counts, ids and wording must stay identical.
 */
describe('Court adapter constants slimming (judgment-route payload)', () => {
  it('slim exports are reference- and deep-equal to the adapters re-exports', () => {
    const pairs = [
      [slim.DOCUMENT_CLASS_LABELS, adapters.DOCUMENT_CLASS_LABELS],
      [slim.OFFICIAL_COURT_ADAPTERS, adapters.OFFICIAL_COURT_ADAPTERS],
      [slim.OFFICIAL_COURT_DESK_TABS, adapters.OFFICIAL_COURT_DESK_TABS],
      [slim.READER_ALERT_TOPIC_OPTIONS, adapters.READER_ALERT_TOPIC_OPTIONS],
      [slim.filterConfiguredCourtTabs, adapters.filterConfiguredCourtTabs],
      [slim.derivePublicAdapterStatus, adapters.derivePublicAdapterStatus],
    ] as const;
    for (const [slimValue, adaptersValue] of pairs) {
      assert.equal(slimValue, adaptersValue);
      assert.deepEqual(slimValue, adaptersValue);
    }
  });

  it('counts and ids are unchanged', () => {
    assert.deepEqual(
      slim.OFFICIAL_COURT_ADAPTERS.map((a) => a.adapterId),
      [
        'sci-daily-judgments',
        'phhc-orders-judgments',
        'ecourts-sangrur-sunam',
        'indiacode-central-acts',
        'egazette-india-notifications',
        'mha-bns-bnss-circulars',
      ],
    );
    assert.deepEqual(
      slim.OFFICIAL_COURT_DESK_TABS.map((t) => t.id),
      ['all', 'sci', 'phhc', 'sangrur', 'statutes'],
    );
    assert.deepEqual(Object.keys(slim.DOCUMENT_CLASS_LABELS), [
      'judgment',
      'daily_order',
      'circular',
      'statutory_amendment',
      'commencement_notification',
    ]);
    assert.equal(slim.READER_ALERT_TOPIC_OPTIONS.length, 6);
    for (const adapter of slim.OFFICIAL_COURT_ADAPTERS) {
      assert.equal(adapter.enabled, false);
      assert.equal(adapter.allowAutomation, false);
      assert.equal(adapter.mode, 'link_manual');
    }
  });

  it('helpers keep their behaviour', () => {
    assert.deepEqual(
      slim.filterConfiguredCourtTabs(slim.OFFICIAL_COURT_ADAPTERS).map((t) => t.id),
      ['all', 'sci', 'phhc', 'sangrur', 'statutes'],
    );
    assert.deepEqual(
      slim
        .filterConfiguredCourtTabs(slim.OFFICIAL_COURT_ADAPTERS.filter((a) => a.tabKey === 'sci'))
        .map((t) => t.id),
      ['all', 'sci'],
    );
    const status = slim.derivePublicAdapterStatus(slim.OFFICIAL_COURT_ADAPTERS[0], {
      reviewedPublishedCount: -1,
      pendingReviewCount: 2,
    });
    assert.equal(status.adapterId, 'sci-daily-judgments');
    assert.equal(status.reviewedPublishedCount, 0);
    assert.equal(status.pendingReviewCount, 2);
    assert.equal(
      status.neverAssumeEmptyNotice,
      slim.OFFICIAL_COURT_ADAPTERS[0].neverAssumeEmptyNotice,
    );
  });

  it('named client files import the slim module, not the adapters module or lib/legal-data', () => {
    const root = join(process.cwd());
    const files = [
      'components/JudgmentsPortalClient.tsx',
      'components/PublicCourtStatusDesk.tsx',
      'components/JudgmentDetailClient.tsx',
      'components/daily-judgments/DailyJudgmentsClient.tsx',
      'lib/judgments-search.ts',
    ];
    // JudgmentDetailClient dropped its last court-adapter-constants import
    // (document-class labels now come from lib/i18n/ui-strings,
    // infra-i18n-residual4); it keeps only the negative assertions below.
    const mustImportSlim = files.filter(
      (file) => file !== 'components/JudgmentDetailClient.tsx',
    );
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      if (mustImportSlim.includes(file)) {
        assert.match(
          source,
          /from '@\/lib\/phase08\/court-adapter-constants'/,
          `${file} must import from the slim module`,
        );
      }
      assert.ok(
        !source.includes('daily-judgments-adapters'),
        `${file} must not import lib/phase08/daily-judgments-adapters`,
      );
      assert.ok(!source.includes("from '@/lib/legal-data'"), `${file} must not import lib/legal-data`);
    }
  });

  it('slim module carries no lib/legal-data graph; adapters keeps the server-side lesson flagging', () => {
    const root = join(process.cwd());
    const slimSource = readFileSync(join(root, 'lib/phase08/court-adapter-constants.ts'), 'utf8');
    assert.ok(
      !/from '[^']*legal-data'/.test(slimSource),
      'slim module must not import lib/legal-data',
    );
    assert.ok(
      !/^import[^;]*ACADEMY_COURSES/m.test(slimSource),
      'slim module must not import ACADEMY_COURSES',
    );
    assert.ok(
      !/from '[^']*daily-judgments-adapters'/.test(slimSource),
      'slim module must not import the adapters module',
    );
    const adaptersSource = readFileSync(
      join(root, 'lib/phase08/daily-judgments-adapters.ts'),
      'utf8',
    );
    assert.match(adaptersSource, /ACADEMY_COURSES[^;]*from '@\/lib\/legal-data'/);
    assert.match(adaptersSource, /export function flagAffectedLessonsForReview/);
  });
});
