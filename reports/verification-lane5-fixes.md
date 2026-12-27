# Verification Lane 5 — Audit P1 Fixes — 2026-12-27

Branch `monkey/repo3-extra-merge`, starting head `c477a24` (audit report
commit on merge `a1670a2`). Fixes committed locally on this branch only;
**not pushed, not merged to main/canonical, no deployment**. Payments and
external AI remain OFF. Verified phases remain **0/65**, gates **0/12**,
Gate 0 open, Level A 0, verified education 0. All companion content below
is draft — legal verification pending.

## Fixes

### 1. Judgment soft-404 → fail-closed real 404; security-headers test

- `lib/published-judgment.server.ts`: `isPublishedJudgmentSlug` now
  returns `false` on every failure — malformed slug (no Firestore query),
  network error, timeout, non-2xx, malformed payload — instead of
  throwing into the error boundary. Only a positive published record
  returns `true`. Trade-off, deliberate: a legitimately published slug
  404s while Firestore is unreachable; bundled archive records never
  depend on the lookup.
- Root cause of the HTTP 200 was wider than the slug page: the root
  `app/loading.tsx` Suspense boundary streamed a 200 shell before any
  descendant page resolved, so **every** dynamic `notFound()` was a
  soft-404 (verified at runtime: unknown judgment, explore and course
  slugs all returned 200; async `generateMetadata` notFound did not help
  because Next 15 streams metadata too). The boundary was moved to the
  leaf segment `app/practice-lab/loading.tsx` (searchParams route, no
  `notFound()` descendants); no `loading.tsx` now sits above a
  `notFound()` route. The judgment page also fails closed in
  `generateMetadata` (React `cache()` dedupes the lookup with the page)
  and no longer fabricates a metadata title from an unknown slug.
- Runtime proof (`next start`, production build): unknown judgment slug
  **404**, malformed slug **404**, known archive slug
  `sample-bnss-section-531-transitional-applicability` **200**,
  `/explore/unknown-zzz` **404**, `/courses/unknown-zzz` **404**,
  `/practice-lab`, `/courses`, `/judgments` **200**.
- `tests/integration/security-headers-http.test.ts` now matches shipped
  `next.config.ts`: `frame-ancestors 'none'` + `X-Frame-Options: DENY`
  (was `'self'`), HSTS required only under the
  `CLPA_HTTPS_PRODUCTION=true` opt-in and well-formed whenever present
  (was unconditional). Runtime: 3/3 pass against the local server.

### 2. AC34–AC40 Punjabi/Hindi fallback labels

- New `resolvePunjabiAcademicSection` in
  `lib/academic-phases/section-language.ts`, mirroring the Hindi
  resolver: Punjabi is claimed only for bounded text containing
  Gurmukhi (dedicated `titlePa`/`contentPa` or embedded bilingual body).
- Panel (`components/AcademicPhasesCompanionPanel.tsx`): in Punjabi
  mode, sections whose body has no Punjabi text show
  "Punjabi draft not yet available — showing English fallback (draft;
  legal and language review pending)" and the body is marked
  `lang="en"`. Hindi mode already labelled and is unchanged.
- Measured: each of AC34–AC40 has 24/25 English-only sections labelled
  as fallback and 1/25 Punjabi-summary section (S23) not labelled;
  Hindi remains 0/25 per phase, labelled as before. AC32 and the OPS
  supplements have Punjabi bodies throughout, so no fallback label.
- Honest banner: `buildAiDraftPhase` no longer states statute sections
  "were checked against official Gazette texts" as fact. It now says
  the drafting agent *reported* that check, it has not been
  independently verified, old IPC/CrPC/IEA numbers were not checked, no
  case law, sections are English except one Punjabi summary, no Hindi
  edition, fallback labelled. Duplicated `AC34 (CLPAV4 Phase 34):`
  title prefix removed from `titleEn`/`titlePa`.
- Citation spot-check in touched content (AC34/AC36): BNSS ss.217(3),
  274, 283, 285, 359 and BSA ss.8, 24 references are correct as cited;
  no objectively wrong section/citation found in touched files. This is
  a spot-check, not legal verification — status stays draft.

### 3. Daily AI cap scoping

- The 50/day cap (`AI_DAILY_REQUEST_CAP`) is now scoped to AI
  generation tools. Judgment search declares `exemptFromDailyCap: true`
  (it has its own plan daily bucket, `judgment-search-daily`, via the
  shared quota store) and the deep-research **poll** declares it too
  (the start request already counted). Search/poll traffic can no
  longer cross-exhaust the AI tools' cap, nor be blocked by it.
  Analyze-doc, diagram-layers, semantic-search, tutor and
  deep-research start do not declare the exemption (asserted in tests).
- Durable path: `acquireAiQuotaLeaseShared` previously had **no** daily
  cap. It now enforces the same cap through the shared store under
  route key `ai-daily-cap` (per-user, 24h window, concurrency never
  blocks), releasing the route lease if the daily cap rejects.
- A truthy non-boolean `exemptFromDailyCap` is refused as malformed
  (503) instead of silently lifting the cap.
- Remaining limitation, unchanged: the synchronous lease path still
  counts per instance in memory (restart resets it) while external AI
  is OFF; the shared/durable adapter is the production path and now
  carries the cap.

### 4. Operational supplements re-homed as OPS34–OPS40

- Safe, done. The 7 operational supplements (28 sections, EN+PA) were
  unreachable because they shared AC34–AC40 ids with the repo3 legal
  companions. They are now registered as **OPS34–OPS40** with CLPAV4
  phase numbers 34–40 preserved (`makeIndependentStudyPhase` gained a
  validated `idPrefix`), appended after AC40 in the registry, with
  loaders, regenerated `lib/generated/academic-phase-index.json` and
  `lib/academic-phases/lesson-link-index.ts` (OPS phases now render on
  `/courses` and on their linked lesson pages). Panel badge/heading
  read "Operational Study Supplement OPSxx", anchor
  `#academic-phase-ops34-companion` etc.
- Registry now: 46 companions (39 AC + 7 OPS), 1,003 sections
  (975 AC + 28 OPS), ids unique, all draft-labelled, verified 0.

### 5. AC deep-link scroll on fresh load

- Each companion block now checks the URL hash on mount and on
  `hashchange`: if it names that companion, the panel opens and
  scrolls into view (animation frame + 250 ms settle for sibling lazy
  panels shifting layout). Previously the lazy `/courses` shell
  mounted the panel after the browser's native anchor jump had missed,
  landing shared links at the page top, collapsed.
- Verified by unit/source regression tests and build; **not**
  browser-verified in this lane (no live-browser check run).

## Tests (exact)

| Check | Result |
|---|---|
| Typecheck `npx tsc --noEmit` | exit 0 |
| Lint `npm run lint` (eslint .) | exit 0 |
| Unit `bun test tests/unit` | **3,991 pass / 0 fail**, 420 files (audit baseline 3,979; +12 new lane-5 tests) |
| Security `bun test tests/security` | **7/7 pass** |
| Integration headers (runtime, local `next start`) | **3/3 pass** |
| Build `npm run build` | exit 0 |
| Runtime status checks | listed in fix 1 above |

New regression file `tests/unit/lane5-audit-fixes.test.ts` (12 tests):
fail-closed slug lookup (failure/timeout/non-2xx/malformed/no-query),
metadata notFound + no root/judgments loading boundary, headers-test
alignment, AC34–AC40 fallback counts + banner honesty, panel PA wiring
+ deep-link wiring, daily-cap cross-exhaustion both directions,
exemption wiring per route, bogus exemption refusal, shared-path daily
cap, OPS registry reachability. Existing tests updated where the
registry/loading facts changed (`independent-academic-supplements`,
`infra-designi18n2`, `infra-dataregistries`, `infra-perf2`).

## Remaining P1s / not done in this lane

1. **Standalone production start does not boot in this worktree**
   (audit P1 #1) — untouched; clean-install standalone proof still
   owed before any deploy decision. Runtime checks above used
   `next start`, as the audit did.
2. AC34–AC40 remain English drafts (1/25 Punjabi-summary section each,
   0 Hindi, 0 references, no case law). Fallback is now labelled;
   translation + qualified legal/language review still owed before any
   parity or verified claim.
3. Synchronous daily-cap counting is per-instance in memory until
   routes migrate to the shared/durable lease (external AI OFF).
4. Deep-link scroll is code/test-verified only; a real-browser check
   of `/courses#academic-phase-ac34-companion` (and an OPS anchor) is
   still owed.
5. Audit P2s untouched except where above: dead duplicate modules,
   missing `content-index` script name, flaky bundle-boundary timeout,
   HTML payload sizes, Firestore listener on static guest pages, title
   defects, verified-wording residuals, reports/scorecard refresh.
