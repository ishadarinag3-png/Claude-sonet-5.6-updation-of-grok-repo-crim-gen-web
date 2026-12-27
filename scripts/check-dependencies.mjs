#!/usr/bin/env node
/**
 * Offline dependency / supply-chain policy check.
 *
 * Reads only package.json, bun.lock files and the CI workflow from disk.
 * No network, no installs, no advisory database: this gate proves lockfile
 * integrity shape, registry-only specs, package/lock sync and licence-
 * exception register discipline. It does NOT prove packages are
 * vulnerability-free or up to date; that needs an online advisory scan
 * (Trivy/OSV) in CI, tracked in reports/DEPENDENCY-AUDIT-2026-12-25.md.
 *
 * Fail-closed on: missing/malformed integrity hash, non-concrete locked
 * version (latest/wildcard/range in the lockfile), empty packages map,
 * malformed (non-object) dependencies/devDependencies/scripts/workspaces
 * sections, non-registry/unbounded dependency
 * spec, locked version outside its declared range, non-private package,
 * deploy/publish/spend scripts, unreviewed overrides/trustedDependencies,
 * non-registry dependency spec
 * (git/file/link/workspace/URL), package.json vs lockfile workspace drift,
 * direct dependency absent from the lockfile, banned licence in the
 * exception register. Known hygiene issues are warnings with a register
 * entry, never silently ignored.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoArgs, redactForLog } from './script-guards.mjs';

try {
  assertNoArgs(process.argv.slice(2), 'node scripts/check-dependencies.mjs');
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}
// Anchored to this script's repo, never the caller's cwd: running from
// elsewhere must not silently audit (and pass) a different tree.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Bounded text read: a corrupt/huge artefact fails the gate, not OOMs it. */
function readBoundedText(path, maxBytes, label) {
  const size = statSync(path).size;
  if (size > maxBytes) {
    throw new Error(`${label} is ${size} bytes, over the ${maxBytes}-byte read cap`);
  }
  return readFileSync(path, 'utf8');
}
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
let failed = false;
const fail = (msg) => { failed = true; console.error(`FAIL ${msg}`); };
const warn = (msg) => console.log(`WARN ${msg}`);

/** Licence exceptions needing explicit disposition before commercial launch.
 *  Source: offline installed-tree licence scan, 2026-12-25 (see audit report).
 *  AGPL/GPL entries are banned outright by this checker. */
const LICENCE_EXCEPTIONS = [
  { name: 'axe-core', licence: 'MPL-2.0', disposition: 'dev/test only; file-level copyleft, no modification' },
  { name: 'lightningcss', licence: 'MPL-2.0', disposition: 'build tool; file-level copyleft, no modification' },
  { name: 'lightningcss-linux-x64-gnu', licence: 'MPL-2.0', disposition: 'build tool platform binary' },
  { name: '@img/sharp-libvips-linux-x64', licence: 'LGPL-3.0-or-later', disposition: 'transitive platform package via sharp; dynamic-link review before launch' },
  { name: 'dompurify', licence: '(MPL-2.0 OR Apache-2.0)', disposition: 'dual-licensed direct dependency; Apache-2.0 elected, unmodified' },
  { name: 'valid-url', licence: 'Unknown', disposition: 'licence metadata missing in installed tree; verify upstream before launch' },
];
for (const e of LICENCE_EXCEPTIONS) {
  if (/(^|[^L])GPL|AGPL/.test(e.licence) && !e.licence.startsWith('LGPL')) {
    fail(`banned licence in exception register: ${e.name} ${e.licence}`);
  }
}

/** Direct dependencies with no source import found 2026-12-25. Removal needs
 *  proof (build + tests without them), so they warn until removed. */
const UNUSED_CANDIDATES = []; // @hookform/resolvers, class-variance-authority, motion, @tailwindcss/typography removed 2026-12-27 (zero imports incl. dynamic/config; bun.lock deletions only)
/** Build/type tooling currently in runtime dependencies. Moving them needs a
 *  lockfile update and production-install proof; warn until done. */
const MISCLASSIFIED = ['@firebase/eslint-plugin-security-rules', '@types/dompurify', 'autoprefixer', 'postcss'];

/** Minimal offline semver for the bounded ranges this repo allows:
 *  exact x.y.z, ^x[.y[.z]], ~x.y.z. Anything else is rejected by the
 *  range-shape check below, so no general semver engine is needed. */
function parseVersion(v) {
  const parts = String(v).split('.').map((n) => (/^\d+$/.test(n) ? Number(n) : NaN));
  return parts.length >= 1 && parts.length <= 3 && parts.every(Number.isInteger)
    ? [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]
    : null;
}
function satisfiesDeclaredRange(range, version) {
  const locked = parseVersion(version);
  if (!locked) return false;
  const m = String(range).match(/^(\^|~)?(\d+(?:\.\d+){0,2})$/);
  if (!m) return false;
  const base = parseVersion(m[2]);
  const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  if (cmp(locked, base) < 0) return false;
  if (!m[1]) return cmp(locked, base) === 0;
  if (m[1] === '~') return locked[0] === base[0] && locked[1] === base[1];
  // caret: leftmost non-zero component is fixed (^0.0.x pins exactly)
  if (base[0] > 0) return locked[0] === base[0];
  if (base[1] > 0) return locked[0] === 0 && locked[1] === base[1];
  return cmp(locked, base) === 0;
}
const BOUNDED_RANGE = /^(\^|~)?\d+(\.\d+){0,2}$/;
/** A lockfile entry must pin one concrete version; a range/tag/wildcard
 *  there is not a reproducible resolution, however it got written. */
const CONCRETE_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** sha512 integrity as bun writes it: 64 bytes, base64 with == padding.
 *  A bare 'sha512-' prefix proves nothing. */
const SHA512_INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
const DANGEROUS_SCRIPT = /\b(deploy|publish|vercel|netlify|wrangler|gcloud|aws|az)\b/;
const ESCAPE_HATCHES = ['overrides', 'resolutions', 'trustedDependencies', 'patchedDependencies'];

/** bun.lock is JSON with trailing commas; strip them string-safely. */
function parseBunLock(path) {
  const text = readBoundedText(path, 32 * 1024 * 1024, 'lockfile');
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '}' || text[j] === ']') continue; // trailing comma
    }
    out += ch;
  }
  return JSON.parse(out);
}

function checkLockfile(relPath, pkgRelPath) {
  const lockPath = join(root, relPath);
  if (!existsSync(lockPath)) { fail(`${relPath} missing`); return; }
  let lock;
  try {
    lock = parseBunLock(lockPath);
  } catch {
    fail(`${relPath} is not parseable as a bun.lock (contents not echoed)`);
    return;
  }
  if (!isPlainObject(lock) || !isPlainObject(lock.packages)) {
    fail(`${relPath}: lockfile has no packages object (contents not echoed)`);
    return;
  }
  const packages = lock.packages;
  const versionsByName = new Map();
  let entries = 0;
  for (const [key, value] of Object.entries(packages)) {
    entries++;
    if (!Array.isArray(value) || typeof value[0] !== 'string') {
      fail(`${relPath}: malformed entry ${redactForLog(key)}`);
      continue;
    }
    const spec = value[0];
    const match = spec.match(/^(@[^/]+\/[^@]+|[^@]+)@(.+)$/);
    if (!match) { fail(`${relPath}: unparseable spec ${redactForLog(spec)}`); continue; }
    const [, name, version] = match;
    if (!CONCRETE_VERSION.test(version)) {
      fail(`${relPath}: non-concrete locked version ${redactForLog(spec)} (lockfile must pin x.y.z)`);
    }
    if (!versionsByName.has(name)) versionsByName.set(name, new Set());
    versionsByName.get(name).add(version);
    const integrity = value[value.length - 1];
    if (typeof integrity !== 'string' || !SHA512_INTEGRITY.test(integrity)) {
      fail(`${relPath}: ${redactForLog(spec)} missing well-formed sha512 integrity hash`);
    }
    // value[1] is the registry slot: bun writes '' for the default
    // registry. Anything else (a URL, or a non-string that a typeof
    // fallback would launder into '') is a non-registry resolution.
    const registry = value[1];
    if (registry !== '' || /^(git\+|github:|file:|link:|workspace:)/.test(spec) || spec.includes('://')) {
      fail(`${relPath}: non-registry spec ${redactForLog(spec)} ${redactForLog(registry ?? '')}`);
    }
  }
  if (entries === 0) {
    fail(`${relPath}: packages map is empty (an empty lockfile proves nothing)`);
  }
  const multi = [...versionsByName.values()].filter((v) => v.size > 1).length;
  console.log(
    `OK   ${relPath}: ${entries} entries, ${versionsByName.size} unique names, ` +
    `${multi} names with multiple versions, all integrity-hashed, registry-only`
  );

  // package.json <-> lockfile workspace sync (drift = frozen install lies).
  let pkg;
  try {
    pkg = JSON.parse(readBoundedText(join(root, pkgRelPath), 4 * 1024 * 1024, pkgRelPath));
  } catch {
    fail(`${pkgRelPath} is not parseable JSON (contents not echoed)`);
    return;
  }
  if (!isPlainObject(pkg)) {
    fail(`${pkgRelPath} is not a JSON object (contents not echoed)`);
    return;
  }
  if (pkg.private !== true) fail(`${pkgRelPath} must set "private": true (no accidental publish)`);
  for (const key of ESCAPE_HATCHES) {
    if (key in pkg) fail(`${pkgRelPath} ${key} present: supply-chain escape hatch needs explicit owner review`);
  }
  // Malformed sections must fail, not be treated as empty: a string
  // `dependencies` or array `scripts` would otherwise check nothing
  // and still print "in sync".
  for (const section of ['dependencies', 'devDependencies', 'scripts']) {
    if (section in pkg && !isPlainObject(pkg[section])) {
      fail(`${pkgRelPath} ${section} must be an object`);
    }
  }
  for (const [name, cmd] of Object.entries(isPlainObject(pkg.scripts) ? pkg.scripts : {})) {
    if (typeof cmd !== 'string') {
      fail(`${pkgRelPath} script ${redactForLog(name)} must be a string`);
    } else if (DANGEROUS_SCRIPT.test(cmd)) {
      fail(`${pkgRelPath} script ${redactForLog(name)} could deploy/publish/spend: ${redactForLog(cmd)}`);
    }
  }
  if ('workspaces' in lock && !isPlainObject(lock.workspaces)) {
    fail(`${relPath}: workspaces must be an object`);
  }
  const wsRaw = isPlainObject(lock.workspaces) ? lock.workspaces[''] : undefined;
  if (wsRaw !== undefined && !isPlainObject(wsRaw)) {
    fail(`${relPath}: workspaces[""] must be an object`);
  }
  const ws = isPlainObject(wsRaw) ? wsRaw : {};
  for (const section of ['dependencies', 'devDependencies']) {
    if (section in ws && !isPlainObject(ws[section])) {
      fail(`${relPath}: workspaces[""].${section} must be an object`);
    }
  }
  for (const section of ['dependencies', 'devDependencies']) {
    const declared = isPlainObject(pkg[section]) ? pkg[section] : {};
    const locked = isPlainObject(ws[section]) ? ws[section] : {};
    for (const [name, range] of Object.entries(declared)) {
      if (locked[name] !== range) {
        fail(`${pkgRelPath} ${section}.${redactForLog(name)}=${redactForLog(range)} but lockfile workspace has ${redactForLog(locked[name] ?? '(absent)')}`);
      }
      if (!versionsByName.has(name)) {
        fail(`${pkgRelPath} direct dependency ${name} absent from ${relPath}`);
      }
      if (typeof range !== 'string' || !BOUNDED_RANGE.test(range)) {
        fail(`${pkgRelPath} ${section}.${redactForLog(name)} range ${redactForLog(range)} is not bounded registry semver (no wildcard/latest/URL/git/file)`);
      } else {
        const direct = packages[name];
        const directSpec = Array.isArray(direct) && typeof direct[0] === 'string' ? direct[0] : '';
        const directVersion = directSpec.startsWith(`${name}@`) ? directSpec.slice(name.length + 1) : '';
        if (!directVersion) {
          fail(`${relPath}: no top-level resolution entry for direct dependency ${name}`);
        } else if (!satisfiesDeclaredRange(range, directVersion)) {
          fail(`${relPath}: direct dependency ${name} locked at ${directVersion}, outside declared range ${range}`);
        }
      }
    }
    for (const name of Object.keys(locked)) {
      if (!(name in declared)) fail(`${relPath} workspace ${section}.${name} not declared in ${pkgRelPath}`);
    }
  }
  return { pkg, versionsByName };
}

const main = checkLockfile('bun.lock', 'package.json');
checkLockfile('tests/firestore-rules/bun.lock', 'tests/firestore-rules/package.json');

if (main) {
  const declared = {
    ...(isPlainObject(main.pkg.dependencies) ? main.pkg.dependencies : {}),
    ...(isPlainObject(main.pkg.devDependencies) ? main.pkg.devDependencies : {}),
  };
  for (const name of UNUSED_CANDIDATES) {
    if (name in declared) warn(`unused candidate still declared: ${name} (remove only with build/test proof)`);
  }
  for (const name of MISCLASSIFIED) {
    if (isPlainObject(main.pkg.dependencies) && name in main.pkg.dependencies) warn(`build/type tooling in runtime dependencies: ${name}`);
  }
  const caretCount = Object.values(declared).filter((r) => typeof r === 'string' && r.startsWith('^')).length;
  console.log(`INFO caret ranges: ${caretCount} of ${Object.keys(declared).length} direct dependencies (frozen lockfile pins actual versions; pinning policy is an owner decision)`);
  for (const name of Object.keys(declared)) {
    const versions = main.versionsByName.get(name);
    if (versions && versions.size > 1) {
      warn(`direct dependency ${name} resolves to multiple versions in tree: ${[...versions].sort().join(', ')}`);
    }
  }
  for (const name of [...UNUSED_CANDIDATES, ...MISCLASSIFIED]) {
    if (!(name in declared)) warn(`stale register entry (no longer declared, remove from checker): ${name}`);
  }
  for (const e of LICENCE_EXCEPTIONS) {
    if (!main.versionsByName.has(e.name)) warn(`stale licence exception (absent from bun.lock, remove or re-verify): ${e.name}`);
  }
  const nextMajor = String(declared.next ?? '').replace(/^\D*/, '').split('.')[0];
  const eslintNextMajor = String(declared['eslint-config-next'] ?? '').replace(/^\D*/, '').split('.')[0];
  if (nextMajor && eslintNextMajor && nextMajor !== eslintNextMajor) {
    warn(`eslint-config-next@${declared['eslint-config-next']} paired with next@${declared.next}: align majors`);
  }
}

// CI supply-chain posture: mutable action tags warn until SHA-pinned
// (Dependabot github-actions proposes the pins; never invent a SHA offline).
const workflowPath = join(root, '.github/workflows/clpav4-quality.yml');
if (existsSync(workflowPath)) {
  let workflow = '';
  try {
    workflow = readBoundedText(workflowPath, 4 * 1024 * 1024, 'CI workflow');
  } catch {
    fail('.github/workflows/clpav4-quality.yml is unreadable or over the read cap');
  }
  if (!workflow.includes('persist-credentials: false')) fail('CI checkout must set persist-credentials: false');
  if (!/permissions:\s*\n\s*contents: read/.test(workflow)) fail('CI must run with contents: read only');
  if (!workflow.includes('bun install --frozen-lockfile')) fail('CI must install with --frozen-lockfile');
  for (const m of workflow.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)@([^\s]+)/g)) {
    if (!/^[0-9a-f]{40}$/.test(m[2])) warn(`GitHub Action not SHA-pinned: ${m[1]}@${m[2]}`);
  }
} else {
  fail('.github/workflows/clpav4-quality.yml missing');
}

if (!existsSync(join(root, '.github/dependabot.yml'))) {
  fail('.github/dependabot.yml missing (dependency update proposals)');
}

console.log(`Licence exceptions registered: ${LICENCE_EXCEPTIONS.length} (MPL/LGPL/unknown; disposition in audit report)`);
if (failed) {
  console.error('Dependency check FAILED. Fix the lockfile/policy issue; do not weaken the checker.');
  process.exit(1);
}
console.log('Dependency check: lockfiles integrity-hashed, registry-only, in sync. No vulnerability claim made.');
