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
