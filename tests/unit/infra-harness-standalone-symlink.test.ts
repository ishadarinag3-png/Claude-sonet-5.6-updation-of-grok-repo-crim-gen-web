import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ensureStandaloneNodeModules } from '../../scripts/standalone-node-modules.mjs';

// Worktree-safety for the production integration harness: when the repo's
// node_modules is a symlink (shared across git worktrees), Next standalone
// tracing copies that symlink verbatim into .next/standalone/node_modules,
// where its relative target resolves inside .next to a partial tree and the
// server dies with "Cannot find module ./cpu-profile" before any test runs.
// The preflight may repoint ONLY that gitignored build-artefact symlink to
// the repo node_modules realpath; a real directory is never touched.

const PROBES = [
  join('next', 'dist', 'server', 'next.js'),
  join('next', 'dist', 'server', 'lib', 'cpu-profile.js'),
];

function makeNodeModules(root: string, probes: string[] = PROBES): string {
  const nm = join(root, 'node_modules');
  for (const probe of probes) {
    mkdirSync(dirname(join(nm, probe)), { recursive: true });
    writeFileSync(join(nm, probe), '// probe\n');
  }
  return nm;
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'clpa-standalone-nm-'));
  const repoRoot = join(dir, 'repo');
  const standaloneDir = join(repoRoot, '.next', 'standalone');
  mkdirSync(standaloneDir, { recursive: true });
  return {
    dir,
    repoRoot,
    standaloneNodeModules: join(standaloneDir, 'node_modules'),
    repoNodeModules: join(repoRoot, 'node_modules'),
    logs: [] as string[],
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe('standalone node_modules preflight (symlinked worktree)', () => {
  it('repoints a broken artefact symlink to the repo node_modules realpath', () => {
    const f = fixture();
    try {
      // Real deps live in a sibling checkout; repo node_modules is a
      // relative symlink to them, exactly as in a shared worktree.
      const realDeps = makeNodeModules(join(f.dir, 'canonical'));
      symlinkSync(join('..', 'canonical', 'node_modules'), f.repoNodeModules, 'dir');
      // Next copied that relative symlink verbatim into the standalone
      // artefact, where ../canonical/... resolves inside .next (partial /
      // missing) instead of beside the repo.
      symlinkSync(join('..', 'canonical', 'node_modules'), f.standaloneNodeModules, 'dir');
      assert.equal(existsSync(join(f.standaloneNodeModules, PROBES[1])), false);

      const result = ensureStandaloneNodeModules({
        standaloneNodeModules: f.standaloneNodeModules,
        repoNodeModules: f.repoNodeModules,
        log: (m: string) => f.logs.push(m),
      });

      assert.equal(result.action, 'repointed');
      assert.equal(lstatSync(f.standaloneNodeModules).isSymbolicLink(), true);
      assert.equal(readlinkSync(f.standaloneNodeModules), realpathSync(realDeps));
      for (const probe of PROBES) {
        assert.equal(existsSync(join(f.standaloneNodeModules, probe)), true, probe);
      }
      const log = f.logs.join('\n');
      assert.match(log, /symlinked-worktree artefact correction/);
      assert.match(log, /not proof of standalone tracing completeness/);
      // The repo symlink itself must not be rewritten.
      assert.equal(readlinkSync(f.repoNodeModules), join('..', 'canonical', 'node_modules'));
    } finally {
      f.cleanup();
    }
  });

  it('repoints when the symlink target exists but is a partial tree', () => {
    const f = fixture();
    try {
      makeNodeModules(f.repoRoot);
      // Target resolves, but lacks cpu-profile (the observed partial tree).
      const partial = makeNodeModules(join(f.repoRoot, '.next'), [PROBES[0]]);
      symlinkSync(partial, f.standaloneNodeModules, 'dir');

      const result = ensureStandaloneNodeModules({
        standaloneNodeModules: f.standaloneNodeModules,
        repoNodeModules: f.repoNodeModules,
        log: (m: string) => f.logs.push(m),
      });

      assert.equal(result.action, 'repointed');
      assert.equal(readlinkSync(f.standaloneNodeModules), realpathSync(f.repoNodeModules));
      assert.equal(existsSync(join(f.standaloneNodeModules, PROBES[1])), true);
    } finally {
      f.cleanup();
    }
  });

  it('never touches a real standalone node_modules directory', () => {
    const f = fixture();
    try {
      makeNodeModules(f.repoRoot);
      const standalone = makeNodeModules(dirname(f.standaloneNodeModules));
      const marker = join(standalone, 'keep-me.txt');
      writeFileSync(marker, 'traced\n');

      const result = ensureStandaloneNodeModules({
        standaloneNodeModules: f.standaloneNodeModules,
        repoNodeModules: f.repoNodeModules,
        log: (m: string) => f.logs.push(m),
      });

      assert.equal(result.action, 'none-real-directory');
      assert.equal(lstatSync(f.standaloneNodeModules).isSymbolicLink(), false);
      assert.equal(readFileSync(marker, 'utf8'), 'traced\n');
      assert.deepEqual(f.logs, []);
    } finally {
      f.cleanup();
    }
  });

  it('leaves a healthy artefact symlink alone', () => {
    const f = fixture();
    try {
      const realDeps = makeNodeModules(join(f.dir, 'canonical'));
      makeNodeModules(f.repoRoot);
      symlinkSync(realDeps, f.standaloneNodeModules, 'dir');

      const result = ensureStandaloneNodeModules({
        standaloneNodeModules: f.standaloneNodeModules,
        repoNodeModules: f.repoNodeModules,
        log: (m: string) => f.logs.push(m),
      });

      assert.equal(result.action, 'none-healthy-symlink');
      assert.equal(readlinkSync(f.standaloneNodeModules), realDeps);
      assert.deepEqual(f.logs, []);
    } finally {
      f.cleanup();
    }
  });

  it('fails fast with a clear diagnostic when broken and no realpath fix exists', () => {
    const f = fixture();
    try {
      // Repo node_modules missing entirely: nothing to repoint to.
      symlinkSync(join('..', 'canonical', 'node_modules'), f.standaloneNodeModules, 'dir');

      assert.throws(
        () =>
          ensureStandaloneNodeModules({
            standaloneNodeModules: f.standaloneNodeModules,
            repoNodeModules: f.repoNodeModules,
            log: (m: string) => f.logs.push(m),
          }),
        (e: unknown) =>
          e instanceof Error &&
          /standalone node_modules/.test(e.message) &&
          /cpu-profile/.test(e.message) &&
          /no usable repo node_modules/.test(e.message)
      );
      // The broken symlink is left in place for inspection, not deleted.
      assert.equal(lstatSync(f.standaloneNodeModules).isSymbolicLink(), true);
      assert.equal(readlinkSync(f.standaloneNodeModules), join('..', 'canonical', 'node_modules'));
    } finally {
      f.cleanup();
    }
  });

  it('fails fast when the repo node_modules is itself missing the probes', () => {
    const f = fixture();
    try {
      makeNodeModules(f.repoRoot, [PROBES[0]]); // no cpu-profile anywhere
      symlinkSync(join('..', 'canonical', 'node_modules'), f.standaloneNodeModules, 'dir');

      assert.throws(
        () =>
          ensureStandaloneNodeModules({
            standaloneNodeModules: f.standaloneNodeModules,
            repoNodeModules: f.repoNodeModules,
            log: (m: string) => f.logs.push(m),
          }),
        /no usable repo node_modules/
      );
      assert.equal(readlinkSync(f.standaloneNodeModules), join('..', 'canonical', 'node_modules'));
    } finally {
      f.cleanup();
    }
  });

  it('fails fast when standalone node_modules is missing entirely', () => {
    const f = fixture();
    try {
      makeNodeModules(f.repoRoot);
      assert.throws(
        () =>
          ensureStandaloneNodeModules({
            standaloneNodeModules: f.standaloneNodeModules,
            repoNodeModules: f.repoNodeModules,
            log: (m: string) => f.logs.push(m),
          }),
        /standalone node_modules is missing/
      );
      assert.equal(existsSync(f.standaloneNodeModules), false, 'must not invent the artefact');
    } finally {
      f.cleanup();
    }
  });

  it('refuses to operate on anything but a standalone/node_modules path', () => {
    const f = fixture();
    try {
      makeNodeModules(f.repoRoot);
      assert.throws(
        () =>
          ensureStandaloneNodeModules({
            standaloneNodeModules: f.repoNodeModules,
            repoNodeModules: f.repoNodeModules,
            log: (m: string) => f.logs.push(m),
          }),
        /refusing/
      );
    } finally {
      f.cleanup();
    }
  });
});

describe('production integration harness wiring', () => {
  it('runs the preflight before spawning the standalone server', () => {
    const src = readFileSync('scripts/run-production-integration.mjs', 'utf8');
    const preflight = src.indexOf('ensureStandaloneNodeModules');
    const spawnServer = src.indexOf('spawn(process.execPath, [serverEntry]');
    assert.ok(preflight >= 0, 'harness must call the preflight');
    assert.ok(spawnServer > preflight, 'preflight must run before the server spawn');
    assert.ok(src.includes("from './standalone-node-modules.mjs'"));
    // Repo-anchored paths (infra-scriptsresidual): never caller-cwd relative.
    assert.ok(src.includes("standaloneNodeModules: join(standaloneDir, 'node_modules')"));
    assert.ok(src.includes("repoNodeModules: join(repoRoot, 'node_modules')"));
  });
});
