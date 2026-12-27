/**
 * Worktree-safety preflight for the production integration harness.
 *
 * When a checkout's node_modules is a symlink (shared across git
 * worktrees, e.g. `node_modules -> ../CLPAV4/node_modules`), Next's
 * standalone output tracing copies that symlink verbatim into
 * `.next/standalone/node_modules`. The relative target then resolves
 * relative to `.next/standalone/` — inside `.next` — to a missing or
 * partial tree, and the standalone server dies at startup with a cryptic
 * "Cannot find module ./cpu-profile" before any integration test runs.
 *
 * This preflight detects exactly that broken build artefact and repoints
 * ONLY the `.next/standalone/node_modules` symlink (gitignored build
 * output) at the repo node_modules realpath. It never touches:
 *   - a real standalone node_modules directory (normal traced output), or
 *   - a healthy artefact symlink whose probes already resolve, or
 *   - the repo node_modules itself.
 * If the artefact is broken and no usable repo node_modules exists, it
 * fails fast with a diagnostic instead of the cryptic module error.
 *
 * A repoint is a symlinked-worktree artefact correction only: the server
 * then runs against the full repo dependency tree, so a passing run is
 * NOT proof of standalone tracing completeness. Tracing completeness can
 * only be evidenced from a build in a checkout with a real node_modules.
 */
import { lstatSync, readlinkSync, realpathSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/**
 * Modules the standalone server requires at startup. `cpu-profile` is the
 * exact module whose absence killed the server in a symlinked worktree;
 * the Next server entry guards against a wholly missing/partial `next`.
 */
export const STANDALONE_PROBES = Object.freeze([
  join('next', 'dist', 'server', 'next.js'),
  join('next', 'dist', 'server', 'lib', 'cpu-profile.js'),
]);

/** @param {string} nodeModulesDir @returns {string[]} probe paths that do not resolve */
function missingProbes(nodeModulesDir) {
  // A probe must be a regular file: existsSync alone would pass a
  // directory (or FIFO/device) named like the probe module.
  return STANDALONE_PROBES.filter((probe) => {
    try {
      return !statSync(join(nodeModulesDir, probe)).isFile();
    } catch {
      return true;
    }
  });
}

/**
 * Ensure `.next/standalone/node_modules` can actually serve the server.
 *
 * @param {object} opts
 * @param {string} opts.standaloneNodeModules path ending `standalone/node_modules`
 * @param {string} opts.repoNodeModules the checkout's `node_modules`
 * @param {(message: string) => void} [opts.log] correction logger (stderr by default)
 * @returns {{ action: 'none-real-directory' | 'none-healthy-symlink' | 'repointed',
 *             standaloneNodeModules: string, target?: string }}
 */
export function ensureStandaloneNodeModules({ standaloneNodeModules, repoNodeModules, log }) {
  const say = log ?? ((message) => console.error(message));

  // Hard scope guard: this may only ever rewrite the gitignored build
  // artefact symlink, never an arbitrary path a caller hands it.
  if (
    basename(standaloneNodeModules) !== 'node_modules' ||
    basename(dirname(resolve(standaloneNodeModules))) !== 'standalone'
  ) {
    throw new Error(
      `refusing standalone node_modules preflight for ${standaloneNodeModules}: ` +
        'only a <...>/standalone/node_modules build artefact may be corrected'
    );
  }

  let stat;
  try {
    stat = lstatSync(standaloneNodeModules);
  } catch {
    throw new Error(
      `standalone node_modules is missing (${standaloneNodeModules}) — ` +
        'the standalone build is incomplete; re-run `bun run build` and check ' +
        'that .next/standalone/node_modules was produced. Not inventing the artefact.'
    );
  }

  if (!stat.isSymbolicLink()) {
    if (!stat.isDirectory()) {
      throw new Error(
        `standalone node_modules (${standaloneNodeModules}) is neither a directory ` +
          'nor a symlink; refusing to touch it. Re-run `bun run build`.'
      );
    }
    // Real traced output: never modified. Still fail fast, with a clear
    // diagnostic, if it cannot serve the server at all.
    const missing = missingProbes(standaloneNodeModules);
    if (missing.length > 0) {
      throw new Error(
        `standalone node_modules (${standaloneNodeModules}) is a real directory but ` +
          `is missing ${missing.join(', ')}; the standalone server would die at ` +
          'startup. Re-run `bun run build` (in a checkout with a real node_modules ' +
          'to evidence tracing completeness). The directory was not modified.'
      );
    }
    return { action: 'none-real-directory', standaloneNodeModules };
  }

  const linkTarget = readlinkSync(standaloneNodeModules);
  const missing = missingProbes(standaloneNodeModules);
  if (missing.length === 0) {
    return { action: 'none-healthy-symlink', standaloneNodeModules, target: linkTarget };
  }

  // Broken artefact symlink (target missing, or resolves to a partial
  // tree). The only permitted fix is repointing it at the realpath of the
  // repo node_modules, and only if that tree passes the same probes.
  let repoRealpath = null;
  try {
    repoRealpath = realpathSync(repoNodeModules);
  } catch {
    repoRealpath = null;
  }
  const repoMissing = repoRealpath ? missingProbes(repoRealpath) : [...STANDALONE_PROBES];
  if (!repoRealpath || repoMissing.length > 0) {
    throw new Error(
      `standalone node_modules symlink is broken: ${standaloneNodeModules} -> ${linkTarget} ` +
        `does not resolve ${missing.join(', ')} (this happens when Next copies a ` +
        'symlinked worktree node_modules verbatim into the standalone output), and ' +
        `there is no usable repo node_modules to repoint it to ` +
        `(${repoNodeModules}${repoRealpath ? ` -> ${repoRealpath}, missing ${repoMissing.join(', ')}` : ' does not exist'}). ` +
        'Install dependencies in this checkout or rebuild in a checkout with a real ' +
        'node_modules. The broken symlink was left in place for inspection.'
    );
  }

  unlinkSync(standaloneNodeModules); // removes the symlink only, never its target
  symlinkSync(repoRealpath, standaloneNodeModules, process.platform === 'win32' ? 'junction' : 'dir');

  const stillMissing = missingProbes(standaloneNodeModules);
  if (stillMissing.length > 0) {
    throw new Error(
      `standalone node_modules symlink repointed to ${repoRealpath} but still does not ` +
        `resolve ${stillMissing.join(', ')}; refusing to start the server against it.`
    );
  }

  say(
    `[harness] symlinked-worktree artefact correction: repointed ` +
      `${standaloneNodeModules} symlink (${linkTarget} -> ${repoRealpath}) because the ` +
      `copied relative target did not resolve ${missing.join(', ')}. This corrects a ` +
      'gitignored build artefact only and is not proof of standalone tracing completeness.'
  );
  return { action: 'repointed', standaloneNodeModules, target: repoRealpath };
}
