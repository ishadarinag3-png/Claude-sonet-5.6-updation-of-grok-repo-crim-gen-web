# Monkey Night Manager 30 — Morning Summary + Spot Re-capture (2026-12-24)

Three juniors coordinated and completed: capture, summary evidence, hard gates.
No deploy, live payments, paid infra, destructive deletion, Vaquill, or CAPTCHA bypass.

Junior reports:
- `reports/night-manager30-junior2-evidence.md` (evidence)
- `reports/night-manager30-junior3-gates.md` (hard gates + next decisions)
- Screenshot pack: `~/workspace/projects/clpa-commercial-legaltech/screenshot-pack/spot-2026-12-24-b85961c/`

## 1. Spot re-capture at canonical `b85961c` — 36/36

- Canonical HEAD verified exact `b85961c3161c254f300dcc8a1cc610c4e5da32e8`, clean before/after, no repo code edited by capture.
- Fresh local production build exit 0, localhost guest pages only, external AI/payments OFF, no credentials; server stopped and verified unreachable.
- Matrix: EN/PA/HI × iPhone 390×844 + desktop 1440×900 × home `/`, `/judgment-search`, `/pricing` × above-fold + full-page = **36 PNGs**, all HTTP 200, no login redirects, networkIdle 36/36.
- Contact sheet, `manifest.json`, `axe-report.md`, `spacing-report.md` in pack; screenshot-pack `INDEX.md` updated, prior packs preserved.
- **Axe: 0 violation nodes** across EN desktop+iPhone × 3 pages (initial DOM only).
- **Spacing:** residual joins fixed on checked pages — none of StartLearning / ClassicalLight/Dark / AllConfiguredCourts / JudgmentDate / PracticeHub / CaseRoadmap etc. found in rendered text; spaced forms present. Computed word-spacing EN pills 1.8px, hero CTA 2.1px, judgment-search Search 2.4px; PA/HI native-script pills 0px.
- Residual findings: iPhone home bilingual pill truncates to "EN+ਪੰ"; judgment-search guest jargon remains (`localStorage`, `good_law`, "Phase 42", "4-Part Verification Gate"); pricing honest/trilingual but "1 seats" grammar remains; home still very long (iPhone EN full-page 69,908px ≈ 82.8 screens) with desktop horizontal overflow below fold (1,468px > 1,440 viewport).

## 2. Exact state (Junior 2 evidence, freshly run)

- Canonical: branch `muse/commercial-features-legal-data`, HEAD `b85961c`, clean.
  Unit **676 pass / 0 fail / 99 files**, security **7/7**, typecheck exit 0, lint exit 0.
- Bob: worktree `CLPAV4-bob`, branch `bob/security-backend-hardening`, HEAD `1bb231a` (baseline), clean, `evidence/bob-run.log` 0 bytes, no Bob process. Headless Bob timed out zero-output; P0 rescue was Manager 6, **not Bob's work**.
- Phases: **0/65 verified complete**, 2 implemented-unverified (01, 02), 53 partial,
  6 placeholder/sample (31, 33, 34, 36, 38, 39), 3 blocked (35, 40, 55), 1 not implemented (10).
- Payments/external AI OFF; Firestore rules not deployed.

## 3. Judgment pilot corpus (separate, not integrated, Level A 0, Gate 0 open)

- Live registry: SC 897 (B 800 / D 97) + PHHC 10,050 (B 9,931 / D 119) =
  **10,947 total, Level B 10,731, Level D 216, Level A 0**; live chunks **40,244**, quarantine leak 0.
- OCR: **656 promoted** D→B (pre-holdout B 10,781 / D 166 / 41,673 chunks).
- Privacy hold-out: **50 demoted B→D**, 1,429 chunks purged, human-review queue 50 lines (IDs/categories/offsets only).
- V2-full DB (alongside old, verified PASS): **Level B 10,508** (SC 791 + PHHC 9,717),
  **Level D 439, Level A 0, 50,570 chunks, quarantine leak 0**, offset invariant 0 violations.
- Relaxed search draft eval (unreviewed, not a benchmark): n=500, p50 126.2ms / p95 236.4ms,
  exact Recall@10/MRR/rank1 1.0, adversarial abstention 0.833, quarantine leaks 0, PA/HI abstention 0.
- In-app corpus still 25 in-memory records; **no commercial coverage claim** is supportable yet.
- Flag: older reports call the 50 privacy candidates undispositioned inside Level B; v2-full
  full-text rescreen of all 10,508 publishable flagged 0 with 439 quarantined — consistent with
  hold-out in v2 build, but explicit disposition of the 50 against quarantine rows is unconfirmed.

## 4. Sim / Knight King status

- Sim reviewed build `d8ceca4` (10 guest pages, 120 PNGs): missing-space joins, Search label
  mismatch ×10, partial PA/HI parity, guest jargon, very long mobile pages, "verified" wording
  vs Level A 0; pricing honesty good. Fixes merged: `5ad574d` (spacing/Search label/verified
  wording/jargon), `6fa413c` (PA/HI chrome parity, 165 PA + 165 HI strings), `b85961c`
  (residuals + owner-gate API tester). Flagged PA/HI translations await Sim/Babbu review.
- Knight King verdict: **not commercially ready, not deployable, external AI locked off, 0/65 verified**.
  Mobile/accessibility QA plan delivered (plan only, untested against a build); repo-access decision
  and repos-installed answer still open; updated gate list requested, not yet complete.

## 5. Hard gates (Junior 3, cited in gates report)

- **Deployment:** blocked — no owner release, live Firebase/host config unknown, rules undeployed
  pending emulator tests, security findings open, no staging/CSP-HSTS/backup/monitoring/load test.
- **Live payments/launch:** not ready — advocate conduct (BCI) + tax/GST unresolved, no provider/
  checkout/webhook/durable entitlement/usage stores, mock pricing unapproved, Gate 0 counsel sign-off
  absent, Vaquill licence-blocked for competing search/RAG.
- **External AI:** hard-locked OFF — shared quotas/spend cap and lease fixes open, no citation-grounded
  RAG in app, 500-question gold set draft/unreviewed, Level A 0.
- **Pilot integration:** Gate 0, production adapter unbuilt (app on 25-record fixtures), production
  contract (pagination/entitlements/full-text gating) unbuilt, OpenSearch target not stood up.
  Not gates: v2-full integrity PASS, relaxed-search latency.
- **Bulk ingestion:** no source approved for bulk/commercial acquisition; counsel sign-off required;
  vanga scraper (CAPTCHA-solving) must not run, NyayaShastra Level C/D, Vaquill blocked;
  eCourts CAPTCHA never bypassed; paid-infra cost needs Babbu approval.

## 6. Next decisions for Babbu (priority order)

1. Gate 0 counsel route for source legality/privacy register sign-off.
2. Advocate professional-conduct (BCI) + tax/GST position before commercial operations/payments.
3. Level A access mode: human-scale official matching vs written permission vs defer (no bulk/API route found).
4. Human privacy review: 439 v2-quarantined + 50 hold-out candidates disposition.
5. Gold-set legal review: qualified professionals author/review 500 questions + relevance, freeze held-out 100.
6. Pricing + payment provider choice (seed prices are examples only).
7. OpenSearch benchmark gate approval (SQLite FTS5 pilot until then; Meilisearch not adopted).
8. Bob restart route: interactive/trusted workspace, Codespaces Bob, or continue Monkey-only with Bob lane preserved.
9. Live Firebase/host configuration check (owner-only access).
10. Deployment / live-payment release — last, only after gates above pass.

Team-executable without Babbu: Firestore emulator rules tests, quota/lease/cache fixes, pilot
adapter on fixtures, EN/PA/HI string completion, benchmark design, residual jargon/mobile-length fixes.
Babbu retains: production deployment, live payments, paid spending, admin permissions, DB migration,
public legal publication, data licensing, permanent deletion.

## 7. Refresh at canonical `060b80c` (supersedes the `b85961c` state above)

- Canonical HEAD is now **`060b80c`** (merge of `monkey/residual3`) on
  `muse/commercial-features-legal-data`, clean at refresh time. Everything in
  §§1–2 describing `b85961c` as current (spot re-capture pack, 676-unit run)
  is historical for that HEAD, not evidence at `060b80c`.
- Merged since `b85961c` (git log `b85961c..060b80c`): mobile-perf
  (`f4ca536`, 44px tap targets/header wrap/focus return/lazy search chunk),
  mobile home collapsible sections (`3ca3908`, home ~83→10 screens),
  Sim string refinements (`d22355a`), morning-summary docs (`146820a`),
  emulator-rules (`f5eced5`, delegated-admin emulator suite + CI gate; local
  VM data-plane blocked), audit-pairing (`cbc87de`, scoped delegated audit,
  https `sourceUrl`, reviewerNotes prefill blocked), residual2 (`329fd19`,
  plain-language judgment/precedent metadata, pricing seat plural, guest
  jargon removed), search-slim (`f97b5d3` + `4d64afd`), judgment-data-slim
  (`87ba566`, SAMPLE_JUDGMENTS out of judgment-route First Load),
  adapter-constants-slim (`7ffe1b1`), **lesson-slim `aaee759`** (lesson/
  course/notebook First Load slimmed via link index and dynamic panels), and
  **residual3 `d6beec4`** (plain judgment-search wording; pricing seat
  grammar locked by test). The §1 residual findings "judgment-search guest
  jargon remains" and pricing "1 seats" grammar are addressed by
  residual2/residual3 in code; they have not been re-captured in a screenshot
  pack at `060b80c`, so visual confirmation is still pending.
- **Privacy disposition now CONFIRMED by ID-level join** (pilot report
  `~/workspace/projects/clpa-judicial-data-pilot/reports/night-20261224-privacy-disposition.md`,
  read-only check): all **50/50** privacy hold-out IDs are explicitly
  dispositioned in the v2-full quarantine at Level D — exact equality with
  the `privacy_review_pending` set (each ID also tagged `privacy_review`),
  0 at publishable Level B, 0 chunks, 0 FTS entries, 0 stored canonical
  text, **quarantine leak 0**. This supersedes the §3 flag that explicit
  disposition was unconfirmed. The 50 remain **held out pending human/legal
  review** (`held_out_until_cleared`); containment is confirmed, none is
  cleared for publication. **Level A remains 0.**
- Phases unchanged: **0/65 verified complete**, 2 implemented-unverified,
  53 partial, 6 placeholder/sample, 3 blocked, 1 not implemented.
- Bob unchanged: baseline `1bb231a`, **0 commits**, headless runs
  zero-output; the P0 rescue was Monkey/Muse work, **not Bob's**.
- Gates unchanged: **Gate 0 open**, no commercial coverage claim, payments
  and external AI **OFF**, Firestore rules **undeployed** (emulator suite
  merged; green-CI emulator proof and owner deployment decision still
  required), pilot corpus not integrated into the app.
- Verification at `060b80c` (unit/security/typecheck/lint/build) is pending
  the junior-1 result; last verified counts are recorded with their HEADs in
  `TEST-RESULTS.md` and must not be cited as `060b80c` results.

## 8. Verification + spot capture at `060b80c` (2026-12-24, supersedes §1–2 counts)

Unit **708/708**, security **7/7**, typecheck/lint/build pass, tree clean.
First Load: home 379 kB, courses 351 kB, judgment-search 388 kB, judgments
408 kB, daily-judgments 327 kB, lesson 379 kB. Spot pack
`screenshot-pack/spot-2026-12-24-060b80c/`: 36/36, axe 0 violations (EN
desktop+iPhone × 3 pages); joins/jargon/"1 seats" fixed, iPhone home ~9.6
screens. Open residuals: bilingual pill truncation, desktop home body
overflow (1468 vs 1440 EN) — assigned to `monkey/residual4`. Phases still
0/65 verified; Bob baseline, 0 commits; Gate 0 open; payments/external AI
OFF; no commercial coverage claim.

## 9. Evening continuation at `2721534` + axe fix (2026-12-24 18:40 IST run)

- Spot capture at `70984cf`: 36/36, unit 710/710, security 7/7, typecheck/
  lint/build pass; pill truncation and desktop overflow confirmed fixed;
  one axe node (iPhone home `label-content-name-mismatch`, visible "EN" vs
  name "English") — fixed by including visible short label in accessible
  name, locked by updated residual4 test. Pack:
  `screenshot-pack/spot-2026-12-24-70984cf/`.
- Merged `monkey/quota-lease` (`73696f4`): abort-bounded AI work (timeout/
  disconnect aborts provider call, lease held until settle with grace cap),
  lease identities, trusted-hop XFF client IP. BUG-002/003 in-process parts
  hardened; multi-instance shared store still required — not closed.
- Merged `monkey/i18n-audit` (`ba37849`): footer/pricing/aria chrome
  localised PA/HI (ui-strings 169→186 keys/lang), full parity tests; new
  translations flagged `TODO(Sim review)`. Home-section hardcoded English
  headings remain for a follow-up pass with Sim.
- Verification after merges + axe fix: unit **719/719** (108 files),
  security **7/7**, typecheck/lint/build pass. First Load: home 380 kB,
  courses 353 kB, judgment-search 390 kB, judgments 408 kB,
  daily-judgments 327 kB, lesson 379 kB, pricing 110 kB.
- Unchanged: phases **0/65 verified** (2 implemented-unverified, 53 partial,
  6 placeholder/sample, 3 blocked, 1 not implemented); Bob baseline
  `1bb231a`, 0 commits, no process — rescue/hardening is Monkey work, not
  Bob's; Gate 0 open, Level A 0, pilot not integrated, payments/external
  AI OFF, Firestore rules undeployed. No deploy/paid/Vaquill/CAPTCHA bypass.

## 10. Night continuation to `45022ab` (2026-12-25 00:40 IST run)
- Body-status `06c48ed` (BUG-009) and env-failclosed `0fc514b` (BUG-005/BUG-010, F10/F13) are in canonical (merge `45022ab`); implemented-not-deployed. §9 figures are historical at `2721534`+`3181e6c`, not HEAD evidence; spot pack `spot-2026-12-24-70984cf/` predates `3181e6c`, no re-capture at `45022ab` yet.
- Verified this run at `45022ab`: unit 729/729, security 7/7, typecheck/lint pass; build not re-run. Reports reconciled (BUG-REGISTER, SECURITY-AUDIT, TEST-RESULTS, this summary).
- Unchanged: phases 0/65 verified; Bob baseline `1bb231a`, 0 commits, no process; no PHHC expansion process running; pilot v2 stands at 10,508 Level B / 439 Level D / Level A 0, not integrated; Gate 0 open; payments/external AI OFF; rules undeployed. No deploy/paid/Vaquill/CAPTCHA bypass.

## 11. Spot re-capture at `40808b1` (2026-12-25 02:40 IST run)
- Sim spot pack refreshed: `screenshot-pack/spot-2026-12-25-40808b1/` (36/36 EN/PA/HI × desktop/iPhone × home/judgment-search/pricing, contact sheet `index.html`); supersedes the §10 note that no re-capture existed past `70984cf`.
- Verified this run at `40808b1`: unit 729/729 (109 files), security 7/7, typecheck/lint/build pass (72/72 static pages). First Load: home 380 kB, courses 353 kB, judgment-search 390 kB, judgments 408 kB, daily-judgments 327 kB, lesson 379 kB, pricing 110 kB.
- Axe zero violations on all 6 EN desktop+iPhone combinations — the `70984cf` iPhone-home label-content-name-mismatch is fixed (`3181e6c`). Probe: joins/jargon absent, pricing seat grammar correct, no desktop overflow, iPhone home ~9.6–10.0 screens, PA/HI footer + nav/search aria localised (`ba37849`); residual English aria on home theme/language selectors and "Grouped judgment search (sample records)" remains for a follow-up.
- Unchanged: phases 0/65 verified (2 implemented-unverified, 53 partial, 6 placeholder/sample, 3 blocked, 1 not implemented); Bob baseline `1bb231a`, 0 commits, no process; no PHHC expansion process; pilot v2-full re-confirmed read-only 10,508 Level B / 439 Level D / Level A 0, not integrated; Gate 0 open; payments/external AI OFF; rules undeployed. No deploy/paid/Vaquill/CAPTCHA bypass.

## 12. i18n aria residual at `4b78a30` (2026-12-25 04:40 IST run)
- Merged `monkey/i18n-aria-residual` (`380f6ae`, merge `4b78a30`): grouped-search prototype chrome and five hardcoded English home aria-labels localised EN/PA/HI via new ui-strings `groupedSearch`/`homeAria` groups; new PA/HI marked `TODO(Sim review)`. Honesty wording preserved (sample records only, no official-verified badge, Level A 0, error ≠ empty).
- Verified on canonical at `4b78a30`: unit 731/731 (109 files, +2 new parity/source-scan tests), security 7/7, typecheck/lint pass; build not re-run this run.
- Residuals: `LEVEL_DEFINITIONS`/`levelDefinition` legal wording and server-supplied grouped-search error text remain English pending legally reviewed translation / API-side change; home theme/language selector aria from §11 not yet addressed.
- Unchanged: phases 0/65 verified (2 implemented-unverified, 53 partial, 6 placeholder/sample, 3 blocked, 1 not implemented); Bob baseline `1bb231a`, 0 commits, no process; no PHHC expansion process; pilot not integrated, Level A 0; Gate 0 open; payments/external AI OFF; rules undeployed. No deploy/paid/Vaquill/CAPTCHA bypass.

## 13. Shared chrome, treatment labels, reading toolbar at `e93b029` (2026-12-25 10:40 IST run)
- Merged since §12 (`4b78a30`): shared guest chrome `1e0146f` (merge `7f02643`;
  dialog/breadcrumbs/status/states/error-boundary EN/PA/HI), plain treatment
  labels `59cf849` (merge `56b8da7`; Sim review, PA official as ਅਧਿਕਾਰਤ, no
  good-law/official-verification claim), reading-toolbar i18n `25b33e5`
  (merge `e93b029`; theme/language selector aria, jurisdiction line, focused-
  reading controls, settings column-width/font-size aria EN/PA/HI, EN
  byte-identical, PA/HI `TODO(Sim review)`, accessible name contains visible
  label asserted). This closes the §11/§12 home theme/language selector aria
  residual.
- Verified on canonical at `e93b029`: unit **746/746** (111 files), security
  **7/7**, typecheck/lint pass; build not re-run this run. Screenshot pack
  latest `spot-2026-12-25-4eec39a/` predates these merges; re-capture pending.
- Residuals: rest of settings page and other hardcoded aria (notebook,
  advanced-practice, course panels) remain English; `LEVEL_DEFINITIONS`
  legal wording and server grouped-search error text remain English pending
  reviewed translation/API change; PA/HI drafts await Sim (incl. jurisdiction
  line spelling out Punjab & Haryana High Court vs "P&H").
- Unchanged: phases 0/65 verified (2 implemented-unverified, 53 partial,
  6 placeholder/sample, 3 blocked, 1 not implemented); Bob baseline
  `1bb231a`, 0 commits, no process; no PHHC expansion process; pilot not
  integrated, Level A 0; Gate 0 open; payments/external AI OFF; rules
  undeployed. No deploy/paid/Vaquill/CAPTCHA bypass.
