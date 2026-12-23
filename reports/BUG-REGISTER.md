# Bug Register

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

| ID | Severity | Bug/gap | Evidence | Status |
|---|---|---|---|---|
| BUG-001 | High | Premium AI usable by any verified account once AI enabled; no entitlement | SECURITY-AUDIT F1 | Open |
| BUG-002 | High | Quota multiplication across instances; spoofable IP bucket; unbounded quota map | F2 | Open; bounded part assigned to Bob |
| BUG-003 | Medium-high | Timeout/concurrency lease does not bound provider/background work | F3 | Open |
| BUG-004 | Medium-high | Delegated admin over-privilege in Firestore rules | F4 | Open |
| BUG-005 | Medium | Integration harness env mismatch (`INTEGRATION_BASE_URL` vs `SMOKE_BASE_URL`) reported in prior audit | PHASE-AUDIT.md | Implemented but not verified on current tree |
| BUG-006 | Medium | Status documents contradict roadmap/code | MASTER-AUDIT | Partially implemented — reports/ created, old docs to annotate |
| BUG-007 | Medium | Judgment corpus is 25 in-memory records; 0 verified/published, 0 full texts | `lib/judgment-search.ts` | Open |
| BUG-008 | Medium | Search is substring/facet demo; no boolean/phrase/proximity/citation-exact index | `lib/judgment-search.ts` | Open |
| BUG-009 | Low | Non-JSON bodies accepted by deterministic APIs | F12 | Assigned to Bob |
| BUG-010 | Low | Dead runtime env validation | F13 | Open |
