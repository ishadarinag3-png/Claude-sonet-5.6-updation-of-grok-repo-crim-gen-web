# Judgment Search Integration — Prototype

Branch `monkey/judgment-search-prototype` from canonical `6c7dccf`.

## Contract
`GET /api/judgment-search/grouped?q=&court=all|supreme_court|phhc&dateFrom=&dateTo=&level=all|A|B|C&limit=`
- Grouped by judgment: parent metadata + one best passage. Exact citation/CNR boosted first.
- Success: `{ok:true,state:'results'|'empty',abstain,results[],levelADefinition,levelBDefinition,prototype:true,notice}`
- Failure: HTTP 422/500 `{ok:false,state:'error',error}` with **no results field** — failure can never render as empty.
- Level D filter rejected; Level D records filtered before ranking (quarantine leakage tests).
- Level B definition shown to users: reputable bulk dataset, documented provenance, not matched record-by-record against official court source, not official-verified.
- Level A count 0: `officialVerifiedBadge:false` literal; no badge UI.
- Fixture sample records only, labelled; no pilot DB in repo; no full-text field; unauthenticated endpoint returns metadata + short sample passage only. Production full text must sit behind entitlement (`judgment.fulltext`).

## Production integration path
Replace fixture engine with server-side adapter over offset-bearing corpus/OpenSearch target; keep contract, grouping, exact boost, filters, error/empty distinction, Level definitions and leakage tests. Add paragraph/page/offset to bestPassage when corpus schema supports it.

## Existing UI finding (junior review)
Current `JudgmentSearchClient` is synchronous over 25 sample/draft records, has no loading state, and its error state co-renders with empty state. Prototype therefore uses a discriminated idle/loading/error/empty/results state union and renders exactly one. Existing 25 records must not be labelled Level B; level comes only from real corpus provenance. EN/PA/HI strings for new states are required before production UI integration.

## Junior findings incorporated
- Pilot `search_grouped.py` has NO default Level D exclusion (exact/BM25/registry paths) — prototype fixes this by filtering D before ranking; pilot must be patched before any exposure.
- Pilot swallows SQLite FTS errors into empty results — production adapter must return 503 INDEX_UNAVAILABLE.
- Production contract: cursor pagination, exact totalCount/facets or RESULTS_TRUNCATED notice, snippet ≤400 chars with highlight ranges, paragraph/page null until captured, authLevel C withheld pending Gate 0, search requires verified caller + judgment.search.basic, full text separate judgment.fulltext endpoint, Level C/D/unknown full-text = 404.
- Level B badge wording: "Level B — Bulk-dataset copy · Not official-verified" with EN/PA subtext in junior contract design.

Corpus note 2026-12-24 night: pilot corpus is **10,125 Level B / 822 Level D / Level A 0 / 40,969 chunks**, but the **pilot is not integrated into the app** — app search still serves the 25 in-memory sample/draft records. 10,125 must never be read as app-searchable coverage. 50 privacy demotion candidates undispositioned.
