# Judgment Ingestion

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

## Actual counts today
- Indexed in-memory records: 25 (3 sample judgments, 4 sample precedents, 2 synthetic fixtures, 16 draft SCI briefs with official PDF links).
- Unique verified judgments: **0**. Published judgments: **0**. Full texts: **0**. Failed ingestion: 0 (no pipeline run).
- Targets (10,000 pilot → 1,00,000 → 5,00,000 → 10,00,000+) are targets, not counts and not authorisation for unlawful acquisition.

## Required pipeline
Authorised acquisition → source verification → object storage → extraction (Docling pilot) → OCR only where needed → metadata/citation extraction → privacy screening → dedupe (checksum + normalised citation + court/case/date) → classification → derived search index (SQLite FTS5 pilot today; OpenSearch target per Night Manager 4 decision 2026-12-24, benchmark-gated at 10k; Meilisearch not adopted) → quality verification → owner-controlled publication. Canonical records/PDFs in Firestore/Cloud Storage; index rebuildable. Idempotency, checkpoint/resume, backoff, source rate limits, quarantine, provenance (source URL, acquisition method/time, SHA-256, extractor version, reviewer, verification/publication status), AI summaries labelled and separate from judicial text, unknown metadata marked unknown.

## Pilot gates
Gate 0 legality register + counsel position. Gate 1: 100 hand-verified judgments, ≥98% key metadata accuracy, 100% provenance, dedupe precision, privacy screen catches seeded sensitive cases. Gate 2: 1,000, resumable with zero duplicate/loss, quarantine <5%, citation-exact recall 1.0, search p95 <300ms staging, zero fabricated citations in RAG eval. Gate 3: 10,000 with measured ₹/judgment, backup/restore demonstrated, owner publication workflow exercised.

Gate note 2026-12-24 night: pilot numeric count **10,125 Level B** (822 Level D, Level A 0, 40,969 chunks) exceeds the 10,000 threshold, but Gate 3 is **not** passed on count alone — Gate 0 legality/counsel, 50 undispositioned privacy demotion candidates, and app integration (pilot not integrated) remain open.
