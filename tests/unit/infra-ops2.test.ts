import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Static doc-consistency guards (ops2): docs/operations + docs/architecture
// must not drift from the repo. Names/paths only — no secret values are
// read or asserted. Gate 0 open, Level A 0, rules undeployed, payments and
// external AI OFF; a passing guard is not launch/commercial readiness.

const ROOT = process.cwd();
const DOC_DIRS = ['docs/operations', 'docs/architecture'];

function docFiles(): string[] {
  return DOC_DIRS.flatMap((dir) =>
    readdirSync(join(ROOT, dir))
      .filter((f) => f.endsWith('.md'))
      .map((f) => join(dir, f)),
  );
}

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function walkText(dir: string, exts: string[]): string {
  let out = '';
  for (const entry of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, entry);
    if (statSync(join(ROOT, rel)).isDirectory()) {
      if (entry !== 'node_modules') out += walkText(rel, exts);
    } else if (exts.some((e) => entry.endsWith(e))) {
      out += read(rel);
    }
  }
  return out;
}

const docs = docFiles();
const docText = docs.map(read).join('\n');

describe('infra-ops2 doc consistency', () => {
  test('every documented env name exists in .env.example or code', () => {
    const documented = new Set(
      [...docText.matchAll(/`((?:CLPA|NEXT_PUBLIC)_[A-Z0-9_]+|GEMINI_API_KEY|APP_URL|NODE_ENV|PORT|RESEARCH_TOKEN_SECRET)`/g)].map(
        (m) => m[1],
      ),
    );
    assert.ok(documented.size >= 40, `expected broad env register, got ${documented.size}`);
    const known =
      read('.env.example') +
      walkText('lib', ['.ts', '.tsx']) +
      walkText('app', ['.ts', '.tsx']) +
      walkText('scripts', ['.mjs', '.cjs', '.ts']) +
      // Runtime-provided names, not app-configured:
      ' NODE_ENV PORT ';
    const missing = [...documented].filter((name) => !known.includes(name));
    assert.deepEqual(missing, [], `documented env names not in repo: ${missing.join(', ')}`);
  });

  test('documented kill switches exactly match lib/staging-readiness.server.ts', () => {
    const inCode = new Set(
      [...read('lib/staging-readiness.server.ts').matchAll(/CLPA_KILL_[A-Z_]+/g)].map((m) => m[0]),
    );
    const inDocs = new Set([...docText.matchAll(/CLPA_KILL_[A-Z_]+/g)].map((m) => m[0]));
    assert.deepEqual([...inDocs].sort(), [...inCode].sort());
    assert.equal(inCode.size, 4);
  });

  test('health/readiness endpoints documented and routes exist', () => {
    assert.ok(existsSync(join(ROOT, 'app/api/health/route.ts')));
    assert.ok(existsSync(join(ROOT, 'app/api/release-readiness/route.ts')));
    assert.match(docText, /\/api\/health/);
    assert.match(docText, /\/api\/release-readiness/);
    assert.match(docText, /not a liveness probe/);
  });

  test('documented script paths and package scripts exist', () => {
    const scriptPaths = new Set(
      [...docText.matchAll(/\b(scripts\/[A-Za-z0-9._-]+\.(?:mjs|cjs|ts))\b/g)].map((m) => m[1]),
    );
    assert.ok(scriptPaths.has('scripts/backup-drill.mjs'));
    for (const p of scriptPaths) assert.ok(existsSync(join(ROOT, p)), `missing ${p}`);

    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const runCmds = new Set(
      [...docText.matchAll(/\b(?:bun|npm) run ([a-z][a-z0-9:\-]*)/g)].map((m) => m[1]),
    );
    assert.ok(runCmds.size >= 5);
    for (const cmd of runCmds) assert.ok(cmd in pkg.scripts, `package.json has no script ${cmd}`);
  });

  test('documented repo paths exist', () => {
    const paths = new Set(
      [...docText.matchAll(/`((?:lib|app|src|tests)\/[A-Za-z0-9._\-\[\]\/]+)`/g)].map((m) =>
        m[1].replace(/\/\*$/, '').replace(/\/$/, ''),
      ),
    );
    assert.ok(paths.size >= 8, `expected documented paths, got ${paths.size}`);
    const missing = [...paths].filter((p) => !existsSync(join(ROOT, p)));
    assert.deepEqual(missing, [], `documented paths missing: ${missing.join(', ')}`);
  });

  test('docs carry no env values and no deployed-rules claim', () => {
    // Assignments in docs may only pin a gate OFF/ON posture, never a value.
    for (const m of docText.matchAll(/\b(?:CLPA|GEMINI|RESEARCH)_[A-Z0-9_]+=([^\s`]+)/g)) {
      assert.ok(['false', 'true'].includes(m[1]), `env value documented: ${m[0]}`);
    }
    assert.doesNotMatch(docText, /deployed `firestore\.rules`/);
    assert.match(docText, /undeployed/);
  });
});
