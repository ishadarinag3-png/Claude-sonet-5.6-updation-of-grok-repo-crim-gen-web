/**
 * Grouped judgment search — prototype contract + fixture engine.
 *
 * Design target: pilot grouped search (search_grouped.py, 25/25 checks)
 * integrated behind a server API. This prototype runs ONLY on clearly
 * labelled fixture records. No pilot database is copied into the repo,
 * no full text is exposed, and Level D (quarantined) records can never
 * be returned — they are filtered before ranking, not after.
 */

export type AuthenticationLevel = 'A' | 'B' | 'C' | 'D';

export const LEVEL_DEFINITIONS: Record<AuthenticationLevel, string> = {
  A: 'Level A — matched against an official judicial source. Only Level A may carry an official-source-verified badge.',
  B: 'Level B — from a reputable bulk dataset with documented official-source provenance, not yet matched record-by-record against an official court source. Not official-verified.',
  C: 'Level C — secondary dataset, not independently matched.',
  D: 'Level D — unverified, incomplete, conflicting or privacy-flagged. Quarantined; never shown in search.',
};

/** While Level A count is 0, no result may show an official-verified badge. */
export const LEVEL_A_COUNT = 0;

export interface FixtureJudgment {
  judgmentId: string;
  title: string;
  court: 'supreme_court' | 'phhc';
  decisionDate: string; // ISO yyyy-mm-dd
  citation: string | null;
  cnr: string | null;
  authenticationLevel: AuthenticationLevel;
  sourceLabel: string;
  passages: string[]; // short fixture snippets only — never full text
}

export const FIXTURE_JUDGMENTS: FixtureJudgment[] = [
  {
    judgmentId: 'FIXTURE-SC-1',
    title: 'Fixture Bail Principles (sample record)',
    court: 'supreme_court',
    decisionDate: '2025-01-15',
    citation: '[2099] 1 S.C.R. 1',
    cnr: 'ESCR999999999999',
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    passages: [
      'Fixture passage: bail is the rule and jail the exception; anticipatory bail requires careful scrutiny.',
      'Fixture passage: conditions must be proportionate and not punitive.',
    ],
  },
  {
    judgmentId: 'FIXTURE-PHHC-1',
    title: 'Fixture FIR Quashing (sample record)',
    court: 'phhc',
    decisionDate: '2025-03-02',
    citation: null,
    cnr: 'PHHC999999999998',
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    passages: [
      'Fixture passage: quashing of FIR where allegations, taken at face value, disclose no offence.',
    ],
  },
  {
    judgmentId: 'FIXTURE-D-QUARANTINED',
    title: 'Fixture Quarantined Record (must never appear)',
    court: 'phhc',
    decisionDate: '2025-03-03',
    citation: null,
    cnr: 'PHHC999999999999',
    authenticationLevel: 'D',
    sourceLabel: 'Fixture quarantine sample',
    passages: ['Fixture passage: bail quashing secret quarantined text.'],
  },
];

export interface GroupedSearchRequest {
  q: string;
  court?: 'all' | 'supreme_court' | 'phhc';
  dateFrom?: string;
  dateTo?: string;
  level?: 'all' | 'A' | 'B' | 'C';
  limit?: number;
}

export interface GroupedSearchResult {
  judgmentId: string;
  title: string;
  court: string;
  decisionDate: string;
  citation: string | null;
  cnr: string | null;
  authenticationLevel: Exclude<AuthenticationLevel, 'D'>;
  levelDefinition: string;
  officialVerifiedBadge: false; // literal false while LEVEL_A_COUNT === 0
  matchType: 'exact_citation' | 'exact_cnr' | 'text';
  bestPassage: string;
  sourceLabel: string;
  fixture: true;
}

export type GroupedSearchResponse =
  | {
      ok: true;
      state: 'results' | 'empty';
      abstain: boolean;
      results: GroupedSearchResult[];
      levelADefinition: string;
      levelBDefinition: string;
      prototype: true;
      notice: string;
    }
  | {
      ok: false;
      state: 'error';
      error: string;
      // Error is structurally distinct from empty: no results field at all,
      // so a failed request can never render as "no judgments found".
    };

const CNR_RE = /\b[A-Za-z]{4}\d{12}\b/;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function groupedJudgmentSearch(
  req: GroupedSearchRequest,
  corpus: FixtureJudgment[] = FIXTURE_JUDGMENTS
): GroupedSearchResponse {
  const q = (req.q ?? '').trim();
  if (!q) return { ok: false, state: 'error', error: 'Query is required.' };
  if (req.level && !['all', 'A', 'B', 'C'].includes(req.level)) {
    return { ok: false, state: 'error', error: 'Unsupported authentication level filter. Level D is quarantined and cannot be searched.' };
  }
  if ((req.dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(req.dateFrom)) ||
      (req.dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(req.dateTo))) {
    return { ok: false, state: 'error', error: 'Dates must be ISO yyyy-mm-dd.' };
  }
  const limit = Math.min(Math.max(req.limit ?? 10, 1), 25);

  // Quarantine first: Level D removed before any matching/ranking.
  let pool = corpus.filter((j) => j.authenticationLevel !== 'D');
  if (req.court && req.court !== 'all') pool = pool.filter((j) => j.court === req.court);
  if (req.level && req.level !== 'all') pool = pool.filter((j) => j.authenticationLevel === req.level);
  if (req.dateFrom) pool = pool.filter((j) => j.decisionDate >= req.dateFrom!);
  if (req.dateTo) pool = pool.filter((j) => j.decisionDate <= req.dateTo!);

  const cnrMatch = q.match(CNR_RE)?.[0].toUpperCase();
  const terms = q.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);

  const scored = pool.map((j) => {
    let matchType: GroupedSearchResult['matchType'] = 'text';
    let score = 0;
    if (cnrMatch && j.cnr === cnrMatch) { matchType = 'exact_cnr'; score += 1000; }
    if (j.citation && norm(q).includes(norm(j.citation))) { matchType = 'exact_citation'; score += 1000; }
    let best = j.passages[0] ?? '';
    let bestScore = -1;
    for (const p of j.passages) {
      const s = terms.reduce((acc, t) => acc + (p.toLowerCase().includes(t) ? 1 : 0), 0);
      if (s > bestScore) { bestScore = s; best = p; }
    }
    score += bestScore;
    if (terms.some((t) => j.title.toLowerCase().includes(t))) score += 2;
    return { j, matchType, score, best, bestScore };
  }).filter((r) => r.score >= 1000 || r.bestScore > 0);

  // Grouped by judgment: one result per judgment, best passage only.
  scored.sort((a, b) => b.score - a.score);
  const results: GroupedSearchResult[] = scored.slice(0, limit).map(({ j, matchType, best }) => ({
    judgmentId: j.judgmentId,
    title: j.title,
    court: j.court,
    decisionDate: j.decisionDate,
    citation: j.citation,
    cnr: j.cnr,
    authenticationLevel: j.authenticationLevel as Exclude<AuthenticationLevel, 'D'>,
    levelDefinition: LEVEL_DEFINITIONS[j.authenticationLevel],
    officialVerifiedBadge: false,
    matchType,
    bestPassage: best,
    sourceLabel: j.sourceLabel,
    fixture: true,
  }));

  return {
    ok: true,
    state: results.length ? 'results' : 'empty',
    abstain: results.length === 0,
    results,
    levelADefinition: LEVEL_DEFINITIONS.A,
    levelBDefinition: LEVEL_DEFINITIONS.B,
    prototype: true,
    notice: 'Prototype on fixture sample records only. Level A count is 0; no official-verified badge is shown. Full text is not available through this endpoint.',
  };
}
