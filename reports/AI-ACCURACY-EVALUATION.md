# AI Accuracy Evaluation

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Status: **Not implemented as citation-grounded legal AI.** Gemini routes exist but external AI is locked off by default; semantic search embeds a small academy corpus in memory, not judgments; no persistent vector index, passage grounding, binding/persuasive ranking, abstention proof or fabricated-citation evaluation evidence.

Required before enablement: entitlement + shared quotas/spend cap (F1–F3), verified corpus only, exact citations/source links/supporting passages, conflicting-authority and uncertainty display, abstention when evidence unavailable, Promptfoo regression suite (fabricated citations, wrong provisions, outdated law, false treatment, jurisdiction errors, prompt injection, client-document disclosure), recorded fixtures to control spend, Ragas offline later with a gold set.
