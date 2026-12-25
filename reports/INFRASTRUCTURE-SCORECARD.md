# Infrastructure Scorecard — exact denominators

**Refresh:** 2026-12-25 IST · **Canonical:** `d57c6e4` · **Unit:** 1355/1355 (181 files, manager-run at `d57c6e4`); **security:** 7/7; **typecheck:** pass (manager-run at `d57c6e4`) · **Production integration:** 116/116 at `158f663` via harness, manager re-run 2026-12-25 after production build pass (previously 116/116 at `b7134da`; see record below) · **Branch:**
`monkey/infra-scorecard7` (branch only; not merged, not deployed)

## Headline — never blended

- **Verified phases: 0/65 = 0%.** This is the headline. Implemented code
  climbing does not move it; phase verification requires requirement trace,
  prod-like acceptance, legal/language sign-off, security/entitlement
  evidence, real data and owner sign-off on a dated commit.
- **Infrastructure implemented (internal estimate, method v1 below): 75.6/100 weighted points = 75.6%.**
- **Infrastructure subsystem-verified (internal estimate, method v1 below): 48.4/100 = 48.4%.**
  Never shorten subsystem-verified to "verified". Subsystem evidence is not phase verification and not deployment.
- **Prior figures 72.5/100 and 46.1/100 at `b7134da` were internal estimates**:
  weights were assigned by the Muse scorecard lane on 2026-12-25 (first
  recorded at `7f071b3`) and were **not frozen before first scoring**, nor
  mapped point-by-point to the 65 phases. Decimal movement without code
  change was possible. Method v1 below freezes weights, mapping and rules
  prospectively from this refresh; it does not retroactively validate
  earlier decimals.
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
| Auth / identity | 10 | 84% | 54% | 8.40 | 5.40 | Owner identity, secret guard, CSP, user-rights, verified-uid rate limit, session-revocation watermark + auth freshness (fail-closed); live UID pin/MFA/App Check/durable revocation adapter unproven |
| Entitlements / billing | 12 | 70% | 44% | 8.40 | 5.28 | Durable adapter, sandbox lifecycle, webhook idempotency/replay quarantine, sandbox invoice/GST model (liveIssuance:false), sandbox refund/credit-note model with GST reversal and idempotency; no live provider/GST filing/live refund, payments OFF |
| Quota / AI guard | 10 | 88% | 60% | 8.80 | 6.00 | Reserve/commit/release, shared quota, file durable quota store, trusted-proxy production harness, verified-uid rate limit, upload refusal; no live cross-instance store, AI OFF |
| Search | 10 | 61% | 34% | 6.10 | 3.40 | Query parser, index adapter, fail-closed API + plan quota, signed cursor pagination/facets, dry-run ingestion planner (Level D tombstone/reject), boolean/phrase/citation execution fixes (punctuation, PA/HI terms, citation-exact, NEAR prefix); pilot not integrated, no live index, cursor inert without secret |
| RAG / AI grounding | 10 | 55% | 31% | 5.50 | 3.10 | Citation grounding/abstention, citation verification gate over retrieved chunks, privacy canary oracle (2 quarantine leaks found+fixed), synthetic benchmark harness, deterministic offline synthetic RAG evaluation runner (not a qualified benchmark); provider OFF, no qualified set/frozen-corpus run — "gate"/"oracle" names close no launch gate |
| Admin | 6 | 74% | 44% | 4.44 | 2.64 | Delegated-admin split, audit hash chain wired, consent/retention ledger interface (dry-run eligibility, deletionPerformed:false); rules undeployed, consent vocabulary mapping owner decision owed |
| i18n EN/PA/HI | 8 | 78% | 46% | 6.24 | 3.68 | Guest chrome, home hero/cards, SEO and error-boundary EN/PA/HI drafts; Sim naturalness sign-off owed, legal body authoritative English |
| Accessibility / performance | 8 | 88% | 64% | 7.04 | 5.12 | Axe 0 violations/60 EN-PA-HI combos rerun at c44a264, interactive keyboard patterns, 11 routes budget-gated; per-device/Lighthouse/Sim sign-off owed |
| Tests / CI | 6 | 97% | 83% | 5.82 | 4.98 | Unit 1355/1355 (181 files) + security 7/7 + typecheck pass, manager-run at d57c6e4; production integration 116/116 re-run at 158f663 via harness after build pass (manager-run); CI workflow has emulator jobs (Java 21) but no recorded green CI run at a named head and no local Java — emulator/rules gate stays open, no proof claimed; online advisory/live load missing |
| Deployment / ops | 5 | 72% | 44% | 3.60 | 2.20 | Health, staging/kill switches, backup drill, observability wired, ops alerting now wired fail-closed to call sites: health/API error paths, quota-store failure, auth-failure spike, webhook failure + signature-rejection spike, search failure, AI provider + RAG gate failure (all provider OFF/no-send, no double-alert); no live staging/monitoring/alert delivery/backup/load |
| Data pipeline (infra only) | 5 | 54% | 24% | 2.70 | 1.20 | Corpus freeze/reconciliation/read-only view synthetic, Gate 0 register template + per-source evidence pack (12 sources, statuses unchanged, none cleared); Gate 0 open, Level A 0, not integrated |
| **Total** | **100** |  |  | **75.64** | **48.40** | Rounded: **75.6% implemented, 48.4% subsystem-verified** (internal estimates, method v1) |

Movement since `1adb852` (74.3/100 implemented, 47.4/100
subsystem-verified, internal estimates under method v1) is credited only
to slices merged into canonical by `d57c6e4`: sandbox refund/credit-note
model (entitlements 67->70% implemented, 42->44% subsystem-verified);
search boolean/phrase/citation execution fixes (search 58->61%,
31->34%); offline synthetic RAG evaluation runner (RAG 53->55%, 30->31%,
synthetic discounted, not a qualified benchmark); ops alerting wired
fail-closed to call sites — health/API, quota-store failure, auth-failure
spike, webhook failure + signature-rejection spike, search failure, AI
provider + RAG gate failure, all provider OFF/no-send (deployment/ops
64->72%, 37->44%; alerting credited once here, not again in the
auth/quota/entitlements/search/RAG rows); unit suite growth to 1355/1355
(tests/CI 96->97% implemented, subsystem-verified held at 83% because
production integration was not re-run since `b7134da` and emulator/rules
proof is still absent). Arithmetic: implemented 74.32 + 0.36
(entitlements) + 0.30 (search) + 0.20 (RAG) + 0.40 (ops) + 0.06 (tests)
= 75.64 -> 75.6; subsystem-verified 47.41 + 0.24 + 0.30 + 0.10 + 0.35
+ 0.00 = 48.40 -> 48.4. Sensitivity remains about +/-5 points; caps
(90% implemented / 70% subsystem-verified while the live dependency is
absent) are not approached by any moved row. Each slice is an implemented
claim with stated limits (provider OFF, sandbox/synthetic, no-send);
none closes a launch gate. No launch gate closed: Gate 0, Level A,
privacy, live store/quota, rules emulator-green, owner live config, live
billing, pricing/conduct, qualified benchmark, device/Sim sign-off and
staging/owner release all remain open. Content counts unchanged and
separate. Prior movement (`b7134da` 72.5/46.1 -> `1adb852` 74.3/47.4)
was credited to: RAG citation verification gate, signed search cursor
pagination + facets, webhook idempotency, ops alerting interface,
session revocation/auth freshness, privacy canary leak oracle (2 real
RAG quarantine leaks fixed), Gate 0 per-source evidence pack, dry-run
index ingestion planner, consent/retention ledger interface, sandbox
invoice/GST model.

## Scorecard method v1 — frozen prospectively (2026-12-25, at `1adb852`)

Challenge accepted (Knight King's Muse): verified phases 0/65 and launch
gates 0/12 hold as exact fractions; the weighted percentages did not yet
hold as register percentages. This section is the register entry.

- **Who assigned weights:** the Muse scorecard lane, 2026-12-25, first
  recorded at `7f071b3`. Not Babbu, not Knight King, not Sim. **They were
  not frozen before first scoring.** Figures before this refresh
  (including 72.5/46.1 at `b7134da`) are internal estimates only.
- **Frozen from this refresh:** the 12 subsystem weights in the table
  above (sum 100), the phase mapping below, and these scoring rules.
  Any change to weights/mapping/rules requires a new method version,
  restatement of the prior figure under both methods, and backwards
  movement reported as backwards. No silent reweighting.
- **Scoring rules:** subsystem implemented/subsystem-verified are integer
  percents; weighted points = weight x percent / 100; totals rounded to
  one decimal. Movement credited only for code merged into canonical with
  tests actually run at a named head. Mock/sample/synthetic/dry-run/
  sandbox/provider-OFF work is discounted and capped: a subsystem cannot
  exceed 90% implemented or 70% subsystem-verified while its live
  dependency (live store, provider, corpus, counsel, device/Sim sign-off)
  is absent. Subsystem-verified requires test/axe/emulator/legal-language/
  owner evidence as applicable, named in the evidence column. Sensitivity
  is about +/-5 points; decimals are arithmetic, not precision. Gate and
  phase fractions are exact and earn no partial credit from these points.
- **Mapping to the 65 phases:** many-to-many and indicative only. Points
  do **not** map 1:1 to phases and cannot move any phase status; phase
  verification still requires requirement trace, prod-like acceptance,
  legal/language sign-off, security/entitlement evidence, real data and
  owner sign-off on a dated commit (currently 0/65).

| Subsystem | Indicative phase ranges (of 65) |
|---|---|
| App shell / routes | 1-10, 31-34 |
| Auth / identity | 1-2, 35, 40 |
| Entitlements / billing | 33, 55, 63-65 |
| Quota / AI guard | 35, 55, 62-65 |
| Search | 41-48 |
| RAG / AI grounding | 49-55, 62 |
| Admin | 1-2, 36-39 |
| i18n EN/PA/HI | 11-30 (language layer only) |
| Accessibility / performance | 31-32, all guest routes |
| Tests / CI | cross-cutting, no phase of its own |
| Deployment / ops | 34-40 |
| Data pipeline (infra only) | 41-48 (infra only, not content) |

Phases 3-30 and 56-61 (teaching/practice content) have no dedicated
infrastructure subsystem and earn no points here; that is deliberate —
content is counted separately below.

## Unit-count jump and integration record

- **Unit 786 -> 1066 -> 1232 -> 1355:** the jump is new test files merged with the
  slices they lock, not re-counting. Categories added across the
  2026-12-25 infrastructure run include observability, API rate limiting
  (incl. verified-uid identity), search adapter/route/quota/cursor,
  subscriptions/webhooks/invoice, RAG grounding/citation gate, owner
  identity/session revocation, secret guard, upload security, PWA,
  route budgets, user rights/consent, axe locks, privacy canary oracle,
  ingestion planner, Gate 0 evidence pack and scorecard denominators
  (172 unit files at `1adb852`; 181 files at `d57c6e4`, the added files
  locking the refund/credit-note, search-execution, RAG-eval and
  alerting-wiring slices). Exact per-head counts are in
  `reports/TEST-RESULTS.md`; 1066/1066 was at `b7134da`, 1232/1232 at
  `1adb852`, 1355/1355 at `d57c6e4` (manager-run, with security 7/7 and
  typecheck pass at the same head).
- **Production integration 116/116:** first production run was
  47 pass / 69 fail because guarded API routes correctly fail-closed 503
  without trusted-proxy identity and a durable shared quota store. The
  harness (`scripts/run-production-integration.mjs`) adds a loopback
  trusted proxy (strips client forwarded headers) plus a single-host
  file durable quota store behind every opt-in at once; with it,
  integration is 116/116 at `b7134da`, and direct production without the
  harness still returns 503 including with spoofed forwarded headers.
  The file store is integration-only, not a commercial backend.
  Production integration was not re-run at `1adb852` or `d57c6e4`, but
  was **re-run by the manager at `158f663`** (2026-12-25, after a
  production build pass): **116 pass / 0 fail, 29 files**, exit 0.
  Quoting 116/116 must carry its head (`158f663` current, `b7134da`
  prior) and the harness caveat above. No percentage movement is
  claimed for the re-run; tests/CI subsystem-verified stays 83% while
  emulator/rules proof and live load remain absent.
- **Emulator/rules:** the CI workflow (`.github/workflows/clpav4-quality.yml`)
  contains Firestore emulator jobs (Java 21: backup/restore drill,
  delegated-admin rules behavioural tests, auth recovery), but there is
  **no recorded green CI run at a named head** and no local Java in this
  environment, so no emulator/rules proof is claimed. Gate 6 stays open
  and rules remain undeployed.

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
