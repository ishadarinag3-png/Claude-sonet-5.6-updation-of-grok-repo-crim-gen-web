# Dependency Register

**Date:** 24 December 2026 (IST) · **Baseline:** `1bb231a` from `CLPAV4-Grok-Repaired-Preview.zip` (SHA-256 `e6b49d45f61dc2369a907575dd65568b5a7247ba2f7b07fc279c91b1348c4e10`) · **Branches:** Muse `muse/commercial-features-legal-data`, IBM Bob `bob/security-backend-hardening`

Status labels used: Implemented and verified / Implemented but not verified / Partially implemented / Not implemented / Blocked / Deferred with justification.

Current runtime: Next.js, React, Firebase, @google/genai, Zod, DOMPurify, lucide-react, motion, react-markdown, Tailwind. No payment, search-engine, queue, Playwright or Vitest dependency present.

47-tool evaluation (licence/maintenance to re-verify live at adoption; pin versions):
- **Adopt now (12):** Superpowers (process), Context7 MCP (optional, no secrets in queries), Repomix on-demand, Playwright, Lighthouse CI, axe-core via Playwright, Semgrep CI, Trivy CI, Gitleaks, Docling pilot worker, Promptfoo, OpenTelemetry JS light. **Search decision (Night Manager 4, 2026-12-24): OpenSearch is the target engine (hybrid BM25+dense kNN+RRF, Apache-2.0, managed ap-south-1 Mumbai); SQLite FTS5 remains the pilot index until the 10k benchmark gate; Meilisearch is not adopted** (CE single-node, sharding Enterprise/BUSL, proximity ranking-only with 10-word query limit, no India managed region). Neither engine installed yet; benchmark before any paid infra.
- **Later on trigger (15):** Playwright MCP, Vitest, Testing Library, OWASP ZAP (staging), Scrapy (permitted source only), OCRmyPDF, Tesseract (benchmark Gurmukhi), pgvector, Sentence Transformers, LangGraph, LiteLLM, Ragas, Presidio, BullMQ+Valkey/k6 (counted in evaluation detail).
- **Reject/duplicate (13):** Ralph, OpenHands, Aider (agent duplication), OSV-Scanner (Trivy primary), Firecrawl (AGPL/cost), Apache Tika (duplicate), PyMuPDF (AGPL/commercial licence), Typesense (runner-up), Qdrant (duplicate index), LlamaIndex, Haystack, Prometheus, Grafana.
- **Reference only:** wshobson/agents, OWASP WSTG, ASVS (target L2), Cheat Sheet Series. Respect CC BY-SA attribution if text reused.

Installing all 47 would duplicate agents/RAG/search/metrics and import AGPL risk — contrary to the directive's own compatibility rule.

Update 2026-12-25: offline dependency audit at canonical `6e1d12b` — see `reports/DEPENDENCY-AUDIT-2026-12-25.md`. Root lockfile 1,211 entries / 1,011 unique names, all integrity-hashed, registry-only; no AGPL/GPL reported in installed tree; MPL/LGPL/unknown licence exceptions registered in `scripts/check-dependencies.mjs` (CI gate before frozen install); Dependabot proposals enabled. No vulnerability-free claim: online advisory scan still open.

Update 2026-12-27: removed zero-import direct dependencies `motion`, `@hookform/resolvers`, `class-variance-authority` (runtime) and `@tailwindcss/typography` (dev; no `@plugin`, custom `.legal-prose` CSS) plus 7 orphan transitives (`framer-motion`, `motion-dom`, `motion-utils`, `@standard-schema/utils`, `react-hook-form`, `postcss-selector-parser`, `cssesc`; all MIT/Apache-2.0) via `bun remove --lockfile-only --offline`; bun.lock diff is deletions only, no version changes. Direct dependencies now 25. Kept with reason: `react-dom` (Next.js framework peer), `autoprefixer`/`@tailwindcss/postcss` (postcss.config.mjs plugins), `postcss` (build tooling, misclassified-register), `@types/dompurify` + `@firebase/eslint-plugin-security-rules` (type/lint tooling, misclassified-register), `@types/*`/`eslint*`/`firebase-tools`/`typescript` (dev tooling). Pinning policy and misclassified-move remain owner decisions.
