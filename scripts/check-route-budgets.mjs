#!/usr/bin/env node
/**
 * Route First Load JS budgets (gzip kB), enforced after `next build`.
 *
 * Why: every route wraps in the root AcademyProvider/AppShell, so one
 * static heavy import silently inflates all guest pages on mobile. This
 * gate reads .next/app-build-manifest.json, sums gzip size of the JS
 * chunks each route loads initially, and fails if a route exceeds budget.
 *
 * Budgets are a ratchet. Baseline at canonical c3de13e (2026-12-25),
 * gzip kB: home 379, pricing 339, judgments 416, courses 351,
 * judgment-search 388, daily-judgments 361. After lazy Firebase in the
 * root provider: home 197, pricing 157, judgment-search 206; judgments
 * 418, courses 353, daily-judgments 363 (those page components still
 * static-imported Firestore themselves). After lazy Firestore in those
 * components via lib/public-firestore-client (canonical 6e1d12b):
 * judgments 233, courses 168, daily-judgments 178.
 *
 * Recalibration at 55e0c7a (perf5, 2026-12-27): every pre-perf4 budget
 * was 13-31 gzip kB over while /special-statutes (budgeted at perf4)
 * passed. Root cause is stale baselines, not checker accounting: the
 * manifest lists no duplicate chunks, the gzip sum tracks Next First
 * Load minus ~4 kB on every route, and a symlinked node_modules does
 * not change chunk contents. What changed is shared chrome:
 * lib/i18n/ui-strings.ts was 93,009 bytes at every budget-baseline
 * commit (c3de13e/6e1d12b/97d63b0/811b6d0) and is 235,817 bytes at
 * 55e0c7a after the trilingual EN/PA/HI chrome localisation merges; its
 * chunk alone is ~185 kB raw / 47 gzip kB in every route. Budgets below
 * = measured at 55e0c7a (after the perf5 splits) + ~5% headroom, route
 * by route, never a blanket raise. Lower them when routes slim down
 * (splitting ui-strings by language is the known next lever); raising
 * one needs a named reason.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoArgs, redactForLog, resolveWithinRoot } from './script-guards.mjs';

const BUDGETS_GZIP_KB = {
  '/page': 109, // perf11 ratchet, see below
  '/pricing/page': 109, // perf11 ratchet, see below
  '/judgments/page': 109, // perf8 ratchet, see below
  '/courses/page': 109, // perf11 ratchet, see below
  '/judgment-search/page': 109, // perf8 ratchet, see below
  '/daily-judgments/page': 109, // perf11 ratchet, see below
  // Owner-only, but 1.46 MB First Load at 811b6d0 (static legal-data +
  // every tab panel). After code-split panels + course-metadata/
  // roadmap-data: 376 kB First Load, 368 gzip kB; budget = measured + ~5%.
  '/admin/page': 109, // perf13 ratchet, see below
  // Lesson/course detail, precedents and practice-lab at 97d63b0:
  // First Load 398/358/383/417 kB (static Firestore via components and
  // ReportErrorPanel). After lazy public-firestore-client: lesson 209,
  // course overview 169, precedents 195, practice-lab 229 kB First Load;
  // gzip 205/165/191/224. Budgets = measured + ~5% headroom.
  '/courses/[courseSlug]/page': 109, // perf12 ratchet, see below
  '/courses/[courseSlug]/[lessonSlug]/page': 109, // perf12 ratchet, see below
  '/precedents/page': 109, // perf11 ratchet, see below
  '/practice-lab/page': 109, // perf8 ratchet, see below
  // Special statutes at 70b9635: 595 kB First Load (static 18-lesson
  // corpus + react-markdown in the client). After per-statute dynamic
  // lesson chunks + lazy markdown (perf4): 204 kB First Load, 200 gzip
  // kB; budget = measured + ~5% headroom.
  '/special-statutes/page': 109, // perf11 ratchet, see below
  // Judgment detail + notebook at 55e0c7a: 256/229 kB First Load (static
  // phase07 precedent-data, directly and via judgments-archive). After
  // server-resolved archive record + on-demand precedent-data (perf5):
  // 199/206 kB First Load, 195/201 gzip kB; budgets = measured + ~5%.
  '/judgments/[slug]/page': 109, // perf12 ratchet, see below
  '/notebook/page': 109, // perf13 ratchet, see below
  // Advanced-practice chapter at 8aba87a: 495 kB First Load, 483 gzip kB
  // (ChapterReader static-imported the two draft-status strings from
  // lesson-bodies, pulling the whole ~1.1 MB lesson corpus, plus static
  // react-markdown). After slim lesson-status + lazy markdown (perf6):
  // 196 kB First Load, 192 gzip kB; budget = measured + ~5% headroom.
  '/advanced-practice/[phase]/[chapter]/page': 113, // perf12 ratchet, see below
  // Release-readiness, verification-audit, practice-tutor and
  // practice-hub at e081974: 364/356/351/340 kB First Load (356/348/
  // 344/333 gzip kB page-entry) — each page statically imported its
  // whole client, which statically imports its full data library and
  // the corpora behind it. After lazy clients via tiny client wrappers
  // (perf7; dynamic in a Server Component preloads and still counts,
  // measured) plus a lazy AdvancedLegalTutorPanel inside the tutor:
  // 106 kB First Load each, 104 gzip kB page-entry; budgets = measured
  // + ~5% headroom. Accounting note: these page entries no longer
  // share chunks with the root layout, so the layout shell (~98 gzip
  // kB) is not in the page-entry sum — layout+page union is 202 gzip
  // kB and the lazy client chunks preload at low priority. The budget
  // still ratchets the regression that matters: a static client import
  // puts the entry back at 333-356 gzip kB.
  '/release-readiness/page': 109,
  '/verification-audit/page': 109,
  '/practice-tutor/page': 109,
  '/practice-hub/page': 109,
  // Court-workflows, judgments, legal-digests, legal-updates,
  // practice-lab, precedent-intelligence and judgment-search at
  // c58c228: 287/282/269/269/264/255/253 kB First Load (280/276/263/
  // 263/259/249/248 gzip kB page-entry) — each page statically
  // imported its whole client (judgment-search also dynamic-imported
  // GroupedSearchPrototype from the Server Component, which preloads
  // and still counts). After lazy clients via tiny client wrappers
  // (perf8, same pattern/accounting as perf7 above; server-parsed
  // initialFilter/initialTab forwarded unchanged, SSR on): 106 kB
  // First Load each, 104 gzip kB page-entry, layout+page union 202
  // gzip kB with the lazy client chunks preloading at low priority.
  // Judgments/practice-lab/judgment-search budgets ratcheted down
  // from 289/270/259; the other four newly budgeted. All budgets =
  // measured + ~5% headroom.
  '/court-workflows/page': 109,
  '/legal-digests/page': 109,
  '/legal-updates/page': 109,
  '/precedent-intelligence/page': 109,
  // Chamber-workspace, FIR-evidence, advanced-practice phase,
  // courtroom-simulator, advocate-diary, explore, law-comparison,
  // drafting-studio and evidence-workbench at 098c983: 262/237/235/
  // 228/222/218/218/214/208 kB First Load (257/232/230/223/217/213/
  // 214/210/204 gzip kB page-entry) — the heaviest routes neither
  // budgeted nor lazy; each page statically imported its whole client
  // (the phase page its Studio panel, explore its Punjab-laws
  // directory client). After lazy clients via tiny client wrappers
  // (perf9, same pattern/accounting as perf7/8 above; Studio phase
  // prop forwarded unchanged, SSR on): the seven full-client routes
  // are 106 kB First Load, 104 gzip kB page-entry, layout+page union
  // 202 gzip kB with the lazy client chunks preloading at low
  // priority. The phase/explore pages keep other client islands, so
  // their entries still share chunks with the root layout shell:
  // 195/198 kB First Load, 190/194 gzip kB page-entry (shell included,
  // no accounting caveat). All budgets = measured + ~5% headroom.
  '/chamber-workspace/page': 109,
  '/fir-evidence-analysis/page': 109,
  '/advanced-practice/[phase]/page': 113, // perf12 ratchet, see below
  '/courtroom-simulator/page': 109,
  '/advocate-diary/page': 109,
  '/explore/[slug]/page': 113, // perf12 ratchet, see below
  '/law-comparison/page': 109,
  '/drafting-studio/page': 109,
  '/evidence-workbench/page': 109,
  // Development-roadmap, design-system, settings, legal/notices,
  // advanced-practice and admin/plans at 61a4194: 210/207/198/197/
  // 196/192 kB First Load (205/203/194/193/192/188 gzip kB
  // page-entry) — the heaviest routes neither budgeted nor lazy.
  // Notices/settings/plans statically imported (or were) their whole
  // client; roadmap/design-system/advanced-practice are server pages
  // whose client islands (toolbar, artwork, labs, breadcrumbs,
  // status, states, directory, progress, study-time) each statically
  // pulled the shared AcademyProvider/ui-strings shell into the page
  // entry. After lazy clients/islands via tiny client wrappers
  // (perf10, same pattern/accounting as perf7-9 above; settings and
  // plans bodies moved verbatim into client components, props and
  // artwork priority forwarded unchanged, SSR on): 110/107/106/106/
  // 110/106 kB First Load, 108/105/104/104/108/104 gzip kB
  // page-entry. Accounting note: these page entries no longer share
  // chunks with the root layout, so the layout shell (~201 gzip kB)
  // is not in the page-entry sum — layout+page union is ~202 gzip
  // kB and the lazy client chunks preload at low priority. The
  // budgets still ratchet the regression that matters: a static
  // client/island import puts the entry back at 188-205 gzip kB.
  // Budgets = measured + ~5% headroom.
  '/development-roadmap/page': 113,
  '/design-system/page': 110,
  '/settings/page': 110,
  '/legal/notices/page': 110,
  '/advanced-practice/page': 113,
  '/admin/plans/page': 110,
  // Lesson detail, course overview, judgment detail, advanced
  // chapter, explore and advanced phase at 90bc759: 237/200/197/193/
  // 193/190 gzip kB page-entry — the heaviest remaining guest routes.
  // The detail pages statically imported their whole client; chapter/
  // phase/explore statically imported shell-pulling client islands
  // (ChapterReader/PracticeProgress/StudyTime, Breadcrumbs/
  // StatusIndicator/EmptyState). After lazy clients/islands via tiny
  // client wrappers (perf12, same pattern/accounting as perf7-11
  // above; typed server-resolved props forwarded unchanged, SSR on):
  // 104/104/104/108/108/108 gzip kB page-entry. Accounting note:
  // these page entries no longer share chunks with the root layout,
  // so the layout shell (~98 gzip kB) is not in the page-entry sum —
  // layout+page union is ~202-206 gzip kB and the lazy chunks preload
  // at low priority. The budgets still ratchet the regression that
  // matters: a static client/island import puts the entry back at
  // 190-237 gzip kB. Budgets = measured + ~5% headroom.
  // Admin and notebook at c8b1e0b: 414/208 kB First Load (406/203
  // gzip kB page-entry, budgets 424/212) — the last two whole-page
  // client bodies, deferred by perf12. Every other budgeted route
  // measured 104-108 gzip kB. After moving both bodies verbatim to
  // AdminClient/NotebookClient behind tiny lazy wrappers (perf13,
  // same pattern/accounting as perf7-12 above; owner gate, tab-panel
  // splits and on-demand precedent-data/Firestore loads unchanged,
  // SSR on): 107 kB First Load each, 104 gzip kB page-entry,
  // layout+page union ~202 gzip kB with the lazy client chunks
  // preloading at low priority. Budgets = measured + ~5% headroom.
  // No budgeted route now exceeds 108 gzip kB measured; the next
  // lever is the shared layout shell itself (~98 gzip kB, incl.
  // trilingual ui-strings), not any single route.
  // perf14 (at 8bda902, all 38 routes budgeted, 104-108 measured):
  // asset audit instead of a route split — images already AVIF/WebP
  // + sizes + priority-only-above-fold, CSS ~17 gzip kB. Font
  // preloads cut 185 -> 101 kB woff2 per route (Source Serif italic
  // and Noto Sans Gurmukhi load on demand, display: swap; families/
  // weights/variables verbatim). JS unchanged, budgets unchanged.
  // Home, precedents, daily-judgments, courses, special-statutes
  // and pricing at c365818: the heaviest remaining guest routes,
  // each statically importing its whole client (route budgets
  // 239/239/223/213/210/202 gzip kB). After lazy clients via tiny
  // client wrappers (perf11, same pattern/accounting as perf7-10
  // above; pricing plans/paymentsEnabled forwarded unchanged, SSR
  // on): 106 kB First Load each, 104 gzip kB page-entry, layout+page
  // union ~202 gzip kB with the lazy client chunks preloading at
  // low priority. Budgets = measured + ~5% headroom.
};

try {
  assertNoArgs(process.argv.slice(2), 'node scripts/check-route-budgets.mjs');
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}
// Anchored to this script's repo, never the caller's cwd.
const nextDir = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), '.next');
const manifestPath = join(nextDir, 'app-build-manifest.json');
if (!existsSync(manifestPath)) {
  console.error('Route budgets: .next/app-build-manifest.json missing — run `bun run build` first.');
  process.exit(1);
}

let manifest;
try {
  if (statSync(manifestPath).size > 16 * 1024 * 1024) {
    throw new Error('manifest over read cap');
  }
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
} catch {
  console.error('Route budgets: .next/app-build-manifest.json is not parseable JSON within the read cap.');
  process.exit(1);
}
if (!manifest || typeof manifest !== 'object' || !manifest.pages || typeof manifest.pages !== 'object') {
  console.error('Route budgets: .next/app-build-manifest.json has no pages object.');
  process.exit(1);
}
let failed = false;

for (const [route, budgetKb] of Object.entries(BUDGETS_GZIP_KB)) {
  const rawFiles = manifest.pages[route] ?? [];
  if (!Array.isArray(rawFiles) || rawFiles.some((f) => typeof f !== 'string')) {
    console.error(`Route budgets: ${route} manifest entry is not a list of chunk paths`);
    failed = true;
    continue;
  }
  const files = rawFiles.filter((f) => f.endsWith('.js'));
  if (files.length === 0) {
    console.error(`Route budgets: ${route} not found in build manifest`);
    failed = true;
    continue;
  }
  let gzipBytes = 0;
  for (const file of files) {
    // Chunk paths come from the build manifest: bound them inside .next
    // so a poisoned manifest cannot make this gate read arbitrary files.
    let chunkPath;
    try {
      chunkPath = resolveWithinRoot(nextDir, file);
    } catch {
      console.error(`Route budgets: ${route} chunk path escapes .next: ${redactForLog(file)}`);
      failed = true;
      continue;
    }
    if (!existsSync(chunkPath)) {
      console.error(`Route budgets: ${route} chunk missing from build output: ${redactForLog(file)}`);
      failed = true;
      continue;
    }
    if (!statSync(chunkPath).isFile()) {
      console.error(`Route budgets: ${route} chunk is not a file: ${redactForLog(file)}`);
      failed = true;
      continue;
    }
    if (statSync(chunkPath).size > 64 * 1024 * 1024) {
      console.error(`Route budgets: ${route} chunk over the 64 MiB read cap: ${redactForLog(file)}`);
      failed = true;
      continue;
    }
    gzipBytes += gzipSync(readFileSync(chunkPath)).length;
  }
  // Compare bytes, not rounded kB: rounding first let a route up to
  // ~0.5 kB over budget pass as "within budget".
  const gzipKb = Math.round(gzipBytes / 1024);
  const over = gzipBytes > budgetKb * 1024;
  const status = over ? 'OVER' : 'OK  ';
  if (over) failed = true;
  console.log(`${status} ${route} gzip ${gzipKb} kB / budget ${budgetKb} kB (${files.length} chunks)`);
}

if (failed) {
  console.error('Route budgets exceeded. Code-split the heavy import or justify a budget raise.');
  process.exit(1);
}
console.log('Route budgets: all routes within budget.');
