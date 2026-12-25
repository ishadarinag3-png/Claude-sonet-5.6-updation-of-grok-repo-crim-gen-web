# Infrastructure Scorecard — exact denominators

**Refresh:** 2026-12-25 IST · **Canonical:** `421e3b6` · **Unit:** 856/856 across 126 files at canonical, freshly run in this
worktree; this branch adds 3 denominator-lock tests (859/859, 127 files) · **Branch:**
`monkey/infra-scorecard-refresh` (branch only; not merged, not deployed)

## Headline — never blended

- **Verified phases: 0/65 = 0%.** This is the headline. Implemented code
  climbing does not move it; phase verification requires requirement trace,
  prod-like acceptance, legal/language sign-off, security/entitlement
  evidence, real data and owner sign-off on a dated commit.
- **Infrastructure implemented: 61.8/100 weighted points = 61.8%.**
- **Infrastructure verified (subsystem evidence): 36.2/100 = 36.2%.**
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
| App shell / routes | 10 | 82% | 50% | 8.20 | 5.00 | 38 page routes, 42 API routes, health endpoint; many routes over sample/draft data |
| Auth / identity | 10 | 75% | 45% | 7.50 | 4.50 | Owner-identity hardening fail-closed, public-secret guard; live UID/MFA/App Check/revocation unproven |
| Entitlements / billing | 12 | 60% | 35% | 7.20 | 4.20 | Firestore-like durable adapter, sandbox lifecycle/seats/migration/webhook ordering; no live provider/invoice/GST/refund, payments OFF |
| Quota / AI guard | 10 | 75% | 45% | 7.50 | 4.50 | AI reserve/commit/release, shared quota/lease boundary fail-closed; no live shared store proof, external AI OFF |
| Search | 10 | 35% | 15% | 3.50 | 1.50 | In-app sample search + grouped prototype; pilot FTS5 not integrated, no production index |
| RAG / AI grounding | 10 | 40% | 20% | 4.00 | 2.00 | Deterministic citation grounding/abstention gate; no judgment RAG or qualified 500-question benchmark |
| Admin | 6 | 65% | 35% | 3.90 | 2.10 | Delegated-admin split, reviewer/audit forgery rules tests, emulator CI triggers; rules undeployed, green-CI evidence not recorded here |
| i18n EN/PA/HI | 8 | 72% | 42% | 5.76 | 3.36 | Guest chrome parity, residual aria labels; hero/body residuals, Sim naturalness sign-off owed |
| Accessibility / performance | 8 | 70% | 45% | 5.60 | 3.60 | PA/HI brand aria fix test-locked; same-build PA/HI axe re-run and per-device QA owed |
| Tests / CI | 6 | 85% | 65% | 5.10 | 3.90 | Unit 856/856, CI workflow incl. emulator jobs; integration/load/live evidence missing |
| Deployment / ops | 5 | 30% | 15% | 1.50 | 0.75 | Health/readiness gate summary; no staging/prod, monitoring, backup rehearsal or load proof |
| Data pipeline (infra only) | 5 | 40% | 15% | 2.00 | 0.75 | Pilot pipeline/quarantine/chunking; Gate 0 open, Level A 0, not integrated |
| **Total** | **100** |  |  | **61.76** | **36.16** | Rounded: **61.8% implemented, 36.2% verified** |

Movement since `7f071b3` (53.5% implemented, 29.2% verified) comes from
merged audit fixes, RAG grounding, sandbox subscription lifecycle, AI
reserve/commit, shared-quota boundary, public-secret guard, PA/HI axe fix,
ops health, Firestore-like durable adapter, owner identity and emulator CI.
Search and data-pipeline scores did not move: no pilot integration and no
Level A matching occurred.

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
