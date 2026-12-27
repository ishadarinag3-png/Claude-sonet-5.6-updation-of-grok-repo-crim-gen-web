# Infrastructure Scorecard — exact denominators

**Refresh:** 2026-12-27 IST · **Canonical:** `61a4194` ·
**Last manager-verified unit result: 3769/3769 at `098c983`** · **No manager full verification at `61a4194` is claimed**; slices since `098c983` (ops6 `032a346`, a11y next29 `dbf7a09`, perf9 `e4b0e38`) are worker-targeted only, pending manager full verify, and no `61a4194` unit/security/typecheck/build/lint/integration total is invented in this refresh · Prior manager-verified head `e081974`: unit 3731/3731 across 390 files, security 7/7, `tsc --noEmit` exit 0, build exit 0, 15 route budgets OK (historical, not a `61a4194` result); last full verification worker-run at `35a11c8` (record `b4154c0`), integration 116/116 via the documented harness (see TEST-RESULTS.md) ·
**Slices merged since `e081974` (17 commits `e081974..61a4194`): reports10 refresh at `e081974` `e30fc9f` (docs only, figures held), a11y next27 `d913546` (copy-free input purpose hints on search/url inputs; digits-only `{length} / {max}` counters via `aria-describedby` for 12 public `maxLength` fields, no new copy), perf7 `163b34d` (lazy-load release/audit/tutor/hub clients, route budgets added), a11y next28 `51d9a4a` (digits-only counters for the remaining 42 admin `maxLength` fields; all 54 `maxLength` fields now countered, no new copy; `target=_blank` audit 40/40 already `rel=noopener noreferrer`), perf8 `ecd7178` (lazy-load workflows/judgments/digests/updates/lab/precedent/search clients, route budgets), ops5 `f350fae` (fail-closed scripts residual: argv refusal, lockfile shapes, route-budget gzip bytes, load-harness malformed-input refusal, empty pilot-evidence refusal), merges to `098c983`; then, since `098c983` (5 commits): ops6 `032a346` (fail-closed CI/emulator proof shape locks: suite count floors, toolchain assertions, step/script/firebase shape locks — shape locks only, not a green CI/emulator run), a11y next29 `dbf7a09` (88 decorative lucide icons hidden from assistive tech, last table wrapped in a scroll region), perf9 `e4b0e38` (lazy-load chamber/fir/phase/courtroom/diary/explore/law/drafting/evidence clients, route budgets), merges `abc5a63` and `61a4194`.** ·
**Figures HELD, scoring refresh still owed:** Infrastructure implemented **85.9/100** and subsystem-verified **56.4/100** are **HELD** method-v1 **internal estimates scored 2026-12-26 at `b00f094`/`a42a3b9`** (85.91/56.44 unrounded), **not scored at, and never to be quoted as, current head `61a4194`**; never shorten subsystem-verified to "verified". Point-by-point scoring for the 307 commits since `b00f094` is still owed, so no movement is claimed and none is invented; test-count growth alone earns no movement under method v1. The slices since `e081974` are perf/a11y/ops hardening and docs of already-scored subsystems, so no row movement is evidenced without that per-slice audit and moving the figures would invent percentages ·
**No green CI/emulator proof** at a named head; ops6 `032a346` locks the CI/emulator proof shape fail-closed (suite count floors, toolchain assertions, step/script/firebase shape locks) but is not a recorded green CI/emulator run; the storage-rules emulator suite `24498a1` still has no local emulator proof (no Java on this host); firestore and storage rules undeployed ·
Next-slice queue: manager full verify at `61a4194` (or its successor head), a11y next30, perf next (remaining heavy routes under route budgets), durable transactional adapter / shared quota-lease wiring, Sim PA/HI review/sign-off, emulator/rules + recorded green CI proof at a named head, owner decisions (incl. the deps2 items: caret pinning, misclassified tooling to devDeps, eslint-config-next/next major, Actions SHA-pin). ·
**Branch:** `monkey/reports11` (branch only; not merged, not deployed; canonical untouched by this refresh). IBM Bob worktree remains at baseline `1bb231a` with 0 commits. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof at a named head, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No production deployment and no live-payments claim is made.

## Headline — never blended

- **Verified phases: 0/65 = 0%.** This is the headline. Implemented code
  climbing does not move it; phase verification requires requirement trace,
  prod-like acceptance, legal/language sign-off, security/entitlement
  evidence, real data and owner sign-off on a dated commit.
- **Infrastructure implemented (internal estimate, method v1 below): 85.9/100 weighted points = 85.9%.**
- **Infrastructure subsystem-verified (internal estimate, method v1 below): 56.4/100 = 56.4%.**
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

Payments and external AI remain OFF. Indexing remains OFF. Firestore and storage rules remain undeployed.
Gate 0 remains open. IBM Bob remains at `1bb231a` with 0 commits; this is Monkey work. Pilot remains separate and unintegrated.

## Category and denominator explanation — for Knight King review (added reports11, 2026-12-27)

This section explains what each scorecard category counts and why the exact
fractions stay at zero. It **adds no score and moves no figure**: implemented
85.9/100 and subsystem-verified 56.4/100 remain the HELD method-v1 internal
estimates scored 2026-12-26 at `b00f094`/`a42a3b9`, not a measurement of
current head `61a4194`. The 307 commits since `b00f094` — including perf7–perf9,
a11y next27–next29 and ops5–ops6 — have not been credited point-by-point,
once each, under method v1, so crediting them here would invent movement.

### The four denominators, never blended

| Measure | Denominator | Current value | What it counts |
|---|---|---|---|
| Verified phases | 65 phases | **0/65 = 0%** | Phases meeting the full verification bar below. Exact fraction, no partial credit. |
| Commercial launch gates | 12 frozen gates (`CLPA-LAUNCH-GATES-2026-12-25 v1`) | **0/12 = 0%** | Gates closed on the frozen list below. Exact fraction, no partial credit. |
| Infrastructure implemented | 100 weighted points (12 subsystems) | **85.9/100 HELD internal estimate**, scored 2026-12-26 at `b00f094`/`a42a3b9` | Working code in canonical, mock/sample/synthetic/dry-run/sandbox/provider-OFF work discounted and capped (see method v1). |
| Infrastructure subsystem-verified | Same 100 weighted points | **56.4/100 HELD internal estimate**, scored 2026-12-26 at `b00f094`/`a42a3b9` | Implemented plus named test/axe/emulator/legal-language/owner evidence as applicable. Never shorten to "verified". |
| Legal content | Unique judgments, by level (separate table below) | Level A **0** | Official-verified judgments only at Level A; pilot Level B/D and in-app sample counts are separate and earn no infrastructure points. |

Sensitivity of the two weighted estimates is about ±5 points; the decimals
(85.91/56.44 unrounded) are arithmetic from the frozen weights, not precision.
Weights were assigned by the Muse scorecard lane on 2026-12-25 (first recorded
at `7f071b3`), were not frozen before first scoring, and are frozen
prospectively under method v1 (2026-12-25, at `1adb852`); any reweighting
requires method v2 with restatement. Points map many-to-many and indicatively
only to the 65 phases (mapping table in method v1 below) and cannot move any
phase status.

### What each of the 12 categories counts (held row values)

Row percentages below are the held scored rows that sum to 85.91/56.44; they
are reproduced for review, not re-scored at `61a4194`.

| Category (weight) | Held impl. / subsystem-verified | Counts | Does not count |
|---|---|---|---|
| App shell / routes (10) | 86% / 54% | Routes, SEO/hreflang gating, PWA shell, trilingual error boundaries in canonical | Indexing (OFF), routes over sample/draft data as verified content |
| Auth / identity (10) | 90% / 61% | Owner identity, secret guard, CSP, session-revocation watermark/CAS/issuance interfaces, fail-closed | Live UID pin/MFA/App Check configuration or a live durable revocation adapter (absent; 90% cap applies) |
| Entitlements / billing (12) | 86% / 56% | Sandbox lifecycle, webhook idempotency, sandbox invoice/GST/refund/sequence/coordinator, dry-run renewal | Live provider, GST filing, live refund or any live payment (payments OFF) |
| Quota / AI guard (10) | 90% / 63% | Reserve/commit/release, shared-quota interfaces, rate limits, kill-switch/approval gating of the AI path | A live cross-instance store or live AI (external AI OFF; 90% cap applies) |
| Search (10) | 82% / 52% | Query parser, index adapter, signed cursor/facets, dry-run ingestion planning, offline evaluation harness | A live index or live-corpus relevance (indexing OFF, pilot unintegrated) |
| RAG / AI grounding (10) | 70% / 43% | Citation grounding/abstention, provenance binding, fail-closed answer gates, synthetic evaluation | A qualified benchmark, provider answers, or any official-verified badge (provider OFF, Level A 0) |
| Admin (6) | 90% / 56% | Delegated admin, audit hash chain, consent/retention and owner-decision register interfaces over injected stores | A live durable audit/consent store, or any owner decision actually made (all ten pending) |
| i18n EN/PA/HI (8) | 90% / 46% | EN/PA/HI draft chrome and error boundaries | Sim language sign-off (absent, so subsystem-verified stays low; legal body remains authoritative English) |
| Accessibility / performance (8) | 90% / 66% | Axe packs at named heads, keyboard patterns, route budgets, lazy-load work | Per-device/Lighthouse evidence or Sim sign-off for later slices (absent; 90% cap applies) |
| Tests / CI (6) | 99% / 85% | Unit/security/typecheck/lint/build/integration evidence at named heads | Green CI/emulator proof (absent — ops6 shape locks are not a green run); suite growth alone earns no movement |
| Deployment / ops (5) | 90% / 62% | Health, kill switches, backup drill, observability/alerting seams, fail-closed preflight composition | Live staging/monitoring/alert delivery/backup/load, or any deployment (none made) |
| Data pipeline, infra only (5) | 71% / 38% | Corpus freeze/reconciliation, Gate 0 and privacy register interfaces/validators | Source legality, privacy clearance, pilot integration or content (Gate 0 open, Level A 0) |

### Why verified phases are 0/65, gates 0/12, Level A 0 and Gate 0 open

- **Verified phases 0/65:** phase verification requires, per phase,
  requirement trace, prod-like acceptance, legal/language sign-off,
  security/entitlement evidence, real (lawful) data and owner sign-off on a
  dated commit. Implemented or subsystem-verified code satisfies none of
  that by itself, so hardening slices (perf/a11y/ops included) move no phase
  into "verified"; the distribution remains implemented-unverified 2/65,
  partial 53/65, placeholder/sample/infrastructure 6/65, blocked 3/65,
  not implemented 1/65.
- **Commercial launch gates 0/12:** each frozen gate closes only on its named
  live/owner/counsel evidence (frozen list below) and earns no partial
  credit. Every gate still lacks that evidence: Gate 0 counsel, Level A
  matching/integration, privacy disposition, live durable store, live shared
  quota/lease, emulator-green CI plus owner rules decision, live owner
  identity, live subscription lifecycle, pricing/conduct decisions, qualified
  RAG benchmark, PA/HI device QA plus Sim sign-off, and staging/monitoring/
  backup/load plus owner release.
- **Level A 0:** Level A means an official-copy-matched, official-verified
  judgment record. No such record exists; synthetic manifests, Level B pilot
  records (10,731 live pilot, separate and unintegrated) and in-app
  sample/draft records (25) can never be relabelled Level A, and only
  Level A may carry an official-verified badge.
- **Gate 0 open:** Gate 0 is source legality/privacy/counsel clearance for
  judgment data (12 registered sources, none cleared). Register/validator
  interfaces prove process shape only; without complete per-source evidence
  plus counsel and owner/Sim sign-off, no source is cleared, bulk/commercial
  ingestion stays blocked, and no coverage or launch claim follows.

## Implemented subsystems (denominator: 100 weighted points)

Weights are frozen from the 2026-12-25 scorecard at `7f071b3` so movement
is comparable. Implemented = working code in canonical, mocks/sample data
discounted. Verified = implemented plus test/axe/emulator/legal-language/
owner evidence as applicable. Sensitivity is about ±5 points; gate facts
are exact.

| Subsystem | Weight | Implemented | Verified | Weighted impl. | Weighted ver. | Evidence / remaining gap |
|---|---:|---:|---:|---:|---:|---|
| App shell / routes | 10 | 86% | 54% | 8.60 | 5.40 | Owner-gated SEO/hreflang, PWA offline shell (legal content not cached), trilingual error boundaries; indexing OFF, many routes over sample/draft data |
| Auth / identity | 10 | 90% | 61% | 9.00 | 6.10 | Owner identity, secret guard, CSP, user-rights, verified-uid rate limit, session-revocation watermark + auth freshness (fail-closed), durable session-revocation watermark persistence via injected CAS store (`cc26d5d`), audited session-revocation issuance service (`4c4909f`, credited once here, not again in admin/ops), owner UID pin hardening with MFA/App Check assurance model (`0ce2fcb`, credited once here), async session-revocation service, fail-closed (`cb25f95`, credited once here following the watermark/CAS/issuance credits above, not again in admin/ops; interface over injected dependencies, no live durable revocation adapter or call-site wiring proven — implemented now at the 90% method-v1 cap while that live dependency is absent, so no further implemented movement in this row until it exists), session-revocation service wired into the registry seam fail-closed (`7b5eae6`, credited once here, not again in admin/ops; implemented held at the 90% cap, subsystem-verified +1 for the wiring evidence, live durable revocation adapter still absent); live UID pin/MFA/App Check configuration and live durable revocation adapter still unproven, rules undeployed |
| Entitlements / billing | 12 | 86% | 56% | 10.32 | 6.72 | Durable adapter, sandbox lifecycle, webhook idempotency/replay quarantine, sandbox invoice/GST model (liveIssuance:false), sandbox refund/credit-note model with GST reversal and idempotency, sandbox invoice/credit-note sequence allocation via CAS durable-store interface, sandbox billing coordinator composing lifecycle/invoice/sequence/refund/webhook idempotency (live mode refused, liveIssuance:false), durable billing-coordinator state persistence (CAS, checksum, fail-closed, `a7e7c7f`), end-to-end sandbox billing scenario harness across restarts (`937a2c6`) incl. replay-after-cancel `previewAccess` bug fix (credited once here), sandbox subscription renewal/expiry planner, dry-run only (`00dab7a`), sandbox renewal executor, dry-run (`4460676`) (both credited once here), renewal scheduler dry-run batch tick, preview only (`4356b33`), renewal tick counts-only audit + CAS checkpoint, dry-run only, replayed tick cannot double-apply (`f03ae3c`) (both credited once here, not again in admin/ops; nothing wired to a live scheduler, no dunning/grace policy invented); no live provider/GST filing/live refund, payments OFF |
| Quota / AI guard | 10 | 90% | 63% | 9.00 | 6.30 | Reserve/commit/release, shared quota, file durable quota store, trusted-proxy production harness, verified-uid rate limit, upload refusal, owner live approval gating the actual Gemini call path (`1b4261a`) and `CLPA_KILL_EXTERNAL_AI` wired into the AI call path fail-closed (`363e905`) (both credited once here; implemented now at the 90% method-v1 cap while live AI is absent — no further implemented movement in this row until the live dependency exists); no live cross-instance store, AI OFF |
| Search | 10 | 82% | 52% | 8.20 | 5.20 | Query parser, index adapter, fail-closed API + plan quota, signed cursor pagination/facets, dry-run ingestion planner (Level D tombstone/reject), boolean/phrase/citation execution fixes (punctuation, PA/HI terms, citation-exact, NEAR prefix), index-ingestion plan applier interface (injected writer, checkpoint/resume, dry-run zero writes), durable CAS ledger/checkpoint store for the applier (injected store, fail-closed), counts-only snapshot manifest + fail-closed rollback decision (dry-run, rollbackPerformed always false), fail-closed dry-run index pipeline coordinator composing snapshot/applier/ledger/alerting (live mode refused, zero writes), offline frozen-set relevance evaluation harness (`f82bd42`, credited once here, not again in tests/CI or RAG), atomic per-batch index apply orchestration, dry-run/simulated only (`19c6a65`), pipeline simulated apply delegated to that atomic orchestration (`04609d7`) (both credited once here, not again in data pipeline/ops), fail-closed search evaluation release gate, owner thresholds only, no defaults (`a9d8d84`, credited once here, not again in tests/CI or RAG), privacy-disposition eligibility gating of dry-run index ingestion — only cleared-for-Level-B (four-eyes) items plan, all other/unknown/corrupt dispositions reject or tombstone, Level B cap, counts-only reasons (`0d45498`, credited once here, not again in data pipeline; composition over the existing planner, no caller wiring to hold-out corpus yet), fail-closed snapshot restore dry-run planner composing manifest verification + rollback decision into a counts-only restore plan, hash-only identity, dry-run only (`f771155`, credited once here, not again in deployment/ops — its staging-readiness wiring is credited once there); pilot not integrated, no live index, indexing OFF, cursor inert without secret, frozen set/gate is not live-corpus relevance proof and closes no launch gate; corpus embedding de-duplication/abort-isolation/incomplete-not-cached (`c27f7b0`), internal 30s timeout bounding shared corpus embedding computation (`2561494`) and timeout-504/incomplete-502 provider-failure classification (`70c041c`) credited once here, not again in quota/AI guard or RAG (BUG-002/003 residual: shared embedding abort/dedupe/timeout now done; per-instance cache plus shared store still open, not closed); provider OFF, no live-corpus embedding proof |
| RAG / AI grounding | 10 | 70% | 43% | 7.00 | 4.30 | Citation grounding/abstention, citation verification gate over retrieved chunks, privacy canary oracle (2 quarantine leaks found+fixed), synthetic benchmark harness, deterministic offline synthetic RAG evaluation runner (not a qualified benchmark), fail-closed answer/abstain policy gate with language grounding (`41b5d25`, credited once here; its alerting is credited once in deployment/ops, not here), fail-closed RAG evaluation release gate, owner thresholds only, no defaults (`09e8c28`, credited once here, not again in tests/CI or search), provenance binding of retrieved chunks to exactly one corpus-freeze manifest entry (hash + offset slice, Level D always rejected, counts/reason-codes only, `fffc925`), composed fail-closed answer gate running provenance, citation verification and answer/abstain policy in order (`078d386`) (both credited once here; interface-grade composition, no route wiring, synthetic manifest can never allow an official-verified badge); grounding source sanitisation with false "Verified" claim removed (`08b80f7`), empty tutor/analyze-doc provider text alerted 502 not 200 pseudo-answer (`db8f2f0`), and empty deep-research/semantic provider payloads alerted 502 with stable code incl. poll completed-empty (`10d4110`) credited once here as grounding/AI-answer honesty, not again in search or quota/AI guard (their alerting earns no second credit in deployment/ops); async fail-closed answer-gate service with counts-only alerting (`df10627`, credited once here, not again in deployment/ops; interface-grade service over injected dependencies, no loaders/route wiring yet, provider OFF); provider OFF, no qualified set/frozen-corpus run — "gate"/"oracle" names close no launch gate, and removing a false verified claim creates no Level A/official-verified record (Level A 0) |
| Admin | 6 | 90% | 56% | 5.40 | 3.36 | Delegated-admin split, audit hash chain wired, durable CAS persistence interface for the audit hash chain (`73241d5`) composed into governance wiring fail-closed (`219fd53`) (both credited once here; interface/injected backend, no live durable audit store proven), consent/retention ledger interface (dry-run eligibility, deletionPerformed:false), fail-closed consent purpose vocabulary mapping (dry-run), durable CAS persistence interface for the consent/retention ledger (injected store, checksum + hash-chain verification, fail-closed, `051c0ae`), async consent service over the vocabulary gate + CAS ledger (counts/status-only, deletionPerformed always false, `5932f58`) (both credited once here; interface/injected backend, no live durable consent store proven, no route/UI wiring); owner decision register interface seeding the ten owed owner-retained decisions, all pending, declared options only, recording closes no gate (`9631098`), plus durable CAS persistence interface for that register — injected backend, SHA-256 checksum verified on load, stale writes fail closed, monotonic recorded-decision preservation, seeded all-pending default fabricates no decision (`f91aa63`) (both credited once here as governance, not again in deployment/ops; interface/injected backend, no live durable store proven, no owner decision actually made — all ten remain pending), async owner-decisions service over that register + CAS persistence, injected persistence only, no default/fallback store, requireDurable fail-closed (`05f9b9b`, credited once here following the register/CAS credits above, not again in deployment/ops; interface only, no live backend or route wiring, still no owner decision made), async audit-log service over CAS persistence, fail-closed (`b87f0d4`, credited once here following the audit CAS/governance credits above, not again in deployment/ops; interface only, no live backend and no call-site wiring proven — implemented now at the 90% method-v1 cap while the live durable audit store is absent, so no further implemented movement in this row until that live dependency exists); consent service hardened to require an injected store with requireDurable fail-closed and no fallback ledger (`5eed75f`, credited once here, not again in deployment/ops; interface/injected backend, no live durable consent store proven — implemented held at the 90% cap, subsystem-verified +1); rules undeployed, consent vocabulary owner decision still owed (default table has zero exact mappings, so recording stays blocked for user_rights purposes) |
| i18n EN/PA/HI | 8 | 90% | 46% | 7.20 | 3.68 | Guest chrome, home hero/cards, SEO and error-boundary EN/PA/HI drafts; deep-research step/status chrome localised EN/PA/HI (`64f2282`, credited once here, not again in RAG/quota-AI guard; PA/HI are drafts for Sim review, **not approved**, residual tab chrome remains English, legal body authoritative English) — this closes the step-chrome part of Sim's 2026-12-26 flag (deep-research steps English-only) as draft implementation only, so implemented moves and subsystem-verified is held: no language sign-off evidence exists for these drafts; deep-research residual form/memo/error chrome localised EN/PA/HI (`7561081`) and judgments-archive header/toolbar chrome localised EN/PA/HI (`1cc8da0`) (both credited once here, not again in RAG/search/app-shell; PA/HI are Sim drafts, **not approved**, legal body authoritative English, residual chrome elsewhere remains) — draft implementation moves, subsystem-verified held for the same reason; judgments advanced drawer labels/placeholders/presets localised EN/PA/HI (`0567d0c`) and judgments results list chrome localised EN/PA/HI (`41382f8`) (both credited once here, not again in search/app-shell; PA/HI are Sim drafts, **not approved**, legal body authoritative English, residual chrome elsewhere remains) — draft implementation moves (+2 per surface, as before), subsystem-verified held for the same reason; judgment-detail page chrome localised EN/PA/HI (`033da3d`), settings page chrome localised PA/HI drafts (`f138a22`) and notebook page chrome localised EN/PA/HI (`4408bcd`) (all three credited once here, not again in search/app-shell; PA/HI are Sim drafts, **not approved**, legal body authoritative English, residual chrome elsewhere remains) — draft implementation moves to the 90% method-v1 cap (no further implemented movement in this row while Sim sign-off is absent), subsystem-verified held at 46% for the same reason; precedent inspector panel chrome localised EN/PA/HI (`2eb04e7`), public court status desk chrome localised EN/PA/HI (`c59bbaf`) and read-aloud control chrome localised EN/PA/HI (`4888ebe`) (all three credited once here, not again in search/app-shell/accessibility; PA/HI are Sim drafts, **not approved** — implemented held at the 90% cap and subsystem-verified held at 46%, no language sign-off evidence); Sim naturalness sign-off still owed |
| Accessibility / performance | 8 | 90% | 66% | 7.20 | 5.28 | Axe 0 violations/60 EN-PA-HI combos rerun at c44a264, interactive keyboard patterns, 11 routes budget-gated; disclosure toggles expose aria-expanded/controls in academic companion panels (`d74fe24`), judgment report/FIR glossary/diary add-matter (`45f66b5`) and connector desk/report-error/course briefing (`06ffbe3`) (all three credited once here as one discounted group, not again in app-shell/i18n; unit-test evidence at `46139cd`, no axe rerun or per-device evidence for these toggles, so movement is a single point each way); disclosure toggles expose aria-controls in judgment verification/precedent evidence/legal-update audit (`022181d`), chamber workspace tabs wired to labelled tabpanels (`3365ee4`) and AI chamber tabs wired to labelled tabpanels (`fc11048`) (all three credited once here as one discounted group, not again in app-shell/i18n; unit-test evidence, no axe rerun or per-device evidence — implemented 89->90% stopping at the cap, subsystem-verified 65->66%); per-device/Lighthouse/Sim sign-off owed |
| Tests / CI | 6 | 99% | 85% | 5.94 | 5.10 | Unit 2298/2298 + typecheck (tsc) pass, manager-run at `a42a3b9` (security not separately evidenced at `a42a3b9`); full verification worker-run at `6e2bc26` (evidence `baa42b6`, merged canonical `b00f094`): unit 2285/2285, security 7/7, tsc pass, full lint pass, production build exit 0 (73/73), production integration 116/116 via harness, all exit 0 — but production build/integration were still NOT run at `a42a3b9` (`6e2bc26` is three merges behind it), `node_modules` was symlinked from the canonical tree, standalone tracing completeness NOT proven (integration server ran against the full canonical dependency tree) — unqualified evidence still needs a real-`node_modules` checkout/CI; this supersedes the stale build-last-`37966a2`/integration-last-`7c10738` currency statements; production harness symlinked-worktree preflight (`07443eb`) credited once here; fail-closed CI/emulator evidence-record validator (`b423773`, credited once here earlier; interface only — validates shape/consistency of an injected record, creates no proof, contacts neither GitHub nor any emulator, authenticity remains the caller's responsibility); implemented held at 99% (100% would be false while green CI/emulator and unqualified real-`node_modules` evidence are absent) and subsystem-verified held at 85% this refresh: method v1 credits movement only for code merged into canonical with tests actually run at a named head, and test-count/evidence-currency growth alone earns no movement — the `6e2bc26` full verification is docs-recorded evidence (`baa42b6`/`b00f094`, no code slice), it is not at the scoring head `a42a3b9` (build/integration still NOT run there), and it removes none of the named gaps already discounted in the 85% (symlinked `node_modules`, standalone tracing not proven, no green CI/emulator proof), so no tests/CI movement is justified, consistent with prior refreshes holding on restored build evidence and suite growth (2266->2298); CI hardened with fail-closed emulator proof checks (explicit Java absence failure, rules suite must exist with pass>0/fail=0/skipped=0, seed/restore markers, timeouts, least-privilege permissions) but no recorded green CI run at a named head and no local Java — emulator/rules gate stays open, no proof claimed, rules undeployed; online advisory/live load missing |
| Deployment / ops | 5 | 90% | 62% | 4.50 | 3.10 | Health, staging/kill switches, backup drill, observability wired, ops alerting now wired fail-closed to call sites: health/API error paths, quota-store failure, auth-failure spike, webhook failure + signature-rejection spike, search failure, AI provider + RAG gate failure, index-apply partial-failure/validation alerting seam, RAG answer/abstain policy-gate ops alerting (`eb7d0b3`, alerting credited once here, not again in RAG), fail-closed release/staging preflight composition, dry-run only (`2ed6468`, credited once here), mode hardening — owner live approval required for external AI and staging kill switches must be present strict booleans (`f329e55`; its AI-approval config credited once here, the Gemini call-path gate itself credited once in quota/AI guard), payments/uploads/search kill switches wired into call paths fail-closed (`9d53433`, credited once here, not again in entitlements/quota/search), evaluation gates composed into release preflight — optional synthetic RAG/search reports run through the existing gates, absent report/thresholds can never claim a pass, qualifiedBenchmark/launchReady stay false (`63e748b`), plus owner eval-threshold config validation interface — strict fail-closed boundary requiring an owner-approval reference, no defaults chosen (`482d65b`; wired into preflight by `623fa0a` below) (both credited once here as release/eval governance, not again in search/RAG/tests-CI) (all provider OFF/no-send, counts-only, no double-alert); no live staging/monitoring/alert delivery/backup/load, preflight is not a release, validated owner eval-threshold config wired into release preflight — usable config feeds the existing search/RAG eval gates, unusable/missing-approval config fails both gates closed counts-only, no defaults, no owner values chosen (`623fa0a`), owner decision register wired into release preflight as an optional fail-closed input — absent input leaves output unchanged, pending/deferred owed decisions block, malformed input fails closed, all-decided passes that check alone while launchGateClosed stays false (`a54408b`), and the CI/emulator evidence validator wired into staging readiness as an optional input — supplied record shape/consistency-checked only, creates no proof (`0d83eec`) (all three credited once here as release/staging governance wiring, not again in admin/search/RAG/tests-CI; interface-grade composition of existing interfaces, no owner threshold values or decisions supplied, no CI/emulator record supplied), Gate 0 register validator wired into release preflight as an optional fail-closed input — absent input leaves output unchanged, malformed/invalid fails closed, valid not-cleared blocks gate0-open, even all-cleared-claimed stays blocked-owner validator-only with gate0Closed/launchReady false (`b1e3f6e`), and snapshot restore dry-run planner wired into staging readiness as an optional fail-closed input (`3a8a870`) (both credited once here as release/staging wiring, not again in data pipeline/search; optional-input composition only, no Gate 0 record supplied or cleared, no restore performed), async owner-decisions preflight loader composition, fail-closed (`1b9ebce`, credited once here as release/preflight composition, not again in admin — the register/CAS/service credits stay in admin; interface composition only, no live backend, no owner decision supplied or made — implemented now at the 90% method-v1 cap while live staging/monitoring is absent, so no further implemented movement in this row until that live dependency exists), async Gate 0 register preflight loader composition, fail-closed (`acbdace`) and async release-preflight composition loading owner decisions + Gate 0 register fail-closed (`cebb4cb`) (both credited once here as release/preflight composition, not again in admin/data pipeline — the register/validator credits stay there; interface composition of existing interfaces, no live backend, no owner decision or Gate 0 record supplied, cleared or made, Gate 0 stays open and launchReady stays false; implemented held at the 90% cap, subsystem-verified movement discounted to a single point for the pair), ops-alert classification of RAG gate service loader codes (`d74dc42`), Gate 0 register service codes (`36312bd`), privacy disposition service codes (`9b948bf`) and owner-decisions service codes (`623153f`) (all four credited once here as one discounted alerting-classification group, not again in RAG/data pipeline/admin; classification only, no live alert delivery proven — implemented held at the 90% cap, subsystem-verified +1 for the group), ops-alert classification of session-revocation service codes (`171f066`, credited once here, not again in auth/identity; classification only, no live alert delivery proven — implemented held at the 90% cap, subsystem-verified +1) |
| Data pipeline (infra only) | 5 | 71% | 38% | 3.55 | 1.90 | Corpus freeze/reconciliation/read-only view synthetic, corpus reconciliation manifest verifier (synthetic, counts-only, `3803242`, credited once here, not again in search), fail-closed on conflicting canonical hash for the same caseId (`d8c95b0`, credited once here), Gate 0 register template + per-source evidence pack (12 sources, statuses unchanged, none cleared), privacy hold-out disposition register interface (opaque ids, four-eyes, Level B cap, `c2dcac9`, credited once here, not again in admin; interface only — no hold-out actually dispositioned by this slice), durable CAS persistence interface for that register — injected backend, SHA-256 checksum verified on load, stale writes fail closed, monotonic no-deletion saves, counts/status-only (`8f34143`, credited once here, not again in admin/search; interface/injected backend, no live durable store proven, no hold-out actually dispositioned), async privacy-disposition service over that register + CAS persistence with bounded retry (`bce2f91`, credited once here following the register/CAS credits above, not again in admin/search; interface grade, no live durable store proven, no hold-out actually dispositioned), fail-closed Gate 0 source-register validator interface — strict shape, complete evidence plus counsel and owner/Sim sign-off references required before any Cleared claim can validate, gate0Closed/launchReady literally false (`0a84fad`, credited once here following the Gate 0 register/evidence-pack credit above, not again in deployment/ops — its preflight wiring is credited once there; creates no clearance, contacts nothing, no source cleared); durable CAS persistence interface for the Gate 0 source register — injected backend, checksum/stale-write fail-closed (`307b61a`, credited once here following the Gate 0 validator credit above, not again in admin/deployment-ops; interface/injected backend, no live durable store proven, no source cleared); async Gate 0 register service over CAS persistence, fail-closed, counts-only (`cf88796`, credited once here following the Gate 0 register/validator/CAS credits above, not again in admin/deployment-ops — its ops-alert classification `36312bd` is credited once in deployment/ops; interface/injected backend, no live durable store proven, no source cleared, Gate 0 stays open); Gate 0 open, Level A 0, not integrated, verifier/register prove consistency/process only, not legality/privacy/Level A |
| **Total** | **100** |  |  | **85.91** | **56.44** | Rounded: **85.9% implemented, 56.4% subsystem-verified** (internal estimates, method v1) |

Movement since `9b6430e` (85.9/100 implemented, 56.4/100
subsystem-verified, internal estimates under frozen method v1):
**none claimed — every row held, scoring refresh still owed.**
Canonical has advanced to `5fa0c05` (8 commits since `9b6430e`;
203 since the `b00f094` scoring head). The merged slices are listed
in the header: a11y next15 button-type guard `8369509` (414 buttons
all explicit type, 0 risky), full-verification record at `6b7a03f`
`587549c` (docs only), apiroutes5 residual audit `a32d21b` (webhook
safeAlert recursion fixed, zod issue echo capped, courtroom strict
schemas, generic billing 500s; payments hard-disabled verified).
Why each row is held: accessibility/performance remains at its
method-v1 implemented cap with device/axe/Sim sign-off still absent,
so the next15 guard earns no implemented movement and
subsystem-verified has no new axe/device/language evidence; tests/CI
held — suite growth 3450 -> 3461 and the worker full verification at
`6b7a03f` (integration 116/116 via harness, not at `5fa0c05`) earn no
movement under method v1, and there is still no green CI/emulator
proof at a named head; apiroutes5 is residual hardening of
already-scored API/billing subsystems, and crediting points per
slice without the owed point-by-point audit of all 203 commits since
`b00f094` would double-count hardening already discounted in those
rows. Manager-verified at `5fa0c05`: unit 3461/3461 across 356
files, security 7/7, typecheck (`tsc`) exit 0; build/lint/integration
NOT claimed for `5fa0c05` (last full verification worker-run at
`6b7a03f`: unit 3450/3450, security 7/7, tsc/lint/build exit 0,
integration 116/116 via harness). No launch gate closed (0/12) and
verified phases remain 0/65. Content counts unchanged and separate
(sourced in this repo's prior reports, not re-measured this
refresh): Level A 0, live pilot Level B 10,731 / Level D 216,
in-app sample/draft 25; pilot separate and unintegrated.
Payments/external AI OFF, indexing OFF, firestore and storage
rules undeployed, Bob at `1bb231a` with 0 commits. Owner decisions
pending (all ten, none made; see
`reports/OWNER-DECISION-PACK-2026-12-25.md`).

Movement since `567de2b` (85.9/100 implemented, 56.4/100
subsystem-verified, internal estimates under frozen method v1):
**none claimed — every row held, scoring refresh still owed.**
Canonical has advanced to `9b6430e` (26 commits since `567de2b`;
195 since the `b00f094` scoring head). The merged slices are listed
in the header: a11y next11 `d73ed19` (33 label/name), next12
`c18a194` (62 `th scope`), next13 `5436c80` (14 table accessible
names, 2 English-only labels flagged for Sim PA/HI), next14
`db16ece` (heading structure), plus the earlier a11y tabpanel/
disclosure/admin-label slices (`cb34ffd`, `8588920`, `81e2c0b`),
fail-closed API routes `599427a`, test mock isolation `ee2eec7`,
the storage-rules emulator suite + CI `24498a1`, the
full-verification record `79a425a` (docs only) and the integration
401-before-validation fix `f3e87a8`. Why each row is held:
accessibility/performance is already at the 90% implemented
method-v1 cap while device/axe/Sim sign-off remains absent, so the
next11–next14 fixes earn no implemented movement and
subsystem-verified has no new axe/device/language evidence (the 2
English-only labels in next13 are flagged for Sim PA/HI, not
approved); tests/CI held at 99/85 — suite growth 3350 -> 3450 and
the restored integration 116/116 (worker-run for `f3e87a8` on its
base `c8936f7`, not at `9b6430e`) earn no movement under method v1,
and the storage-rules emulator suite `24498a1` has no local
emulator proof (no Java) and no green CI run at a named head, so
the emulator/rules gap discounted in the 85% remains; every other
row received no newly evidenced capability in this window, and
crediting points per slice without the owed point-by-point audit
of all 195 commits since `b00f094` would double-count hardening
already discounted in those rows. Manager-verified at `9b6430e`:
unit 3450/3450 across 354 files, security 7/7, typecheck (`tsc`)
exit 0; build/lint/integration NOT claimed for `9b6430e` (last
build + integration 116/116 for `f3e87a8` on base `c8936f7`, last
lint at `9db83f9`). No launch gate closed (0/12) and verified
phases remain 0/65. Content counts unchanged and separate
(sourced in this repo's prior reports, not re-measured this
refresh): Level A 0, live pilot Level B 10,731 / Level D 216,
in-app sample/draft 25; pilot separate and unintegrated.
Payments/external AI OFF, indexing OFF, firestore and storage
rules undeployed, Bob at `1bb231a` with 0 commits. Owner decisions
pending (all ten, none made): Gate 0 counsel, Level A
official-copy access, privacy review ownership, pricing/conduct/
tax/consumer policy, owner UID pin/custom claim, firestore rules
deployment, staging environment, backup storage, IBM Bob route,
Knight King repository access (see
`reports/OWNER-DECISION-PACK-2026-12-25.md`).

Movement since `085af5c` (85.9/100 implemented, 56.4/100
subsystem-verified, internal estimates under frozen method v1):
**none claimed — every row held, scoring refresh still owed.**
Canonical has advanced to `567de2b` (58 commits since `085af5c`;
169 since the `b00f094` scoring head). The merged slices are listed
in the header: billing/health/search routes `3fac2e9`,
design/i18n/navigation registries `f22b091`, firestore/storage
rules `703c86b`, scripts `88f45ae`, remaining API routes `dd0809c`,
plus the earlier fail-closed sweeps (`cdbefd5`, `6ace6b9`,
`26eb514`, `c6c368e`, `23ff2c9`, `4157c11`, `1db7643`, `6dd410c`,
`892405a`, `5fed757`, `ca8ae5c`, `a6264f7`, `15e3169`, `74a2119`,
`2bebb58`, `c3128b2`, `9e55e71`, `6ab119b`, `36d40cf`, `3d1eef1`)
and education Hindi staging `f568f3b`/`161dd31` (content, verified
0, no infrastructure points). Why each row is held: auth, quota/AI
guard, admin, i18n, accessibility/performance and deployment/ops
are already at the 90% implemented method-v1 cap while their live
dependencies (live identity config, live AI, live durable stores,
Sim language sign-off, device/axe proof, live staging/monitoring)
remain absent, so implemented cannot move and subsystem-verified
has no new sign-off/emulator/device evidence; app shell (86/54),
entitlements/billing (86/56), search (82/52), RAG (70/43) and data
pipeline (71/38) received residual fail-closed hardening of
already-scored capability, not a newly evidenced capability, and
crediting points per sweep without the owed point-by-point audit
of all 169 commits since `b00f094` would double-count hardening
already discounted in those rows; tests/CI held at 99/85 (suite
growth 2868 -> 3350 earns no movement; build/lint/integration not
run at `567de2b`, no green CI/emulator proof, emulator NOT run —
no Java). Rules: `703c86b` adds deny-all `storage.rules` and
fail-closed firestore plans/citation-alert rules, all
**undeployed**; undeployed rules close no gate and earn no
verified movement without emulator proof. Manager-verified at
`567de2b`: unit 3350/3350 across 345 files, security 7/7,
typecheck exit 0. No launch gate closed (0/12) and verified phases
remain 0/65. Content counts unchanged and separate (sourced in
this repo's prior reports, not re-measured this refresh): Level A
0, live pilot Level B 10,731 / Level D 216, in-app sample/draft
25; pilot separate and unintegrated; statutes 18/18 Hindi staged,
verified 0. Payments/external AI OFF, indexing OFF, firestore and
storage rules undeployed, Bob at `1bb231a` with 0 commits. Owner
decisions pending (all ten, none made): Gate 0 counsel, Level A
official-copy access, privacy review ownership, pricing/conduct/
tax/consumer policy, owner UID pin/custom claim, firestore rules
deployment, staging environment, backup storage, IBM Bob route,
Knight King repository access (see
`reports/OWNER-DECISION-PACK-2026-12-25.md`).

Movement since `b00f094` (85.9/100 implemented, 56.4/100
subsystem-verified, internal estimates under frozen method v1):
**none claimed — figures held, scoring refresh owed.** Canonical has
advanced to `085af5c`; slices merged this run were renewal/billing `57b46a9`, search-adapter/ledger `af496af`,
ops-health/staging/observability/ai-guard `61ed956`,
env/gemini/payment/plans `67461b5`, release-preflight `f3e264e`,
ops-alerting/observability/client-ip `ee62212`, restrictive-only
inheritance `dd6f0b7`, backup/ci/privacy/owner `87d3c0c`,
upload/request-body `38d232c`, owner-uid/content-type `dceacac`,
search-pagination/grouped/eval `edfd3fc`, rag-gate/citation/embeddings
`c740340`, semantic-dimension `cd004d9`,
corpus-freeze/persistence/consent `0baa740`,
and further intermediate merges also landed between `b00f094` and
`085af5c`. Those slices have not been credited point-by-point, once
each in one row, discounted for sandbox/interface/provider-OFF work
and checked against the method v1 caps (90% implemented / 70%
subsystem-verified while the live dependency is absent; auth, quota/AI
guard, admin, i18n, accessibility/performance and deployment/ops are
already at the 90% implemented cap). Until that per-slice scoring is
done with evidence, any new implemented/subsystem-verified figure
would be invented, so the totals below stay at 85.91/56.44
(85.9/56.4 rounded) and must be read as the `b00f094`-scored internal
estimates, not as a fresh `085af5c` measurement. Manager-verified at
`085af5c`: unit 2868/2868 across 320 files, security 7/7, typecheck
exit 0; build/lint/integration NOT run this run and not claimed for
`085af5c` (last full verification at `6e2bc26`, with the symlinked
`node_modules`/standalone-tracing caveats in the header). Tests/CI
held at 99%/85%: suite growth earns no movement under method v1 while
build/integration are not current-head results and there is no green
CI/emulator proof. No launch gate closed (0/12) and verified phases
remain 0/65 — fail-closed hardening slices close none of Gate 0,
Level A, privacy disposition, live store/quota, rules emulator-green,
owner live config, live billing, pricing/conduct, qualified benchmark,
device/Sim sign-off or staging/owner release. Content counts unchanged
and separate: Level A 0, live pilot Level B 10,731 / Level D 216,
in-app 25; pilot separate and unintegrated. Payments/external AI OFF,
indexing OFF, rules undeployed, Bob at `1bb231a` with 0 commits.

Movement since `46139cd` (85.8/100 implemented, 56.3/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the eight slices merged into canonical by `a42a3b9` (the scorecard
docs merge `60c5c10`/`b581b24` earns no points), each credited once and
discounted under the method v1 caps (90% implemented / 70%
subsystem-verified while the live dependency is absent; i18n, admin and
deployment/ops are at the 90% implemented cap and earn no further
implemented movement until their live dependencies exist): precedent
inspector panel chrome (`2eb04e7`), public court status desk chrome
(`c59bbaf`) and read-aloud control chrome (`4888ebe`) localised EN/PA/HI
(i18n implemented held at the 90% cap, subsystem-verified held at 46%;
all three credited once here, not again in search/app-shell/accessibility;
PA/HI are Sim drafts, not approved, Sim review still owed, legal body
stays authoritative English — draft implementation at cap earns no
movement and verified does not move without language sign-off);
disclosure-toggle aria-controls (`022181d`), chamber workspace tabs
wired to labelled tabpanels (`3365ee4`) and AI chamber tabs wired to
labelled tabpanels (`fc11048`) (accessibility/performance 89->90%
implemented stopping at the cap, 65->66% subsystem-verified as one
discounted group; all three credited once here, not again in
app-shell/i18n; unit-test evidence, no axe rerun or per-device evidence);
consent service requiring an injected store with requireDurable
fail-closed and no fallback ledger (`5eed75f`) (admin implemented held at
the 90% cap, 55->56% subsystem-verified; credited once here following
the consent vocabulary/CAS/service credits in admin, not again in
deployment/ops; interface/injected backend, no live durable consent
store proven); ops-alert classification of session-revocation service
codes (`171f066`) (deployment/ops implemented held at the 90% cap,
61->62% subsystem-verified; credited once here, not again in
auth/identity; classification only, no live alert delivery proven).
Tests/CI held at 99%/85%: manager-run at `a42a3b9` unit 2298/2298 and
typecheck (tsc) pass (security not separately evidenced at `a42a3b9`);
full verification at `6e2bc26` (evidence `baa42b6`, merged canonical
`b00f094`, docs only, earns no points) ran unit 2285/2285, security 7/7,
tsc, full lint, production build exit 0 (73/73) and production
integration 116/116 via harness, all exit 0, superseding the stale
build-last-`37966a2`/integration-last-`7c10738` currency statements —
but build/integration were still NOT run at `a42a3b9`, `node_modules`
was symlinked from the canonical tree, standalone tracing completeness
is not proven, and there is no green CI/emulator proof. Under method v1
(movement only for code merged into canonical with tests at a named
head; evidence-currency/test-count growth alone earns none, and no
named gap was removed) this justifies no tests/CI movement, consistent
with prior refreshes; totals below are unchanged by this correction. Arithmetic: implemented 85.83 + 0.08
(accessibility: 8 x 1%, to cap) + 0.00 (i18n/admin/ops at cap, tests/CI
held) = 85.91 -> 85.9; subsystem-verified 56.25 + 0.08 (accessibility:
8 x 1%) + 0.06 (admin: 6 x 1%) + 0.05 (ops: 5 x 1%) + 0.00 (i18n held,
drafts unapproved; tests/CI held) = 56.44 -> 56.4. Sensitivity remains
about +/-5 points; decimals are arithmetic, not precision. No launch
gate closed: Gate 0, Level A, privacy disposition, live store/quota,
rules emulator-green, owner live config, live billing, pricing/conduct,
qualified benchmark, device/Sim sign-off and staging/owner release all
remain open (0/12) — draft PA/HI chrome awaiting Sim review, tab/disclosure
wiring without axe/device proof, a consent interface with no live store,
and ops-alert classification with no live delivery close none of them.
Verified phases remain 0/65. Content counts unchanged and separate:
Level A 0, live pilot Level B 10,731 / Level D 216, in-app 25; pilot
separate and unintegrated. Payments/external AI OFF, indexing OFF, rules
undeployed, Bob at `1bb231a` with 0 commits.

Movement since `05376e7` (85.5/100 implemented, 56.1/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the eleven slices merged into canonical by `46139cd` (the
scorecard/reviewability docs merges `99f79b7`/`017883e` earn no points),
each credited once and discounted as interface/draft/classification work
under the method v1 caps (90% implemented / 70% subsystem-verified while
the live dependency is absent; i18n and deployment/ops are at the 90%
implemented cap and earn no further implemented movement until their live
dependencies exist): judgment-detail chrome localised EN/PA/HI
(`033da3d`), settings chrome localised PA/HI drafts (`f138a22`) and
notebook chrome localised EN/PA/HI (`4408bcd`) (i18n 88->90% implemented,
stopping at the cap, subsystem-verified held at 46%; all three credited
once here, not again in search/app-shell; PA/HI are Sim drafts, not
approved, Sim review still owed, legal body stays authoritative English
and residual chrome elsewhere remains — draft implementation moves,
verified does not, because no language sign-off evidence exists for these
drafts); disclosure-toggle aria-expanded/controls in academic companion
panels (`d74fe24`), judgment report/FIR glossary/diary add-matter
(`45f66b5`) and connector desk/report-error/course briefing (`06ffbe3`)
(accessibility/performance 88->89% implemented, 64->65%
subsystem-verified as one discounted group; all three credited once here,
not again in app-shell/i18n; unit-test evidence at `46139cd`, no axe rerun
or per-device evidence for these toggles); async Gate 0 register service
over CAS persistence, fail-closed, counts-only (`cf88796`) (data pipeline
69->71% implemented, 37->38% subsystem-verified; credited once here
following the Gate 0 register/evidence-pack/validator/CAS credits in data
pipeline, not again in admin/deployment-ops; interface/injected backend,
no live durable store proven and no source cleared, so verified movement
is discounted below implemented); ops-alert classification of RAG gate
service loader codes (`d74dc42`), Gate 0 register service codes
(`36312bd`), privacy disposition service codes (`9b948bf`) and
owner-decisions service codes (`623153f`) (deployment/ops implemented
held at the 90% cap, 60->61% subsystem-verified as one discounted group;
all four credited once here, not again in RAG/data pipeline/admin;
classification only, no live alert delivery proven). Tests/CI held at
99%/85%: worker-run at `46139cd` unit 2266/2266 (261 files), security
7/7 and typecheck (tsc) pass, but production build was NOT run at
`46139cd` (last exit 0 at `37966a2`), production integration was NOT
re-run at `46139cd` (last worker 116/116 at `7c10738` via harness only
after artefact symlink correction, pristine symlinked-worktree run failed
on cpu-profile with 0 tests; harness worker at `bf863be` base
self-corrected 116/116 twice but standalone tracing completeness not
proven, server ran against the full repo tree after correction) and
there is no green CI/emulator proof — suite growth earns no movement,
consistent with prior refreshes. Arithmetic: implemented 85.49 + 0.16
(i18n: 8 x 2%, to cap) + 0.08 (accessibility: 8 x 1%) + 0.10 (data
pipeline: 5 x 2%) + 0.00 (ops at cap, tests/CI held) = 85.83 -> 85.8;
subsystem-verified 56.07 + 0.00 (i18n held, drafts unapproved) + 0.08
(accessibility: 8 x 1%) + 0.05 (data pipeline: 5 x 1%) + 0.05 (ops:
5 x 1%) + 0.00 (tests/CI held) = 56.25 -> 56.3. Sensitivity remains
about +/-5 points; decimals are arithmetic, not precision. No launch
gate closed: Gate 0, Level A, privacy disposition, live store/quota,
rules emulator-green, owner live config, live billing, pricing/conduct,
qualified benchmark, device/Sim sign-off and staging/owner release all
remain open (0/12) — draft PA/HI chrome awaiting Sim review, disclosure
toggles without axe/device proof, a Gate 0 service interface with no
source cleared, and ops-alert classification with no live delivery close
none of them. Verified phases remain 0/65. Content counts unchanged and
separate: Level A 0, live pilot Level B 10,731 / Level D 216, in-app 25;
pilot separate and unintegrated. Payments/external AI OFF, indexing OFF,
rules undeployed, Bob at `1bb231a` with 0 commits.

Movement since `0625aaf` (84.9/100 implemented, 55.8/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the five slices merged into canonical by `05376e7`, each credited
once and discounted as interface/draft work under the method v1 caps
(90% implemented / 70% subsystem-verified while the live dependency is
absent; auth is at the 90% implemented cap and earns no further
implemented movement until its live dependency exists): session-revocation
service wired into the registry seam fail-closed (`7b5eae6`)
(auth/identity implemented held at the 90% cap, 60->61%
subsystem-verified; credited once here following the
watermark/CAS/issuance/service credits in auth, not again in admin/ops;
wiring evidence only, live durable revocation adapter still absent);
judgments advanced drawer labels/placeholders/presets localised EN/PA/HI
(`0567d0c`) plus judgments results list chrome localised EN/PA/HI
(`41382f8`) (i18n 84->88% implemented, +2 points per surface as for the
prior draft-chrome slices, subsystem-verified held at 46%; both credited
once here, not again in search/app-shell; PA/HI are Sim drafts, not
approved, Sim review still owed, legal body stays authoritative English
and residual chrome elsewhere remains — draft implementation moves,
verified does not, because no language sign-off evidence exists for
these drafts); durable CAS persistence interface for the Gate 0 source
register (`307b61a`) (data pipeline 67->69% implemented, 36->37%
subsystem-verified; credited once here following the Gate 0
register/evidence-pack/validator credits in data pipeline, not again in
admin/deployment-ops; interface/injected backend, no live durable store
proven and no source cleared, so verified movement is discounted below
implemented); async fail-closed RAG answer-gate service with counts-only
alerting (`df10627`) (RAG/AI grounding 68->70% implemented, 42->43%
subsystem-verified; credited once here following the composed answer-gate
credit in RAG, not again in deployment/ops; interface-grade service over
injected dependencies, no loaders/route wiring yet and provider OFF, so
verified movement is discounted below implemented). Tests/CI held at
99%/85%: manager-run at `05376e7` unit 2199/2199 (250 files), security
7/7 and typecheck (tsc) pass, but production build was NOT run at
`05376e7` (last exit 0 at `37966a2`), production integration was NOT
re-run at `05376e7` (last worker 116/116 at `7c10738` via harness only
after artefact symlink correction, pristine symlinked-worktree run failed
on cpu-profile with 0 tests; harness worker at `bf863be` base
self-corrected 116/116 twice but standalone tracing completeness not
proven, server ran against the full repo tree after correction) and
there is no green CI/emulator proof — suite growth earns no movement,
consistent with prior refreshes. Arithmetic: implemented 84.87 + 0.00
(auth at cap) + 0.32 (i18n: 8 x 4%) + 0.10 (data pipeline: 5 x 2%) +
0.20 (RAG: 10 x 2%) + 0.00 (tests/CI held) = 85.49 -> 85.5;
subsystem-verified 55.82 + 0.10 (auth: 10 x 1%) + 0.00 (i18n held,
drafts unapproved) + 0.05 (data pipeline: 5 x 1%) + 0.10 (RAG: 10 x 1%)
+ 0.00 (tests/CI held) = 56.07 -> 56.1. Sensitivity remains about +/-5
points; decimals are arithmetic, not precision. No launch gate closed:
Gate 0, Level A, privacy disposition, live store/quota, rules
emulator-green, owner live config, live billing, pricing/conduct,
qualified benchmark, device/Sim sign-off and staging/owner release all
remain open (0/12) — revocation wiring with no live adapter, draft PA/HI
chrome awaiting Sim review, a Gate 0 CAS interface with no source
cleared, and an interface RAG answer-gate service with no loaders/route
close none of them. Verified phases remain 0/65. Content counts
unchanged and separate: Level A 0, live pilot Level B 10,731 / Level D
216, in-app 25. Payments/external AI OFF, indexing OFF, rules undeployed,
Bob 0 commits.

Movement since `37966a2` (84.5/100 implemented, 55.7/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the five slices merged into canonical by `0625aaf`, each credited
once and discounted as interface/draft work under the method v1 caps
(90% implemented / 70% subsystem-verified while the live dependency is
absent; auth now reaches the 90% implemented cap, deployment/ops was
already there, and neither earns further implemented movement until its
live dependency exists): deep-research residual form/memo/error chrome
localised EN/PA/HI (`7561081`) plus judgments-archive header/toolbar
chrome localised EN/PA/HI (`1cc8da0`) (i18n 80->84% implemented, +2 points
per surface as for the prior deep-research step-chrome slice,
subsystem-verified held at 46%; both credited once here, not again in
RAG/search/app-shell; PA/HI are Sim drafts, not approved, legal body
stays authoritative English and residual chrome elsewhere remains —
draft implementation moves, verified does not, because no language
sign-off evidence exists for these drafts); async Gate 0 register
preflight loader composition, fail-closed (`acbdace`) plus async
release-preflight composition loading owner decisions + Gate 0 register
fail-closed (`cebb4cb`) (deployment/ops implemented held at the 90% cap,
59->60% subsystem-verified for the pair; both credited once here as
release/preflight composition, not again in admin/data pipeline;
interface composition of existing interfaces, no live backend, no owner
decision or Gate 0 record supplied, cleared or made — Gate 0 stays open,
launchReady stays false); async session-revocation service, fail-closed
(`cb25f95`) (auth/identity 89->90% implemented, stopping at the cap,
59->60% subsystem-verified; credited once here following the
watermark/CAS/issuance credits in auth, not again in admin/ops;
interface over injected dependencies, no live durable revocation
adapter or call-site wiring proven, so movement is discounted to a
single point each way). Tests/CI held at 99%/85%: manager-run at
`0625aaf` unit 2147/2147 (247 files), security 7/7 and typecheck (tsc)
pass, but production build was NOT run at `0625aaf` (last exit 0 at
`37966a2`), production integration was NOT re-run at `0625aaf` (last
worker 116/116 at `7c10738` via harness only after artefact symlink
correction, pristine symlinked-worktree run failed on cpu-profile with
0 tests; harness worker at `bf863be` base self-corrected 116/116 twice
but standalone tracing completeness not proven, server ran against the
full repo tree after correction) and there is no green CI/emulator
proof — suite growth earns no movement, consistent with prior
refreshes. Arithmetic: implemented 84.45 + 0.10 (auth: 10 x 1%, to cap)
+ 0.32 (i18n: 8 x 4%) + 0.00 (ops at cap, tests/CI held) = 84.87 ->
84.9; subsystem-verified 55.67 + 0.10 (auth: 10 x 1%) + 0.00 (i18n held,
drafts unapproved) + 0.05 (ops: 5 x 1%) + 0.00 (tests/CI held) =
55.82 -> 55.8. Sensitivity remains about +/-5 points; decimals are
arithmetic, not precision. No launch gate closed: Gate 0, Level A,
privacy disposition, live store/quota, rules emulator-green, owner
live config, live billing, pricing/conduct, qualified benchmark,
device/Sim sign-off and staging/owner release all remain open (0/12)
— draft PA/HI chrome awaiting Sim review, fail-closed preflight loader
compositions with no record supplied, and an interface session-
revocation service with no live adapter close none of them. Verified
phases remain 0/65. Content counts unchanged and separate: Level A 0,
live pilot Level B 10,731 / Level D 216, in-app 25. Payments/external
AI OFF, indexing OFF, rules undeployed, Bob 0 commits.

Movement since `dd6c01d` (84.2/100 implemented, 55.6/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the three slices merged into canonical by `37966a2`, each credited
once and discounted as interface/draft work under the method v1 caps
(90% implemented / 70% subsystem-verified while the live dependency is
absent; admin and deployment/ops now reach the 90% implemented cap and
earn no further implemented movement until their live dependencies exist):
async audit-log service over CAS persistence, fail-closed (`b87f0d4`)
(admin 89->90% implemented, 54->55% subsystem-verified; credited once
here following the audit CAS/governance credits in admin, not again in
deployment/ops; interface only, no live backend and no call-site wiring
proven, so movement is discounted to a single point each way and stops
at the cap); deep-research step/status chrome localised EN/PA/HI
(`64f2282`) (i18n 78->80% implemented, subsystem-verified held at 46%;
credited once here, not again in RAG/quota-AI guard; PA/HI are drafts
for Sim review, not approved, residual tab chrome remains English and
legal body stays authoritative English — draft implementation moves,
verified does not, because no language sign-off evidence exists for
these drafts; this closes the step-chrome part of Sim's flag as draft
only); async owner-decisions preflight loader composition, fail-closed
(`1b9ebce`) (deployment/ops 89->90%, 58->59%; credited once here as
release/preflight composition, not again in admin; interface
composition of existing interfaces, no live backend and no owner
decision supplied or made, discounted to a single point each way and
stopping at the cap). Tests/CI held at 99%/85%: manager-run at
`37966a2` unit 2099/2099 (243 files), security 7/7, typecheck (tsc)
pass and production build exit 0 at `37966a2` restore current-head
build evidence, but production integration was NOT re-run at
`37966a2` (last worker 116/116 at `7c10738` via harness only after
artefact symlink correction, pristine symlinked-worktree run failed on
cpu-profile with 0 tests; harness worker at `bf863be` base
self-corrected 116/116 twice but standalone tracing completeness not
proven, server ran against the full repo tree after correction) and
there is no green CI/emulator proof — suite growth and the restored
build earn no movement, consistent with prior refreshes. Arithmetic:
implemented 84.18 + 0.06 (admin: 6 x 1%) + 0.16 (i18n: 8 x 2%) + 0.05
(ops: 5 x 1%) + 0.00 (tests/CI held) = 84.45 -> 84.5;
subsystem-verified 55.56 + 0.06 (admin: 6 x 1%) + 0.00 (i18n held,
drafts unapproved) + 0.05 (ops: 5 x 1%) + 0.00 (tests/CI held) =
55.67 -> 55.7. Sensitivity remains about +/-5 points; decimals are
arithmetic, not precision. No launch gate closed: Gate 0, Level A,
privacy disposition, live store/quota, rules emulator-green, owner
live config, live billing, pricing/conduct, qualified benchmark,
device/Sim sign-off and staging/owner release all remain open (0/12)
— an interface audit service with no live backend/call-site, PA/HI
draft chrome awaiting Sim review, and a fail-closed preflight loader
composition close none of them. Verified phases remain 0/65. Content
counts unchanged and separate: Level A 0, live pilot Level B 10,731 /
Level D 216, in-app 25. Payments/external AI OFF, indexing OFF, rules
undeployed, Bob 0 commits.

Movement since `32eb420` (83.5/100 implemented, 54.8/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the seven slices merged into canonical by `dd6c01d`, each credited
once and discounted as provider-OFF honesty/hardening work under the
method v1 caps (90% implemented / 70% subsystem-verified while the live
dependency is absent; no moved row exceeds its cap): corpus embedding
de-duplication/abort-isolation/incomplete-not-cached (`c27f7b0`), internal
30s timeout bounding shared corpus embedding computation (`2561494`) and
timeout-504/incomplete-502 classification (`70c041c`), provider OFF
(search 79->82% implemented, 49->52% subsystem-verified; all three
credited once here, not again in quota/AI guard or RAG; BUG-002/003
residual update: shared embedding abort/dedupe/timeout now done,
per-instance cache plus shared store still open — not closed); grounding
source sanitisation with false "Verified" claim removed (`08b80f7`),
empty tutor/analyze-doc provider text alerted 502 (`db8f2f0`) and empty
deep-research/semantic provider payloads alerted 502 with stable code
incl. poll completed-empty (`10d4110`), provider OFF (RAG/AI grounding
64->68%, 39->42%; all three credited once here as grounding/AI-answer
honesty, not again in search/quota/deployment-ops; removing a false
verified claim creates no Level A record, Level A remains 0); production
harness symlinked-worktree preflight (`07443eb`) (tests/CI implemented
held at 99% — 100% would be false while green CI/emulator and
unqualified real-`node_modules` evidence are absent — subsystem-verified
83->85% only for the now-existing evidence at named heads: worker
production build exit 0 and full lint exit 0 at `7c10738` (73/73 static
pages), production integration 116/116 at `7c10738` only after artefact
symlink correction (pristine symlinked-worktree run failed on
cpu-profile, 0 tests), harness worker at `bf863be` base pristine
build+harness self-corrected 116/116 twice but standalone tracing
completeness not proven (server ran against the full repo tree after
correction); manager at `dd6c01d`: unit 2075/2075 (240 files), security
7/7, typecheck pass, changed-file lint pass, build NOT run at `dd6c01d`,
integration NOT run at `dd6c01d` — movement is discounted for exactly
those caveats, and no green CI/emulator claim is made). Quota/AI guard
held at 90%/63%: implemented is already at the 90% method-v1 cap while
live AI is absent, and the abort/timeout/empty-response slices are
credited once in search/RAG above, so verified movement there would
double-count. i18n held at 78%/46%: Sim flag — deep-research steps remain
English-only and the new not-independently-verified step needs PA/HI if
localised; recorded as a residual, no movement. Arithmetic: implemented
83.48 + 0.30 (search: 10 x 3%) + 0.40 (RAG: 10 x 4%) + 0.00 (tests/CI
implemented held, quota/AI guard at cap, i18n held) = 84.18 -> 84.2;
subsystem-verified 54.84 + 0.30 (search: 10 x 3%) + 0.30 (RAG: 10 x 3%)
+ 0.12 (tests/CI: 6 x 2%) + 0.00 (quota/AI guard, i18n held) = 55.56 ->
55.6. Sensitivity remains about +/-5 points; decimals are arithmetic,
not precision. No launch gate closed: Gate 0, Level A, privacy
disposition, live store/quota, rules emulator-green, owner live config,
live billing, pricing/conduct, qualified benchmark, device/Sim sign-off
and staging/owner release all remain open (0/12) — embedding
dedupe/timeout hardening, grounding sanitisation, empty-response 502s
and a harness preflight close none of them. Verified phases remain
0/65. Content counts unchanged and separate: Level A 0, live pilot
Level B 10,731 / Level D 216, in-app 25. Payments/external AI OFF,
indexing OFF, rules undeployed, Bob 0 commits.

Movement since `62d5a39` (82.5/100 implemented, 54.1/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the eight slices merged into canonical by `32eb420`, each credited
once and discounted as interface/provider-OFF/dry-run work under the
method v1 caps (90% implemented / 70% subsystem-verified while the live
dependency is absent; no moved row exceeds its cap, admin and ops now
1 point under the implemented cap): async owner-decisions service over
the register + CAS persistence, injected persistence only, no fallback
store (`05f9b9b`) (admin 87->89% implemented, 53->54%
subsystem-verified; credited once here following the owner register/CAS
credits in admin, not again in deployment/ops; interface only, no live
backend/route wiring and still no owner decision made, so verified
movement is discounted below implemented); provenance binding of
retrieved chunks to the corpus-freeze manifest (`fffc925`) plus composed
fail-closed answer gate over provenance/citation/policy (`078d386`),
provider OFF (RAG 60->64%, 36->39%; both credited once here, not again
in search/tests-CI; composition of existing gates, no route wiring, no
qualified set); fail-closed snapshot restore dry-run planner (`f771155`),
indexing OFF (search 77->79%, 47->49%; credited once here following the
snapshot manifest/rollback credit in search, not again in
deployment/ops); async privacy-disposition service over the register +
CAS persistence with bounded retry (`bce2f91`) plus fail-closed Gate 0
source-register validator interface, gate0Closed/launchReady literally
false (`0a84fad`) (data pipeline 63->67%, 33->36%; both credited once
here following the privacy register/CAS and Gate 0 register/evidence
credits in data pipeline, not again in admin/search/deployment-ops; no
live durable store proven, no hold-out dispositioned, no source
cleared); Gate 0 validator wired into release preflight as an optional
fail-closed input (`b1e3f6e`) plus snapshot restore planner wired into
staging readiness as an optional fail-closed input (`3a8a870`)
(deployment/ops 87->89%, 57->58%; both credited once here as
release/staging wiring, not again in data pipeline/search;
optional-input composition of existing interfaces, so verified movement
is discounted below implemented). Tests/CI held at 99%/83%: unit grew to
2024/2024 (235 files, manager-run at `32eb420`, security 7/7, typecheck
pass, changed-file lint pass) and production build completed exit 0 at
`32eb420` (route table printed, manager-run), but production integration
116/116 via harness was at `4ce02d8`, NOT re-run at `32eb420`, and there
is still no recorded green CI/emulator run at a named head — suite
growth and the restored build therefore earn no tests/CI movement.
Arithmetic: implemented 82.46 + 0.12 (admin: 6 x 2%) + 0.40 (RAG:
10 x 4%) + 0.20 (search: 10 x 2%) + 0.20 (data pipeline: 5 x 4%) +
0.10 (ops: 5 x 2%) + 0.00 (tests/CI held) = 83.48 -> 83.5;
subsystem-verified 54.08 + 0.06 (admin: 6 x 1%) + 0.30 (RAG: 10 x 3%) +
0.20 (search: 10 x 2%) + 0.15 (data pipeline: 5 x 3%) + 0.05 (ops:
5 x 1%) + 0.00 (tests/CI held) = 54.84 -> 54.8. Sensitivity remains
about +/-5 points; decimals are arithmetic, not precision. No launch
gate closed: Gate 0, Level A, privacy disposition, live store/quota,
rules emulator-green, owner live config, live billing, pricing/conduct,
qualified benchmark, device/Sim sign-off and staging/owner release all
remain open (0/12) — async services over injected CAS interfaces, a
Gate 0 validator that creates no clearance, provenance/answer gates
with the provider OFF, a dry-run restore planner and optional-input
preflight/staging wiring close none of them. Verified phases remain
0/65. Content counts unchanged and separate: Level A 0, live pilot
Level B 10,731 / Level D 216, in-app 25. Payments/external AI OFF,
indexing OFF, rules undeployed, Bob 0 commits.

Movement since `eb7346c` (82.1/100 implemented, 53.9/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the five slices merged into canonical by `62d5a39`, each credited
once and discounted as interface/wiring work under the method v1 caps
(90% implemented / 70% subsystem-verified while the live dependency is
absent; no moved row exceeds its cap): owner decision register interface,
ten owed owner-retained decisions all pending, declared options only,
recording closes no gate (`9631098`), plus durable CAS persistence
interface for that register, injected backend, checksum + monotonic
recorded-decision preservation, seeded default fabricates no decision
(`f91aa63`) (admin 84->87% implemented, 51->53% subsystem-verified; both
credited once here as governance, not again in deployment/ops; no live
durable store proven and no owner decision actually made — all ten remain
pending, so this pair earns less than the earlier audit/consent CAS pairs);
validated owner eval-threshold config wired into release preflight,
unusable/missing-approval config fails both eval gates closed, no defaults
(`623fa0a`), owner decision register wired into release preflight as an
optional fail-closed input, pending/deferred decisions block,
launchGateClosed stays false (`a54408b`), and the CI/emulator evidence
validator wired into staging readiness as an optional input, shape/
consistency only, creates no proof (`0d83eec`) (deployment/ops 84->87%,
55->57%; all three credited once here as release/staging governance
wiring, not again in admin/search/RAG/tests-CI; interface-grade
composition of existing interfaces with no owner threshold values, no
owner decisions and no CI/emulator record supplied, so verified movement
is discounted below implemented). Tests/CI held at 99%/83%: unit grew to
1920/1920 (227 files, manager-run at `62d5a39`, security 7/7, typecheck
pass), but production build exit 0 and production integration 116/116 via
harness were at `4ce02d8`, NOT re-run at `62d5a39`, and there is still no
recorded green CI/emulator run at a named head — suite growth and the
staging-readiness wiring therefore earn no tests/CI movement.
Arithmetic: implemented 82.13 + 0.18 (admin: 6 x 3%) + 0.15 (ops:
5 x 3%) + 0.00 (tests/CI held) = 82.46 -> 82.5; subsystem-verified
53.86 + 0.12 (admin: 6 x 2%) + 0.10 (ops: 5 x 2%) + 0.00 (tests/CI
held) = 54.08 -> 54.1. Sensitivity remains about +/-5 points; decimals
are arithmetic, not precision. No launch gate closed: Gate 0, Level A,
privacy disposition, live store/quota, rules emulator-green, owner live
config, live billing, pricing/conduct, qualified benchmark, device/Sim
sign-off and staging/owner release all remain open (0/12) — a decision
register with all ten decisions pending, its CAS interface, and
preflight/staging wiring of existing interfaces close none of them.
Verified phases remain 0/65. Content counts unchanged and separate:
Level A 0, live pilot Level B 10,731 / Level D 216, in-app 25.
Payments/external AI OFF, indexing OFF, rules undeployed, Bob 0 commits.

Movement since `8bab546` (81.6/100 implemented, 53.4/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the five slices merged into canonical by `eb7346c`, each credited
once and discounted as interface/dry-run/provider-OFF work under the
method v1 caps (90% implemented / 70% subsystem-verified while the live
dependency is absent; no moved row approaches its cap, tests/CI excepted
as before): privacy-disposition eligibility gating of dry-run index
ingestion, cleared-for-Level-B only, reject/tombstone otherwise, Level B
cap (`0d45498`), indexing OFF (search 75->77% implemented, 45->47%
subsystem-verified; credited once here, not again in data pipeline;
composition over the existing planner, hold-out-corpus caller wiring not
made); evaluation gates composed into release preflight, synthetic
reports only, absent report/thresholds never pass (`63e748b`), plus owner
eval-threshold config validation interface, fail-closed, no defaults,
unwired (`482d65b`) (deployment/ops 81->84%, 52->55%; both credited once
here as release/eval governance, not again in search/RAG/tests-CI; no
owner threshold values supplied, qualified benchmark still absent);
durable CAS persistence interface for the privacy disposition register,
injected backend, checksum + monotonic no-deletion (`8f34143`) (data
pipeline 61->63%, 31->33%; credited once here, not again in
admin/search; no live durable store proven, no hold-out actually
dispositioned); fail-closed CI/emulator evidence-record validator,
interface only, creates no proof (`b423773`) (tests/CI 98->99%
implemented as a shape lock, subsystem-verified held at 83%: unit grew
to 1872/1872 (222 files, manager-run at `eb7346c`, security 7/7,
typecheck pass), but production build exit 0 and production integration
116/116 via harness were at `38090b4`, NOT re-run at `eb7346c`, and there
is still no recorded green CI/emulator run at a named head — suite
growth and the validator therefore earn no subsystem-verified movement).
Arithmetic: implemented 81.62 + 0.20 (search: 10 x 2%) + 0.15 (ops:
5 x 3%) + 0.10 (data pipeline: 5 x 2%) + 0.06 (tests/CI: 6 x 1%) =
82.13 -> 82.1; subsystem-verified 53.41 + 0.20 (search) + 0.15 (ops) +
0.10 (data pipeline) + 0.00 (tests/CI held) = 53.86 -> 53.9.
Sensitivity remains about +/-5 points; decimals are arithmetic, not
precision. No launch gate closed: Gate 0, Level A, privacy disposition,
live store/quota, rules emulator-green, owner live config, live billing,
pricing/conduct, qualified benchmark, device/Sim sign-off and
staging/owner release all remain open (0/12) — an ingestion eligibility
gate, preflight/threshold interfaces, a CAS interface and an
evidence-record validator close none of them. Verified phases remain
0/65. Content counts unchanged and separate: Level A 0, live pilot
Level B 10,731 / Level D 216, in-app 25. Payments/external AI OFF,
indexing OFF, rules undeployed, Bob 0 commits.

Movement since `aa98d8f` (80.2/100 implemented, 52.2/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the eight slices merged into canonical by `8bab546`, each credited
once and discounted as sandbox/interface/provider-OFF/dry-run work under
the method v1 caps (90% implemented / 70% subsystem-verified while the
live dependency is absent): durable CAS persistence interface for the
consent/retention ledger (`051c0ae`) plus async consent service over the
vocabulary gate + CAS ledger (`5932f58`), deletionPerformed always false,
no live backend/route wiring (admin 80->84% implemented, 48->51%
subsystem-verified; both credited once here); renewal scheduler dry-run
batch tick (`4356b33`) plus renewal tick audit/CAS checkpoint, dry-run
only (`f03ae3c`), payments OFF, nothing wired to a live scheduler
(entitlements/billing 82->86%, 53->56%; both credited once here, not
again in admin/ops); fail-closed RAG evaluation release gate, owner
thresholds only, no defaults (`09e8c28`), provider OFF (RAG 58->60%,
34->36%; credited once here, not again in tests/CI or search);
fail-closed search evaluation release gate, owner thresholds only
(`a9d8d84`), indexing OFF (search 73->75%, 43->45%; credited once here,
not again in tests/CI or RAG); privacy hold-out disposition register
interface, opaque ids/four-eyes/Level B cap (`c2dcac9`) (data pipeline
59->61%, 29->31%; credited once here, not again in admin; interface
only, no hold-out actually dispositioned); owner UID pin hardening with
MFA/App Check assurance model (`0ce2fcb`) (auth/identity 87->89%,
57->59%; credited once here; live configuration still unproven, now
1 point under the 90% implemented cap). Quota/AI guard is already at
the 90% implemented cap and earns no movement (held 90%/63%).
Tests/CI held at 98%/83%: unit grew to 1807/1807 (217 files,
manager-run at `8bab546`, security 7/7, typecheck pass, targeted lint
pass — not full lint), but the production build exit 0 was at
`3787337`, before the batch-2 merges, NOT at `8bab546`, production
integration (116/116 at `158f663` via harness) was not re-run since
`158f663`, and there is still no recorded green CI/emulator run — suite
growth is therefore not converted into movement this refresh.
Arithmetic: implemented 80.20 + 0.20 (auth: 10 x 2%) + 0.48
(entitlements: 12 x 4%) + 0.20 (search: 10 x 2%) + 0.20 (RAG: 10 x 2%)
+ 0.24 (admin: 6 x 4%) + 0.10 (data pipeline: 5 x 2%) + 0.00
(quota/AI guard at cap, tests/CI held) = 81.62 -> 81.6;
subsystem-verified 52.17 + 0.20 (auth) + 0.36 (entitlements: 12 x 3%)
+ 0.20 (search) + 0.20 (RAG) + 0.18 (admin: 6 x 3%) + 0.10 (data
pipeline) + 0.00 (quota/AI guard, tests/CI held) = 53.41 -> 53.4.
Sensitivity remains about +/-5 points; decimals are arithmetic, not
precision. No launch gate closed: Gate 0, Level A, privacy, live
store/quota, rules emulator-green, owner live config, live billing,
pricing/conduct, qualified benchmark, device/Sim sign-off and
staging/owner release all remain open (0/12) — evaluation gates, a
disposition-register interface, CAS interfaces, dry-run renewal ticks
and UID-pin hardening close none of them. Verified phases remain 0/65.
Content counts unchanged and separate: Level A 0, live pilot Level B
10,731 / Level D 216, in-app 25. Payments/external AI OFF, indexing
OFF, rules undeployed, Bob 0 commits.

Movement since `ca41364` (78.6/100 implemented, 50.7/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the eleven slices merged into canonical by `aa98d8f`, each credited
once and discounted as sandbox/interface/provider-OFF/dry-run work under
the method v1 caps (90% implemented / 70% subsystem-verified while the
live dependency is absent): corpus canonical-hash conflict fail-closed
(`d8c95b0`) (data pipeline 57->59% implemented, 27->29%
subsystem-verified; credited once here, not again in search); mode
hardening — owner live approval required for external AI, staging kill
switches present strict booleans (`f329e55`) plus payments/uploads/search
kill switches wired into call paths fail-closed (`9d53433`)
(deployment/ops 77->81%, 48->52%; both credited once here, not again in
quota/entitlements/search); owner live approval gating the actual Gemini
call path (`1b4261a`) plus `CLPA_KILL_EXTERNAL_AI` wired into the AI call
path fail-closed (`363e905`), AI OFF (quota/AI guard 88->90%, 60->63%;
implemented now at the 90% cap — no further implemented movement in this
row while live AI is absent; both credited once here, not again in
RAG/ops); atomic per-batch index apply orchestration, dry-run/simulated
only (`19c6a65`), plus pipeline simulated apply delegated to it
(`04609d7`), indexing OFF (search 69->73%, 40->43%; both credited once
here, not again in data pipeline/ops); durable CAS persistence interface
for the audit hash chain (`73241d5`) composed into governance wiring
fail-closed (`219fd53`) (admin 76->80%, 45->48%; both credited once here;
interface/injected backend, no live durable audit store proven); sandbox
subscription renewal/expiry planner, dry-run only (`00dab7a`), plus
sandbox renewal executor, dry-run (`4460676`), payments OFF
(entitlements/billing 78->82%, 50->53%; both credited once here).
Tests/CI held at 98%/83%: unit grew to 1708/1708 (209 files,
manager-run at `aa98d8f`, security 7/7, typecheck pass, targeted lint
pass — not full lint — and production build completed exit 0 at
`aa98d8f`), but production integration (116/116 at `158f663` via
harness) was not re-run at `aa98d8f` and there is still no recorded
green CI/emulator run — suite growth and the restored build are
therefore not converted into movement this refresh. Arithmetic:
implemented 78.58 + 0.48 (entitlements: 12 x 4%) + 0.20 (quota/AI:
10 x 2%, to cap) + 0.40 (search: 10 x 4%) + 0.24 (admin: 6 x 4%) +
0.20 (ops: 5 x 4%) + 0.10 (data pipeline: 5 x 2%) + 0.00 (tests/CI
held) = 80.20 -> 80.2; subsystem-verified 50.73 + 0.36 (entitlements:
12 x 3%) + 0.30 (quota/AI: 10 x 3%) + 0.30 (search: 10 x 3%) + 0.18
(admin: 6 x 3%) + 0.20 (ops: 5 x 4%) + 0.10 (data pipeline: 5 x 2%) +
0.00 (tests/CI held) = 52.17 -> 52.2. Sensitivity remains about +/-5
points; decimals are arithmetic, not precision. No launch gate closed:
Gate 0, Level A, privacy, live store/quota, rules emulator-green, owner
live config, live billing, pricing/conduct, qualified benchmark,
device/Sim sign-off and staging/owner release all remain open (0/12) —
kill switches, approval gates, CAS interfaces and dry-run executors
close none of them. Verified phases remain 0/65. Content counts
unchanged and separate: Level A 0, live pilot Level B 10,731 / Level D
216, in-app 25. Payments/external AI OFF, indexing OFF, rules
undeployed, Bob 0 commits.

Movement since `c863f0f` (77.0/100 implemented, 49.3/100
subsystem-verified, internal estimates under frozen method v1) is credited
only to the nine slices merged into canonical by `ca41364`, each discounted
as sandbox/interface/provider-OFF/dry-run/synthetic work under the method v1
caps (90% implemented / 70% subsystem-verified while the live dependency is
absent; no moved row approaches its cap, tests/CI excepted as before), with
no double-counting: durable billing-coordinator state persistence (CAS,
checksum, fail-closed, `a7e7c7f`) plus sandbox billing scenario harness
across restarts incl. the replay-after-cancel `previewAccess` bug fix
(`937a2c6`), payments OFF (entitlements/billing 74->78% implemented,
47->50% subsystem-verified; credited once here); session-revocation CAS
persistence via injected store (`cc26d5d`) plus audited revocation issuance
(`4c4909f`) (auth/identity 84->87%, 54->57%; revocation credited once here,
not again in admin/ops); fail-closed RAG answer/abstain policy gate with
language grounding (`41b5d25`), provider OFF (RAG 55->58%, 31->34%; policy
credited here, its alerting credited once in ops below); offline search
frozen-set relevance evaluation harness (`f82bd42`), indexing OFF (search
67->69%, 38->40%; credited once here, not again in tests/CI); corpus
reconciliation manifest verifier, synthetic/counts-only (`3803242`) (data
pipeline 54->57%, 24->27%; credited once here, not again in search);
fail-closed release/staging preflight composition, dry-run only
(`2ed6468`), plus RAG policy-gate ops alerting, provider OFF/no-send
(`eb7d0b3`) (deployment/ops 74->77%, 45->48%; preflight and alerting each
credited once here). Tests/CI held at 98%/83%: the unit suite grew to
1607/1607 (200 files, manager-run at `ca41364`, security 7/7, typecheck
and lint pass), but production build was NOT run at `ca41364` and
production integration (116/116 at `158f663` via harness) was not re-run
at `ca41364`, and there is still no recorded green CI/emulator run — suite
growth is therefore not converted into movement this refresh. Arithmetic:
implemented 77.00 + 0.30 (auth: 10 x 3%) + 0.48 (entitlements: 12 x 4%) +
0.20 (search: 10 x 2%) + 0.30 (RAG: 10 x 3%) + 0.15 (ops: 5 x 3%) + 0.15
(data pipeline: 5 x 3%) + 0.00 (tests/CI held) = 78.58 -> 78.6;
subsystem-verified 49.27 + 0.30 (auth) + 0.36 (entitlements: 12 x 3%) +
0.20 (search) + 0.30 (RAG) + 0.15 (ops) + 0.15 (data pipeline) + 0.00
(tests/CI held) = 50.73 -> 50.7. Sensitivity remains about +/-5 points;
decimals are arithmetic, not precision. No launch gate closed: Gate 0,
Level A, privacy, live store/quota, rules emulator-green, owner live
config, live billing, pricing/conduct, qualified benchmark, device/Sim
sign-off and staging/owner release all remain open (0/12). Verified phases
remain 0/65. Content counts unchanged and separate: Level A 0, live pilot
Level B 10,731 / Level D 216, in-app 25. Payments/external AI OFF,
indexing OFF, rules undeployed, Bob 0 commits.

Movement since `d57c6e4` (75.6/100 implemented, 48.4/100
subsystem-verified, internal estimates under method v1) is credited only
to slices merged into canonical by `c863f0f`, each discounted as
dry-run/sandbox/interface/provider-OFF work under the method v1 caps
(90% implemented / 70% subsystem-verified while the live dependency is
absent; no moved row approaches its cap, tests/CI excepted as before
because its live dependency is the still-absent green CI/emulator run,
which is why its subsystem-verified figure is held): fail-closed consent
vocabulary mapping dry-run, pending owner decision (admin 74->76%
implemented, 44->45% subsystem-verified); sandbox invoice/credit-note
sequence allocation via CAS interface plus sandbox billing coordinator
composing lifecycle/invoice/sequence/refund/webhook idempotency,
liveIssuance:false, payments OFF (entitlements 70->74%, 44->47%);
index applier interface (injected writer, checkpoint/resume), durable
CAS ledger/checkpoint store (injected store), snapshot manifest +
fail-closed rollback decision (dry-run), and dry-run index pipeline
coordinator (live mode refused, zero writes, indexing OFF) (search
61->67%, 34->38%; credited once here, not again in data pipeline);
index-apply ops alerting seam, provider OFF, counts-only (deployment/ops
72->74%, 44->45%; alerting credited once here, not again in search);
CI hardening with fail-closed emulator proof checks plus unit suite
growth to 1504/1504 (tests/CI 97->98% implemented, subsystem-verified
held at 83%: the CI change is a shape lock, there is still no recorded
green CI run at a named head, no emulator/rules proof, and production
integration was not re-run at `c863f0f`). Arithmetic: implemented
75.64 + 0.12 (admin) + 0.48 (entitlements) + 0.60 (search) + 0.10 (ops)
+ 0.06 (tests/CI) = 77.00 -> 77.0; subsystem-verified 48.40 + 0.06 +
0.36 + 0.40 + 0.05 + 0.00 = 49.27 -> 49.3. Sensitivity remains about
+/-5 points; decimals are arithmetic, not precision. The ops-alert
polish merged at `158f663` and the production-integration 116/116 re-run
at that head earn no separate movement. No launch gate closed: Gate 0,
Level A, privacy, live store/quota, rules emulator-green, owner live
config, live billing, pricing/conduct, qualified benchmark, device/Sim
sign-off and staging/owner release all remain open (0/12). Verified
phases remain 0/65. Content counts unchanged and separate: Level A 0,
live pilot Level B 10,731 / Level D 216, in-app 25. Payments/external
AI OFF, indexing OFF, rules undeployed, Bob 0 commits.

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

## Reviewability register — Knight King's Muse challenge accepted (2026-12-26)

This register exists so an independent reviewer can re-derive, dispute or
re-score every weighted figure above without trusting the scorer. It adds
no new score and moves no figure: the current 85.8/100 implemented and
56.3/100 subsystem-verified at `46139cd` (84.9/100 and 55.8/100 at
`0625aaf` when this register was added) remain **internal estimates,
estimates labelled only** — never verified phases (0/65), never launch
gates (0/12), never commercial readiness. Any quotation of a weighted
figure without the words "internal estimate", its head and its method
version is a misquotation of this scorecard.

### Method v1 baseline note

- **Baseline:** method v1 was frozen prospectively on 2026-12-25 at
  `1adb852`, where the figures under it were 74.3/100 implemented and
  47.4/100 subsystem-verified (internal estimates). That pair is the
  method v1 baseline; later movement is measured against it only under
  the frozen weights, mapping and rubric below.
- **Pre-baseline figures are not method v1:** 72.5/100 and 46.1/100 at
  `b7134da` (and anything earlier) were scored before the weights were
  frozen and before any phase mapping existed. They are retained as
  history, labelled internal estimates, and must not be trended against
  method v1 figures as if the method had been constant.
- **Change control:** any change to a weight, the phase mapping or the
  rubric creates method v2, requires the baseline and current figures
  to be restated under both methods, and requires backwards movement to
  be reported as backwards. Silent reweighting is prohibited.

### Weight table — assigner and freeze status

Every weight below was assigned by the **Muse scorecard lane** on
2026-12-25, first recorded at `7f071b3` — not Babbu, not Knight King, not Sim, and not owner-approved. The weights were **not frozen before
first scoring**; they were frozen prospectively from the method v1
baseline at `1adb852`. A reviewer who disagrees with a weight should
say which weight, what it should be, and re-derive the total under the
sensitivity arithmetic below rather than disputing the decimal.

| Subsystem | Weight | Assigner | First recorded | Freeze status |
|---|---:|---|---|---|
| App shell / routes | 10 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Auth / identity | 10 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Entitlements / billing | 12 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Quota / AI guard | 10 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Search | 10 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| RAG / AI grounding | 10 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Admin | 6 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| i18n EN/PA/HI | 8 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Accessibility / performance | 8 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Tests / CI | 6 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Deployment / ops | 5 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| Data pipeline (infra only) | 5 pts | Muse scorecard lane | `7f071b3`, 2026-12-25 | Frozen from method v1 baseline `1adb852` |
| **Total** | **100 pts** |  |  | Denominator for both weighted estimates |

### Scoring rubric (method v1)

Subsystem implemented and subsystem-verified are integer percents scored
against this rubric; weighted points = weight x percent / 100.

| Band | Implemented means | Subsystem-verified additionally requires |
|---|---|---|
| 0% | No code in canonical | — |
| 1-25% | Stub, sample data or interface sketch only | Unit tests locking the stub's contract |
| 26-50% | Partial paths work; major routes/flows missing | Tests at a named head for the paths that exist |
| 51-70% | Most paths work in preview/sandbox/dry-run | Test/axe evidence at a named head; gaps named in the evidence column |
| 71-90% | Near-complete in preview; live dependency absent or unproven | Named-head evidence plus fail-closed behaviour proven for the absent live dependency |
| 91-100% | Live dependency present and exercised | Live/staging evidence, legal/language/owner sign-off as applicable |

Binding rules, restated for the reviewer:

- **Caps:** while a subsystem's live dependency (live store, provider,
  corpus, counsel, device/Sim sign-off) is absent, it cannot exceed 90%
  implemented or 70% subsystem-verified, however much interface code
  exists. Rows already at the 90% cap earn no further implemented
  movement until the live dependency exists.
- **Discounts:** mock/sample/synthetic/dry-run/sandbox/provider-OFF work
  is discounted below equivalent live work; interface composition over
  existing interfaces earns less than the interfaces themselves.
- **Single credit:** each merged slice is credited once, in one row;
  wiring/alerting/composition of a slice earns no second credit in
  another row. The evidence column names the credited row.
- **Movement:** credited only for code merged into canonical with tests
  actually run at a named head. Test-count growth alone earns no
  movement (see the test-jump category record below).
- **No phase/gate conversion:** points never move a phase status or
  close a launch gate. Phase mapping is many-to-many and indicative
  only (table in the method v1 section above, repeated per item
  below); phases 3-30 and 56-61 earn no infrastructure points.

### Evidence links per subsystem item

Current estimate per item (implemented / subsystem-verified, internal
estimates at `46139cd`), its indicative phase mapping, where a reviewer
checks the claim, and what keeps it from scoring higher. Links are
relative to this file; commit hashes in the subsystem table above pin
the credited slices.

| Subsystem item | Phase mapping (of 65, indicative) | Estimate impl. / subsys.-ver. | Evidence links | Why not higher |
|---|---|---|---|---|
| App shell / routes | 1-10, 31-34 | 86% / 54% | [SEO-I18N](SEO-I18N-2026-12-25.md), [PWA policy](PWA-OFFLINE-POLICY.md), [PHASE-COMPLETION](PHASE-COMPLETION.md) | Indexing OFF, routes over sample/draft data |
| Auth / identity | 1-2, 35, 40 | 90% / 61% | [SECURITY-AUDIT](SECURITY-AUDIT.md), [owner-identity](../lib/owner-identity.server.ts), [session-revocation tests](../tests/unit/session-revocation-service.test.ts) | At 90% cap; live UID pin/MFA/App Check and live revocation adapter unproven, rules undeployed |
| Entitlements / billing | 33, 55, 63-65 | 86% / 56% | [COMMERCIAL-READINESS](COMMERCIAL-READINESS.md), [billing coordinator](../lib/commercial/billing-coordinator.server.ts), [billing scenario tests](../tests/unit/billing-scenario.test.ts) | Sandbox only; no live provider/GST filing/refund, payments OFF |
| Quota / AI guard | 35, 55, 62-65 | 90% / 63% | [API-RATE-LIMIT](API-RATE-LIMIT-2026-12-25.md), [api-rate-limit](../lib/api-rate-limit.server.ts), [ratelimit tests](../tests/unit/infra-api-ratelimit.test.ts) | At 90% cap; no live cross-instance store, external AI OFF |
| Search | 41-48 | 82% / 52% | [JUDGMENT-SEARCH-INTEGRATION](JUDGMENT-SEARCH-INTEGRATION.md), [judgment-query](../lib/judgment-query.ts), [search route tests](../tests/unit/search-route.test.ts) | Pilot not integrated, no live index, indexing OFF |
| RAG / AI grounding | 49-55, 62 | 70% / 43% | [RAG-ARCHITECTURE](RAG-ARCHITECTURE.md), [RAG-EVALUATION](RAG-EVALUATION.md), [citation tests](../tests/unit/rag-citation-verification.test.ts) | Provider OFF, no qualified benchmark, Level A 0 |
| Admin | 1-2, 36-39 | 90% / 55% | [DELEGATED-ADMIN-RULES](DELEGATED-ADMIN-RULES.md), [audit-wire](../lib/audit-wire.server.ts), [consent tests](../tests/unit/consent-service.test.ts) | At 90% cap; no live durable audit/consent store, rules undeployed |
| i18n EN/PA/HI | 11-30 (language layer only) | 90% / 46% | [I18N-RESIDUAL-AUDIT](I18N-RESIDUAL-AUDIT-2026-12-25.md), [ui-strings](../lib/i18n/ui-strings.ts), [deep-research i18n tests](../tests/unit/i18n-deep-research.test.ts) | PA/HI are Sim drafts, not approved; verified held without sign-off |
| Accessibility / performance | 31-32, all guest routes | 89% / 65% | [AXE-RERUN](AXE-RERUN-2026-12-25-c44a264.md), [PERFORMANCE-REPORT](PERFORMANCE-REPORT.md), [axe tests](../tests/unit/infra-axe-rerun-c44a264.test.ts) | Per-device/Lighthouse/Sim sign-off owed |
| Tests / CI | Cross-cutting, no phase of its own | 99% / 85% | [TEST-RESULTS](TEST-RESULTS.md), [scorecard lock tests](../tests/unit/infra-scorecard-denominators.test.ts), [integration harness tests](../tests/unit/infra-integration-harness.test.ts) | Full verification at `6e2bc26` (`baa42b6`/`b00f094`) with symlinked `node_modules`, standalone tracing not proven; build/integration not run at `a42a3b9`; no green CI/emulator proof at a named head |
| Deployment / ops | 34-40 | 90% / 61% | [DEPLOYMENT-READINESS](DEPLOYMENT-READINESS.md), [STAGING-READINESS](STAGING-READINESS.md), [RELEASE-PREFLIGHT](RELEASE-PREFLIGHT.md) | At 90% cap; no live staging/monitoring/backup/load |
| Data pipeline (infra only) | 41-48 (infra only, not content) | 71% / 38% | [GATE0 evidence pack](GATE0-PER-SOURCE-EVIDENCE-PACK-2026-12-25.md), [source register](JUDGMENT-SOURCE-REGISTER.md), [gate0 tests](../tests/unit/gate0-register.test.ts) | Gate 0 open, no source cleared, Level A 0, pilot unintegrated |

### Sensitivity — worked arithmetic

Sensitivity is about +/-5 points on each weighted total. That is a
judgement range, **not** a statistical confidence interval, and the
decimals in 84.9/55.8 are arithmetic, not precision. Worked examples a
reviewer can check:

- One subsystem mis-scored by 10 percentage points moves the total by
  weight x 10% : the largest row (entitlements/billing, 12 pts) moves
  it by 1.2 points; a 5-pt row (deployment/ops, data pipeline) by 0.5.
- Every subsystem mis-scored by 5 percentage points in the same
  direction moves the total by exactly 5.0 points (weights sum to
  100). Independent errors in mixed directions partially cancel, which
  is why +/-5 is the outer judgement range, not the expected error.
- Applied to the estimates when this register was added (`0625aaf`):
  implemented 84.9 reads as roughly 79.9 to 89.9, and subsystem-verified
  55.8 as roughly 50.8 to 60.8. Applied to the current estimates at
  `46139cd`: implemented 85.8 reads as roughly 80.8 to 90.8, and
  subsystem-verified 56.3 as roughly 51.3 to 61.3.
  Movement smaller than about 1 point between refreshes is inside
  scoring noise unless it traces to named merged slices, as each
  movement paragraph above does.
- Weight disagreement is separate from scoring disagreement: moving
  2 pts of weight from data pipeline (71% implemented at `46139cd`) to search (82%)
  would raise implemented by 2 x (82-71)% = 0.22 points with no code
  change — exactly why weights are frozen under method v1 and any
  reweighting requires method v2 with restatement.

### Test-jump category record

The unit-count chain (786 -> 1066 -> 1232 -> ... -> 2147 at `0625aaf`)
is new test files merged with the slices they lock, not re-counting of
the same tests; exact per-head counts are in
[TEST-RESULTS](TEST-RESULTS.md) and the unit-count section below. By
category, the added files lock:

| Category | Example locking tests | What the category proves / does not prove |
|---|---|---|
| Observability / rate limiting | `infra-obs-wire`, `infra-api-ratelimit`, `infra-uid-ratelimit` | Request IDs, fail-closed guards, verified-uid identity; not live traffic behaviour |
| Search | `search-route`, `infra-search-cursor`, `infra-search-quota` | Parser/cursor/quota contracts on synthetic data; not live-corpus relevance |
| Billing / entitlements | `billing-scenario`, `invoice-sandbox`, `infra-invoice-sequence` | Sandbox lifecycle/GST arithmetic; not live payments |
| RAG grounding | `rag-citation-verification`, `rag-grounding`, `privacy-leak-oracle` | Citation/abstention/quarantine contracts, provider OFF; not a qualified benchmark |
| Auth / owner / session | `owner-identity`, `infra-owner-pin`, `session-revocation-service` | Fail-closed identity/revocation interfaces; not live Firebase configuration |
| Admin / consent / audit | `consent-service`, `infra-audit-wire`, `owner-decisions-service` | Hash-chain/CAS interfaces over injected stores; not a live durable store |
| Data / Gate 0 / privacy | `gate0-register`, `gate0-evidence-pack`, `privacy-disposition-service` | Register shape/process locks; no source cleared, no hold-out dispositioned |
| i18n / accessibility | `i18n-deep-research`, `infra-pahi-axe`, `infra-axe-rerun-c44a264` | Draft chrome presence and axe packs at named heads; not Sim language sign-off |
| Ops / preflight | `ops-health`, `infra-release-preflight`, `infra-staging-readiness` | Fail-closed readiness composition; not live staging or alert delivery |
| Scorecard / denominators | `infra-scorecard-denominators` | Exact fractions and estimate labelling in this file; not the truth of any estimate |

Test-count growth therefore earns no score movement by itself: the
tests/CI row has been held at 99%/85% across recent refreshes precisely
because green CI/emulator proof and current-head build/integration
evidence are still absent, however large the suite grows.

## Unit-count jump and integration record

- **Unit 786 -> 1066 -> 1232 -> 1355 -> 1504 -> 1607 -> 1708 -> 1807 -> 1872 -> 1920 -> 2024 -> 2075 -> 2099:** the jump is new test files merged with the
  slices they lock, not re-counting. Categories added across the
  2026-12-25 infrastructure run include observability, API rate limiting
  (incl. verified-uid identity), search adapter/route/quota/cursor,
  subscriptions/webhooks/invoice, RAG grounding/citation gate, owner
  identity/session revocation, secret guard, upload security, PWA,
  route budgets, user rights/consent, axe locks, privacy canary oracle,
  ingestion planner, Gate 0 evidence pack and scorecard denominators
  (172 unit files at `1adb852`; 181 files at `d57c6e4`, the added files
  locking the refund/credit-note, search-execution, RAG-eval and
  alerting-wiring slices; 191 files at `c863f0f`, the added files locking
  the consent-vocabulary, invoice-sequence, index applier/ledger/
  alerting/snapshot/pipeline, billing-coordinator, CI-hardening and
  ops-polish slices). Exact per-head counts are in
  `reports/TEST-RESULTS.md`; 1066/1066 was at `b7134da`, 1232/1232 at
  `1adb852`, 1355/1355 at `d57c6e4`, and 1504/1504 at `c863f0f`
  (manager-run, with security 7/7, typecheck pass, lint pass and
  production build pass at the same head); 1607/1607 at `ca41364`
  (200 files, manager-run, security 7/7, typecheck pass, lint pass;
  production build NOT run at `ca41364`, so no build result is claimed
  for that head); 1708/1708 at `aa98d8f` (209 files, manager-run,
  security 7/7, typecheck pass, targeted lint pass, production build
  completed exit 0 at `aa98d8f`); 1807/1807 at `8bab546` (217 files,
  manager-run, security 7/7, typecheck pass, targeted lint pass — not
  full lint; production build exit 0 was at `3787337`, before the
  batch-2 merges, NOT at `8bab546`, so no build result is claimed for
  `8bab546`); 1872/1872 at `eb7346c` (222 files, manager-run, security
  7/7, typecheck pass; production build exit 0 and production
  integration 116/116 via harness were at `38090b4`, NOT re-run at
  `eb7346c`, so no build/integration result is claimed for `eb7346c`);
  1920/1920 at `62d5a39` (227 files, manager-run, security 7/7,
  typecheck pass; production build exit 0 and production integration
  116/116 via harness were at `4ce02d8`, NOT re-run at `62d5a39`, so no
  build/integration result is claimed for `62d5a39`); 2024/2024 at
  `32eb420` (235 files, manager-run, security 7/7, typecheck pass,
  changed-file lint pass, production build exit 0 at `32eb420` with
  route table printed; production integration 116/116 via harness was
  at `4ce02d8`, NOT re-run at `32eb420`, so no integration result is
  claimed for `32eb420`); 2075/2075 at `dd6c01d` (240 files,
  manager-run, security 7/7, typecheck pass, changed-file lint pass;
  production build NOT run at `dd6c01d` — worker exit 0 at `7c10738`,
  73/73 static pages, full lint worker exit 0 at `7c10738` — and
  production integration NOT run at `dd6c01d`, worker 116/116 at
  `7c10738` only after artefact symlink correction, see below);
  2099/2099 at `37966a2` (243 files, manager-run, security 7/7,
  typecheck (tsc) pass, production build exit 0 at `37966a2`;
  production integration NOT re-run at `37966a2`, last worker 116/116
  at `7c10738` with the harness caveats below, and no green
  CI/emulator proof).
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
  prior) and the harness caveat above. It was **not re-run at
  `c863f0f` or at `ca41364`**; the production build pass at `c863f0f`
  (manager-run, exit 0) is not an integration result, and no production
  build was run at `ca41364` at all. At `aa98d8f` the manager ran
  unit 1708/1708 (209 files), security 7/7, typecheck pass, targeted
  lint pass (not full lint) and production build completed exit 0
  (route table printed); production integration was **not re-run at
  `aa98d8f`** and remains 116/116 at `158f663` via harness. At
  `8bab546` the manager ran unit 1807/1807 (217 files), security 7/7,
  typecheck pass and targeted lint pass (not full lint); the production
  build exit 0 was at `3787337` (before the batch-2 merges), **not at
  `8bab546`**, and production integration was **not re-run since
  `158f663`** and remains 116/116 at `158f663` via harness. It was
  subsequently **re-run at `38090b4`** (manager-run, after a production
  build exit 0 at the same head): **116/116 via harness**; quoting
  116/116 must now carry its head (`38090b4` current, `158f663` prior)
  and the harness caveat above. At `eb7346c` the manager ran unit
  1872/1872 (222 files), security 7/7 and typecheck pass; production
  build and production integration were **not re-run at `eb7346c`** and
  no build/integration result is claimed for that head. They were
  subsequently run at `4ce02d8` (production build exit 0 and production
  integration **116/116 via harness** at that head; quoting 116/116 must
  now carry its head, `4ce02d8` current, `38090b4` prior, and the
  harness caveat above). At `62d5a39` the manager ran unit 1920/1920
  (227 files), security 7/7 and typecheck pass; production build and
  production integration were **not re-run at `62d5a39`** and no
  build/integration result is claimed for that head. At `32eb420` the
  manager ran unit 2024/2024 (235 files), security 7/7, typecheck pass,
  changed-file lint pass and production build exit 0 (route table
  printed); production integration was **not re-run at `32eb420`** and
  remains 116/116 at `4ce02d8` via harness — no integration result is
  claimed for `32eb420`. That record is superseded as current by the
  `dd6c01d` refresh: manager-run unit 2075/2075 (240 files), security
  7/7, typecheck pass, changed-file lint pass at `dd6c01d`; production
  build NOT run at `dd6c01d` (worker exit 0 at `7c10738`, 73/73 static
  pages; full lint worker exit 0 at `7c10738`); production integration
  worker 116/116 at `7c10738` via harness only after artefact symlink
  correction (pristine symlinked-worktree run failed on cpu-profile,
  0 tests), harness worker at `bf863be` base pristine build+harness
  self-corrected 116/116 with second run 116/116 but standalone tracing
  completeness NOT proven (server ran against the full repo tree after
  correction), integration NOT run at `dd6c01d`, unqualified evidence
  still needs a real-`node_modules` checkout/CI. Quoting 116/116 must
  now carry its head (`7c10738` current worker evidence, `4ce02d8`
  prior) and those caveats exactly. Tests/CI subsystem-verified moves
  83->85% for that named-head evidence only (see movement paragraph);
  emulator/rules proof and live load remain absent, no green
  CI/emulator claim. That record is superseded as current by the
  `37966a2` refresh: manager-run unit 2099/2099 (243 files), security
  7/7, typecheck (tsc) pass and production build exit 0 at `37966a2`;
  production integration NOT re-run at `37966a2` and remains last
  worker evidence 116/116 at `7c10738` via harness only after artefact
  symlink correction (pristine symlinked-worktree run failed on
  cpu-profile, 0 tests; harness worker at `bf863be` base
  self-corrected 116/116 twice but standalone tracing completeness
  NOT proven, server ran against the full repo tree after correction;
  unqualified evidence still needs a real-`node_modules`
  checkout/CI). Quoting 116/116 must still carry its head (`7c10738`)
  and those caveats exactly; it is not a `37966a2` result. Tests/CI
  held at 99%/85% this refresh for exactly that reason plus no green
  CI/emulator proof.
- **Emulator/rules:** the CI workflow (`.github/workflows/clpav4-quality.yml`)
  contains Firestore emulator jobs (Java 21: backup/restore drill,
  delegated-admin rules behavioural tests, auth recovery), hardened at
  `1ce2a39` so emulator steps fail closed (explicit Java-absence failure,
  rules suite must exist and parse to pass>0/fail=0/skipped=0, synthetic
  seed/restore markers required), and a fail-closed evidence-record
  validator (`b423773`) now checks the shape/consistency of an injected
  run record (interface only; it creates no proof, contacts neither
  GitHub nor any emulator, and record authenticity remains the caller's
  responsibility), and that validator is now also wired into staging
  readiness as an optional input (`0d83eec`; wiring only, no record
  supplied), but there is still **no recorded green CI run at a
  named head** and no local Java in this environment, so no
  emulator/rules proof is claimed. Gate 6 stays open and rules remain
  undeployed.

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
