# Delegated-admin Firestore rules split

Status: implemented on `monkey/delegated-admin-rules`, **not deployed**. No Firebase change made.

Delegated admins (admins/{uid} grant) no longer access private learner notes/progress/practice attempts/reader alerts, corrections, audit-log reads, court adapters, or public court status writes. Those are learner-owner or bootstrapped sole-owner as appropriate. Source-registry delegated writes are draft-only; delete is sole-owner. Editorial draft workflows and audit-event creation by delegated admins remain for retained drafting.

## Emulator tests (required before rules deploy) — built, CI-gated, local VM blocked
Monkey Manager 33 (2026-12-24, branch `monkey/emulator-rules`): isolated
`tests/firestore-rules/` pinning `firebase@13.5.0` +
`@firebase/rules-unit-testing@6.0.0` (Apache-2.0), root `firebase.json`
(rules path outside the tests directory is rejected by firebase-tools),
demo project `demo-clpa-rules`, loopback emulator port 18080. Suite covers
private learner data, identity edges, admin grant lifecycle/revocation,
corrections, source-registry draft-only, audit forgery/backdating/mutation,
court adapters, default-deny and invalid IDs; known gaps (reporter
`reviewerNotes` injection, unpaired audit content) are pinned as
characterisation assertions. CI step added to `clpav4-quality.yml` (Java 21).

Local VM proof is blocked with exact evidence: isolated Temurin JRE 21/25
installed, emulator starts and `GET /` returns 200, but every data-plane
request returns `503 UNAVAILABLE: Network closed for unknown reason`
(REST, rules reload, clear, SDK gRPC; trivial rules too; jar v1.22.0 and
v1.19.8). See `tests/firestore-rules/README.md`. Rules remain **not
deployed**; behavioural proof must come from a green CI run (or a fixed VM)
before any deploy decision.

## Audit enforcement follow-on
Atomic audit pairing is currently client convention (`commitAtomicAdminWrite`), not rules-enforced. Enforce later via `lastAuditEventId` pointer + `getAfter()` fresh-audit check, staged rules/code/rules, with emulator tests. Admin SDK/console bypass rules; server-only writes are the stronger long-term option.

Client alignment (Monkey Manager 36B, branch `monkey/audit-pairing`): audit-event `sourceUrl` is HTTPS-only in `lib/governance.ts` (`isSafeHttpsUrl` in `buildAuditEventFields`, the single path used by `addAuditEventToBatch`/`commitAtomicAdminWrite`). A non-HTTPS source URL is omitted from the audit event rather than failing the atomic write; primary entity URL fields that allow HTTP (revision `authoritativeSourceUrl`, source-registry/precedent `officialUrl`, court-adapter `baseUrl`, intake `officialSourceUrl`) are unchanged. This aligns client audit creation with an HTTPS-only rules check but does not by itself close the unpaired/forged-audit known gap.

## Emulator/CI hardening (2026-12-25, branch `monkey/infra-emulator-ci`)
CI previously triggered only on `clpav4` pushes; now also `muse/**`,
`monkey/**`, pull requests and manual dispatch, so the emulator proof gates
the branches Monkey actually merges from. Suite expanded: delegated
draft-only judgments/courses/roadmap, cannot publish/approve precedents,
study notices, content revisions or intake, reviewer-uid forgery at create
denied (self-attribution preserved), audit future-dating/out-of-scope delete
denied, commercial plans/subscriptions/orgs server-written only with IDOR
checks. Rules fixes: `hasNoForgedReviewer` on precedent/study-notice/
content-revision create; judgment/precedent official+pdf URLs https-only
(empty allowed). Rules remain **not deployed**; unpaired delegated audit
content inside delegated scope remains the known gap above.
