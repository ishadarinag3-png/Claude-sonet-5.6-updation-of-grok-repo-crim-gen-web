# Test Results

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Baseline inventory: 90 unit files, 29 integration files, 1 security file, 3 browser scripts. Prior PHASE-AUDIT results are stale for this tree and are not claimed as current.

Current run status at report creation: dependency install (`bun install --frozen-lockfile`) in progress; typecheck/lint/unit/security/build results pending and will replace this section with exact commands, exit codes and counts. No result is claimed before it runs.

## Refresh 2026-12-24 01:18 IST (supersedes pending-install note above)
Canonical HEAD `8e8e53d` on `muse/commercial-features-legal-data` (entitlements, Bob P0 rescue, a11y/performance merged). Exact evidence: unit **620/620**, security **7/7**, typecheck pass, lint pass (Manager 6/7 verification on merged tree). Dependency install is complete; the "in progress / pending" line above is superseded. Professional-gating branch `monkey/professional-gating` adds owner/entitlement route gates; its own run results are recorded in the branch commit report.

## Refresh 2026-12-24 04:43 IST (supersedes 620/620 above)
Canonical HEAD `c7ce8aa` on `muse/commercial-features-legal-data`, clean tree. `npm test` (`bun test tests/unit`): **673 pass, 0 fail, 673 tests across 98 files**, exit 0. Security/typecheck/lint/build were not re-run in this check and are not claimed here.

## Refresh 2026-12-24 06:40 IST (night-shift check)
Canonical HEAD `bda1e2c` on `muse/commercial-features-legal-data`, clean tree before this note. `npm run test:security` (`bun test tests/security`): **7 pass, 0 fail**, exit 0. `npm run typecheck` (`tsc --noEmit`): exit 0. `npm run lint` (`eslint .`): exit 0. Unit tests not re-run in this check; last verified unit result remains 673/673 at `c7ce8aa` above. Build not re-run and not claimed. Pilot V2 full-DB verification (separate workspace) last completed verdict was FAIL on canonical-text dedupe (59 duplicate canonical_sha256 among 10,567 publishable; Level A 0) with a re-verification in progress under Night Manager 23 — pilot not integrated into the app, no commercial coverage claim.

## Refresh 2026-12-24 ~06:55 IST (supersedes interim Pilot V2 dedupe FAIL above)
The interim Pilot V2 full-DB verdict recorded in the 06:40 refresh (FAIL on canonical-text dedupe, 59 duplicate `canonical_sha256` among 10,567 publishable) is **superseded** by the completed Night Manager 23 re-verification: **PASS** — **10,508 Level B**, **439 Level D**, **Level A 0**, **50,570 chunks**, quarantine **leak 0**, **duplicate publishable 0**. The earlier FAIL must not be cited as the current pilot verdict.

Night Manager 24 evaluation (relaxed v2, **draft/unreviewed** — not a qualified benchmark): latency **p50 760 / p95 1671**, exact-citation **1.0**, adversarial abstention **0.833**, **leak 0**; **Punjabi/Hindi (PA/HI) abstention 0** — multilingual abstention is an open gap, not a pass.

Screenshot refresh: **60/60** captures across **EN/PA/HI × desktop/iPhone**. Lighthouse: home **77**, courses **77**, judgment-search **82**. Axe: desktop has a **serious** finding (Search label); iPhone **0** findings in this run. The desktop Search-label issue remains open until fixed and re-scanned.

Caveats (unchanged): the pilot corpus is **not integrated into the app**, source-legality/counsel **Gate 0 remains open**, Level A is 0, and **no commercial coverage, publication or readiness claim** may be made from these pilot/eval/screenshot numbers.

## Refresh 2026-12-24 at canonical `060b80c` — verification PENDING, no counts claimed

Canonical HEAD has advanced to **`060b80c`** (merge of `monkey/residual3`;
lesson-slim `aaee759` and residual3 `d6beec4` included). **Verification at
`060b80c` is pending the junior-1 result** — unit, security, typecheck, lint
and build counts for this HEAD are not yet recorded here and must not be
inferred from earlier HEADs.

Last verified counts, each tied to its own HEAD:

- Unit **676 pass / 0 fail / 99 files**, security **7/7**, typecheck exit 0,
  lint exit 0 — at canonical **`b85961c`** (freshly run, recorded in
  `MORNING-SUMMARY-2026-12-24.md` §2). This supersedes the 673/673 at
  `c7ce8aa` and the security/typecheck/lint run at `bda1e2c` above.
- Pilot v2-full DB verification PASS (separate workspace, not integrated):
  10,508 Level B / 439 Level D / **Level A 0** / 50,570 chunks, quarantine
  leak 0. Privacy disposition of the 50 hold-outs inside v2 quarantine is
  now confirmed by ID-level join (50/50 Level D, leak 0, still held pending
  human review) — see pilot report
  `night-20261224-privacy-disposition.md`.

Caveats unchanged: phases **0/65 verified** (2 implemented-unverified, 53
partial, 6 placeholder/sample, 3 blocked, 1 not implemented); Bob baseline
`1bb231a`, 0 commits, headless zero-output, P0 rescue not Bob's; Gate 0
open; payments/external AI OFF; Firestore rules undeployed; **no commercial
coverage claim**.

## Refresh 2026-12-24 at canonical `060b80c` — VERIFIED (supersedes PENDING above)

Freshly run at `060b80c`, tree clean before/after: unit **708 pass / 0 fail
(106 files)**, security **7/7**, typecheck exit 0, lint exit 0, production
build exit 0 (72/72 static pages). First Load JS: `/` 379 kB, `/courses`
351 kB, `/judgment-search` 388 kB, `/judgments` 408 kB, `/daily-judgments`
327 kB, lesson route `/courses/[courseSlug]/[lessonSlug]` **379 kB**
(lesson-slim `aaee759` merged; was ~4.2 MB). Screenshot spot re-capture at
`060b80c`: 36/36 EN/PA/HI × iPhone/desktop × home/judgment-search/pricing,
axe **0 violations** (EN desktop+iPhone, 3 pages, initial DOM); residual
joins absent, judgment-search guest jargon gone, pricing "1 seat" fixed,
iPhone home ~9.6 screens. Still open: iPhone bilingual pill truncates to
"EN+ਪੰ"; desktop home body overflow 1468px vs 1440 viewport (EN).
Pack: `screenshot-pack/spot-2026-12-24-060b80c/`. Caveats unchanged above.

## Refresh 2026-12-25 00:40 IST at canonical `45022ab`
Merged since `060b80c`: `9d2dbae`, `73696f4`, `ba37849`, `3181e6c`, `06c48ed`, `0fc514b` (merge `45022ab`). Freshly run this run at `45022ab`: unit **729 pass / 0 fail (109 files)**, security **7/7**, typecheck exit 0, lint exit 0. Production build was not re-run this run; earlier build/First Load figures remain tied to their own HEADs and must not be cited for `45022ab`. The `060b80c` residuals (iPhone pill truncation, desktop home overflow) were fixed in code by `9d2dbae`/`3181e6c` and spot-captured at `70984cf` (pre-`3181e6c` pack; no re-capture at `45022ab` yet). Caveats unchanged: phases 0/65 verified, Bob baseline 0 commits, Gate 0 open, Level A 0, pilot not integrated, payments/external AI OFF, rules undeployed, no commercial coverage claim.

## Refresh 2026-12-25 10:40 IST at canonical `e93b029`
Merged since `40808b1`: i18n aria residual `380f6ae`, shared chrome
`1e0146f`, treatment labels `59cf849`, reading-toolbar i18n `25b33e5`
(merge `e93b029`). Freshly run at `e93b029`: unit **746 pass / 0 fail
(111 files)**, security **7/7**, typecheck exit 0, lint exit 0. Build not
re-run this run. Caveats unchanged: phases 0/65 verified, Bob baseline
0 commits, Gate 0 open, Level A 0, pilot not integrated, payments/external
AI OFF, rules undeployed, no commercial coverage claim.

## Refresh 2026-12-25 12:47 IST at canonical `e451d61`
Merged `monkey/daily-legal-i18n` (`9a3b196`): `/daily-judgments` and
`/legal/notices` guest chrome localised EN/PA/HI (40 new keys/language,
parity tested; PA/HI drafts await Sim review). Legal notice body remains
authoritative English with a localised draft-translation notice for PA/HI
readers; catalogue data labels and `PublicCourtStatusDesk` internals remain
English residuals. Freshly run at `e451d61`: unit **753 pass / 0 fail
(112 files)**, security **7/7**, typecheck exit 0, lint exit 0. Build not
re-run this run. Caveats unchanged: phases 0/65 verified, Bob baseline
0 commits, Gate 0 open, Level A 0, pilot not integrated, payments/external
AI OFF, rules undeployed, no commercial coverage claim.

## Refresh 2026-12-25 ~14:36 IST at canonical `9a79d23` — Monkey Team resume verification (supersedes all pending lines above)

Freshly run this run in worktree `CLPAV4-resume-reports` on branch
`monkey/resume-reports-9a79`, branched from canonical `9a79d23`
(`muse/commercial-features-legal-data`, clean). `node_modules` was symlinked
from the canonical tree after verifying identical `bun.lock` and
`package.json` SHA-256 hashes; no install was performed and no dependency
was changed.

- Unit: `bun test tests/unit` — **753 pass / 0 fail, 753 tests across 112
  files, exit 0**.
- Security: `bun test tests/security` — **7 pass / 0 fail, exit 0**.
- Typecheck: `bun run typecheck` (`tsc --noEmit`) — **exit 0**.
- Lint: `bun run lint` (`eslint .`) — **exit 0**.
- Production build: **not run this run** (parallel Monkey slices; ~1 GB RAM
  available at verification time). No build result is claimed for `9a79d23`;
  earlier build/First Load figures remain tied to their own HEADs.

This supersedes every "pending", "in progress" and "not yet recorded"
verification line earlier in this file, including the baseline
dependency-install note and the `060b80c` PENDING section (already superseded
by its VERIFIED section). Merged since `45022ab`: reports reconciliation
`0b327f5`, i18n aria residual `380f6ae`, shared chrome `1e0146f`, treatment
labels `59cf849`, reading-toolbar i18n `25b33e5`, daily-legal i18n `9a3b196`
(canonical `9a79d23`).

Caveats unchanged and explicit: phases **0/65 verified**; judgment
source-legality/privacy **Gate 0 open**; **Level A 0** (no official-verified
badge may be shown); pilot corpus not integrated into the app; **payments and
external AI OFF**; Firestore **rules undeployed** (green-CI emulator proof
still required before any deployment decision); IBM **Bob 0 commits**
(baseline `1bb231a`, headless zero-output — P0 rescue was Monkey work, not
Bob's); no commercial coverage or launch claim.

## Refresh 2026-12-25 at canonical `421e3b6` — scorecard denominators

Freshly run in worktree `CLPAV4-infra-scorecard2`: unit **856 pass / 0 fail across 126 files** at canonical; branch adds 3
denominator-lock tests for **859/859 across 127 files**. Scorecard at `reports/INFRASTRUCTURE-SCORECARD.md`:
implemented 61.8/100, subsystem-verified 36.2/100, verified phases headline
**0/65**, commercial gates **0/12**, content separate (Level A 0; live pilot
Level B 10,731 / Level D 216; V2 Level B 10,508 / Level D 439; in-app 25).
Security/typecheck/lint/build results for this refresh are recorded in the
branch commit report; no result is claimed here beyond the unit run above.

## Scorecard refresh 2026-12-25 at 3c1e676

Verified phases 0/65 = 0%. Infrastructure implemented 66.8/100, subsystem-verified 40.0/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed. See INFRASTRUCTURE-SCORECARD.md.
## Full verification 2026-12-25 16:31 IST at canonical `3c1e676`

Freshly run in worktree `CLPAV4-infra-fullverify` on branch
`monkey/infra-full-verify`, branched from canonical `3c1e676`
(`muse/commercial-features-legal-data`, clean before verification).
`node_modules` was symlinked from the canonical tree after verifying
identical `package.json` and `bun.lock` SHA-256 hashes; no install was
performed and no dependency was changed. Bun 1.4.4, Node v24.22.1,
Next.js 15.5.29.

| Check | Command | Result | Exit |
|---|---|---|---|
| Unit | `bun test tests/unit` | **913 pass / 0 fail, 136 files** | 0 |
| Security | `bun test tests/security` | **7 pass / 0 fail, 1 file** | 0 |
| Typecheck | `bun run typecheck` (`tsc --noEmit`) | no errors | 0 |
| Lint | `bun run lint` (`eslint .`) | no errors/warnings output | 0 |
| Dependency checker | `node scripts/check-dependencies.mjs` | pass with warnings below | 0 |
| Production build | `bun run build` (`next build`) | compiled, **72/72 static pages**, no warning/error lines in log | 0 |
| Route budgets | `node scripts/check-route-budgets.mjs` | all six guest routes within budget | 0 |
| Integration | `SMOKE_BASE_URL=http://127.0.0.1:3107 bun test tests/integration` against local production server (`next start -p 3107`) | **115 pass / 1 fail, 116 tests, 29 files** | 1 |

The single integration failure is pre-existing and unchanged from the
perf2 lane report: `tests/integration/http-smoke.test.ts:33` asserts the
homepage HTML includes the Punjabi Gurmukhi scales term `ਤੱਕੜੀ`
(AssertionError: "Missing Punjabi Gurmukhi Scales terminology"). It was
not fixed in this verification slice (report-only scope). Local
`/api/health` returned 200 with payments off, external AI off, rules
undeployed, Gate 0 open, Level A 0, `commercialReady:false`. Server
log note: `next start` warns it does not work with
`output: standalone` configuration; the server still served the suite.

Route budgets (gzip First Load / budget): `/` 197/210 kB,
`/pricing` 157/165 kB, `/judgments` 233/245 kB, `/courses` 168/177 kB,
`/judgment-search` 206/215 kB, `/daily-judgments` 178/187 kB.
Build First Load JS: `/` 201 kB, `/pricing` 160 kB, `/judgments`
238 kB, `/courses` 172 kB, `/judgment-search` 210 kB,
`/daily-judgments` 182 kB; shared by all 104 kB. Heaviest non-guest
routes in the same build (observation, not budget-gated): `/admin`
1.46 MB, `/advanced-practice/[phase]/[chapter]` 439 kB,
`/practice-lab` 418 kB, `/judgments/[slug]` 408 kB,
`/courses/[courseSlug]/[lessonSlug]` 397 kB.

Dependency checker warnings (exit 0, unchanged from the dependency
audit): unused candidates `@hookform/resolvers`,
`class-variance-authority`, `motion`, `@tailwindcss/typography`;
build/type tooling in runtime dependencies
(`@firebase/eslint-plugin-security-rules`, `@types/dompurify`,
`autoprefixer`, `postcss`); `eslint-config-next@16.0.8` paired with
Next `^15.4.9`; GitHub Actions `actions/checkout@v4` and
`oven-sh/setup-bun@v2` not SHA-pinned. Lockfiles: root 1,211 entries /
1,011 unique names / 85 multi-version, rules 114 / 113 / 1, all
integrity-hashed and registry-only; 5 licence exceptions registered
(MPL/LGPL/unknown). No vulnerability-free claim is made (no online
advisory scan run).

Not run in this verification: Firestore emulator/rules behavioural
proof, axe/screenshot pack, Lighthouse.
No result is claimed for those at `3c1e676`.

Caveats unchanged and explicit: phases **0/65 verified**; Gate 0 open;
**Level A 0**; pilot corpus not integrated; **payments and external AI
OFF**; Firestore **rules undeployed**; Bob **0 commits**; no commercial
coverage or launch claim.

## Axe/screenshot pack at 811b6d0 (2026-12-25, infra-axe-pack)

Full 60-combination EN/PA/HI axe + screenshot pack, same local
production build (exit 0): screenshots 120/120 HTTP 200; axe
violation nodes 0/60 (EN 0, PA 0, HI 0), incomplete 7, errors 0.
Detail: `reports/AXE-PACK-2026-12-25-811b6d0.md`; pack in
`screenshot-pack/spot-2026-12-25-811b6d0/`. Initial DOM only;
per-device QA and Sim sign-off still open; phases 0/65 verified.

## Scorecard refresh 2026-12-25 at b4019bd

Verified phases 0/65 = 0%. Infrastructure implemented 69.5/100, subsystem-verified 42.4/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.

## Full verification 2026-12-25 17:15 IST at canonical `2153ca0`

Freshly run in worktree `CLPAV4-infra-fullverify2` on branch
`monkey/infra-full-verify2`, branched from canonical `2153ca0`
(`muse/commercial-features-legal-data`, clean before verification).
`node_modules` was symlinked from the canonical tree after verifying
identical `package.json` and `bun.lock` SHA-256 hashes; no install was
performed, no dependency was changed, and the symlink was removed
before commit. Bun 1.4.4, Node v24.22.1, Next.js 15.5.29.

| Check | Command | Result | Exit |
|---|---|---|---|
| Unit | `bun test tests/unit` | **1012 pass / 0 fail, 152 files** | 0 |
| Security | `bun test tests/security` | **7 pass / 0 fail, 1 file** | 0 |
| Typecheck | `bun run typecheck` (`tsc --noEmit`) | no errors | 0 |
| Lint | `bun run lint` (`eslint .`) | no errors/warnings output | 0 |
| Dependency checker | `node scripts/check-dependencies.mjs` | pass with warnings below | 0 |
| Production build | `bun run build` (`next build`) | compiled in 82s, **73/73 static pages** | 0 |
| Route budgets | `node scripts/check-route-budgets.mjs` | **all 11 routes within budget** | 0 |
| Integration | `SMOKE_BASE_URL=http://127.0.0.1:3227 bun test tests/integration` against local production server (`next start -p 3227`) | **115 pass / 1 fail, 116 tests, 29 files** | 1 |

The single integration failure is new since the `3c1e676` full
verification (whose sole failure, the homepage Punjabi scales term,
is now fixed and passes):
`tests/integration/http-smoke.test.ts:190` expects
`POST /api/practice/upload` to return **403**
`REAL_CLIENT_UPLOADS_PROHIBITED`, but the production server returned
**503** `API_RATE_LIMIT_IDENTITY_UNAVAILABLE`
("Rate-limit identity is unavailable: configure a trusted proxy or
pass a verified caller uid."). Reproduced by direct `curl` against
the same server. This is the general non-AI API rate-limit guard
merged at canonical head `2153ca0` (`a7f0e0a`) failing closed before
the upload-prohibition response when no trusted proxy / verified uid
is configured. It was not fixed in this verification slice
(report-only scope); manager/next slice should decide whether the
upload prohibition (or other deterministic refusal routes) must
answer before rate-limit identity resolution, or the integration
expectation/config must change. Local `/api/health` returned 200
with payments off, external AI off, rules undeployed, Gate 0 open,
Level A 0, `commercialReady:false`. Server log notes: `next start`
warns it does not work with `output: standalone` configuration (the
server still served the suite), and `GEMINI_API_KEY` is not
configured locally (external AI OFF by design).

Route budgets (gzip First Load / budget): `/` 200/210 kB,
`/pricing` 161/165 kB, `/judgments` 238/245 kB, `/courses`
173/177 kB, `/judgment-search` 210/215 kB, `/daily-judgments`
183/187 kB, `/admin` 372/390 kB, `/courses/[courseSlug]`
170/174 kB, `/courses/[courseSlug]/[lessonSlug]` 209/216 kB,
`/precedents` 195/201 kB, `/practice-lab` 228/236 kB.
Build First Load JS: `/` 205 kB, `/pricing` 165 kB, `/judgments`
243 kB, `/courses` 177 kB, `/judgment-search` 215 kB,
`/daily-judgments` 187 kB, `/admin` 380 kB; shared by all 104 kB.
Heaviest routes in the same build (observation):
`/advanced-practice/[phase]/[chapter]` 439 kB, `/judgments/[slug]`
413 kB, `/notebook` 384 kB, `/admin` 380 kB, `/release-readiness`
324 kB, `/verification-audit` 316 kB, `/practice-hub` 303 kB.

Dependency checker warnings (exit 0, unchanged from the dependency
audit): unused candidates `@hookform/resolvers`,
`class-variance-authority`, `motion`, `@tailwindcss/typography`;
build/type tooling in runtime dependencies
(`@firebase/eslint-plugin-security-rules`, `@types/dompurify`,
`autoprefixer`, `postcss`); `eslint-config-next@16.0.8` paired with
Next `^15.4.9`; GitHub Actions `actions/checkout@v4` and
`oven-sh/setup-bun@v2` not SHA-pinned. Lockfiles: root 1,211 entries /
1,011 unique names / 85 multi-version, rules 114 / 113 / 1, all
integrity-hashed and registry-only; 5 licence exceptions registered
(MPL/LGPL/unknown). No vulnerability-free claim is made (no online
advisory scan run).

Not run in this verification: Firestore emulator/rules behavioural
proof, axe/screenshot pack, Lighthouse. No result is claimed for
those at `2153ca0`.

Caveats unchanged and explicit: phases **0/65 verified**; Gate 0 open;
**Level A 0**; pilot corpus not integrated; **payments and external AI
OFF**; Firestore **rules undeployed**; Bob **0 commits**; indexing OFF;
no commercial coverage or launch claim.

## Recorded localhost load run — 2026-12-25, canonical `78f3ce5`

First recorded run of `scripts/load-harness.mjs` against a production
build served on `127.0.0.1` only; full report
`reports/LOAD-RUN-2026-12-25-78f3ce5.md`. Per-route concurrency 10,
200 requests each on `/`, `/pricing`, `/courses`, `/judgments`,
`/judgment-search`, `/daily-judgments`, `/precedents`, `/api/health`:
all 200/200 HTTP 200, errors 0; worst p95 `/judgments` 398.91 ms,
`/` 391.81 ms; `/api/health` p50/p95/p99 18.23/72.94/102.67 ms.
Combined concurrency 20, 1,000 requests: errors 0, p50 205.29 ms,
p95 810.19 ms, p99 1,309.78 ms. Shared-VM CPU contention caveat
applies; no staging/production load, payments/external AI OFF,
Gate 0 open, Level A 0, rules undeployed, phases 0/65 verified.

## Scorecard refresh 2026-12-25 at c44a264

Verified phases 0/65 = 0%. Infrastructure implemented 71.2/100, subsystem-verified 44.0/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.
## Axe rerun — 2026-12-25, canonical `c44a264`

Full 60-combination axe rerun (10 guest routes × EN/PA/HI ×
desktop 1440×900 / iPhone 390×844, @axe-core/playwright 4.14.1,
initial DOM ~2.5s settle, guest/no-login, local production build
exit 0 served 127.0.0.1:3227; axe-only, no screenshots): violation
nodes EN 0/20, PA 0/20, HI 0/20 — total 0 across 60, errors 0,
incomplete EN 3 / PA 2 / HI 2, all HTTP 200, html lang verified.
Evidence `screenshot-pack/axe-2026-12-25-c44a264/`, report
`reports/AXE-RERUN-2026-12-25-c44a264.md`. Launch gate 11 not
closed (per-device QA + Sim sign-off open); phases 0/65 verified,
Gate 0 open, Level A 0, rules undeployed, payments/external AI OFF.

## Build verification — 2026-12-25, canonical `e5e4406` (with middleware)

Report-only slice on branch `monkey/infra-build-verify`, based on
canonical `e5e4406` (merge: verified uid API rate limit identity;
unit 1059 per manager handoff, not re-run in this slice).
`package.json`/`bun.lock` hashes matched canonical; `node_modules`
symlinked from canonical for the run and removed before commit.
Toolchain: Bun 1.4.4, Node v24.22.1, Next.js 15.5.29.
Middleware present at root `middleware.ts` (matcher `/api/:path*`,
request-ID propagation).

### Lint — PASS

`bun run lint` (`eslint .`): **exit 0**, no warnings or errors output.

### Production build — FAIL (exact failure)

`bun run build` (`next build`): **exit 1**. Webpack compiled
successfully in 50s, linting skipped by Next, then type validity
failed:

```
app/api/health/route.ts
Type error: Route "app/api/health/route.ts" has an invalid "GET" export:
  Type "Request | undefined" is not a valid type for the function's first argument.
    Expected "NextRequest | Request", got "Request | undefined".
      Expected "NextRequest | Request", got "undefined".
Next.js build worker exited with code: 1 and signal: null
```

Root cause: `app/api/health/route.ts` declares
`export async function GET(request?: Request)` (optional first
parameter, introduced in `454eaf6` observability wiring so unit
tests can call `GET()` with no argument). Next.js route-type
validation requires the first argument to be exactly
`NextRequest | Request`; `Request | undefined` is rejected. This is
the only route handler in `app/api/**` with an optional request
parameter. No code was changed in this report-only slice; the fix
for the manager/next slice is to make the parameter required
(`GET(request: Request)`) and update direct unit-test callers to
pass a `Request`, or split the handler from the exported route
function.

Consequence: no `.next/BUILD_ID` was produced, so
`next start -p 3217` fails with "Could not find a production build
in the '.next' directory" (exit 1). Production integration could
not be run at this head. Follow-up `bun run typecheck` after the
failed build also exits 2, solely from the generated
`.next/types/app/api/health/route.ts` ParamCheck for the same
`Request | undefined` signature; no other type errors were reported.

### Integration — production BLOCKED; dev-server fallback run recorded

Because the production build failed, `bun test tests/integration`
could not be run against a production server at `e5e4406`. As
fallback evidence only, the suite was run against a local dev
server (`next dev -p 3217 -H 127.0.0.1`,
`SMOKE_BASE_URL=http://127.0.0.1:3217`):

- Result: **72 pass / 44 fail / 1 error, 116 tests, 29 files,
  exit 1, 212.74s.** This is **not** a production integration
  result and must not be quoted as one.
- Middleware verified live on the dev server: `GET /api/health`
  returned HTTP 200 with an `x-request-id` response header matching
  the structured API log line (`api.request.completed`,
  provider `off`, external sending disabled), body gates payments
  `off`, external AI `off`, Firestore rules `undeployed`, Gate 0
  `open`, Level A `0`, `commercialReady:false`,
  `Cache-Control: no-store`.
- Failure composition: the dev server was OOM-killed by the OS
  (shared VM, 2 OOM kills recorded) while compiling
  `/api/practice-hub`, after which remaining tests failed with
  `ECONNREFUSED`/`ECONNRESET` (50 `ECONNREFUSED` mentions in the
  log). Earlier failures were dev-mode first-compile timeouts
  (18 tests hitting the 5000ms test timeout, plus fetch
  `TimeoutError`s and the 30s core-routes test) — dev compilation
  per route exceeds integration timeouts that a production build
  does not. One pre-OOM failure matches the previously recorded
  open item: http-smoke "rejects anonymous callers on all 5
  /api/ai/* routes" (22.5s, fetch timeout in dev mode; the
  production-mode rate-limit-identity behaviour recorded at
  `2153ca0` was not re-verified here).
- No new assertion-level application failure was isolated before
  the OOM kill; equally, integration at this head is **not**
  verified. It must be re-run against a production build after
  the health-route signature fix.

### Not run / caveats

Unit and security suites were not re-run in this slice (manager
handoff: unit 1059 at `e5e4406`). Firestore emulator/rules proof,
axe, Lighthouse and route budgets were not run (budgets require a
successful build). Caveats unchanged: phases **0/65 verified**;
Gate 0 open; **Level A 0**; pilot corpus not integrated;
**payments and external AI OFF**; Firestore **rules undeployed**;
indexing OFF; no deployment, no commercial coverage or launch
claim. The build failure above blocks any production-readiness
claim at `e5e4406` until fixed and re-verified.

## Build verification rerun — 2026-12-25, canonical `9aa9028`

Report-only slice on branch `monkey/infra-build-verify2` (worktree
`CLPAV4-infra-buildverify2`), after the health-route signature fix
`9aa9028` (`GET(request: Request)`). No code changed. `node_modules`
was symlinked from canonical (identical `package.json`/`bun.lock`
SHA-256) and removed before commit; no install, deployment, live
payments, external AI, rules deployment or paid infrastructure.

| Check | Command | Result | Exit |
|---|---|---|---|
| Production build (1st attempt) | `bun run build` (`next build`) | FAIL in `next/font` Google loader: `TypeError: Cannot read properties of null (reading '1')` at `app/layout.tsx`, webpack errors | 1 |
| Production build (retry, same head/tree) | `bun run build` | **Compiled successfully in 32.4s, 73/73 static pages**, no warning/error lines in final log | 0 |
| Route budgets | `node scripts/check-route-budgets.mjs` | **all 11 routes within budget** | 0 |
| Production integration | `SMOKE_BASE_URL=http://127.0.0.1:3297 bun test tests/integration` against local production server (`next start -p 3297 -H 127.0.0.1`) | **47 pass / 69 fail, 116 tests, 29 files, 4.97s** | 1 |

The first build failure was a transient `next/font/google` loader
failure (font fetch/parse under parallel Monkey load); the identical
retry at the same head succeeded, so the health-route type failure
recorded at `e5e4406` is fixed and production build is verified at
`9aa9028`. Build First Load JS: `/` 205 kB, `/pricing` 165,
`/judgments` 243, `/courses` 177, `/judgment-search` 215,
`/daily-judgments` 187, `/admin` (budget gzip 372/390),
shared 104 kB, middleware 57.1 kB. Route budgets (gzip/budget):
`/` 200/210, `/pricing` 161/165, `/judgments` 238/245,
`/courses` 173/177, `/judgment-search` 210/215,
`/daily-judgments` 183/187, `/admin` 372/390,
`/courses/[courseSlug]` 170/174,
`/courses/[courseSlug]/[lessonSlug]` 209/216,
`/precedents` 195/201, `/practice-lab` 228/236 kB.

### Integration — production FAIL, single dominant cause

Local `/api/health` returned HTTP 200 with `x-request-id`,
`Cache-Control: no-store`, payments `off`, external AI `off`,
Firestore rules `undeployed`, Gate 0 `open`, Level A `0`,
`commercialReady:false` — the exempt health route works in
production. The 69 integration failures are dominated by one cause:
guarded `/api/*` routes return **503**
`API_RATE_LIMIT_IDENTITY_UNAVAILABLE` ("Rate-limit identity is
unavailable: configure a trusted proxy or pass a verified caller
uid."), reproduced by direct `curl` on `/api/advocate-diary`.
Status-mismatch composition in the log: 36× `503 !== 200`,
13× `503 !== 401`, 16× `503 !== 422`, plus payload-loop 422
expectations receiving the same 503. Page-render tests pass;
API-behaviour tests cannot reach their handlers.

This is the fail-closed general API rate-limit guard (merged
`a7f0e0a`, verified-uid identity `8246731`) operating as designed:
in production, without a trusted proxy
(`CLPA_TRUST_PROXY_HEADERS=true` behind a proxy that overwrites
forwarded headers), a verified caller uid, and an injected durable
shared-quota adapter, every non-exempt API route returns 503 before
handler logic. Only `GET/HEAD /api/health`, exact
`POST /api/practice/upload` and `OPTIONS` are exempt. The
integration suite's expectations predate this guard scope, so
production integration is **not verified** at `9aa9028` and must
not be quoted as passing. Manager/next slice must decide the
integration configuration (trusted-proxy test harness plus durable
adapter injection, or explicit expectation changes) — this
report-only slice changed no code or tests. Server log notes:
`next start` warns it does not work with `output: standalone`
(the server still served), and `GEMINI_API_KEY` is not configured
locally (external AI OFF by design). Server stopped after the run.

### Not run / caveats

Unit, security, typecheck and lint were not re-run in this slice.
Firestore emulator/rules proof, axe and Lighthouse were not run.
Caveats unchanged: phases **0/65 verified**; launch gates **0/12**;
Gate 0 open; **Level A 0**; pilot corpus not integrated;
**payments and external AI OFF**; Firestore **rules undeployed**;
indexing OFF; Bob 0 commits; no deployment, commercial coverage or
launch claim. Production build + route budgets are verified at
`9aa9028`; production integration is blocked by the fail-closed
rate-limit identity/store boundary described above.

## Production integration harness — 2026-12-25, branch `monkey/infra-integration-harness`

Fixes the production-integration 503 block recorded above without weakening
the fail-closed guard. `scripts/run-production-integration.mjs` (also
`bun run test:integration:production`, and now used by CI) runs the real
production standalone build on loopback behind a loopback trusted proxy
that strips client-supplied forwarded headers and overwrites
`X-Forwarded-For`/`X-Real-IP` with `127.0.0.1`
(`CLPA_TRUST_PROXY_HEADERS=true`, hops=1), and injects a file-backed
durable shared quota store (`FileSharedQuotaStore`: fsync + atomic rename,
cross-process lock, identical quota/lease semantics, corrupt state fails
closed 503) in a temp directory. Resolution demands every opt-in at once —
`CLPA_SHARED_QUOTA_STORE=file`,
`CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION=true`, state file under the OS
temp dir, loopback bind hostname; missing any one, production still 503s.
The file store is single-host integration infrastructure only: commercial
multi-instance production still requires a Firestore/Redis adapter.

| Check | Result | Exit |
|---|---|---|
| New harness unit tests (red first: missing module) | 7/7, incl. persistence across instances, identity-scoped release, corrupt-state 503, every missing opt-in 503 | 0 |
| Full unit | **1066/1066**, 162 files | 0 |
| Security | **7/7** | 0 |
| Typecheck / targeted ESLint | pass | 0 |
| Production build | compiled, 73/73 static pages (first attempt transient `next/font` loader failure, retry pass) | 0 |
| **Production integration exact** (`node scripts/run-production-integration.mjs --port 3310`) | **116 pass / 0 fail, 29 files** (was 47/69) | 0 |
| Guard still fail-closed direct | production server without harness config: guarded route 503 `API_RATE_LIMIT_IDENTITY_UNAVAILABLE`, also with spoofed `X-Forwarded-For` | — |

Caveats unchanged: phases **0/65 verified**; launch gates **0/12**;
Gate 0 open; **Level A 0**; pilot corpus not integrated;
**payments and external AI OFF**; Firestore **rules undeployed**;
indexing OFF; Bob 0 commits; no deployment, commercial coverage or
launch claim. Production integration is now verified through the harness;
emulator/rules proof, axe and Lighthouse were not run in this slice.

## Scorecard refresh 2026-12-25 at b7134da

Verified phases 0/65 = 0%. Infrastructure implemented 72.5/100, subsystem-verified 46.1/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Unit 1066/1066, production integration 116/116. Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard method v1 refresh 2026-12-25 at 1adb852

Verified phases 0/65 = 0%. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 74.3/100, subsystem-verified 47.4/100 — internal estimates under method v1 frozen prospectively in INFRASTRUCTURE-SCORECARD.md; prior 72.5/46.1 at b7134da were internal estimates, weights not frozen before first scoring. Unit 1232/1232 at 1adb852; production integration 116/116 at b7134da via harness, not re-run at 1adb852. Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-25 at d57c6e4

Verified phases 0/65 = 0%. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 75.6/100, subsystem-verified 48.4/100 — internal estimates under frozen method v1 in INFRASTRUCTURE-SCORECARD.md (was 74.3/47.4 at 1adb852). Manager-run at d57c6e4: unit 1355/1355 (181 files), security 7/7, typecheck pass. Production integration 116/116 was at b7134da via harness, NOT re-run since — carry that caveat exactly. Emulator/rules: CI workflow has emulator jobs (Java 21) but no recorded green CI run at a named head and no local Java — gate stays open, no proof claimed. Content separate/unchanged: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF, Bob 0 commits. See INFRASTRUCTURE-SCORECARD.md.

## Production integration re-run 2026-12-25 at 158f663

Manager-run after merging ops-alert polish (`6e2caf9`, merge `158f663`):
unit **1363/1363** (182 files), security **7/7**, typecheck pass,
production build pass, then `node scripts/run-production-integration.mjs
--port 3317`: **116 pass / 0 fail, 29 files**, exit 0. This supersedes
the "not re-run since b7134da" caveat; the harness caveat stands
(loopback trusted proxy + single-host file quota store, integration
only, not a commercial backend; direct production without harness
still fails closed 503). Emulator/rules proof still absent (CI jobs
exist, no recorded green CI at a named head, no local Java). Phases
0/65 verified, launch gates 0/12, Gate 0 open, Level A 0, payments/
external AI OFF, rules undeployed, Bob 0 commits.

## Scorecard refresh 2026-12-25 at c863f0f

Verified phases 0/65 = 0%. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 77.0/100, subsystem-verified 49.3/100 — internal estimates under frozen method v1 in INFRASTRUCTURE-SCORECARD.md (was 75.6/48.4 at d57c6e4). Manager-run at c863f0f: unit 1504/1504 (191 files), security 7/7, typecheck pass, lint pass, production build pass (exit 0, canonical clean). Production integration 116/116 was at 158f663 via harness, NOT re-run at c863f0f — carry that caveat exactly. Emulator/rules: CI hardened with fail-closed emulator proof checks, but no recorded green CI run at a named head and no local Java — gate stays open, no proof claimed. Content separate/unchanged: Level A 0, live pilot Level B 10,731 / Level D 216, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, indexing OFF, rules undeployed, Bob 0 commits. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-26 at ca41364

Verified phases 0/65 = 0%. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 78.6/100, subsystem-verified 50.7/100 — internal estimates under frozen method v1 in INFRASTRUCTURE-SCORECARD.md (was 77.0/49.3 at c863f0f). Manager-run at ca41364: unit 1607/1607 (200 files), security 7/7, typecheck pass, lint pass; production build NOT run at ca41364 (last pass at c863f0f, not a ca41364 result); production integration 116/116 at 158f663 via harness, NOT re-run at ca41364 — carry both caveats exactly; tests/CI held at 98%/83% for that reason despite suite growth. Emulator/rules: CI hardened with fail-closed emulator proof checks, but no recorded green CI run at a named head and no local Java — gate stays open, no proof claimed. Content separate/unchanged: Level A 0, live pilot Level B 10,731 / Level D 216, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, indexing OFF, rules undeployed, Bob 0 commits. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-26 at aa98d8f

Verified phases 0/65 = 0%. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 80.2/100, subsystem-verified 52.2/100 — internal estimates under frozen method v1 in INFRASTRUCTURE-SCORECARD.md (was 78.6/50.7 at ca41364; arithmetic 78.58+1.62=80.20, 50.73+1.44=52.17). Manager-run at aa98d8f: unit 1708/1708 (209 files), security 7/7, typecheck pass, targeted lint pass (not full lint), production build completed exit 0 (route table printed); production integration 116/116 at 158f663 via harness, NOT re-run at aa98d8f — carry that caveat exactly; tests/CI held at 98%/83% for that reason plus no green CI/emulator proof. Eleven slices credited once each, discounted sandbox/interface/OFF: corpus hash conflict d8c95b0, mode hardening f329e55, AI owner approval 1b4261a, AI kill 363e905, payments/uploads/search kill 9d53433, index orchestration 19c6a65, audit CAS persistence 73241d5, renewal planner 00dab7a, pipeline delegation 04609d7, audit resolve 219fd53, renewal executor 4460676. Quota/AI guard implemented now at the 90% method-v1 cap. Emulator/rules: CI hardened with fail-closed emulator proof checks, but no recorded green CI run at a named head and no local Java — gate stays open, no proof claimed. Content separate/unchanged: Level A 0, live pilot Level B 10,731 / Level D 216, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, indexing OFF, rules undeployed, Bob 0 commits. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-26 at 8bab546

Verified phases 0/65 = 0%. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 81.6/100, subsystem-verified 53.4/100 — internal estimates under frozen method v1 in INFRASTRUCTURE-SCORECARD.md (was 80.2/52.2 at aa98d8f; arithmetic 80.20+1.42=81.62, 52.17+1.24=53.41). Manager-run at 8bab546: unit 1807/1807 (217 files), security 7/7, typecheck pass, targeted lint pass (not full lint); production build completed exit 0 at 3787337 (before the batch-2 merges), NOT at 8bab546 — no build result claimed for 8bab546; production integration 116/116 at 158f663 via harness, NOT re-run since 158f663 — carry both caveats exactly; tests/CI held at 98%/83% for that reason plus no green CI/emulator proof. Eight slices credited once each, discounted sandbox/interface/provider-OFF/dry-run, caps 90 impl/70 subsystem-verified while live dependency absent: consent CAS persistence 051c0ae, renewal scheduler dry-run 4356b33, consent async service 5932f58, renewal tick audit/CAS checkpoint f03ae3c, RAG evaluation gate 09e8c28, search evaluation gate a9d8d84, privacy disposition register c2dcac9, owner UID pin hardening 0ce2fcb. Quota/AI guard already at the 90% implemented cap, held 90%/63%. Row movements: auth 87->89/57->59, entitlements 82->86/53->56, search 73->75/43->45, RAG 58->60/34->36, admin 80->84/48->51, data pipeline 59->61/29->31. Emulator/rules: CI hardened with fail-closed emulator proof checks, but no recorded green CI run at a named head and no local Java — gate stays open, no proof claimed. Content separate/unchanged: Level A 0, live pilot Level B 10,731 / Level D 216, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, indexing OFF, rules undeployed, Bob 0 commits. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-26 at dd6c01d

This section supersedes the stale current-record implication of the
`8bab546` section above (this file had no `32eb420` entry; intermediate
heads are recorded in INFRASTRUCTURE-SCORECARD.md). Verified phases
0/65 = 0%. Commercial launch gates 0/12 closed
(CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 84.2/100,
subsystem-verified 55.6/100 — internal estimates under frozen method v1
in INFRASTRUCTURE-SCORECARD.md (was 83.5/54.8 at `32eb420`; arithmetic
83.48+0.30 search+0.40 RAG=84.18, 54.84+0.30+0.30+0.12 tests/CI=55.56;
sensitivity about +/-5). Manager-run at `dd6c01d`: unit 2075/2075
(240 files), security 7/7, typecheck pass, changed-file lint pass;
production build NOT run at `dd6c01d` and full lint NOT run at
`dd6c01d` — worker evidence only: production build exit 0 at `7c10738`
(73/73 static pages), full lint exit 0 at `7c10738`. Production
integration: worker 116/116 at `7c10738` via harness only after
artefact symlink correction (pristine symlinked-worktree run failed on
cpu-profile, 0 tests); harness worker at `bf863be` base pristine
build+harness self-corrected 116/116, second run 116/116, but
standalone tracing completeness NOT proven (server ran against the
full repo tree after correction); integration NOT run at `dd6c01d`;
unqualified evidence still needs a real-`node_modules` checkout/CI.
Tests/CI implemented held 99%, subsystem-verified 83->85% for that
named-head evidence with those caveats; no green CI/emulator claim.
Seven slices credited once each, discounted provider-OFF: corpus
embedding dedupe/abort-isolation `c27f7b0`, grounding sanitisation +
false Verified claim removed `08b80f7`, tutor/analyze empty 502
`db8f2f0`, deep-research/semantic empty 502 `10d4110`, corpus embedding
30s timeout `2561494`, timeout-504/incomplete-502 classification
`70c041c`, production harness symlinked-worktree preflight `07443eb`.
Row movements: search 79->82/49->52, RAG 64->68/39->42, tests/CI
99 held/83->85; quota/AI guard held 90/63 (implemented at 90% cap,
slices credited once in search/RAG — no double-count); i18n held
78/46 (Sim flag: deep-research steps English-only, new
not-independently-verified step needs PA/HI if localised).
BUG-002/003 residual: shared embedding abort/dedupe/timeout now done;
per-instance cache + shared store still open, not closed.
Emulator/rules: no recorded green CI run at a named head, no local
Java — gate stays open, no proof claimed, rules undeployed. Content
separate/unchanged: Level A 0, live pilot Level B 10,731 / Level D
216, in-app sample/draft 25. Gate 0 open, payments/external AI OFF,
indexing OFF, rules undeployed, Bob 0 commits. See
INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-26 at 37966a2

This section supersedes the stale current-record implication of the
`dd6c01d` section above. Verified phases 0/65 = 0%. Commercial launch
gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure
implemented 84.5/100, subsystem-verified 55.7/100 — internal estimates
under frozen method v1 in INFRASTRUCTURE-SCORECARD.md (was 84.2/55.6
at `dd6c01d`; arithmetic 84.18+0.06 admin+0.16 i18n+0.05 ops=84.45,
55.56+0.06+0.00 i18n held+0.05=55.67; sensitivity about +/-5).
Manager-run at `37966a2`: unit 2099/2099 (243 files), security 7/7,
typecheck (tsc) pass, production build exit 0 at `37966a2`.
Production integration NOT re-run at `37966a2` — last worker evidence
116/116 at `7c10738` via harness only after artefact symlink
correction (pristine symlinked-worktree run failed on cpu-profile, 0
tests); harness worker at `bf863be` base pristine build+harness
self-corrected 116/116, second run 116/116, but standalone tracing
completeness NOT proven (server ran against the full repo tree after
correction); unqualified evidence still needs a real-`node_modules`
checkout/CI. Tests/CI held at 99%/85%: current-head build evidence is
restored, but integration is not a `37966a2` result and there is no
green CI/emulator proof. Three slices credited once each, discounted
interface/draft, caps respected: async audit-log service `b87f0d4`
(admin 89->90/54->55, at the 90% implemented cap; interface,
fail-closed, no live backend/call-site), deep-research PA/HI
step/status chrome `64f2282` (i18n 78->80 implemented, verified held
46; drafts for Sim review, not approved, residual tab chrome
English), owner-decisions preflight loader `1b9ebce` (deployment/ops
89->90/58->59, at the 90% implemented cap; interface composition,
fail-closed, no owner decision made). Emulator/rules: no recorded
green CI run at a named head, no local Java — gate stays open, no
proof claimed, rules undeployed. Content separate/unchanged: Level A
0, live pilot Level B 10,731 / Level D 216, in-app sample/draft 25.
Gate 0 open, payments/external AI OFF, indexing OFF, rules
undeployed, Bob baseline `1bb231a`, 0 commits. See
INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-26 at 46139cd

This section supersedes the stale current-record implication of the
`37966a2` section above (intermediate heads `0625aaf`/`05376e7` are
recorded in INFRASTRUCTURE-SCORECARD.md). Verified phases 0/65 = 0%.
Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1).
Infrastructure implemented 85.8/100, subsystem-verified 56.3/100 —
internal estimates under frozen method v1 in
INFRASTRUCTURE-SCORECARD.md (was 85.5/56.1 at `05376e7`; arithmetic
85.49+0.16 i18n+0.08 accessibility+0.10 data pipeline=85.83,
56.07+0.00 i18n held+0.08+0.05 data+0.05 ops=56.25; sensitivity about
+/-5; never shorten subsystem-verified to "verified"). Worker-run at
`46139cd` in worktree `CLPAV4-infra-scorecard19` (symlinked
`node_modules`, not committed): unit **2266 pass / 0 fail (261 files)**,
security **7/7**, typecheck (tsc) pass. Production build NOT run at
`46139cd` (last exit 0 at `37966a2`). Production integration NOT re-run
at `46139cd` — last worker evidence 116/116 at `7c10738` via harness
only after artefact symlink correction (pristine symlinked-worktree run
failed on cpu-profile, 0 tests); harness worker at `bf863be` base
self-corrected 116/116 twice but standalone tracing completeness NOT
proven (full repo tree after correction); unqualified evidence still
needs a real-`node_modules` checkout/CI. Tests/CI held at 99%/85%: suite
growth (2199->2266) earns no movement while build/integration are not
current-head results and there is no green CI/emulator proof. Eleven
slices credited once each, discounted interface/draft/classification,
caps respected (i18n and deployment/ops at the 90% implemented cap):
judgment-detail PA/HI chrome `033da3d`, settings PA/HI chrome `f138a22`,
notebook EN/PA/HI chrome `4408bcd` (i18n 88->90 implemented, verified
held 46; Sim drafts, not approved), disclosure-toggle aria
`d74fe24`/`45f66b5`/`06ffbe3` (accessibility 88->89/64->65 as one
group; no axe rerun/device proof), async Gate 0 register service
`cf88796` (data pipeline 69->71/37->38; interface, no source cleared),
ops-alert classification `d74dc42`/`36312bd`/`9b948bf`/`623153f` (ops
implemented held at cap, 60->61 verified as one group; no live alert
delivery). Emulator/rules: no recorded green CI run at a named head, no
local Java — gate stays open, no proof claimed, rules undeployed.
Content separate/unchanged: Level A 0, live pilot Level B 10,731 /
Level D 216, in-app sample/draft 25; pilot separate and unintegrated.
Gate 0 open, payments/external AI OFF, indexing OFF, rules undeployed,
Bob baseline `1bb231a`, 0 commits. See INFRASTRUCTURE-SCORECARD.md.

## Full verification refresh 2026-12-26 13:03 IST at canonical `6e2bc26`

Worker-run (verification evidence only, docs-only change) in worktree
`CLPAV4-infra-fullverify3` on branch `monkey/infra-fullverify3`, created
from canonical HEAD `6e2bc261fb0ee8b819407ac946adf7f62cb2486f`
(`merge: public court status i18n c59bbaf`, canonical clean before the
run). `node_modules` was symlinked from the canonical tree for the run
and is not committed; no dependency was installed or changed. This
supersedes the stale current-head implication of the `46139cd` section
above for build/integration currency only; it makes no scorecard,
phase, or launch-gate claim.

| Check | Exact command | Result actually run | Exit |
| --- | --- | --- | --- |
| Unit | `bun test tests/unit` | **2285 pass / 0 fail, 266 files** (9.71s suite time) | 0 |
| Security | `bun test tests/security` | **7 pass / 0 fail, 1 file** | 0 |
| Typecheck | `npx tsc --noEmit` | pass, no diagnostics (45s) | 0 |
| Lint (full) | `npm run lint` (`eslint .`) | pass, no findings (156s) | 0 |
| Production build | `npm run build` (`next build`, Next.js 15.5.29) | **Compiled successfully in 74s; generating static pages 73/73**; route table printed (143s total) | 0 |
| Production integration | `node scripts/run-production-integration.mjs --port 3341` (after the build above) | **116 pass / 0 fail, 29 files** (11.94s suite time, 16s total) | 0 |

Caveats, carried exactly:

- Symlinked-worktree conditions: dependencies came from the canonical
  tree's `node_modules` via symlink, and the standalone artefact's
  `.next/standalone/node_modules` is a symlink to that same canonical
  `node_modules`. The integration server therefore ran against the full
  canonical dependency tree; standalone tracing completeness is **not**
  proven by this run. Unqualified evidence still needs a
  real-`node_modules` checkout / CI.
- Harness conditions: production integration ran only through the
  documented harness — loopback trusted proxy overwriting
  `X-Forwarded-For`/`X-Real-IP`, single-host temp file-backed quota
  store enabled only for integration, payments and external AI OFF, no
  secret used. This is integration evidence, not a commercial backend
  or deployment proof; direct production without the harness still
  fails closed by design.
- No green CI claim and no emulator/rules proof claim: no recorded
  green CI run at a named head and no local Java/emulator proof in this
  run; Firestore rules remain undeployed.
- No code was changed in this slice; the only committed change is this
  refresh section. Verified phases remain 0/65 and launch gates 0/12
  (unchanged by this evidence run); content counts remain separate
  (Level A 0, Gate 0 open, pilot separate/unintegrated); Bob baseline
  `1bb231a`, 0 commits.

## Refresh 2026-12-26 evening at canonical `085af5c`

This section supersedes the stale current-head implication of the
`6e2bc26` full-verification section above. Canonical `085af5c`. Slices merged this run: renewal/billing `57b46a9`, search-adapter/ledger `af496af`,
ops-health/staging/observability/ai-guard `61ed956`,
env/gemini/payment/plans `67461b5`, release-preflight `f3e264e`,
ops-alerting/observability/client-ip `ee62212`, restrictive-only
inheritance `dd6f0b7`, backup/ci/privacy/owner `87d3c0c`,
upload/request-body `38d232c`, owner-uid/content-type `dceacac`,
search-pagination/grouped/eval `edfd3fc`, rag-gate/citation/embeddings
`c740340`, semantic-dimension `cd004d9`,
corpus-freeze/persistence/consent `0baa740`.
Manager-verified at `085af5c`: unit **2868/2868 across 320 files**,
security **7/7**, typecheck exit 0. Build, lint and integration were
**NOT run this run** and are not claimed for `085af5c`; earlier
build/lint/integration results remain tied to their own named heads
(last full verification at `6e2bc26`, see above). Verified phases
**0/65**, commercial launch gates **0/12**
(CLPA-LAUNCH-GATES-2026-12-25 v1), Gate 0 open, Level A 0, pilot
separate and unintegrated, payments/external AI/indexing OFF,
Firestore rules undeployed, Bob baseline `1bb231a`, 0 commits.
No commercial coverage or launch claim. See
INFRASTRUCTURE-SCORECARD.md for the held scorecard figures and the
scoring refresh still owed.

## Refresh 2026-12-26 late evening at canonical `567de2b`

This section supersedes the stale current-head implication of the
`085af5c` section above. Canonical `567de2b` (58 commits since
`085af5c`). Slices merged since `085af5c`: index-pipeline/ingestion
`cdbefd5`, lifecycle/billing `6ace6b9`, release-preflight `26eb514`,
rag-evaluation/provenance `c6c368e`, request-guards `23ff2c9`,
judgment-query `4157c11`, plans/entitlements `1db7643`, envguard
test `b8c71a8`, gemini/verification/precedent `6dd410c`, seo/lang/
navigation `892405a`, governance/benchmark `5fed757`,
learner-progress/diary/chamber `ca8ae5c`, auth/client boundary
`a6264f7`, search indexes `15e3169`, ops/privacy/external-ai
`74a2119`, legal-data/samples `2bebb58`, punjab/bulletin/parity
`c3128b2`, practice tools `9e55e71`, generators `6ab119b`,
owner/verification routes `36d40cf`, precedent/adapters `3d1eef1`,
integration-test 401 `763e1c6`, design/i18n/navigation registries
`f22b091`, billing/health/search routes `3fac2e9`, statute Hindi
batch 2 `f568f3b`, Arms Hindi `161dd31` (statutes 18/18 staged,
verified 0), firestore/storage rules `703c86b` (incl. new deny-all
`storage.rules`, undeployed), scripts `88f45ae`, remaining API
routes `dd0809c`.

Manager-verified at `567de2b`: unit **3350/3350 across 345 files**,
security **7/7**, typecheck (`tsc`) exit 0. Build, lint and
integration were **NOT run in this reports refresh** and are not
claimed for `567de2b`; earlier results remain tied to their own
named heads (last full verification at `6e2bc26`, see above).
Emulator/rules proof **NOT run** (no Java on this host); firestore
and storage rules remain **undeployed**; no green CI proof at a
named head. Verified phases **0/65**, commercial launch gates
**0/12** (CLPA-LAUNCH-GATES-2026-12-25 v1), Gate 0 open, Level A 0,
content separate (live pilot Level B 10,731 / Level D 216, in-app
sample/draft 25, pilot separate and unintegrated), payments/
external AI/indexing OFF, Bob baseline `1bb231a`, 0 commits.
Infrastructure implemented 85.9/100 and subsystem-verified 56.4/100
are **held** internal estimates under frozen method v1 (never
shorten subsystem-verified to "verified"); point-by-point scoring
for the 169 commits since `b00f094` is still owed. No commercial
coverage or launch claim. See INFRASTRUCTURE-SCORECARD.md.

## Full verification refresh 2026-12-26 night at canonical `9db83f9`

Branch-only evidence run in worktree `CLPAV4-infra-fullverify4`
(branch `monkey/infra-fullverify4`) from canonical `9db83f9`
(merge: test mock isolation `ee2eec7`). This section supersedes the
stale current-head implication of the `567de2b` refresh above.
Docs-only slice: no code was changed or fixed in this run; the only
committed change is this refresh section. Where a check failed, the
failure is recorded exactly below for a separate fix slice.

Commands actually run, in order, with exact results:

- `bun test tests/unit` — **3435 pass / 0 fail**, ran 3435 tests
  across 349 files, exit 0.
- `bun test tests/security` — **7 pass / 0 fail**, ran 7 tests
  across 1 file, exit 0.
- `npx tsc --noEmit` — exit 0, no output.
- `npm run lint` — exit 0 (`eslint .`, no findings output).
- `npm run build` — exit 0 (Next.js 15.5.29, compiled successfully,
  73/73 static pages generated).
- `node scripts/run-production-integration.mjs --port 3347` (after
  build) — **114 pass / 2 fail**, ran 116 tests across 29 files,
  **exit 1**. The two failures, exactly as reported:
  1. Phase 42 — `POST /api/judgment-search enforces 4-part
     verification, rejects good_law & URL-only verification with
     422, and accepts complete sole-owner payload`
     (`tests/integration/judgment-search-http.test.ts:56`):
     `AssertionError: 401 !== 422` on `urlOnlyRes.status`
     (actual 401, expected 422).
  2. Phase 43 — `POST /api/precedent-intelligence rejects
     evidence-free links, good_law, and URL-only verification with
     422, and accepts complete 4-part evidence with 200`
     (`tests/integration/precedent-intelligence-http.test.ts:49`):
     `AssertionError: 401 !== 422` on `missingEvidence.status`
     (actual 401, expected 422).
  Both are stale-expectation candidates (anonymous POST now returns
  the sole-owner 401 gate before 422 validation, matching the
  passing Phase 46/49/53-54/55-65 integration expectations), but
  that diagnosis is **not** applied here: no test or code fix was
  made in this slice, and integration at `9db83f9` is therefore
  **not green** (114/116) until a separate fix slice lands and is
  re-run.

Caveats, unchanged by this run:

- Worktree `node_modules` was symlinked from canonical
  (`../CLPAV4/node_modules`) and is not committed; this is not a
  clean-install proof.
- Harness conditions: production integration ran only through the
  documented harness — loopback trusted proxy overwriting
  `X-Forwarded-For`/`X-Real-IP`, single-host temp file-backed quota
  store enabled only for integration, payments and external AI OFF,
  no secret used. This is integration evidence, not a commercial
  backend or deployment proof; direct production without the
  harness still fails closed by design.
- No green CI claim and no emulator/rules proof claim: no recorded
  green CI run at a named head and no local Java/emulator proof in
  this run; Firestore and storage rules remain undeployed.
- Verified phases remain **0/65** and commercial launch gates
  **0/12** (unchanged by this evidence run); Gate 0 open, content
  counts remain separate (Level A 0, pilot separate/unintegrated),
  payments/external AI/indexing OFF, Bob baseline `1bb231a`,
  0 commits. No commercial coverage or launch claim.

## Refresh 2026-12-26 night at canonical `9b6430e`

This section supersedes the stale current-head implication of the
`9db83f9` full-verification section above. Canonical `9b6430e`
(26 commits since `567de2b`). Slices merged since `567de2b`:
Phase 11–19 tabpanels `cb34ffd`, phase/AI/remaining API routes
fail-closed `599427a`, a11y next10 disclosure controls/labels
`8588920`, a11y admin label association `81e2c0b` (78 labels),
test mock isolation `ee2eec7`, a11y next11 `d73ed19` (33
label/name fixes: 31 owner-admin labels, notebook editor name,
precedent source link name), storage-rules emulator suite + CI
`24498a1`, full-verification record at `9db83f9` `79a425a` (docs
only), a11y next12 `c18a194` (`scope=col` on all 62 unscoped
table headers), a11y next13 `5436c80` (accessible name on all 14
unnamed tables; 2 reused English-only section labels flagged for
Sim PA/HI), integration 401-before-validation contract `f3e87a8`,
a11y next14 `db16ece` (heading structure — lazy panels nest
under shell h2, h1->h3 and h2->h4 skips fixed).

Manager-verified at `9b6430e`: unit **3450/3450 across 354
files**, security **7/7**, typecheck (`tsc`) exit 0. Build, lint
and integration are **NOT claimed for `9b6430e`** and were not run
in this reports refresh; earlier results remain tied to their own
named heads: the worker full verification at `9db83f9` (unit
3435/3435, security 7/7, `tsc` exit 0, lint exit 0, build exit 0,
integration **114/116, exit 1** — see the section above), then the
integration fix `f3e87a8` (build exit 0, production integration
**116/116, exit 0**, worker-run on its base `c8936f7`). The last
lint remains the `9db83f9` run. Storage-rules emulator suite + CI
`24498a1` has **no local emulator proof** (no Java on this host);
firestore and storage rules remain **undeployed** and a green CI
run at a named head is still owed — no green CI or emulator/rules
proof is claimed. Verified phases **0/65**, commercial launch
gates **0/12** (CLPA-LAUNCH-GATES-2026-12-25 v1), Gate 0 open,
Level A 0, content separate (live pilot Level B 10,731 / Level D
216, in-app sample/draft 25, pilot separate and unintegrated),
payments/external AI/indexing OFF, Bob baseline `1bb231a`, 0
commits. Infrastructure implemented 85.9/100 and
subsystem-verified 56.4/100 are **held** internal estimates under
frozen method v1 (never shorten subsystem-verified to
"verified"); point-by-point scoring for the 195 commits since
`b00f094` is still owed. No commercial coverage or launch claim.
See INFRASTRUCTURE-SCORECARD.md.

## Full verification refresh 2026-12-27 00:02 IST at canonical `6b7a03f`

Branch-only evidence run in worktree `CLPAV4-infra-fullverify5`
(branch `monkey/infra-fullverify5`) from canonical `6b7a03f`
(merge: reports night refresh at `9b6430e`, `517575c`; canonical clean
before the run). Docs-only slice: no code or tests were changed or
fixed in this run; the only committed change is this refresh section.
This supersedes the stale current-head implication of the `9b6430e`
refresh above for build/lint/integration currency only — build, lint
and production integration were not claimed for `9b6430e` there and
are now freshly run at `6b7a03f` below. No scorecard figure moves in
this slice. Bun 1.4.4, Node v24.22.1, Next.js 15.5.29.

Commands actually run, in order, with exact results:

| Check | Exact command | Result actually run | Exit |
| --- | --- | --- | --- |
| Unit | `bun test tests/unit` | **3450 pass / 0 fail**, ran 3450 tests across 354 files (12.96s suite time) | 0 |
| Security | `bun test tests/security` | **7 pass / 0 fail**, ran 7 tests across 1 file | 0 |
| Typecheck | `npx tsc --noEmit` | pass, no output/diagnostics | 0 |
| Lint (full) | `npx eslint .` | pass, no findings output | 0 |
| Production build | `npx next build` | **Compiled successfully in 59s; generating static pages 73/73**; route table printed | 0 |
| Production integration | `npm run test:integration:production -- --port 3355` (documented harness `scripts/run-production-integration.mjs`, after the build above) | **116 pass / 0 fail**, ran 116 tests across 29 files (10.65s suite time) | 0 |

Caveats, unchanged by this run:

- Worktree `node_modules` was symlinked from canonical
  (`../CLPAV4/node_modules`) for the run and is not committed; no
  dependency was installed or changed. This is not a clean-install
  proof, and standalone tracing completeness is not proven by this
  run (the harness repoints only a broken gitignored standalone
  artefact symlink at the repo `node_modules` realpath, per
  `scripts/run-production-integration.mjs`); unqualified evidence
  still needs a real-`node_modules` checkout / CI.
- Harness conditions: production integration ran only through the
  documented harness — loopback trusted proxy overwriting
  `X-Forwarded-For`/`X-Real-IP` with `127.0.0.1`, single-host temp
  file-backed durable quota store enabled only for integration,
  payments and external AI OFF, child env sanitized, no secret used,
  nothing bound to a non-loopback interface. This is integration
  evidence, not a commercial backend or deployment proof; direct
  production without the harness still fails closed by design.
- No green CI claim and no emulator/rules proof claim: no recorded
  green CI run at a named head and no local Java/emulator proof in
  this run; Firestore and storage rules remain undeployed.
- Verified phases remain **0/65** and commercial launch gates
  **0/12** (unchanged by this evidence run; no scorecard figure
  movement); Gate 0 open, content counts remain separate (Level A 0,
  live pilot Level B 10,731 / Level D 216, in-app sample/draft 25,
  pilot separate and unintegrated), payments/external AI/indexing
  OFF, Bob baseline `1bb231a`, 0 commits. No deployment, commercial
  coverage or launch claim.

## Refresh 2026-12-27 IST at canonical `de60b30`

This section supersedes the stale current-head implication of the
`6b7a03f` full-verification section above and of the `5fa0c05`
reports refresh. Canonical `de60b30` (24 commits since `5fa0c05`,
incl. that reports merge `0df4336`/`f493407`). Slices merged since
`5fa0c05`: a11y next16 input type/inputMode semantics `56136be`,
lib/server residual audit `66424d8` (fail-closed clocks, prototype
keys, bounded canonical/echo), client residual safety `8ad9ec5`
(guarded data-driven hrefs, noopener, console error leakage),
a11y next17 `02b11a4` (named generic labelled groups, diagram img,
single main), ops-scripts residual audit `37a2417` (no argv/secret
echo, bounded reads, symlink-safe invocation/writes, fail-closed
pilot tools), config residual audit `6ca0ca2` (no-store api/admin,
picsum remote dropped, no powered-by/sourcemaps, CI telemetry
off), firestore/storage rules static residual audit `ed9c7af`
(static only), lib/client+hooks residual audit `e40dcd8` (bounded
storage/URL, prototype keys, ReDoS, quota arithmetic) — canonical
`3380358` after that batch — then deps residual `413a4d1`
(`check:deps` fail-closed supply-chain guards; pinning/unused-
dependency decisions still owed), pwa/ci residual `cd7d233`
(network-first validated service-worker shell, honest offline
readiness, Java 21 CI assertion), app residual `7b4fa5c`
(judgments searchParams allowlist with 500 cap, theme-init
preference allowlists, admin "verified" wording removed while
Level A is 0).

Manager-verified at `de60b30`: unit **3593/3593 across 367
files**, security **7/7**, typecheck (`tsc`) exit 0. Build, lint
and integration are **NOT claimed for `de60b30`** and were not run
in this reports refresh; earlier results remain tied to their own
named heads: the worker full verification at `6b7a03f` (unit
3450/3450, security 7/7, `tsc` exit 0, lint exit 0, build exit 0,
production integration **116/116, exit 0** via the documented
harness — see the section above). No green CI claim and no
emulator/rules proof claim: no recorded green CI run at a named
head and no local Java/emulator proof; firestore and storage
rules remain **undeployed**. Verified phases **0/65**, commercial
launch gates **0/12** (CLPA-LAUNCH-GATES-2026-12-25 v1), Gate 0
open, Level A 0, content separate (live pilot Level B 10,731 /
Level D 216, in-app sample/draft 25, pilot separate and
unintegrated), payments/external AI/indexing OFF, Bob baseline
`1bb231a`, 0 commits. Infrastructure implemented 85.9/100 and
subsystem-verified 56.4/100 are **held** internal estimates under
frozen method v1 (never shorten subsystem-verified to
"verified"); point-by-point scoring for the 227 commits since
`b00f094` is still owed. Owner decisions pending (all ten, none
made). No commercial coverage or launch claim. See
INFRASTRUCTURE-SCORECARD.md.
## Full verification 2026-12-27 ~03:04 IST at canonical `35a11c8`

Freshly run in worktree `CLPAV4-infra-fullverify6` on branch
`monkey/infra-fullverify6`, branched from canonical `35a11c8`
(`merge: reports refresh at de60b30 57efc67`, clean). `node_modules`
was symlinked from canonical (`../CLPAV4/node_modules`) for the run
and is not committed; no dependency was installed or changed, so
this is not a clean-install proof. No code was changed in this
slice; this section is the only file change.

| Check | Command | Result | Exit |
|---|---|---|---|
| Unit | `bun test tests/unit` | **3607 pass / 0 fail**, 3607 tests across 369 files (13.55s) | 0 |
| Security | `bun test tests/security` | **7 pass / 0 fail**, 7 tests across 1 file | 0 |
| Typecheck | `npx tsc --noEmit` | no output | 0 |
| Lint | `npm run lint` (`eslint .`) | no findings output | 0 |
| Build | `npm run build` (`next build`) | compiled successfully in 102s, static pages 73/73, First Load JS shared by all 104 kB | 0 |
| Integration (direct) | `bun test tests/integration` | **0 pass / 116 fail**, 116 tests across 29 files | 1 |
| Integration (production harness) | `npm run test:integration:production -- --port 3366` | **116 pass / 0 fail**, 116 tests across 29 files (8.60s) | 0 |

Direct-integration caveat, exactly: the direct run had no server
listening, so every HTTP test failed to connect to the default
`http://127.0.0.1:3000` base URL. First failure verbatim-short:
`(fail) Phase 63 Advanced Legal Tutor HTTP Integration
(/api/advanced-legal-tutor & /practice-tutor) > GET
/api/advanced-legal-tutor returns catalog, safety locks, and
Cache-Control: no-store` with `TypeError: ECONNREFUSED: Unable to
connect.` The same 116 tests then passed through the documented
production harness (`scripts/run-production-integration.mjs`),
which serves the production build loopback-only behind its trusted
proxy with a single-host temp file-backed durable quota store
enabled only for integration, child env sanitized, payments and
external AI OFF, no secret used, nothing bound to a non-loopback
interface. The harness repoints only a broken gitignored standalone
artefact symlink at the repo `node_modules` realpath; standalone
tracing completeness is not proven by this run, and unqualified
evidence still needs a real-`node_modules` checkout / CI. Direct
production without the harness still fails closed by design.

Caveats, unchanged by this run: verified phases **0/65**,
commercial launch gates **0/12**, Gate 0 open, Level A 0, content
counts separate (pilot separate and unintegrated), payments and
external AI OFF, Firestore and storage rules **undeployed**, no
green CI claim and no emulator/rules proof claim, Bob baseline
`1bb231a`, 0 commits. No deployment, commercial coverage or
launch claim.

## Refresh 2026-12-27 IST at canonical `98df642` — reports7 (supersedes `35a11c8` as current head)

Worker-run in worktree `CLPAV4-infra-reports7` on branch
`monkey/infra-reports7`, branched from canonical `98df642`;
`node_modules` symlinked from canonical, not committed. Slices
merged since `de60b30` (25 commits): data registries residual `334874a` (media registry dimensions, draft verified claim fixed), a11y next18 `8c6fb42` (prefers-reduced-motion honoured), reports refresh at `de60b30` `57efc67` (docs only, figures held), a11y next19 `da28fb4` (forced-colors, prefers-contrast, 24px target floor, contenteditable focus), components2 residual `15ac128` (AiChamber API hrefs guarded, notebook double-submit), full-verification record at `35a11c8` `b4154c0` (docs only), ops2 doc-drift `8736db5` (doc-consistency guard), perf2 `b403991` (root loading boundary, code-split below-fold panels, priority gate), testsresidual `af0474b` (strict AC source check, env/mock isolation guard), home dynamic count `c55462c` (count 10 after perf2 EvidenceSpotlight split), i18n parity `2e33dd4` (danda is not Devanagari proof; residual parity guard), api residual2 `7824526` (in-handler 405 method guard on all remaining route handlers), a11y next20 `31adbd8` (title-only names, duplicate alt, menu/live-region misuse).

| Check | Command | Result | Exit |
|---|---|---|---|
| Unit | `bun test tests/unit` | **3652 pass / 0 fail, 377 files** | 0 |
| Security | `bun test tests/security` | **7 pass / 0 fail, 1 file** | 0 |
| Typecheck | `npx tsc --noEmit` | no output | 0 |

Build, lint and integration were **not run** in this refresh and
are **not claimed for `98df642`**; last full verification
worker-run at `35a11c8` (record `b4154c0`): unit 3607/3607,
security 7/7, tsc/lint/build exit 0, integration 116/116 via the
documented production harness (symlinked-worktree/standalone-
tracing caveats in that section). Infrastructure implemented
85.9/100 and subsystem-verified 56.4/100 are **held** internal
estimates under frozen method v1 (never shorten
subsystem-verified to "verified"); point-by-point scoring for the
252 commits since `b00f094` is still owed, no invented movement.
Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No commercial coverage or launch claim. See
INFRASTRUCTURE-SCORECARD.md.

## Refresh 2026-12-27 IST at canonical `92e2bb5` — reports8 (supersedes `98df642` as current head)

Worker-run in worktree `CLPAV4-infra-reports8` on branch
`monkey/infra-reports8`, branched from canonical `92e2bb5`;
`node_modules` symlinked from canonical, not committed. Slices
merged since `98df642` (13 commits): reports refresh at `98df642` `f17787e` (docs only, figures held), a11y next21 `e0121a8` (breadcrumb trails as ordered lists with aria-current), search/RAG residual `ca3dc56` (grounding, quarantine, PA/HI and weak-evidence guards), a11y next22 `6081ac0` (keyboard-scrollable table regions, named aside landmarks), hooks/lib client residual `58f4676` (legacy matchMedia, private-mode storage, PAN/Indic-digit PII, readPages timeout + dedupe), ops `deaf5fe` (redact Firestore/log PII, jsonNoStore override-proof), ops3 `92e2bb5` (split secret-shape fixtures so secret guard stays green).

| Check | Command | Result | Exit |
|---|---|---|---|
| Unit | `bun test tests/unit` | **3687 pass / 0 fail, 382 files** | 0 |
| Security | `bun test tests/security` | **7 pass / 0 fail, 1 file** | 0 |
| Typecheck | `npx tsc --noEmit` | no output | 0 |

Build, lint and integration were **not run** in this refresh and
are **not claimed for `92e2bb5`**; last full verification
worker-run at `35a11c8` (record `b4154c0`): unit 3607/3607,
security 7/7, tsc/lint/build exit 0, integration 116/116 via the
documented production harness (symlinked-worktree/standalone-
tracing caveats in that section). Infrastructure implemented
85.9/100 and subsystem-verified 56.4/100 are **held** internal
estimates under frozen method v1 (never shorten
subsystem-verified to "verified"); point-by-point scoring for the
265 commits since `b00f094` is still owed, no invented movement.
Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No commercial coverage or launch claim. See
INFRASTRUCTURE-SCORECARD.md.

## Refresh 2026-12-27 IST at canonical `55e0c7a` — reports9 (supersedes `92e2bb5` as current head)

Manager-verified at canonical `55e0c7a`; this reports9 refresh is
docs-only on branch `monkey/infra-reports9` in worktree
`CLPAV4-infra-reports9` (`node_modules` symlinked from canonical,
not committed). Slices merged since `92e2bb5` (12 commits): reports refresh at `92e2bb5` `8fc174a` (docs only, figures held), a11y next23 `6328794` (required-asterisk parity and error-to-field association), perf `e2f451b` (lazy Firestore in judgment detail, notebook and home workbenches; slim home-reference-data), perf4 `ff2876e` (`/special-statutes` First Load 595->204 kB, per-statute lazy split, content SHA-verbatim, route budget 210 gzip kB added; `check-route-budgets` drift on pre-existing routes flagged, under investigation in perf5), a11y next24 `aa09fcf` (selection state on 34 selector buttons via `aria-pressed`), deps2 `8f489a7` (removed zero-import `motion`/`@hookform/resolvers`/`class-variance-authority`/`@tailwindcss/typography` + 7 orphans, direct deps 29->25, lockfile deletions only; owner decisions pending: caret pinning, misclassified tooling to devDeps, eslint-config-next/next major, Actions SHA-pin).

| Check | Result | Exit |
|---|---|---|
| Unit | **3704 pass / 0 fail, 385 files** | 0 |
| Security | **7 pass / 0 fail** | 0 |
| Typecheck (`tsc --noEmit`) | no output | 0 |
| `check:deps` | pass | 0 |

Build exit 0 at `70b9635` and on the perf4 branch; build, lint
and integration are **not claimed for `55e0c7a` itself**; last
full verification worker-run at `35a11c8` (record `b4154c0`):
unit 3607/3607, security 7/7, tsc/lint/build exit 0, integration
116/116 via the documented production harness (symlinked-
worktree/standalone-tracing caveats in that section).
Infrastructure implemented 85.9/100 and subsystem-verified
56.4/100 are **held** internal estimates under frozen method v1
(never shorten subsystem-verified to "verified"); point-by-point
scoring for the 277 commits since `b00f094` is still owed, no
invented movement. Next-slice queue: perf5 route budgets (judgment + notebook, and the flagged pre-existing-route `check-route-budgets` drift), a11y next25, Sim PA/HI review/sign-off, emulator/rules + green CI proof, owner decisions (incl. the deps2 items above). Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No commercial coverage or
launch claim. See INFRASTRUCTURE-SCORECARD.md.

## Refresh 2026-12-27 IST at canonical `e081974` — reports10 (supersedes `55e0c7a` as current head)

Manager-verified at canonical `e081974`; this reports10 refresh is docs-only on branch `monkey/reports10` in worktree `CLPAV4-reports10`. Slices merged since `55e0c7a` (13 commits): reports refresh at `55e0c7a` `b60ebf3` (docs only, figures held), a11y next25 `347c92e` (NDPS radiogroup keyboard pattern, `aria-keyshortcuts` on Ctrl+K triggers, `<time dateTime>` for displayed dates), perf5 `07fb3ec` (lazy precedent corpus on judgment detail + notebook, route budgets recalibrated — closes the perf4-flagged pre-existing-route `check-route-budgets` drift), ops4 `b2da744` (fail-closed opt-in load-harness error-rate gate), a11y next26 `255e042` (`lang` attributes for mixed-language labels, PA/HI blocks and authoring fields, WCAG 3.1.2), perf6 `a27d1b8` (advanced-practice chapter First Load 495->196 kB), test fix `e081974` (ChapterReader option assertions include next26 `lang` attributes).

| Check | Result | Exit |
|---|---|---|
| Unit | **3731 pass / 0 fail, 390 files** | 0 |
| Security | **7 pass / 0 fail** | 0 |
| Typecheck (`tsc --noEmit`) | no output | 0 |
| Build | exit 0 | 0 |
| Route budgets | **15 route budgets OK** | 0 |

Lint and integration are **not claimed for `e081974` itself**; last full verification worker-run at `35a11c8` (record `b4154c0`): unit 3607/3607, security 7/7, tsc/lint/build exit 0, integration 116/116 via the documented production harness. Infrastructure implemented 85.9/100 and subsystem-verified 56.4/100 are **held** internal estimates under frozen method v1 (never shorten subsystem-verified to "verified"); point-by-point scoring for the 290 commits since `b00f094` is still owed, no invented movement. Next-slice queue: a11y next27, perf next (remaining heavy routes under route budgets), durable transactional adapter / shared quota-lease wiring, Sim PA/HI review/sign-off, emulator/rules + green CI proof, owner decisions (incl. the deps2 items: caret pinning, misclassified tooling to devDeps, eslint-config-next/next major, Actions SHA-pin). Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No commercial coverage or launch claim. See INFRASTRUCTURE-SCORECARD.md.

## Refresh 2026-12-27 IST at canonical `61a4194` — reports11 (supersedes `e081974` as current head)

This reports11 refresh is docs-only on branch `monkey/reports11` in worktree `CLPAV4-reports11`, branched from canonical `61a4194`; canonical itself is untouched by this refresh and this branch is not merged. Slices merged since `e081974` (17 commits `e081974..61a4194`): reports10 refresh at `e081974` `e30fc9f` (docs only, figures held), a11y next27 `d913546` (copy-free input purpose hints on search/url inputs; digits-only `{length} / {max}` counters via `aria-describedby` for 12 public `maxLength` fields, no new copy), perf7 `163b34d` (lazy-load release/audit/tutor/hub clients, route budgets added), a11y next28 `51d9a4a` (digits-only counters for the remaining 42 admin `maxLength` fields; all 54 `maxLength` fields now countered, no new copy; `target=_blank` audit 40/40 already `rel=noopener noreferrer`), perf8 `ecd7178` (lazy-load workflows/judgments/digests/updates/lab/precedent/search clients, route budgets), ops5 `f350fae` (fail-closed scripts residual: argv refusal, lockfile shapes, route-budget gzip bytes, load-harness malformed-input refusal, empty pilot-evidence refusal), merges to `098c983`; then, since `098c983` (5 commits): ops6 `032a346` (fail-closed CI/emulator proof shape locks: suite count floors, toolchain assertions, step/script/firebase shape locks — shape locks only, not a green CI/emulator run), a11y next29 `dbf7a09` (88 decorative lucide icons hidden from assistive tech, last table wrapped in a scroll region), perf9 `e4b0e38` (lazy-load chamber/fir/phase/courtroom/diary/explore/law/drafting/evidence clients, route budgets), merges `abc5a63` and `61a4194`.

Last manager-verified unit result: **3769/3769 at `098c983`**. No manager full verification at current head `61a4194` is claimed in this refresh; the slices merged since `098c983` (ops6 `032a346`, a11y next29 `dbf7a09`, perf9 `e4b0e38`) are **worker-targeted only, pending manager full verify** — their worker test evidence is not restated here as a manager-verified count, and no unit/security/typecheck/build/lint/integration total for `61a4194` is invented. Prior manager-verified head `e081974` (unit 3731/3731, 390 files; security 7/7; `tsc --noEmit` exit 0; build exit 0; 15 route budgets OK) remains the historical record in the section below, not a `61a4194` result.

Infrastructure implemented **85.9/100** and subsystem-verified **56.4/100** are **HELD** method-v1 **internal estimates scored 2026-12-26 at `b00f094`/`a42a3b9`** (85.91/56.44 unrounded), **not scored at, and never to be quoted as, current head `61a4194`**; never shorten subsystem-verified to "verified". Point-by-point scoring for the 307 commits since `b00f094` is still owed, so no movement is claimed and none is invented; test-count growth alone earns no movement under method v1. Next-slice queue: manager full verify at `61a4194` (or its successor head), a11y next30, perf next (remaining heavy routes under route budgets), durable transactional adapter / shared quota-lease wiring, Sim PA/HI review/sign-off, emulator/rules + recorded green CI proof at a named head, owner decisions (incl. the deps2 items: caret pinning, misclassified tooling to devDeps, eslint-config-next/next major, Actions SHA-pin). Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof at a named head, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No production deployment and no live-payments claim is made. No commercial coverage or launch claim. See INFRASTRUCTURE-SCORECARD.md.

## Refresh 2026-12-27 IST at canonical `674bcfb` — reports12 (supersedes `61a4194` as current head)

This reports12 refresh is docs-only on branch `monkey/reports12` in worktree `CLPAV4-reports12`, branched from canonical `674bcfb`; canonical itself is untouched by this refresh and this branch is not merged. Slices merged since `61a4194` (21 commits `61a4194..674bcfb`): reports11 docs refresh at `61a4194` `6a26089` (docs only, figures held), sec-next `0023bf8` (fail-closed href guards for runtime-derived links), perf10 `7a86813` (lazy-load roadmap/design/settings/notices/advanced/plans clients and islands, budget routes), perf11 `39e45db` (lazy-load home/precedents/daily/courses/statutes/pricing clients, ratchet budgets), sec-next2 `3a1d085` (fail-closed persisted last-visited href/record), a11y next30 `67dc0fb` (announce status messages — 4 feedback blocks get live roles, 8 transient button confirmations feed persistent sr-only status regions, WCAG 4.1.3), sec-next3 `8f41ade` (fail-closed hash decode + practice branch store parse), perf12 `2c06b6f` (lazy-load lesson/course/judgment detail clients and chapter/phase/explore islands, ratchet budgets), sec-next4 `01960ed` (fail-closed persisted guest/Firestore lesson progress), a11y next31 `d3408ac` (focusable tabpanels x24, named account menu, printable disclosure, keyboard-scrollable notices), perf13 `e500278` (lazy-load admin/notebook whole-page bodies, ratchet budgets: admin 414->107 kB First Load, notebook 208->107 kB, budgets 424->109 and 212->109 gzip kB; all 38 routes budgeted, max 107 gzip kB measured), test-pin updates `a8c6f97` and `c365818`, merges to `674bcfb`.

Manager-verified at `674bcfb`: unit 3834/3834 (408 files) exit 0, security 7/7 exit 0, `tsc --noEmit` exit 0, production build exit 0, route budgets all 38 OK exit 0. Lint/integration NOT run at `674bcfb` — not claimed for `674bcfb` itself.

Infrastructure implemented **85.9/100** and subsystem-verified **56.4/100** are **HELD** method-v1 **internal estimates scored 2026-12-26 at `b00f094`/`a42a3b9`** (85.91/56.44 unrounded), **not scored at, and never to be quoted as, current head `674bcfb`**; never shorten subsystem-verified to "verified". Point-by-point scoring for the 328 commits since `b00f094` is still owed, so no movement is claimed and none is invented; test-count growth alone earns no movement under method v1. Next-slice queue: shared layout shell/ui-strings language split (perf follow-up, ~98 gzip kB shell), sec-next5 static-data href defence-in-depth, a11y residuals needing Sim copy (`target=_blank` warning, worded counters PA/HI), durable transactional adapter / shared quota-lease wiring, Sim PA/HI sign-off, emulator/green CI proof, owner decisions. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No production deployment and no live-payments claim is made. No commercial coverage or launch claim. See INFRASTRUCTURE-SCORECARD.md.

## Refresh 2026-12-27 IST at canonical `1c92d72` — reports13 (supersedes `674bcfb` as current head)

Slices merged since `674bcfb` (10 commits `674bcfb..1c92d72`): reports12 docs refresh at `674bcfb` `d528c47` + PROJECT-STATUS banner `8bda902` (docs only, figures held), sec-next5 `a5fff76` (bound oversized branch-store raw string at 8,000,000 chars and research poll token at 2048, both fail-closed), ops7 `524c3ec` (durable adapter contract parity between the in-memory and Firestore-like EntitlementQuotaStore adapters; fail-closed corrupt stored reservations/subscription records; no live wiring — payments/external AI remain OFF, rules undeployed), perf14 `ddc7ac6` (font preloads cut 185->101 kB per route; Source Serif italic and Noto Sans Gurmukhi now load on demand via @font-face with display:swap, families/weights/subsets unchanged, JS and route budgets unchanged), a11y next32 `14345d9` (dark-mode accent ink tokens, placeholder AA, scroll padding, fieldset groups, search landmark, pill-link target floor), merges to `1c92d72`.

Manager-verified at `1c92d72`: unit 3855/3855 (412 files) exit 0, security 7/7 exit 0, `tsc --noEmit` exit 0, production build exit 0, route budgets all OK exit 0, shared First Load 105 kB. Lint/integration NOT run at `1c92d72` — not claimed for `1c92d72` itself.

Infrastructure implemented **85.9/100** and subsystem-verified **56.4/100** are **HELD** method-v1 **internal estimates scored 2026-12-26 at `b00f094`/`a42a3b9`** (85.91/56.44 unrounded), **not scored at, and never to be quoted as, current head `1c92d72`**; never shorten subsystem-verified to "verified". Point-by-point scoring for the 338 commits since `b00f094` is still owed, so no movement is claimed and none is invented; test-count growth alone earns no movement under method v1. Next-slice queue: Sim design decision on dark accent borders (a11y next32 residual) and on the Gurmukhi on-demand font swap (perf14 residual), shared layout shell/ui-strings language split with Sim sign-off on the ui-strings split, a11y residuals needing Sim copy (`target=_blank` warning, worded counters PA/HI), live durable adapter injection / shared quota-lease wiring (owner-gated; ops7 is contract parity only, no live wiring), Sim PA/HI sign-off, emulator/rules + recorded green CI proof at a named head, owner decisions. Verified phases **0/65**, commercial launch gates **0/12**, Gate 0 open, Level A 0, content separate (live pilot Level B 10,731 / Level D 216, pilot separate and unintegrated; in-app sample/draft 25), payments/external AI/indexing OFF, firestore/storage rules undeployed, no green CI/emulator proof at a named head, Bob baseline `1bb231a`, 0 commits, ten owner decisions pending (none made). No production deployment and no live-payments claim is made. No commercial coverage or launch claim. See INFRASTRUCTURE-SCORECARD.md.
