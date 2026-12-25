# Staging Readiness Checklist (2026-12-25)

Evaluator: `lib/staging-readiness.server.ts` (`evaluateStagingReadiness`,
`resolveFeatureFlags`). Config validation only — **no deployment is
performed or authorised**; `deploymentAuthorized` and `commercialReady`
are typed `false`.

## Config checks (fail-closed, values never echoed)
- `CLPA_DEPLOYMENT_ENV` ∈ development/staging/production; unknown fails.
- Staging runs production build; `APP_URL` real https, non-localhost.
- Academy id/jurisdiction match canonical CLPA identity.
- Boolean flags strict true/false; invalid values fail, never echoed.
- No secret-shaped `NEXT_PUBLIC_*` configuration.
- Live payments and external AI off (or killed) in staging.
- Owner UID pin and/or owner-claim requirement configured.

## Feature flags & kill switches
Kill switches override every enable flag; an invalid kill-switch value
also kills (fail-closed):
- `CLPA_KILL_EXTERNAL_AI`, `CLPA_KILL_PAYMENTS`,
  `CLPA_KILL_UPLOADS`, `CLPA_KILL_SEARCH`

## Owner-blocked (not config)
- Firestore rules: undeployed; green CI emulator proof + owner decision.
- Gate 0 source-legality/counsel review open; Level A = 0.
- Staging/production deployment, paid infrastructure, live payments:
  owner-retained decisions.
