# Security Audit

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Static audit only; live Firebase/host configuration not inspected. No verified unauthenticated RCE/SQLi/SSRF/cross-user breach in code. External AI is hard-locked off unless `CLPA_EXTERNAL_AI_ENABLED=true`, capping present impact.

| ID | Severity | Finding | Status |
|---|---|---|---|
| F1 | High (conditional) | No subscription/entitlement check on AI routes; caller selects premium models (`lib/ai-route-guard.server.ts`, tutor/diagram routes) | Not implemented — fix before enabling AI |
| F2 | High (conditional) | AI rate limits in-memory/per-instance, IP header trusted, quota map unbounded | Partially implemented — Bob assigned bounded map cap/sweep; shared store still required |
| F3 | Medium-high | Timeout is Promise.race; lease released while provider/background work continues | Not implemented |
| F4 | Medium-high | Delegated Firestore admins can read private notes/progress and rewrite public official URLs; UI owner-only is not the boundary | Implemented but not verified live; rules split + emulator tests required |
| F5 | Medium | Owner = single verified email; no UID pinning/custom claim/MFA evidence/revocation check | Partially implemented |
| F6 | Medium | Upload MIME trusted, no magic-byte/AV/PII/consent gate before external AI | Partially implemented |
| F7 | Medium | Unlimited verified-user Firestore writes; no App Check in code | Not implemented |
| F8 | Medium-low | Stored URL fields lack scheme/host allowlist in rules; some renderers unsanitised | Partially implemented |
| F9 | Medium-low | No CSP/HSTS/site-wide frame protection; lint ignored in builds | Partially implemented |
| F10 | Low-medium | Research token secret ephemeral fallback, 16-char minimum | Bob assigned production fail-closed ≥32 |
| F11 | Low | AI SVG unsanitised server-side; client DOMPurify only | Partially implemented |
| F12 | Low | ~26 unauthenticated deterministic validators, no rate limit/Content-Type check | Bob assigned Content-Type 415; edge rate limit still required |
| F13 | Low | `validateRuntimeEnvironment` never called | Not implemented |

Protections verified in code: RS256 Firebase ID-token verification, verified-email requirement, owner routes ignore caller-supplied role, streaming body caps, AI kill-switch, server-only Gemini key pattern, Firestore default-deny with strict schemas, immutable audit events, published-only public reads, research cards owner-only, React escaping, no server fetch of user URLs, practice upload hard-rejects real files.

Unknown/live: deployed rules equality, Storage rules (absent from repo), Auth providers/MFA/App Check/API-key restrictions, existing admin grants, host HSTS/XFF/instance count, production env values (not inspected), dependency CVEs pending audit tooling.

## Refresh 2026-12-24 04:43 IST — table above is baseline, superseded where noted
F1 is no longer "Not implemented": preview-mode AI entitlements are merged (all five `app/api/ai/*` routes gated by `requireAiEntitlement`, `GET /api/me/entitlements`; see COMMERCIAL-READINESS.md). Status is implemented-but-not-deployed/partial: no subscription store wired (non-owners resolve free), durable usage counters not wired, Firestore rules not deployed, payments and external AI remain OFF. Bob P0 lane: IBM Bob headless produced zero output and made no changes on `bob/security-backend-hardening` (still baseline `1bb231a`); the P0 rescue was done by Manager 6 and merged into canonical — do not credit Bob. F2/F10/F12 "Bob assigned" labels are therefore stale; treat remaining items as open unless a later merged commit/report evidences them. No production deployment has occurred.

## Refresh 2026-12-24 night — F10/F13, branch `monkey/env-failclosed` (not merged, not deployed)
F13 was already implemented in canonical (`instrumentation.ts` `register()` → `validateRuntimeEnvironment`, nodejs runtime only); the "Not implemented" table row is stale. This run locks it with tests and live boot smokes (preview boots with warnings; production external-AI misconfiguration refuses startup, no secret values in messages/logs). F10 hardened beyond the earlier partial fix: research poll-token signing now fails closed in production unconditionally (≥32-char `RESEARCH_TOKEN_SECRET` mandatory, no ephemeral fallback, external AI on or off; previously ephemeral/16-char paths remained reachable in production with AI off), a too-short configured secret is ignored in favour of a clearly-announced ephemeral secret in development/test only, and startup validation now also errors on a configured-but-too-short production secret even with AI off (absent secret + AI off still boots for preview). Implemented-not-deployed: production env values remain uninspected and no deployment has occurred, so neither finding is live-closed. Verified: unit 729/729, security 7/7, typecheck/lint/build pass. Payments/external AI remain OFF; Gate 0 open; phases 0/65 verified.

## Refresh 2026-12-25 00:40 IST at canonical `45022ab`
F2/F3 partially implemented in canonical (`73696f4`, merged `e723065`): bounded quota map, trusted-hop XFF failing closed, abort signal at all seven AI call sites, lease identity held until settle (60s grace); per-instance stores, provider billing and shared-embedding caveats remain — shared store still required, not deployed. F10 implemented in canonical (`0fc514b`, merged `45022ab`): production research-token signing fails closed unconditionally, ≥32-char secret mandatory, no ephemeral fallback; production env uninspected. F12 Content-Type/body-status part implemented (`06c48ed`, incl. checkout); edge rate limiting still required at deployment. F13 implemented (`instrumentation.ts` `register()` → `validateRuntimeEnvironment`); not live-closed. "Bob assigned" labels in the baseline table are stale for F2/F10/F12 — this is Monkey work; Bob remains baseline `1bb231a`, 0 commits. Verified this run: unit 729/729, security 7/7, typecheck/lint pass. Payments/external AI OFF; Gate 0 open; phases 0/65 verified; no deployment.

## Refresh 2026-12-25 ~14:36 IST at canonical `9a79d23` — Monkey Team resume (supersedes stale baseline-table statuses)

The baseline findings table at the top of this file is historical. Its
"Bob assigned …" labels (F2, F10, F12) and "Not implemented" rows (F1, F3,
F13) are **stale and superseded** by the refreshes above and by this status
at canonical `9a79d23`. IBM Bob produced zero output in headless runs,
remains baseline `1bb231a` with **0 commits**, and must not be credited with
the P0 rescue or any finding below — this is Monkey work.

Current finding status (implemented in canonical ≠ deployed/live-closed):

- F1: partially implemented — preview-mode entitlements gate all five AI
  routes; no subscription store/durable counters wired. Payments and
  external AI OFF.
- F2/F3: partially implemented — bounded quota map, trusted-hop XFF failing
  closed, abort signal at AI call sites, lease identity held until settle;
  per-instance stores remain, shared store still required, not deployed.
- F4: open/partial — delegated-admin rules split and audit-pairing staged,
  but Firestore **rules are undeployed**; green-CI emulator proof required
  before any deployment decision.
- F5: partially implemented — owner identity hardening incomplete (UID
  pinning/custom claim/MFA/revocation evidence still owed).
- F6: partially implemented — upload magic-byte/AV/PII/consent pipeline
  still owed before external AI enablement.
- F7: not implemented — App Check and per-user write quotas still owed.
- F8/F9/F11: partially implemented — URL allowlists, CSP/HSTS/frame
  protection and server-side SVG sanitisation remain open hardening items.
- F10: implemented in canonical — production research-token signing fails
  closed, ≥32-char secret mandatory, no ephemeral fallback; production env
  uninspected.
- F12: Content-Type/body-status part implemented (incl. sandbox checkout);
  edge rate limiting still required at deployment.
- F13: implemented in canonical (`instrumentation.ts` `register()` →
  `validateRuntimeEnvironment`); not live-closed.

Verified this run at `9a79d23`: unit **753/753 (112 files) exit 0**,
security **7/7 exit 0**, typecheck **exit 0**, lint **exit 0**; production
build **not run this run** (resource constraint) and not claimed. Gates
unchanged: phases **0/65 verified**; judgment **Gate 0 open**; **Level A
0**; payments/external AI OFF; rules undeployed; Bob 0 commits; no
production deployment has occurred.
## Refresh 2026-12-25 — durable-store boundary, branch `monkey/resume-durable-store` (not merged, not deployed)
F1/F2 slice implemented by Monkey (not Bob; Bob remains baseline `1bb231a`, 0 commits, headless zero-output — not relaunched): new server-only `lib/commercial/durable-store.server.ts` defines the entitlement/quota store interface (subscription lookup + usage reserve/commit/release/summary with usage-ledger idempotency semantics) and a bounded in-memory implementation for development/test only. Production resolution without an injected durable adapter throws 503 `DURABLE_STORE_UNAVAILABLE` whatever `CLPA_DURABLE_STORE` names; paid/credit-costing entitlement checks fail closed in production, while free-plan features and verified-owner bypass still resolve for preview. Startup env validation now refuses production external AI / live-payment flags until a durable transactional adapter is wired. Remaining, unchanged: no durable adapter (no Admin SDK/live Firebase/rules deployment), AI quota/concurrency leases still per-instance, usage reserve/commit not yet called by AI routes, payments/external AI OFF, Gate 0 open, phases 0/65 verified. Verified this run: targeted 47/47, unit 770/770, security 7/7, typecheck/lint/build pass.
