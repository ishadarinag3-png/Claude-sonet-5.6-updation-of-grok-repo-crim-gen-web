# Release / Staging Preflight (dry-run only)

Evaluator: `lib/release-preflight.server.ts` (`evaluateReleasePreflight`).
Composes staging readiness, ops health, release-readiness gate, env
validation and SEO-indexing posture into one deterministic decision.

- **No deployment is performed or authorised**: `dryRun: true`,
  `deploymentPerformed: false`, `deploymentAuthorized: false`,
  `commercialReady: false`, decision `blocked` while owner-blocked items
  stand (Gate 0 open, Firestore rules undeployed, Level A = 0, owner
  deployment decision). No env flag auto-approves deployment.
- Payments, external AI and indexing must be OFF (zero fails); requesting a
  live mode without its owner-approval flag (`CLPA_OWNER_LIVE_APPROVAL`,
  `CLPA_SEO_INDEXING_APPROVED`) is an additional fail, and presenting the
  flag does not unblock anything.
- All four kill switches (`CLPA_KILL_EXTERNAL_AI`, `CLPA_KILL_PAYMENTS`,
  `CLPA_KILL_UPLOADS`, `CLPA_KILL_SEARCH`) must be present with strict
  boolean values; missing/invalid fails closed.
- Output is counts, check ids, reason codes and env names/presence only —
  never env values, hostnames, uids or secret-shaped names.
