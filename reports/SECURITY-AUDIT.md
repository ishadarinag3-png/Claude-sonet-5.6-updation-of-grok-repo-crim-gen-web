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
