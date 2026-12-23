# Blockers

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

| Blocker | Needed from | Effect |
|---|---|---|
| Live Firebase/host config unknown (deployed rules, Storage rules, Auth/MFA/App Check, admin grants, HSTS/XFF/instances) | Owner console check / authorised staging access | Cannot certify P0 security |
| Judgment source legality/reuse + privacy position | Source terms review + Indian counsel | No bulk ingestion/publication |
| Advocate professional-conduct/BCI + tax/GST position | Qualified advice | No live subscriptions/payments |
| External AI enablement | Owner authorisation after F1–F3 + eval gates | AI remains locked off |
| Legal/Punjabi/Hindi editorial verification | Owner/qualified reviewers | Phases remain partial/unverified |
| Production deployment/live payments/paid provisioning | Explicit owner approval | Launch blocked |
| Dependency install/test baseline | Running now | Results pending in TEST-RESULTS.md |

Independent safe work continues despite blockers: audits, bounded code hardening on separate branches, tests, reports, pilot design.
