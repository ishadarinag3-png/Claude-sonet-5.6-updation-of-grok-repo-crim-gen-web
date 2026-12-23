# Dependency Register

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Current runtime: Next.js, React, Firebase, @google/genai, Zod, DOMPurify, lucide-react, motion, react-markdown, Tailwind. No payment, search-engine, queue, Playwright or Vitest dependency present.

47-tool evaluation (licence/maintenance to re-verify live at adoption; pin versions):
- **Adopt now (13):** Superpowers (process), Context7 MCP (optional, no secrets in queries), Repomix on-demand, Playwright, Lighthouse CI, axe-core via Playwright, Semgrep CI, Trivy CI, Gitleaks, Docling pilot worker, Meilisearch pilot, Promptfoo, OpenTelemetry JS light.
- **Later on trigger (15):** Playwright MCP, Vitest, Testing Library, OWASP ZAP (staging), Scrapy (permitted source only), OCRmyPDF, Tesseract (benchmark Gurmukhi), OpenSearch, pgvector, Sentence Transformers, LangGraph, LiteLLM, Ragas, Presidio, BullMQ+Valkey/k6 (counted in evaluation detail).
- **Reject/duplicate (13):** Ralph, OpenHands, Aider (agent duplication), OSV-Scanner (Trivy primary), Firecrawl (AGPL/cost), Apache Tika (duplicate), PyMuPDF (AGPL/commercial licence), Typesense (runner-up), Qdrant (duplicate index), LlamaIndex, Haystack, Prometheus, Grafana.
- **Reference only:** wshobson/agents, OWASP WSTG, ASVS (target L2), Cheat Sheet Series. Respect CC BY-SA attribution if text reused.

Installing all 47 would duplicate agents/RAG/search/metrics and import AGPL risk — contrary to the directive's own compatibility rule.
