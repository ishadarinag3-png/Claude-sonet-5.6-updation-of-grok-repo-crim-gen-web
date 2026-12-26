/**
 * Production standalone start (`bun run start` / `npm start`).
 *
 * Fail-closed (infra-scripts2): paths are anchored to the repo root
 * (derived from this script's location, never the caller's cwd, so a
 * stray cwd cannot copy public/ into an unrelated tree), the standalone
 * build must exist before anything is copied, copy destinations must not
 * be symlinks (a planted symlink there refuses instead of writing
 * outside the repo), and CLPA_HOST/PORT are validated before the server
 * starts. Default bind stays loopback; a wider bind requires an
 * explicit, well-formed CLPA_HOST. Importing this module is inert.
 */
import { cpSync, existsSync, lstatSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateBindHost, validatePort } from './script-guards.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const standaloneDir = join(repoRoot, '.next', 'standalone');

/** Copy `src` into `dest`, refusing a symlinked destination. */
function copyIntoStandalone(src, dest) {
  if (existsSync(dest) && lstatSync(dest).isSymbolicLink()) {
    throw new Error(`refusing to copy through symlinked destination: ${dest}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
}

async function main() {
  const host = validateBindHost(process.env.CLPA_HOST || '127.0.0.1');
  if (process.env.PORT !== undefined) validatePort(process.env.PORT);
  const serverEntry = join(standaloneDir, 'server.js');
  if (!existsSync(serverEntry)) {
    throw new Error('Missing .next/standalone/server.js — run `bun run build` first.');
  }
  const publicDir = join(repoRoot, 'public');
  if (existsSync(publicDir)) copyIntoStandalone(publicDir, join(standaloneDir, 'public'));
  const staticDir = join(repoRoot, '.next', 'static');
  if (!existsSync(staticDir)) {
    throw new Error('Missing .next/static — run `bun run build` first.');
  }
  copyIntoStandalone(staticDir, join(standaloneDir, '.next', 'static'));
  process.env.HOSTNAME = host;
  await import(pathToFileURL(serverEntry).href);
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  }
}
