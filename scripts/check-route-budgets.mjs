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
 * judgments 233, courses 168, daily-judgments 178. Budgets below =
 * measured + ~5% headroom. Lower
 * them when routes slim down; raising one needs a named reason.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoArgs, redactForLog, resolveWithinRoot } from './script-guards.mjs';

const BUDGETS_GZIP_KB = {
  '/page': 210,
  '/pricing/page': 165,
  '/judgments/page': 245,
  '/courses/page': 177,
  '/judgment-search/page': 215,
  '/daily-judgments/page': 187,
  // Owner-only, but 1.46 MB First Load at 811b6d0 (static legal-data +
  // every tab panel). After code-split panels + course-metadata/
  // roadmap-data: 376 kB First Load, 368 gzip kB; budget = measured + ~5%.
  '/admin/page': 390,
  // Lesson/course detail, precedents and practice-lab at 97d63b0:
  // First Load 398/358/383/417 kB (static Firestore via components and
  // ReportErrorPanel). After lazy public-firestore-client: lesson 209,
  // course overview 169, precedents 195, practice-lab 229 kB First Load;
  // gzip 205/165/191/224. Budgets = measured + ~5% headroom.
  '/courses/[courseSlug]/page': 174,
  '/courses/[courseSlug]/[lessonSlug]/page': 216,
  '/precedents/page': 201,
  '/practice-lab/page': 236,
  // Special statutes at 70b9635: 595 kB First Load (static 18-lesson
  // corpus + react-markdown in the client). After per-statute dynamic
  // lesson chunks + lazy markdown (perf4): 204 kB First Load, 200 gzip
  // kB; budget = measured + ~5% headroom.
  '/special-statutes/page': 210,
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
    if (statSync(chunkPath).size > 64 * 1024 * 1024) {
      console.error(`Route budgets: ${route} chunk over the 64 MiB read cap: ${redactForLog(file)}`);
      failed = true;
      continue;
    }
    gzipBytes += gzipSync(readFileSync(chunkPath)).length;
  }
  const gzipKb = Math.round(gzipBytes / 1024);
  const status = gzipKb <= budgetKb ? 'OK  ' : 'OVER';
  if (gzipKb > budgetKb) failed = true;
  console.log(`${status} ${route} gzip ${gzipKb} kB / budget ${budgetKb} kB (${files.length} chunks)`);
}

if (failed) {
  console.error('Route budgets exceeded. Code-split the heavy import or justify a budget raise.');
  process.exit(1);
}
console.log('Route budgets: all routes within budget.');
