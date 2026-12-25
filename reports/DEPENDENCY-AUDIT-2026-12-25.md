# Dependency Audit — 2026-12-25

**Canonical:** `6e1d12b` · **Branch:** `monkey/infra-dependency-audit` · **Method:** offline lockfile analysis + offline installed-tree licence scan. No installs, removals or version changes in this slice.

**No vulnerability-free or up-to-date claim is made.** No online advisory/outdated check was run, and Trivy, OSV-Scanner, Semgrep, Gitleaks, Syft and Grype were not installed locally. An online advisory scan in CI remains an open gate before commercial launch.

## Lockfiles (exact denominators)

| Lockfile | Entries | Unique names | Multi-version names | Integrity | Non-registry specs |
|---|---|---|---|---|---|
| `bun.lock` | 1,211 package entries | 1,011 unique package names | 85 names with multiple versions | every entry sha512-hashed | none (no git/GitHub/HTTP/file/link/workspace) |
| `tests/firestore-rules/bun.lock` | 114 entries | 113 unique names | 1 | every entry integrity-hashed | none |

CI already installs with `bun install --frozen-lockfile`, `contents: read` permission and `persist-credentials: false`. CI pins Bun `1.4.0`; local Bun observed `1.4.4` — align or record the accepted drift. Most runtime packages use caret ranges, so the frozen lockfile is the reproducibility control.

## Licences (installed tree, offline scan)

MIT 774 name-versions · Apache-2.0 144 · ISC 57 · BSD-3-Clause 24 · BlueOak-1.0.0 14 · BSD-2-Clause 11 · MPL-2.0 3 · LGPL-3.0-or-later 1 · plus small counts of CC0-1.0, 0BSD, CC-BY-4.0, Python-2.0, an ambiguous `BSD`, `public domain`, and one `Unknown`.

**No AGPL or GPL licence was reported** in the installed tree. Exceptions needing explicit register disposition before commercial launch (also encoded in `scripts/check-dependencies.mjs`):

- MPL-2.0: `axe-core`, `lightningcss`, `lightningcss-linux-x64-gnu` — file-level copyleft; dev/build tooling, unmodified.
- LGPL-3.0-or-later: `@img/sharp-libvips-linux-x64` — transitive platform package; dynamic-linking review required.
- Unknown: `valid-url` — licence metadata missing; verify upstream licence before launch.
- Ambiguous `BSD` / `public domain` / CC-BY-4.0 entries: identify exact packages and attribution duties in the launch licence register.

## Direct-dependency hygiene (warnings, not removed)

- No source imports found: `@hookform/resolvers`, `class-variance-authority`. `motion` appears only in `next.config.ts` transpile config, not as an application import. `@tailwindcss/typography` had no direct source/config hit. Removal requires build + full test proof without them — not done in this slice.
- Likely misclassified as runtime dependencies: `@firebase/eslint-plugin-security-rules`, `@types/dompurify`, `autoprefixer`, `postcss`. Moving them needs a lockfile update and production-install proof.
- Version alignment: `eslint-config-next@16.0.8` is paired with Next `15.5.29` in the installed tree (`package.json` declares `next ^15.4.9`). Align majors deliberately with lint/build verification.

## CI supply chain

- GitHub Actions use mutable major tags, not commit SHAs: `actions/checkout@v4`, `oven-sh/setup-bun@v2`. SHA pins must come from Dependabot/verified upstream refs — never invented offline.
- No Dependabot configuration was present. **Added** `.github/dependabot.yml`: weekly npm proposals for `/` and `/tests/firestore-rules` (minor/patch grouped) plus github-actions proposals. Proposals only; no auto-merge, quality gates + human review still required.

## Gate added

`scripts/check-dependencies.mjs` (`bun run check:deps`, wired into CI before the frozen install): offline, fail-closed on missing integrity hash, non-registry spec, `package.json`/lockfile workspace drift, direct dependency absent from lockfile, banned AGPL/GPL licence in the exception register, missing Dependabot config, or weakened CI posture (`contents: read`, `persist-credentials: false`, `--frozen-lockfile`). Unused candidates, misclassification, eslint/Next major mismatch and unpinned actions warn with register entries until fixed with proof.

## Open before commercial launch

1. Online advisory scan (Trivy/OSV) in CI + remediation SLA.
2. Licence register disposition for MPL/LGPL/unknown/ambiguous entries above.
3. SHA-pin GitHub Actions via Dependabot proposals.
4. Remove or justify unused candidates; reclassify build/type tooling.
5. Align `eslint-config-next` with Next major; align Bun version CI vs local.
