# Bug Register

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

| ID | Severity | Bug/gap | Evidence | Status |
|---|---|---|---|---|
| BUG-001 | High | Premium AI usable by any verified account once AI enabled; no entitlement | SECURITY-AUDIT F1 | Open |
| BUG-002 | High | Quota multiplication across instances; spoofable IP bucket; unbounded quota map | F2 | Open; bounded part assigned to Bob |
| BUG-003 | Medium-high | Timeout/concurrency lease does not bound provider/background work | F3 | Open |
| BUG-004 | Medium-high | Delegated admin over-privilege in Firestore rules | F4 | Open |
| BUG-005 | Medium | Integration harness env mismatch (`INTEGRATION_BASE_URL` vs `SMOKE_BASE_URL`) reported in prior audit | PHASE-AUDIT.md | Implemented but not verified on current tree |
| BUG-006 | Medium | Status documents contradict roadmap/code | MASTER-AUDIT | Partially implemented — reports/ created, old docs to annotate |
| BUG-007 | Medium | Judgment corpus is 25 in-memory records; 0 verified/published, 0 full texts | `lib/judgment-search.ts` | Open |
| BUG-008 | Medium | Search is substring/facet demo; no boolean/phrase/proximity/citation-exact index | `lib/judgment-search.ts` | Open |
| BUG-009 | Low | Non-JSON bodies accepted by deterministic APIs | F12 | Assigned to Bob |
| BUG-010 | Low | Dead runtime env validation | F13 | Open |

## Refresh 2026-12-24 04:43 IST — table above is baseline, superseded where noted
BUG-001: preview-mode AI entitlements merged and gating all five AI routes (implemented-but-not-deployed/partial; no subscription store, durable counters unwired, payments/external AI OFF) — no longer simply Open, not live-closed either. BUG-002/BUG-009 "assigned to Bob" is stale: Bob produced zero output, his branch remains baseline `1bb231a`, and the P0 rescue was Manager 6 work merged into canonical. BUG-007/BUG-008 remain open for the app (in-app corpus still 25 in-memory records; pilot corpus not integrated), though a grouped judgment-search prototype and pilot SQLite FTS5 index now exist outside production. Canonical HEAD `c7ce8aa`, unit tests 673/673.

## Refresh 2026-12-24 at canonical `060b80c` — statuses unchanged unless noted

Canonical HEAD is now **`060b80c`** (merge of `monkey/residual3`, incl.
lesson-slim `aaee759` and residual3 `d6beec4` plain judgment-search wording
+ pricing seat grammar). No BUG-001…BUG-010 status changes on current
evidence; the 04:43 refresh above remains the operative status note
(BUG-001 preview-mode entitlements merged, not live-closed; BUG-002/BUG-009
"assigned to Bob" stale — Bob baseline `1bb231a`, 0 commits, headless
zero-output, P0 rescue was Manager 6/Monkey work, not Bob's; BUG-007/BUG-008
still open for the app — in-app corpus 25 in-memory records, pilot not
integrated). Guest-copy residuals noted in the morning summary (judgment-
search jargon, pricing "1 seats") are addressed in code by residual2
`329fd19`/residual3 `d6beec4` but not yet re-captured visually at `060b80c`,
so they are not marked closed here. Phases **0/65 verified** (2 implemented-
unverified, 53 partial, 6 placeholder/sample, 3 blocked, 1 not implemented);
Gate 0 open; payments/external AI OFF; Firestore rules undeployed; Level A
0; no commercial coverage claim. Verification at `060b80c` pending junior-1
result (see `TEST-RESULTS.md`).

## BUG-002/BUG-003 bounded in-process hardening — branch `monkey/quota-lease` (not merged, not deployed)

Implemented on top of the earlier bounded quota map (10,000-key fail-closed cap + sweep) and trusted-proxy opt-in: (1) `x-forwarded-for` now selects the proxy-appended entry by trusted-hop count (`CLPA_TRUSTED_PROXY_HOPS`, default 1, rightmost) instead of the spoofable leftmost entry, failing closed to `unknown` on a short/non-IP chain — deployment must set hops to match its real proxy chain before enabling `CLPA_TRUST_PROXY_HEADERS`; (2) concurrency leases carry identities, so a stale release after TTL expiry cannot free a newer lease; (3) all seven AI provider call sites use `runAiWorkWithTimeout`: timeout/client-disconnect fires an `AbortSignal` into the provider SDK and the lease is held until the work settles (60s grace cap), instead of a bare `Promise.race` freeing the slot while work continues. Remaining gates, unchanged: stores are per-instance (multi-instance quota/lease multiplication needs a shared store, e.g. Firestore/Redis transactions — BUG-002 not closed), abort is client-side so a provider may still bill started work, and the shared corpus-embedding call in semantic search is not per-request abortable. Payments/external AI remain OFF.

## BUG-009 residual fixed — branch `monkey/body-status-415` (2026-12-24 20:40 IST run)
All deterministic POST routes already used `readJsonObject` (Content-Type 415 + bounded body) except sandbox billing checkout, and `bodyTooLargeResponse` hardcoded status 413 even for 415 errors. Fixed: helper preserves 413 vs 415; checkout now parses via `readJsonObject(request, 16 KiB)` (non-JSON 415, oversized 413, malformed 400 `INVALID_JSON` unchanged; payments still OFF/fail-closed outside sandbox). Locked by unit test. Verified: unit 720/720, security 7/7, typecheck/lint/build pass. Edge rate limiting for unauthenticated validators (F12 remainder) still required at deployment. Bob unchanged: baseline `1bb231a`, 0 commits, no process.

## BUG-005/BUG-010 verified + hardened — branch `monkey/env-failclosed` (2026-12-24 night run, not merged, not deployed)
BUG-010/F13 was already wired before this run: root `instrumentation.ts` `register()` calls `validateRuntimeEnvironment` on nodejs server start (bundled as `.next/server/instrumentation.js`; live smoke: production preview with external AI off and no secrets booted HTTP 200 with env warnings only, while production + `CLPA_EXTERNAL_AI_ENABLED=true` + short `RESEARCH_TOKEN_SECRET` refused startup via the instrumentation hook, secret value absent from logs). This run documents the semantics (hard errors block every environment; absent optional vars warn only) and locks them with `tests/unit/env-failclosed.test.ts`. BUG-005 is consistent on the current tree: all 29 `tests/integration/*.test.ts` read `SMOKE_BASE_URL` first (`INTEGRATION_BASE_URL` survives only as a later fallback in 4 files; CI sets only `SMOKE_BASE_URL`) — now locked by unit test so the mismatch cannot regress. Implemented-not-deployed; no live closure claimed. Verified: unit 729/729, security 7/7, typecheck/lint/build pass (first build attempt failed transiently in `next/font` Google-font fetch on the fresh worktree; retry passed). Bob unchanged: baseline `1bb231a`, 0 commits.

## Refresh 2026-12-25 00:40 IST at canonical `45022ab` — supersedes "not merged" headings above
Merged since `060b80c`: residual4 `9d2dbae` (pill full label, badge wrap), quota-lease `73696f4` (merge `e723065`), i18n `ba37849` (merge `2721534`), a11y pill name `3181e6c`, body-status `06c48ed`, env-failclosed `0fc514b` (merge `45022ab`). BUG-002/003: partially implemented in canonical (trusted-hop XFF, lease identities, abort-bounded AI work, lease held until settle); shared-store durability, provider billing of started work and shared-embedding abort remain — not closed, not deployed, not Bob's work. BUG-005: implemented in canonical, locked by `tests/unit/env-failclosed.test.ts`. BUG-009: implemented in canonical (`06c48ed`, incl. checkout); F12 edge rate limiting still required. BUG-010: implemented in canonical (`instrumentation.ts` `register()`); production env uninspected, not live-closed. BUG-001/004/006/007/008 unchanged open/partial. Verified this run at `45022ab`: unit 729/729, security 7/7, typecheck/lint pass (build not re-run this run). Bob baseline `1bb231a`, 0 commits, no process. Phases 0/65 verified; Gate 0 open; Level A 0; pilot not integrated; payments/external AI OFF; rules undeployed.

## Refresh 2026-12-25 ~14:36 IST at canonical `9a79d23` — Monkey Team resume (supersedes stale baseline-table statuses)

The baseline table at the top of this file is historical. Its "Open" /
"Assigned to Bob" statuses are **superseded** as follows; no BUG status
changed on the merges since `45022ab` (i18n aria residual, shared chrome,
treatment labels, reading-toolbar i18n, daily-legal i18n — canonical
`9a79d23`):

- BUG-001: partially implemented — preview-mode AI entitlements gate all five
  AI routes; no subscription store/durable counters wired, payments and
  external AI OFF. Not live-closed.
- BUG-002/BUG-003: partially implemented in canonical (bounded quota map,
  trusted-hop XFF failing closed, lease identities, abort-bounded AI work,
  lease held until settle). Shared-store durability, provider billing of
  started work and shared-embedding abort remain. The baseline
  "bounded part assigned to Bob" label is stale and superseded: Bob produced
  zero output, remains baseline `1bb231a` with **0 commits**, and this work
  is Monkey work.
- BUG-004: open/partial — delegated-admin rules split and audit-pairing are
  staged in canonical, but Firestore **rules are undeployed** and green-CI
  emulator proof is required before any deployment decision.
- BUG-005: implemented in canonical, locked by unit test.
- BUG-006: partially implemented — reports reconciled repeatedly; older
  status documents still require annotation where they contradict code.
- BUG-007/BUG-008: open for the app — in-app corpus remains the small
  in-memory record set; the judgment pilot (Level A **0**) is not integrated,
  **Gate 0** (source legality/privacy/counsel) remains open, and no
  commercial coverage claim is supportable.
- BUG-009: implemented in canonical (Content-Type 415 incl. sandbox checkout);
  the baseline "Assigned to Bob" label is stale and superseded (Bob 0
  commits). Edge rate limiting for unauthenticated validators still required
  at deployment.
- BUG-010: implemented in canonical (`instrumentation.ts` `register()`);
  production env uninspected, not live-closed.

Verified this run at `9a79d23`: unit **753/753 (112 files) exit 0**,
security **7/7 exit 0**, typecheck **exit 0**, lint **exit 0**; production
build **not run this run** (resource constraint) and not claimed. Phases
**0/65 verified**; Gate 0 open; Level A 0; payments/external AI OFF; rules
undeployed; Bob 0 commits.
## BUG-001/BUG-002 durable-store boundary — branch `monkey/resume-durable-store` (2026-12-25, not merged, not deployed)
Monkey work, not Bob's (Bob baseline `1bb231a`, 0 commits). Added tested entitlement/quota store interface + dev/test-only bounded in-memory implementation; production paid/AI-quota paths fail closed 503 without a durable adapter and startup refuses production external AI/live payments until one is wired. BUG-001/BUG-002 remain open/partial: durable transactional adapter, AI-route reserve/commit wiring, shared quota/lease store, subscription store and rules deployment are still required. Payments/external AI OFF; phases 0/65 verified. Verified: targeted 47/47, unit 770/770, security 7/7, typecheck/lint/build pass.

## Refresh 2026-12-27 early IST at canonical `5fa0c05` — apiroutes5 fixes; BUG-001…BUG-010 statuses unchanged

New defects found and fixed in canonical by apiroutes5 `a32d21b`
(residual audit of all 43 API routes; Monkey work, not Bob's):
(1) webhook `safeAlert` recursed into itself, so duplicate/
quarantine/capacity ops alerts never fired — fixed; (2) zod issue
echo unbounded on judgment-search/courtroom/search (unknown-key
names and per-element issues echoed in full) — capped; (3) courtroom
schemas non-strict, smuggled flags silently stripped — now strict,
refused; (4) checkout/webhook unknown internal errors rethrown as
framework 500 — now constant generic JSON. Billing verified
hard-disabled outside sandbox; payments/external AI remain OFF.
Also merged since `9b6430e`: a11y next15 button-type guard `8369509`
(all 414 buttons explicit type, 0 risky — no implicit-submit defect
found) and full-verification record `587549c` at `6b7a03f` (docs
only). No BUG-001…BUG-010 status change is evidenced by these
slices; the 2026-12-25 ~14:36 IST refresh above remains the operative
status note (BUG-001/002/003/004/006 partial/open, BUG-007/008 open
for the app, BUG-005/009/010 implemented in canonical, not
live-closed). Manager-verified at `5fa0c05`: unit 3461/3461 (356
files), security 7/7, tsc exit 0; build/lint/integration not claimed
for `5fa0c05` (last full verification worker-run at `6b7a03f`: unit
3450/3450, security 7/7, tsc/lint/build exit 0, integration 116/116
via harness). Phases 0/65 verified; gates 0/12; Gate 0 open; Level A
0; pilot separate/unintegrated; rules undeployed; no green
CI/emulator proof; Bob baseline `1bb231a`, 0 commits.

## Refresh 2026-12-27 IST at canonical `98df642` — BUG-001…BUG-010 statuses unchanged

Slices merged since `de60b30` (25 commits): data registries residual `334874a` (media registry dimensions, draft verified claim fixed), a11y next18 `8c6fb42` (prefers-reduced-motion honoured), reports refresh at `de60b30` `57efc67` (docs only, figures held), a11y next19 `da28fb4` (forced-colors, prefers-contrast, 24px target floor, contenteditable focus), components2 residual `15ac128` (AiChamber API hrefs guarded, notebook double-submit), full-verification record at `35a11c8` `b4154c0` (docs only), ops2 doc-drift `8736db5` (doc-consistency guard), perf2 `b403991` (root loading boundary, code-split below-fold panels, priority gate), testsresidual `af0474b` (strict AC source check, env/mock isolation guard), home dynamic count `c55462c` (count 10 after perf2 EvidenceSpotlight split), i18n parity `2e33dd4` (danda is not Devanagari proof; residual parity guard), api residual2 `7824526` (in-handler 405 method guard on all remaining route handlers), a11y next20 `31adbd8` (title-only names, duplicate alt, menu/live-region misuse).
No BUG-001…BUG-010 status change is evidenced by these slices
(residual a11y/perf/test/i18n/api/docs hardening; api residual2
adds in-handler 405 guards but closes no registered bug); the
operative status note remains as previously recorded (BUG-001/
002/003/004/006 partial/open, BUG-007/008 open for the app,
BUG-005/009/010 implemented in canonical, not live-closed).
Worker-verified at `98df642`: unit 3652/3652 (377 files), security
7/7, `tsc --noEmit` exit 0; build/lint/integration not claimed for
`98df642`. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made).

## Refresh 2026-12-27 IST at canonical `92e2bb5` — BUG-001…BUG-010 statuses unchanged

Slices merged since `98df642` (13 commits): reports refresh at `98df642` `f17787e` (docs only, figures held), a11y next21 `e0121a8` (breadcrumb trails as ordered lists with aria-current), search/RAG residual `ca3dc56` (grounding, quarantine, PA/HI and weak-evidence guards), a11y next22 `6081ac0` (keyboard-scrollable table regions, named aside landmarks), hooks/lib client residual `58f4676` (legacy matchMedia, private-mode storage, PAN/Indic-digit PII, readPages timeout + dedupe), ops `deaf5fe` (redact Firestore/log PII, jsonNoStore override-proof), ops3 `92e2bb5` (split secret-shape fixtures so secret guard stays green).
No BUG-001…BUG-010 status change is evidenced by these slices
(residual a11y/search-RAG/ops/client/docs hardening; ops PII
redaction and secret-fixture split close no registered bug); the
operative status note remains as previously recorded (BUG-001/
002/003/004/006 partial/open, BUG-007/008 open for the app,
BUG-005/009/010 implemented in canonical, not live-closed).
Worker-verified at `92e2bb5`: unit 3687/3687 (382 files), security
7/7, `tsc --noEmit` exit 0; build/lint/integration not claimed for
`92e2bb5`. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made).

## Refresh 2026-12-27 IST at canonical `55e0c7a` — BUG-001…BUG-010 statuses unchanged

Slices merged since `92e2bb5` (12 commits): reports refresh at `92e2bb5` `8fc174a` (docs only, figures held), a11y next23 `6328794` (required-asterisk parity and error-to-field association), perf `e2f451b` (lazy Firestore in judgment detail, notebook and home workbenches; slim home-reference-data), perf4 `ff2876e` (`/special-statutes` First Load 595->204 kB, per-statute lazy split, content SHA-verbatim, route budget 210 gzip kB added; `check-route-budgets` drift on pre-existing routes flagged, under investigation in perf5), a11y next24 `aa09fcf` (selection state on 34 selector buttons via `aria-pressed`), deps2 `8f489a7` (removed zero-import `motion`/`@hookform/resolvers`/`class-variance-authority`/`@tailwindcss/typography` + 7 orphans, direct deps 29->25, lockfile deletions only; owner decisions pending: caret pinning, misclassified tooling to devDeps, eslint-config-next/next major, Actions SHA-pin).
No BUG-001…BUG-010 status change is evidenced by these slices
(perf/a11y/deps/docs hardening; perf4 route-budget drift on
pre-existing routes is flagged for perf5 investigation and closes
no registered bug); the operative status note remains as
previously recorded (BUG-001/002/003/004/006 partial/open,
BUG-007/008 open for the app, BUG-005/009/010 implemented in
canonical, not live-closed).
Manager-verified at `55e0c7a`: unit 3704/3704 (385 files), security 7/7, `tsc --noEmit` exit 0, `check:deps` exit 0. Build exit 0 at `70b9635` and on the perf4 branch; build/lint/integration not claimed for `55e0c7a` itself. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made).

## Refresh 2026-12-27 IST at canonical `e081974` — BUG-001…BUG-010 statuses unchanged

Slices merged since `55e0c7a` (13 commits): reports refresh at `55e0c7a` `b60ebf3` (docs only, figures held), a11y next25 `347c92e` (NDPS radiogroup keyboard pattern, `aria-keyshortcuts` on Ctrl+K triggers, `<time dateTime>` for displayed dates), perf5 `07fb3ec` (lazy precedent corpus on judgment detail + notebook, route budgets recalibrated — closes the perf4-flagged pre-existing-route `check-route-budgets` drift), ops4 `b2da744` (fail-closed opt-in load-harness error-rate gate), a11y next26 `255e042` (`lang` attributes for mixed-language labels, PA/HI blocks and authoring fields, WCAG 3.1.2), perf6 `a27d1b8` (advanced-practice chapter First Load 495->196 kB), test fix `e081974` (ChapterReader option assertions include next26 `lang` attributes).
No BUG-001…BUG-010 status change is evidenced by these slices (perf/a11y/ops/docs hardening; perf5 closes the perf4 route-budget drift flag, which was never a registered bug); the operative status note remains as previously recorded (BUG-001/002/003/004/006 partial/open, BUG-007/008 open for the app, BUG-005/009/010 implemented in canonical, not live-closed).
Manager-verified at `e081974`: unit 3731/3731 (390 files), security 7/7, `tsc --noEmit` exit 0, build exit 0, 15 route budgets OK. Lint/integration not claimed for `e081974` itself (last full verification worker-run at `35a11c8`, integration 116/116 via harness). Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made).

## Refresh 2026-12-27 IST at canonical `61a4194` — BUG-001…BUG-010 statuses unchanged

Slices merged since `e081974` (17 commits `e081974..61a4194`): reports10 refresh at `e081974` `e30fc9f` (docs only, figures held), a11y next27 `d913546` (copy-free input purpose hints on search/url inputs; digits-only `{length} / {max}` counters via `aria-describedby` for 12 public `maxLength` fields, no new copy), perf7 `163b34d` (lazy-load release/audit/tutor/hub clients, route budgets added), a11y next28 `51d9a4a` (digits-only counters for the remaining 42 admin `maxLength` fields; all 54 `maxLength` fields now countered, no new copy; `target=_blank` audit 40/40 already `rel=noopener noreferrer`), perf8 `ecd7178` (lazy-load workflows/judgments/digests/updates/lab/precedent/search clients, route budgets), ops5 `f350fae` (fail-closed scripts residual: argv refusal, lockfile shapes, route-budget gzip bytes, load-harness malformed-input refusal, empty pilot-evidence refusal), merges to `098c983`; then, since `098c983` (5 commits): ops6 `032a346` (fail-closed CI/emulator proof shape locks: suite count floors, toolchain assertions, step/script/firebase shape locks — shape locks only, not a green CI/emulator run), a11y next29 `dbf7a09` (88 decorative lucide icons hidden from assistive tech, last table wrapped in a scroll region), perf9 `e4b0e38` (lazy-load chamber/fir/phase/courtroom/diary/explore/law/drafting/evidence clients, route budgets), merges `abc5a63` and `61a4194`.
No BUG-001…BUG-010 status change is evidenced by these slices (perf/a11y/ops/docs hardening of already-registered subsystems; ops5/ops6 fail-closed script and CI-shape locks close no registered bug, and ops6 shape locks are not a green CI/emulator proof); the operative status note remains as previously recorded (BUG-001/002/003/004/006 partial/open, BUG-007/008 open for the app, BUG-005/009/010 implemented in canonical, not live-closed).
Last manager-verified unit result: **3769/3769 at `098c983`**. No manager full verification at current head `61a4194` is claimed in this refresh; the slices merged since `098c983` (ops6 `032a346`, a11y next29 `dbf7a09`, perf9 `e4b0e38`) are **worker-targeted only, pending manager full verify** — their worker test evidence is not restated here as a manager-verified count, and no unit/security/typecheck/build/lint/integration total for `61a4194` is invented. Prior manager-verified head `e081974` (unit 3731/3731, 390 files; security 7/7; `tsc --noEmit` exit 0; build exit 0; 15 route budgets OK) remains the historical record in the section below, not a `61a4194` result. Infrastructure implemented **85.9/100** and subsystem-verified **56.4/100** are **HELD** method-v1 **internal estimates scored 2026-12-26 at `b00f094`/`a42a3b9`** (85.91/56.44 unrounded), **not scored at, and never to be quoted as, current head `61a4194`**; never shorten subsystem-verified to "verified". Point-by-point scoring for the 307 commits since `b00f094` is still owed, so no movement is claimed and none is invented; test-count growth alone earns no movement under method v1. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof at a named head, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No production deployment and no live-payments claim is made.

## Refresh 2026-12-27 IST at canonical `674bcfb` — BUG-001…BUG-010 statuses unchanged

Slices merged since `61a4194` (21 commits `61a4194..674bcfb`): reports11 docs refresh at `61a4194` `6a26089` (docs only, figures held), sec-next `0023bf8` (fail-closed href guards for runtime-derived links), perf10 `7a86813` (lazy-load roadmap/design/settings/notices/advanced/plans clients and islands, budget routes), perf11 `39e45db` (lazy-load home/precedents/daily/courses/statutes/pricing clients, ratchet budgets), sec-next2 `3a1d085` (fail-closed persisted last-visited href/record), a11y next30 `67dc0fb` (announce status messages — 4 feedback blocks get live roles, 8 transient button confirmations feed persistent sr-only status regions, WCAG 4.1.3), sec-next3 `8f41ade` (fail-closed hash decode + practice branch store parse), perf12 `2c06b6f` (lazy-load lesson/course/judgment detail clients and chapter/phase/explore islands, ratchet budgets), sec-next4 `01960ed` (fail-closed persisted guest/Firestore lesson progress), a11y next31 `d3408ac` (focusable tabpanels x24, named account menu, printable disclosure, keyboard-scrollable notices), perf13 `e500278` (lazy-load admin/notebook whole-page bodies, ratchet budgets: admin 414->107 kB First Load, notebook 208->107 kB, budgets 424->109 and 212->109 gzip kB; all 38 routes budgeted, max 107 gzip kB measured), test-pin updates `a8c6f97` and `c365818`, merges to `674bcfb`.
No BUG-001…BUG-010 status change is evidenced by these slices (security/perf/a11y/docs hardening of already-registered subsystems; sec-next–sec-next4 fail-closed guards, perf10–perf13 lazy-load/route budgets and a11y next30–next31 close no registered bug, and route budgets are not a green CI/emulator proof); the operative status note remains as previously recorded (BUG-001/002/003/004/006 partial/open, BUG-007/008 open for the app, BUG-005/009/010 implemented in canonical, not live-closed).
Manager-verified at `674bcfb`: unit 3834/3834 (408 files) exit 0, security 7/7 exit 0, `tsc --noEmit` exit 0, production build exit 0, route budgets all 38 OK exit 0. Lint/integration NOT run at `674bcfb` — not claimed for `674bcfb` itself. Infrastructure implemented **85.9/100** and subsystem-verified **56.4/100** are **HELD** method-v1 **internal estimates scored 2026-12-26 at `b00f094`/`a42a3b9`** (85.91/56.44 unrounded), **not scored at, and never to be quoted as, current head `674bcfb`**; never shorten subsystem-verified to "verified". Point-by-point scoring for the 328 commits since `b00f094` is still owed, so no movement is claimed and none is invented; test-count growth alone earns no movement under method v1. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No production deployment and no live-payments claim is made.

## Refresh 2026-12-27 IST at canonical `1c92d72` — BUG-001…BUG-010 statuses unchanged

Slices merged since `674bcfb` (10 commits `674bcfb..1c92d72`): reports12 docs refresh at `674bcfb` `d528c47` + PROJECT-STATUS banner `8bda902` (docs only, figures held), sec-next5 `a5fff76` (bound oversized branch-store raw string at 8,000,000 chars and research poll token at 2048, both fail-closed), ops7 `524c3ec` (durable adapter contract parity between the in-memory and Firestore-like EntitlementQuotaStore adapters; fail-closed corrupt stored reservations/subscription records; no live wiring — payments/external AI remain OFF, rules undeployed), perf14 `ddc7ac6` (font preloads cut 185->101 kB per route; Source Serif italic and Noto Sans Gurmukhi now load on demand via @font-face with display:swap, families/weights/subsets unchanged, JS and route budgets unchanged), a11y next32 `14345d9` (dark-mode accent ink tokens, placeholder AA, scroll padding, fieldset groups, search landmark, pill-link target floor), merges to `1c92d72`.
No BUG-001…BUG-010 status change is evidenced by these slices (security/ops/perf/a11y/docs hardening of already-registered subsystems; sec-next5 fail-closed bounds, ops7 durable adapter contract parity with no live wiring, perf14 font-preload cuts and a11y next32 close no registered bug, and route budgets are not a green CI/emulator proof); the operative status note remains as previously recorded (BUG-001/002/003/004/006 partial/open, BUG-007/008 open for the app, BUG-005/009/010 implemented in canonical, not live-closed).
Manager-verified at `1c92d72`: unit 3855/3855 (412 files) exit 0, security 7/7 exit 0, `tsc --noEmit` exit 0, production build exit 0, route budgets all OK exit 0, shared First Load 105 kB. Lint/integration NOT run at `1c92d72` — not claimed for `1c92d72` itself. Infrastructure implemented **85.9/100** and subsystem-verified **56.4/100** are **HELD** method-v1 **internal estimates scored 2026-12-26 at `b00f094`/`a42a3b9`** (85.91/56.44 unrounded), **not scored at, and never to be quoted as, current head `1c92d72`**; never shorten subsystem-verified to "verified". Point-by-point scoring for the 338 commits since `b00f094` is still owed, so no movement is claimed and none is invented; test-count growth alone earns no movement under method v1. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof at a named head, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No production deployment and no live-payments claim is made.
