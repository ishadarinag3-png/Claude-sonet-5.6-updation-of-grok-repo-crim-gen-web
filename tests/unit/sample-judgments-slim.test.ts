import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLE_JUDGMENTS as SLIM_SAMPLE_JUDGMENTS } from '../../lib/sample-judgments';
import { SAMPLE_JUDGMENTS as LEGAL_DATA_SAMPLE_JUDGMENTS } from '../../lib/legal-data';

/**
 * Judgment-route First Load slimming: SAMPLE_JUDGMENTS lives in the slim
 * lib/sample-judgments.ts so client-reachable judgment surfaces do not pull
 * the whole lib/legal-data module graph (academy lesson bodies +
 * curriculum-phase03) into their bundles. lib/legal-data re-exports it for
 * existing importers; content, counts and wording must stay identical.
 */
describe('Sample judgments slimming (judgment-route payload)', () => {
  it('slim SAMPLE_JUDGMENTS deep-equals the lib/legal-data re-export', () => {
    assert.deepEqual(SLIM_SAMPLE_JUDGMENTS, LEGAL_DATA_SAMPLE_JUDGMENTS);
    assert.equal(SLIM_SAMPLE_JUDGMENTS, LEGAL_DATA_SAMPLE_JUDGMENTS);
  });

  it('record count and identities are unchanged', () => {
    assert.equal(SLIM_SAMPLE_JUDGMENTS.length, 3);
    assert.deepEqual(
      SLIM_SAMPLE_JUDGMENTS.map((j) => j.id),
      ['sample-j-01', 'sample-j-02', 'sample-j-03'],
    );
    for (const judgment of SLIM_SAMPLE_JUDGMENTS) {
      assert.equal(judgment.isSample, true);
    }
  });

  it('client-reachable files no longer value-import lib/legal-data for SAMPLE_JUDGMENTS', () => {
    const root = join(process.cwd());
    const files = [
      'lib/judgment-search.ts',
      'lib/judgments-archive.ts',
      'components/JudgmentsPortalClient.tsx',
      'components/JudgmentDetailClient.tsx',
      'components/home/JudgmentsHomeSection.tsx',
    ];
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      assert.match(source, /from '[^']*sample-judgments'/, `${file} must import from the slim module`);
      const legalDataImports = source.match(/import[^;]*from '[^']*legal-data';/g) ?? [];
      for (const statement of legalDataImports) {
        assert.ok(
          !statement.includes('SAMPLE_JUDGMENTS'),
          `${file} must not import SAMPLE_JUDGMENTS from lib/legal-data: ${statement}`,
        );
      }
    }
    // OFFICIAL_AUTHORITATIVE_SOURCES is imported from its source module,
    // not via the lib/legal-data re-export, on the daily-judgments route.
    // JudgmentDetailClient only reads course/lesson slug + lesson title for
    // affected-lesson links, all carried by the parity-tested slim
    // ACADEMY_COURSE_METADATA projection, so it needs no legal-data import.
    // perf5: it lazy-loads that projection only when a record flags
    // affected lessons, instead of statically importing it.
    const detail = readFileSync(join(root, 'components/JudgmentDetailClient.tsx'), 'utf8');
    assert.match(detail, /import\('@\/lib\/course-metadata'\)/);
    assert.ok(!/^import \{ ACADEMY_COURSE_METADATA \} from '@\/lib\/course-metadata'/m.test(detail));
    assert.ok(!detail.includes("from '@/lib/legal-data'"), 'JudgmentDetailClient must not import lib/legal-data');
    const daily = readFileSync(join(root, 'components/daily-judgments/DailyJudgmentsClient.tsx'), 'utf8');
    assert.match(daily, /OFFICIAL_AUTHORITATIVE_SOURCES \} from '@\/lib\/official-sources'/);
    assert.ok(!daily.includes("from '@/lib/legal-data'"), 'daily-judgments client must not import lib/legal-data');
  });
});
