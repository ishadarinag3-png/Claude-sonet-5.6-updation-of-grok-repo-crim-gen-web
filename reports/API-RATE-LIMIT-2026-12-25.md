# General non-AI API rate-limit / abuse guard — 2026-12-25

Branch slice on canonical `aa8ed39`. Infrastructure only: no deployment,
payments/external AI remain OFF, Firestore rules undeployed, Gate 0 open,
Level A 0, verified phases 0/65.

## What landed

- `lib/api-rate-limit.server.ts` — general guard for non-AI API routes:
  route classification (read/search/validator/write/auth/billing/webhook/
  upload), bounded per-class policies with hard caps a route override
  cannot exceed, sliding-window + concurrency lease held during handler
  work, `429` + `Retry-After` + `no-store` mapping, and a wrapper
  (`withApiRateLimit`) that releases the lease on return/throw.
- Shared-store boundary: counting state lives in
  `lib/commercial/shared-quota-store.server.ts`. Development/test use its
  bounded in-memory store. **Production fails closed with 503** until a
  durable shared adapter is injected, whatever `CLPA_SHARED_QUOTA_STORE`
  names; an injected in-memory or inconsistently declared store is
  refused in production. Unknown store failures also fail closed without
  leaking backend messages.
- Identity: verified `uid` only (caller-supplied identity headers/body are
  ignored), otherwise trusted-proxy client IP
  (`lib/client-ip.server.ts`, extracted from the AI guard with identical
  trusted-hop semantics). Production public requests with neither fail
  closed instead of sharing one spoofable/global bucket. Uid/IP identities
  are SHA-256 hashed before becoming quota keys.
- Exemptions/refusals: `GET/HEAD /api/health` and `OPTIONS` are exempt;
  `/api/ai/*` is refused so AI routes cannot bypass entitlement/credit
  controls or be double-counted; non-`/api` use is a configuration error.
- Representative wiring before work: grouped judgment search
  (`GET /api/judgment-search/grouped`, search policy) and practice upload
  rejection (`POST /api/practice/upload`, upload policy).

## Honest remainder

- No durable shared adapter (Firestore/Redis) is wired; production guarded
  routes therefore return 503 by design until that adapter plus trusted
  proxy configuration land. This closes no launch gate.
- Only the two representative public routes are wired in this slice.
  Migrating the remaining non-AI routes (deterministic validators,
  billing checkout/webhook, authenticated entitlements/owner/intake with
  verified-uid identity) is follow-up work; until then their existing
  body-size/content-type/auth controls remain the protection, and edge
  rate limiting at deployment is still required.
- Streaming handlers release the concurrency lease when the handler
  returns; such routes should use `enforceApiRateLimit` +
  `deferUntilSettled` directly.

## Migration completed (infra-ratelimit2, canonical `2153ca0`)

Exact inventory: **43 API routes = 37 guarded + 5 AI + 1 exempt**.

- Guarded (36): the 2 representative routes above plus 34 migrated in this
  slice — advanced-legal-tutor, advocate-diary, bilingual-audio-parity,
  billing/checkout (billing policy), billing/webhook (webhook policy, guard
  before signature/body work), chamber-workspace, court-workflows,
  courtroom-simulator, daily-judgments/intake (auth), drafting-studio,
  fir-evidence-analysis, judgment-search (search), legal-digests,
  legal-verification, me/entitlements (auth), owner-plan (auth),
  phase11–phase19 subject routes (9), practice/evaluate, practice-hub,
  practice-tutor, precedent-intelligence, punjab-legal-updates,
  punjab-practice-bulletin, release-readiness, statutory-comparison,
  verification-audit. Every exported GET/POST handler is wrapped by
  `withApiRateLimit` before handler work; GET handlers that took no request
  now receive it solely for guard classification/identity.
- AI (5, general guard refused by design): ai/analyze-doc,
  ai/deep-research, ai/diagram-layers, ai/semantic-search, ai/tutor — these
  keep the entitlement/credit AI route guard only.
- Exempt (1): health GET/HEAD liveness probe.
- Identity remains trusted-proxy IP (hashed) or dev/test anon bucket;
  verified-uid identity is not yet passed by authenticated routes, so
  authenticated callers share the IP bucket until that wiring lands.
- Production consequence, unchanged and deliberate: **all 37 guarded routes
  fail closed 503 in production** until a durable shared store adapter and
  trusted-proxy configuration land. No deployment, payments/external AI
  OFF, rules undeployed, Gate 0 open, Level A 0, phases 0/65 verified.
- Inventory is locked by `tests/unit/infra-ratelimit2.test.ts`: adding a
  route without the guard (or guarding an AI/health route) fails tests.
