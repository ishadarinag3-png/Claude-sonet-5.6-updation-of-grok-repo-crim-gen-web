# Commercial Readiness

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Status: **Not commercially ready; launch blocked.** Mock tiers/prices exist (example ₹149/₹299/₹999 and chamber tiers) with payment processing hard-disabled in code and Firestore rules. No payment provider, checkout, order, signed webhook, invoice/GST, refund, renewal/cancellation, server entitlement, usage/AI-credit ledger, retention/conversion analytics, or advocate professional-conduct/BCI clearance evidence.

Owner authority retained: production deployment, live payments, paid API spending, admin permissions, DB migration, public legal publication, data licensing, permanent deletion. Sandbox-only commercial build after ethics/tax advice; prices owner-configurable; no live activation without explicit owner authorisation.

## Update — preview-mode entitlement foundation (Monkey Night Manager 1, 24 Dec 2026 night)

Branch `monkey/security-entitlements`. Implemented but not deployed; payments and external AI remain OFF.

- Feature-key catalogue (`lib/commercial/features.ts`): 18 keys, AI credit costs; code checks keys, never tier names.
- Versioned seed plans (`lib/commercial/plans.ts`) mirroring demo tiers (parity unit-tested), integer paise, `CLPA_COMMERCIAL_MODE` default `preview`; payments require live mode + `CLPA_PAYMENTS_ENABLED=true` + `CLPA_OWNER_LIVE_APPROVAL=true`, and no payment provider exists yet.
- Entitlement resolution (`lib/commercial/entitlements.ts` + `.server.ts`): free-tier default, verified sole-owner bypass, active/trialing/cancelled-in-period/past-due-grace handling, expired/paused/unknown fall back to free. No subscription store wired yet, so non-owners resolve to free.
- AI route gate: all five `app/api/ai/*` routes now call `requireAiEntitlement` after token verification and before quota leasing; denial is structured `403 {code: ENTITLEMENT_REQUIRED, feature, upgradePlanId}`. This closes the "any verified account gets AI" gap for when external AI is authorised; owner testing still works via bypass.
- Usage-credit ledger pure logic (`lib/commercial/usage-ledger.ts`): reserve/commit/release, idempotency, expiry reconciliation; durable Firestore counters not yet wired.
- Firestore rules: `plans` public-read published / sole-owner write with preview hard locks (`mode == 'preview'`, `paymentProcessingEnabled == false`, `paidAiEnabled == false`); `subscriptions`/`entitlements`/`usageLedger`/`usageCounters`/`orgs` client-write denied, own-record read only, delegated admins excluded. Rules not deployed; emulator tests still required before any deploy.
- `GET /api/me/entitlements` returns caller's snapshot for paywall UI.

Still blocked before live: payment provider/checkout/webhook/invoice/GST/refund lifecycle, durable subscription + usage stores, advocate professional-conduct/BCI review, tax/consumer review, owner-approved pricing, rules emulator tests, deployment approval.

## Refresh 2026-12-25 at canonical `421e3b6`

Commercial launch gates closed: **0/12 = 0%** on frozen list
`CLPA-LAUNCH-GATES-2026-12-25 v1` in `reports/INFRASTRUCTURE-SCORECARD.md`.
Sandbox subscription lifecycle, Firestore-like durable adapter, AI
reserve/commit and shared-quota boundary are implemented progress, not gate
closure: no live provider/invoice/GST/refund, payments/external AI OFF,
Gate 0 open, Level A 0, rules undeployed, phases 0/65 verified.

## Scorecard refresh 2026-12-25 at 3c1e676

Verified phases 0/65 = 0%. Infrastructure implemented 66.8/100, subsystem-verified 40.0/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-25 at b4019bd

Verified phases 0/65 = 0%. Infrastructure implemented 69.5/100, subsystem-verified 42.4/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-25 at c44a264

Verified phases 0/65 = 0%. Infrastructure implemented 71.2/100, subsystem-verified 44.0/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard refresh 2026-12-25 at b7134da

Verified phases 0/65 = 0%. Infrastructure implemented 72.5/100, subsystem-verified 46.1/100. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Unit 1066/1066, production integration 116/116. Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.

## Scorecard method v1 refresh 2026-12-25 at 1adb852

Verified phases 0/65 = 0%. Commercial launch gates 0/12 closed (CLPA-LAUNCH-GATES-2026-12-25 v1). Infrastructure implemented 74.3/100, subsystem-verified 47.4/100 — internal estimates under method v1 frozen prospectively in INFRASTRUCTURE-SCORECARD.md; prior 72.5/46.1 at b7134da were internal estimates, weights not frozen before first scoring. Unit 1232/1232 at 1adb852; production integration 116/116 at b7134da via harness, not re-run at 1adb852. Content separate: Level A 0, live pilot Level B 10,731, in-app sample/draft 25. Gate 0 open, payments/external AI OFF, rules undeployed, indexing OFF. See INFRASTRUCTURE-SCORECARD.md.
