# Audit After Repo3 Merge — 2026-12-27

Branch `monkey/repo3-extra-merge` @ `a1670a2` (parents Monkey canonical `b0b99b0` + repo3/main `95a967d`), pushed to repository 3 as that branch; repo3 `main` untouched. No deployment, payments/external AI OFF. Audit only; this report is committed locally on the merge branch, not pushed.

## Verdict

Merge is structurally sound and guest-facing site works: build/typecheck/lint pass, 3,979 unit tests (1 load-flaky timeout, passes alone), security 7/7, all audited guest routes 200 with 0 axe violations and 0 horizontal overflow at 1280px/390px. No P0. But it is **not deploy-ready**: production standalone start does not boot in this worktree, unknown judgment slug is a soft-404 (HTTP 200), AC34–AC40 are English-only drafts rendering in Punjabi mode without fallback label, and operational AC34–AC40 supplements became unreachable. Verified phases remain **0/65**, gates **0/12**, Gate 0 open, Level A 0, verified education 0.

## 1. Build / tests / routes

| Check | Result |
|---|---|
| Typecheck `tsc --noEmit` | exit 0 |
| Lint `eslint .` | exit 0, no warnings shown |
| Unit `bun test tests/unit` | 3,978 pass / 1 fail of 3,979 (419 files); the failure is `client-bundle-boundary` timing out at 5,000 ms under parallel audit load; rerun alone passes in 2,922 ms — flaky threshold, P2 |
| Security `bun test tests/security` | 7/7 pass |
| Build `npm run build` | exit 0, 34.8 s, 73/73 static pages, zero warnings |
| Integration | Not run as suite: HTTP integration tests need a running server; production standalone harness blocked by standalone boot failure below. Headers/404 verified manually instead. New repo3 `security-headers-http.test.ts` expectations contradict config (expects `frame-ancestors 'self'` + unconditional HSTS; config sends `'none'` + opt-in HSTS) — would fail as merged, P1 |
| Routes | 86 total: 35 static, 51 dynamic (43 `/api/*`) |
| Largest First Load JS | 110 kB (`/advanced-practice*`, `/development-roadmap`, `/explore/[slug]`); audited guest routes 107 kB; shared 105 kB; middleware 33 kB |
| HTML payload | `/` 446 KB, `/judgment-search` 216 KB, `/practice-hub` 196 KB, `/daily-judgments` 119 KB, `/courses` 117 KB, `/judgments` 99 KB, `/pricing` 79 KB — P2 |

Caveat: worktree `node_modules` is a symlink to canonical's; build used Next 15.5.29 while `package.json` pins 15.4.9. Clean-install build not verified.

Pre-merge comparison: canonical `b0b99b0` unit suite was 3,855 at `1c92d72` reports refresh (manager-verified); merged suite 3,979 (+124 tests from repo3 + adaptations). Merge diff vs canonical: 172 files, +106,182/−29 lines.

## 2. Runtime guest routes (Playwright, 1280px + 390px, 32 combos)

Routes checked: `/`, `/courses`, `/courses#academic-phases-companion`, AC34–AC40 companion anchors (×7; companions are lazy anchors on `/courses`, no detail routes), `/judgments`, `/judgment-search`, `/pricing`, `/practice-hub`, `/daily-judgments`, unknown judgment slug, one known sample slug.

- All guest routes HTTP 200, H1 present, overflow 0px both viewports, axe-core 4.14.1 **0 violations on all 32 combos** (sanity-checked against a deliberately bad page).
- 132 unique internal URLs spot-checked, all 200 (weakened by soft-404 below); homepage 15 images, none broken.
- Console: 4–5 errors/route, all sandbox external-network failures (Firestore listen channel, cleardot). Note every static guest page incl. `/pricing` starts a Firestore listener + Google cleardot request. Production egress behaviour unverified.
- Security headers on `/`: nosniff, Referrer-Policy, Permissions-Policy (camera/mic/geo/payment denied), X-Frame-Options DENY, COOP/CORP, enforced narrow CSP + full report-only CSP; no X-Powered-By; HSTS absent locally (opt-in `CLPA_HTTPS_PRODUCTION`, must confirm on real HTTPS host).

### Runtime findings

- **P1 Soft-404:** `GET /judgments/unknown-slug-audit-zzz-404` returns HTTP **200** (curl ×3, both viewports) despite code comment claiming real 404 (`app/judgments/[slug]/page.tsx:34`). Desktop once rendered error boundary with server TimeoutError — `isPublishedJudgmentSlug` throws/times out on Firestore failure instead of `notFound()`. Wrong status for crawlers; error page under backend failure.
- **P1 Standalone start does not boot:** `npm run start` exit 2, `Cannot find module './cpu-profile'`; standalone tracing split by symlinked `node_modules`. Route checks used `next start` instead. Clean `npm ci` standalone boot must be verified before any deploy decision.
- **P2 Deep-links to AC34–AC40 don't scroll** on fresh load (panel mounts, `scrollY` stays 0, target ~43k px down, collapsed). Shared links to new content land at page top.
- **P2 Title defects:** duplicated brand suffix on `/judgment-search`, `/practice-hub`; `/judgments` title mismatches H1.

## 3. Merge regression / content

- Academic registry **39/39** AC02–AC40, no duplicate IDs, 975 sections (25 each), all labelled `Draft — Legal Verification Pending`; lesson-link index 0 drift; generated index/catalog exact match vs fresh build.
- **P1 AC34–AC40 English-only:** PA title + 1/25 Punjabi-summary section each (7/175 PA sections), 0 HI, 0 references, no case law, source `OpenHands AI agent`; PA mode shows English bodies with **no fallback label** (HI mode labels honestly). Banner claim "checked against official Gazette texts" is unverifiable provenance. Bilingual parity regression vs AC02–AC33 (themselves uneven: 13–25/25 PA sections).
- **P1 Operational supplements unreachable:** 7 phases × 4 EN+PA sections (28) in `operational-supplements.ts` now unregistered (duplicate-ID avoidance); only importers are 2 tests. Silent content loss, undocumented in `reports/`.
- **P1 Daily AI cap cross-exhaustion:** 50/day cap shared by judgment search (incl. guest-by-IP) and deep-research poll; no exemptions; durable-store path has no daily cap; in-memory per instance.
- Security ports: daily cap wired ✅; judgment 404 wired but soft-404 above; security headers pre-existing, unchanged by merge; repo3 `json-body.server.ts` (256 KiB) and `sole-owner.server.ts`/`owner-auth-headers.ts` are **dead duplicates** (0 importers; existing 512 KiB parser + owner guard remain authoritative).
- Dead/duplicated surface (P2): generated index/catalog, loaders, summaries have zero UI consumers (panel bundles all 39 phases); `lib/legal-reference.ts` duplicates `legal-data.ts` byte-identically; `mcq-engine.ts` test-only; `npm run content-index` referenced in test message but script missing.

### Education counts (drafted vs verified; verified = 0 everywhere)

| Area | Denominator | EN | PA | HI |
|---|---|---|---|---|
| Glossary TERMS | 88 | 88 | 88 | 0/88 |
| Panels PH18+19 stages | 14 | 14 | 14 | 14/14 title+summary draft |
| Panel questions/crosswalk | 10/12 | 10/12 | 10/12 | 0/10, 0/12 |
| Courses | 15 lessons | 15 | 15 | bodies 15/15, provenance meta 9/15 |
| Special statutes | 18 | 18 | 18 | 18/18 draft |
| Advanced PH20–30 | 110 | 110 | 110 | 0/110 staged |
| Academic companions | 975 sections | 975 | 755/975 Gurmukhi | 0/975 |

Glossary 63/63, Advanced Hindi 16/110 drafted, Batch 01 0/27 denominators are not in-repo — unverifiable from code. Home/pricing chrome parity strong: 698 UI leaves × EN/PA/HI identical keys, 696/698 script-present.

### Wording honesty / corpus / Gate 0

Mostly honest: home "0 verified", judgments "Level A count is currently 0", pricing payments-not-enabled, pilot numbers absent from UI code. Residuals (P2): admin "Publish Verified…" wording, `DRAFT_VERIFIED_PRECEDENT_RECORDS` naming, "No Equivalent (Verified)" legend vs 0/8 verified mappings, "Judicial Proposition (Verified Source Text)" heading.

In-app corpus **25** sample/draft records; pilot live 10,731 B/216 D and v2 10,508 B/439 D remain reports-only, unintegrated. Level A **0**. **Gate 0 open, 0/12 sources cleared.** Merge changed none of this. `reports/` was not refreshed by the merge (0 files) — report figures describe pre-merge canonical.

## 4. Scorecard

Held, not recomputed: verified phases **0/65**, gates **0/12**, implemented **85.9/100**, subsystem-verified **56.4/100** (method-v1 internal estimates scored 2026-12-26 at `b00f094`; never shorten subsystem-verified to "verified"). Merge content earns no infrastructure points; quota row already at cap; tests/CI row held. Point-by-point re-audit still owed.

## 5. Findings ranked

**P0:** none.

**P1**
1. Standalone production start does not boot in this worktree — verify clean-install standalone before deploy decision.
2. Unknown judgment slug soft-404 (200) + error boundary under Firestore failure — fail closed to `notFound()`, avoid live Firestore query per unknown slug.
3. AC34–AC40 English-only in PA mode without fallback label; unverifiable Gazette-checked banner — add PA fallback label now, PA/HI translation + legal review before any parity claim.
4. Operational AC34–AC40 supplements (28 EN+PA sections) unreachable — re-home under new IDs or document deliberate retirement.
5. Daily-cap cross-exhaustion (search vs AI) + no cap on durable path.
6. Repo3 security-headers integration test contradicts config — fix test or config before CI reliance.

**P2**
7. AC34–AC40 deep-links don't scroll/expand on fresh load.
8. Dead duplicated modules (legal-reference, json-body, sole-owner, loaders/index/catalog, mcq-engine) — remove or wire; missing `content-index` script.
9. Flaky bundle-boundary test timeout (2.9 s alone vs 5 s limit); HTML payload sizes; Firestore listener on static guest pages; title defects; verified-wording residuals; reports/scorecard not refreshed for merge head; 6/15 course HI bodies lack provenance meta.

## Recommended next fixes, in order

1. Clean-install standalone build/boot proof (deploy blocker).
2. Judgment slug fail-closed 404 + fix security-headers test.
3. PA fallback label for AC34–AC40; re-home operational supplements.
4. Daily-cap exemption/scoping for search; cap durable path.
5. Deep-link scroll/expand for companions; remove dead duplicates; refresh reports at merge head.

Audit method: typecheck/lint/unit/security run directly; build + Playwright/axe runtime slice and static content/scorecard slice run as parallel subagents; counts from repo modules/grep. Limitations: sandbox egress blocks Firebase/Google (console errors, slug timeout may differ in production); no clean-install build; authenticated/admin routes, real devices, payments/external AI (OFF) not tested.
