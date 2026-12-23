# Delegated-admin Firestore rules split

Status: implemented on `monkey/delegated-admin-rules`, **not deployed**. No Firebase change made.

Delegated admins (admins/{uid} grant) no longer access private learner notes/progress/practice attempts/reader alerts, corrections, audit-log reads, court adapters, or public court status writes. Those are learner-owner or bootstrapped sole-owner as appropriate. Source-registry delegated writes are draft-only; delete is sole-owner. Editorial draft workflows and audit-event creation by delegated admins remain for retained drafting.

## Emulator test plan (required before rules deploy)
Local VM has no Java, so Firestore emulator could not run tonight. CI has Java 21.
Add isolated `tests/firestore-rules/` pinning `firebase@13.5.0` + `@firebase/rules-unit-testing@^6` (Apache-2.0), `firebase.json` pointing to `../../firestore.rules`, demo project only, loopback emulator. Matrix: unauthenticated, verified student, other learner, delegated admin, bootstrapped owner across users/notes/progress/practiceAttempts/readerAlertSubscriptions/corrections/auditEvents/courtAdapters/publicCourtStatuses/sourceRegistry/admins, including list-query leakage, automation fields (`enabled`, `allowAutomation`, URLs), audit immutability, and default-deny.

## Audit enforcement follow-on
Atomic audit pairing is currently client convention (`commitAtomicAdminWrite`), not rules-enforced. Enforce later via `lastAuditEventId` pointer + `getAfter()` fresh-audit check, staged rules/code/rules, with emulator tests. Admin SDK/console bypass rules; server-only writes are the stronger long-term option.
