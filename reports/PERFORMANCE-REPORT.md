# Performance Report

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Status: **Implemented but not verified.** No current Lighthouse/Core Web Vitals, search-latency, bundle, database-query or load-test baseline for this tree. In-memory judgment search will not scale to 10,000 full texts. Next: Playwright + Lighthouse CI on staging/preview, axe accessibility, iPhone viewport tests, bundle analysis, search benchmark (SQLite FTS5 baseline now, OpenSearch target at 10k corpus; 200→500-query gold set incl. citation-exact, >10-word phrase, Boolean, proximity, statute, Punjabi/Hindi, typos, adversarial; Recall@5/10, MRR/nDCG, exact-citation rank-1, p50/p95, index size/rebuild, zero Level D leakage; Meilisearch not adopted), k6 before any concurrency claim. Private dashboards/client documents must stay noindex; public judgment SEO only after publication/URL/canonical/hreflang decisions.

## 2026-12-25 infrastructure slice — lazy Firebase + route budgets

Measured with production `next build` (exit 0) at canonical `c3de13e`, then
after this slice. First Load JS (Next build table) / gzip JS from
`.next/app-build-manifest.json`:

| Route | Before First Load | After First Load | Gzip before | Gzip after |
|---|---|---|---|---|
| `/` | — (379 kB gzip) | 201 kB | 379 kB | 197 kB |
| `/pricing` | 348 kB | 160 kB | 339 kB | 157 kB |
| `/judgment-search` | 398 kB | 210 kB | 388 kB | 206 kB |
| `/judgments` | 427 kB | 427 kB | 416 kB | 418 kB |
| `/courses` | 360 kB | 361 kB | 351 kB | 353 kB |
| `/daily-judgments` | 370 kB | 371 kB | 361 kB | 363 kB |

Root cause: `AcademyProvider` (root layout, every route) statically imported
Firebase Auth + Firestore, so even the server-rendered pricing page shipped
~400 kB raw of Firebase. Fix: provider dynamic-imports
`lib/academy-firebase-client.ts` on browser idle (2 s bound) or on explicit
sign-in/write; named imports there preserve tree-shaking (a namespace
dynamic import of `firebase/firestore` grew the shared chunk 255→348 kB raw
and was rejected). Guest first paint/hydration no longer waits on Firebase;
auth behaviour after load unchanged; chunk-load failure settles as guest
with local progress instead of hanging `authReady`.

Also: image optimizer AVIF/WebP formats, `optimizePackageImports:
['lucide-react']`, grouped-search prototype code-split from
`/judgment-search`, and `scripts/check-route-budgets.mjs` gating guest-route
gzip budgets in CI after the production build.

Remaining: `/judgments`, `/courses`, `/daily-judgments` page components
still static-import Firestore themselves (+2 kB gzip is the provider
loader) — next slimming target. No Lighthouse/Core Web Vitals, device or
load-test claim is made from bundle numbers alone.

## 2026-12-25 infrastructure slice 2 — lazy Firestore in judgments/courses/daily

Measured with production `next build` (exit 0) at canonical `6e1d12b`,
then after this slice. First Load JS (Next build table) / gzip JS from
`.next/app-build-manifest.json` via `scripts/check-route-budgets.mjs`:

| Route | Before First Load | After First Load | Gzip before | Gzip after |
|---|---|---|---|---|
| `/judgments` | 427 kB | 238 kB | 418 kB | 233 kB |
| `/courses` | 361 kB | 172 kB | 353 kB | 168 kB |
| `/daily-judgments` | 371 kB | 182 kB | 363 kB | 178 kB |

Root cause: `JudgmentsPortalClient`, `CoursesDirectoryClient` and
`PublicCourtStatusDesk` (used by `/daily-judgments` and `/judgments`)
statically imported `firebase/firestore` + `lib/firebase` (which also
pulls Auth), so Firestore shipped in First Load JS even though every
read happens in a mount effect and bundled fallback content renders
first. Fix: new `lib/public-firestore-client.ts` lazy entry point
(named imports, tree-shaking preserved, mirroring
`lib/academy-firebase-client.ts`); the three components
dynamic-import it inside their effects / reader-alert save handler.
Behaviour, design, content and languages unchanged: same queries,
limits, fallbacks and error feedback once the chunk loads; a failed
chunk load lands in the same catch/fallback paths as a failed read.
Route budgets ratcheted to measured + ~5% (judgments 245, courses
177, daily-judgments 187 gzip kB) and locked by unit test.

Remaining: other routes (lesson detail, precedents, practice lab,
admin) still static-import Firestore — not guest-budgeted routes.
No Lighthouse/Core Web Vitals, device or load-test claim is made from
bundle numbers alone.

## Admin route slimming (canonical 811b6d0, 2026-12-25)

`/admin` was the heaviest route: 1.46 MB First Load JS. Root causes:
the page statically imported `ACADEMY_COURSES` + `CRIMINAL_CASE_ROADMAP`
from the ~1 MB `lib/legal-data.ts`, every tab panel was statically
imported, and `lib/admin-firestore.ts` also imported `ACADEMY_COURSES`
for parent-course bootstrap fields that already exist in the slim
`lib/course-metadata.ts` projection.

Fix: tab panels (lessons, revisions, daily intake, precedents, sources,
locality, audit) plus OwnerPlan/AdvancedReview are `next/dynamic`
code-split and load on tab selection; admin and LessonAuthoringPanel
use `ACADEMY_COURSE_METADATA`; roadmap stages moved to standalone
`lib/roadmap-data.ts` (re-exported from `lib/legal-data`, existing
importers unchanged); `lib/admin-firestore.ts` uses course metadata.
Owner admin behaviour/design/content/languages preserved.

Measured (production build exit 0): `/admin` First Load
1.46 MB -> 376 kB, gzip 368 kB. Admin added to route-budget gate at
390 gzip kB (measured + ~5%); all guest budgets unchanged and passing.
Remaining heavy routes: lesson detail, precedents, practice lab.
No Lighthouse/Core Web Vitals/device claim from bundle numbers.


## Lesson / precedents / practice-lab slimming (2026-12-25, base 97d63b0)

Root cause: `LessonDetailClient`, `CourseOverviewClient`,
`PrecedentLibraryClient`, `usePracticeBranch` and the shared
`ReportErrorPanel` statically imported Firestore (+ Auth via
`lib/firebase`), although every read/write happens in a mount effect or
a save/submit handler and bundled fallback content renders first. All
now dynamic-import `lib/public-firestore-client` (which gained `addDoc`)
inside those effects/handlers; same queries, limits, fallbacks and error
feedback, and a failed chunk load lands in the same catch paths.

Measured production build (`bun run build` exit 0 before and after):

| Route | First Load before → after | Gzip after | New budget |
|---|---|---|---|
| `/courses/[courseSlug]` | 358 → 169 kB | 165 kB | 174 kB |
| `/courses/[courseSlug]/[lessonSlug]` | 398 → 209 kB | 205 kB | 216 kB |
| `/precedents` | 383 → 195 kB | 191 kB | 201 kB |
| `/practice-lab` | 417 → 229 kB | 224 kB | 236 kB |

No Lighthouse/Core Web Vitals/device claim is made from bundle numbers.
