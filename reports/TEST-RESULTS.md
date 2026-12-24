# Test Results

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Baseline inventory: 90 unit files, 29 integration files, 1 security file, 3 browser scripts. Prior PHASE-AUDIT results are stale for this tree and are not claimed as current.

Current run status at report creation: dependency install (`bun install --frozen-lockfile`) in progress; typecheck/lint/unit/security/build results pending and will replace this section with exact commands, exit codes and counts. No result is claimed before it runs.

## Refresh 2026-12-24 01:18 IST (supersedes pending-install note above)
Canonical HEAD `8e8e53d` on `muse/commercial-features-legal-data` (entitlements, Bob P0 rescue, a11y/performance merged). Exact evidence: unit **620/620**, security **7/7**, typecheck pass, lint pass (Manager 6/7 verification on merged tree). Dependency install is complete; the "in progress / pending" line above is superseded. Professional-gating branch `monkey/professional-gating` adds owner/entitlement route gates; its own run results are recorded in the branch commit report.

## Refresh 2026-12-24 04:43 IST (supersedes 620/620 above)
Canonical HEAD `c7ce8aa` on `muse/commercial-features-legal-data`, clean tree. `npm test` (`bun test tests/unit`): **673 pass, 0 fail, 673 tests across 98 files**, exit 0. Security/typecheck/lint/build were not re-run in this check and are not claimed here.

## Refresh 2026-12-24 06:40 IST (night-shift check)
Canonical HEAD `bda1e2c` on `muse/commercial-features-legal-data`, clean tree before this note. `npm run test:security` (`bun test tests/security`): **7 pass, 0 fail**, exit 0. `npm run typecheck` (`tsc --noEmit`): exit 0. `npm run lint` (`eslint .`): exit 0. Unit tests not re-run in this check; last verified unit result remains 673/673 at `c7ce8aa` above. Build not re-run and not claimed. Pilot V2 full-DB verification (separate workspace) last completed verdict was FAIL on canonical-text dedupe (59 duplicate canonical_sha256 among 10,567 publishable; Level A 0) with a re-verification in progress under Night Manager 23 — pilot not integrated into the app, no commercial coverage claim.
