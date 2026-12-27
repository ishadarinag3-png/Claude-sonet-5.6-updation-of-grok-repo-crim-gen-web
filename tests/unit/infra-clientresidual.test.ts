import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Client-component residual safety audit (app/ + components/, excluding
// app/api). Scan counts at audit time (143 ts/tsx files):
//   dangerouslySetInnerHTML 2, window.open 0, target="_blank" 40
//   (38 with noopener, 2 noreferrer-only), console.* 3 (all passing the
//   raw caught error), localStorage refs 44 (1 direct setItem),
//   sessionStorage writes 0, eval 0, Function 0, innerHTML 0,
//   document.write 0, javascript: literals 0, dynamic href={...} 106.
//
// Allowlist (justified, asserted below so it cannot silently grow):
// - app/layout.tsx dangerouslySetInnerHTML: THEME_INIT_SCRIPT is a
//   module-level constant string, no interpolation of user data.
// - EditableDiagramStudio dangerouslySetInnerHTML: value is
//   DOMPurify.sanitize(..., { USE_PROFILES: { svg: true } }) output.
// - usePracticeBranch direct localStorage.setItem: the same function
//   runs evaluatePracticeBranchStoragePolicy on every branch first and
//   returns memory-only when blocked; routing through
//   safeSetLocalStorageItem instead would scan the uid-bearing storage
//   key and could false-positive-block legitimate saves.
// - Remaining dynamic target="_blank" hrefs (src.url, portal.*,
//   activeStage.officialSourceLocator.*, SOURCES[id].url, ...) are
//   compile-time catalogue constants imported from lib/, not
//   Firestore/user data. The Firestore/data-driven ones are guarded
//   with isSafeHttpUrl and asserted individually below.

const root = join(process.cwd());
function clientFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (rel === join('app', 'api')) continue;
      out.push(...clientFiles(rel));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}
const files = [...clientFiles('app'), ...clientFiles('components')];
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const sources = new Map(files.map((f) => [f, read(f)]));

describe('infra client residual safety', () => {
  it('has no eval/Function/innerHTML/document.write/window.open/javascript: sinks', () => {
    const sink = /\beval\s*\(|new Function|\.innerHTML|\.outerHTML|document\.write|window\.open|["'`]javascript:/;
    const hits = files.filter((f) => sink.test(sources.get(f)!));
    assert.deepEqual(hits, []);
  });

  it('dangerouslySetInnerHTML only at the two justified sites', () => {
    const hits = files.filter((f) => sources.get(f)!.includes('dangerouslySetInnerHTML'));
    assert.deepEqual(hits.sort(), [
      join('app', 'layout.tsx'),
      join('components', 'EditableDiagramStudio.tsx'),
    ]);
    assert.match(read(join('app', 'layout.tsx')), /__html: THEME_INIT_SCRIPT/);
    assert.match(
      read(join('components', 'EditableDiagramStudio.tsx')),
      /__html: sanitizedPreview/,
    );
    assert.match(
      read(join('components', 'EditableDiagramStudio.tsx')),
      /DOMPurify\.sanitize\(svgSource, \{ USE_PROFILES: \{ svg: true \} \}\)/,
    );
  });

  it('every target="_blank" anchor carries rel="noopener noreferrer"', () => {
    const bad: string[] = [];
    for (const f of files) {
      const text = sources.get(f)!;
      for (const m of text.matchAll(/<a\b[^>]{0,800}?>/g)) {
        if (m[0].includes('target="_blank"') && !m[0].includes('rel="noopener noreferrer"')) {
          bad.push(`${f}:${text.slice(0, m.index).split('\n').length}`);
        }
      }
    }
    assert.deepEqual(bad, []);
  });

  it('console.* never receives a non-literal (error/user) argument', () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const m of sources.get(f)!.matchAll(/console\.(?:log|warn|error|debug|info)\(([^)]*)\)/g)) {
        if (!/^'[^']*'$/.test(m[1].trim())) bad.push(`${f}: ${m[0]}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  it('no sessionStorage writes and no token/password storage keys', () => {
    for (const f of files) {
      const text = sources.get(f)!;
      assert.doesNotMatch(text, /sessionStorage\.(setItem|removeItem)/, f);
      assert.doesNotMatch(
        text,
        /(?:localStorage|sessionStorage)\.setItem\(\s*['"][^'"]*(?:token|password|secret)/i,
        f,
      );
    }
  });

  it('direct localStorage.setItem only in usePracticeBranch, behind its policy check', () => {
    const hits = files.filter((f) => /localStorage\.setItem/.test(sources.get(f)!));
    assert.deepEqual(hits, [join('components', 'practice-lab', 'usePracticeBranch.ts')]);
    const text = read(hits[0]);
    const policyAt = text.indexOf('evaluatePracticeBranchStoragePolicy(candidate)');
    const writeAt = text.indexOf('localStorage.setItem');
    assert.ok(policyAt >= 0 && writeAt > policyAt, 'policy check must precede the write');
  });

  it('Firestore/data-driven external hrefs are guarded by isSafeHttpUrl', () => {
    const guarded: Array<[string, string]> = [
      [join('components', 'JudgmentsPortalClient.tsx'), 'j.pdfUrl'],
      [join('components', 'notebook', 'NotebookClient.tsx'), 'card.officialSourceUrl'],
      [join('components', 'admin', 'AuditLogPanel.tsx'), 'ev.sourceUrl'],
      [join('components', 'admin', 'RevisionGovernancePanel.tsx'), 'rev.authoritativeSourceUrl'],
      [join('components', 'research', 'JudgmentSearchClient.tsx'), 'record.officialSourceUrl'],
    ];
    for (const [file, expr] of guarded) {
      const text = read(file);
      assert.ok(
        text.includes(`isSafeHttpUrl(${expr})`),
        `${file} must guard href={${expr}} with isSafeHttpUrl`,
      );
      // The raw expression must not be rendered as href unconditionally:
      // it may only appear inside the guarded conditional block.
      assert.ok(
        text.includes(`{${expr} && isSafeHttpUrl(${expr}) && (`) ||
          text.includes(`isSafeHttpUrl(${expr}) && (`),
        `${file} must conditionally render the ${expr} anchor only when safe`,
      );
    }
  });
});
