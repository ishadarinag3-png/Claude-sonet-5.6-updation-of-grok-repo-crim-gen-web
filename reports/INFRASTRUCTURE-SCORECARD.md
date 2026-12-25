# Infrastructure Scorecard — exact denominators

**Refresh:** 2026-12-25 IST · **Canonical:** `b4019bd` · **Unit:** 985/985 across 149 files, freshly run in this worktree at canonical · **Branch:**
`monkey/infra-scorecard4` (branch only; not merged, not deployed)

## Headline — never blended

- **Verified phases: 0/65 = 0%.** This is the headline. Implemented code
  climbing does not move it; phase verification requires requirement trace,
  prod-like acceptance, legal/language sign-off, security/entitlement
  evidence, real data and owner sign-off on a dated commit.
- **Infrastructure implemented: 69.5/100 weighted points = 69.5%.**
- **Infrastructure verified (subsystem evidence): 42.4/100 = 42.4%.**
  Subsystem evidence is not phase verification and not deployment.
- **Commercial launch gates closed: 0/12 = 0%** on the frozen list below.
  No partial credit. Launch remains blocked.
- **Legal content verified/filled: 0** Level A judgments; content is counted
  separately below and never blended into infrastructure percentages.

Payments and external AI remain OFF. Firestore rules remain undeployed.
Gate 0 remains open. IBM Bob remains 0 commits; this is Monkey work.

## Implemented subsystems (denominator: 100 weighted points)

Weights are frozen from the 2026-12-25 scorecard at `7f071b3` so movement
is comparable. Implemented = working code in canonical, mocks/sample data
discounted. Verified = implemented plus test/axe/emulator/legal-language/
owner evidence as applicable. Sensitivity is about ±5 points; gate facts
are exact.

| Subsystem | Weight | Implemented | Verified | Weighted impl. | Weighted ver. | Evidence / remaining gap |
|---|---:|---:|---:|---:|---:|---|
| App shell / routes | 10 | 86% | 54% | 8.60 | 5.40 | Owner-gated SEO/hreflang, PWA offline shell (legal content not cached), trilingual error boundaries; indexing OFF, many routes over sample/draft data |
| Auth / identity | 10 | 78% | 48% | 7.80 | 4.80 | Owner identity, public-secret guard, enforced narrow CSP/frame denial; live UID/MFA/App Check/revocation unproven, full CSP report-only |
| Entitlements / billing | 12 | 60% | 35% | 7.20 | 4.20 | Firestore-like durable adapter, sandbox lifecycle/seats/migration/webhook ordering; no live provider/invoice/GST/refund, payments OFF |
| Quota / AI guard | 10 | 80% | 50% | 8.00 | 5.00 | Reserve/commit/release, shared quota boundary, fail-closed upload/SVG/PII gate; no AV/full binary PII scan, no live shared store, AI OFF |
| Search | 10 | 48% | 24% | 4.80 | 2.40 | Boolean/phrase/NEAR/citation parser + production index adapter interface with in-memory reference, fail-closed; pilot not integrated, no live production index |
| RAG / AI grounding | 10 | 48% | 26% | 4.80 | 2.60 | Citation grounding/abstention + synthetic 500-question benchmark harness; no real qualified set or frozen-corpus run |
| Admin | 6 | 68% | 38% | 4.08 | 2.28 | Delegated-admin split, reviewer/audit forgery rules tests, admin code-split 1.46MB→376kB First Load; rules undeployed, green-CI evidence not recorded here |
| i18n EN/PA/HI | 8 | 78% | 46% | 6.24 | 3.68 | Guest chrome, home hero/cards, SEO and error-boundary EN/PA/HI drafts; Sim naturalness sign-off owed, legal body authoritative English |
| Accessibility / performance | 8 | 88% | 62% | 7.04 | 4.96 | Axe 0 violations/60 EN-PA-HI combos at 811b6d0, interactive keyboard patterns, 11 routes budget-gated; per-device/Lighthouse/Sim sign-off owed |
| Tests / CI | 6 | 92% | 74% | 5.52 | 4.44 | Unit 985/985, dependency checker/Dependabot, route budgets, localhost load harness; online advisory/emulator-green/live load evidence missing |
| Deployment / ops | 5 | 56% | 30% | 2.80 | 1.50 | Health, staging/kill switches, backup drill, observability interface, localhost-only load harness; no live staging/monitoring/backup/load, indexing owner-gated OFF |
| Data pipeline (infra only) | 5 | 52% | 23% | 2.60 | 1.15 | Corpus freeze/reconciliation/quarantine oracle/read-only view synthetic + Gate 0 legal register template; Gate 0 open, Level A 0, not integrated |
| **Total** | **100** |  |  | **69.48** | **42.41** | Rounded: **69.5% implemented, 42.4% verified** |

Movement since `3c1e676` (66.8% implemented, 40.0% verified) comes only
from merged slices: bilingual scales fix, full verification, owner decision
pack, admin code-splitting, full axe pack (0/60), Gate 0 legal register
template, PA/HI home localisation, performance slice 3, owner-gated
SEO/hreflang (indexing OFF), PWA offline shell (legal content not cached),
interactive accessibility keyboard patterns, trilingual error boundaries,
search index adapter interface and localhost-only load harness.
No launch gate closed: Gate 0, Level A, privacy, live store/quota, rules
emulator-green, owner live config, live billing, pricing/conduct, qualified
benchmark, device/Sim sign-off and staging/owner release all remain open.
Content counts unchanged and separate.

## Phase denominator (65)

| Status | Count | Denominator | Share |
|---|---:|---:|---:|
| Implemented and verified | 0 | 65 | 0.0% |
| Implemented but not verified | 2 | 65 | 3.1% |
| Partially implemented | 53 | 65 | 81.5% |
| Placeholder/sample/infrastructure only | 6 | 65 | 9.2% |
| Blocked | 3 | 65 | 4.6% |
| Not implemented | 1 | 65 | 1.5% |
| **Total** | **65** | **65** | **100%** |

## Commercial gates — frozen list

**List:** `CLPA-LAUNCH-GATES-2026-12-25 v1` · **Denominator: 12 gates** ·
**Closed: 0/12 = 0%.** The denominator cannot shrink silently; adding,
removing or splitting a gate requires a new list version, restated prior
fraction, and backwards movement reported as backwards. Partial progress
is named but earns no gate credit.

| # | Gate | Status | What closes it |
|---:|---|---|---|
| 1 | Gate 0 source legality/privacy/counsel | Open | Register complete + Indian counsel sign-off |
| 2 | Level A official-copy matching + pilot integration/search | Open | Level A records integrated behind entitlements with honest labels |
| 3 | Privacy disposition + false-negative sampling | Open | 50 hold-outs dispositioned, sampling measured, leak suite green |
| 4 | Durable transactional store live proof | Open | Adapter proven against real staging datastore, not only Firestore-like tests |
| 5 | Shared quota/lease live store | Open | Cross-instance quota/lease proven; per-instance multiplication closed |
| 6 | Rules emulator green CI + owner deployment decision | Open | Recorded green emulator CI at named head, then owner decision; rules currently undeployed |
| 7 | Owner identity live configuration | Open | UID pin/MFA/App Check/revocation/live Firebase-host config verified |
| 8 | Live subscription lifecycle | Open | Provider checkout/webhook/invoice/GST/refund/renewal/cancel proven in sandbox-to-live path |
| 9 | Pricing + professional-conduct/tax/consumer decisions | Open | Owner pricing and qualified advice recorded |
| 10 | Citation-grounded RAG benchmark | Open | Frozen qualified 500-question set incl. PA/HI abstention/fabrication results |
| 11 | PA/HI axe re-run + per-device QA + Sim sign-off | Open | Same-build evidence at named head plus language/design acceptance |
| 12 | Staging/monitoring/backup/load + owner release | Open | Prod-like staging, alerts, restore rehearsal, load test, explicit owner release |

## Content — separate denominators, never blended

Unique judgments only; duplicates, chunks, translations, metadata rows and
fetched files are not unique judgments. Corpus versions stay separate.

| Measure | Count | /10,000 | /1,00,000 | /5,00,000 | /10,00,000 |
|---|---:|---:|---:|---:|---:|
| Level A official-verified | 0 | 0% | 0% | 0% | 0% |
| Live pilot Level B | 10,731 | 107.31% | 10.731% | 2.146% | 1.073% |
| Live pilot Level D quarantined | 216 | — | — | — | — |
| V2-full Level B (separate corpus) | 10,508 | 105.08% | 10.508% | 2.102% | 1.051% |
| V2-full Level D quarantined | 439 | — | — | — | — |
| In-app sample/draft records | 25 | 0.25% | 0.025% | 0.005% | 0.0025% |

Exceeding 10,000 Level B numerically does not close any launch gate while
Gate 0, privacy disposition, Level A matching, app integration and qualified
evaluation remain open. No commercial coverage or verified claim is made.
