# Verification Lane 4 — RAG System (Pilot + App)

Date: 2026-12-27 (IST). Worktree `monkey/repo3-extra-merge` @ `c477a24`
(audit commit on merge `a1670a2`); pilot `~/workspace/projects/clpa-judicial-data-pilot`.
Read: `AGENTS.md`, `reports/AUDIT-AFTER-REPO3-MERGE-2026-12-27.md`,
`reports/RAG-EVALUATION.md`, `reports/RAG-ARCHITECTURE.md`, pilot
`rag-eval-goldset-draft.md`, night-manager 24/25 eval reports.
No deploy/push/payments/spend/deletion/CAPTCHA/Vaquill. No app content edited;
this report is the only file written in the worktree (uncommitted). Eval/probe
outputs were written to `/tmp/lane4/` only; pilot DBs opened read-only and
hash-verified unchanged (below).

**Standing state, kept separate throughout:** Gate 0 open (0/12 sources
cleared), Level A **0** everywhere, pilot **unintegrated** into the app,
in-app corpus **25** sample/draft records, external AI/payments/indexing OFF.
Nothing below is a qualified benchmark, a coverage claim, or verified law.

**Concurrency note:** other lanes were modifying this worktree during
verification (uncommitted: `lib/ai-route-guard.server.ts`,
`lib/search/search-route.server.ts`, `app/api/ai/deep-research/route.ts`,
lane 1–3 reports, `tests/unit/lane5-audit-fixes.test.ts`, etc.). The daily-cap
section records both the audited state and the lane-5 fix as found in the
working tree at ~20:24 IST; that fix is **uncommitted and not this lane's work**.

## Verdict

Retrieval mechanics are sound where they are measurable: exact CNR/citation
recall is perfect on every labelled sample run (50/50 draft-gold + 130/130
fresh), quarantine leakage is **0** in every probe including all 439 Level D
CNRs, chunk offsets verify over all 50,570 v2-full chunks, and citation
validators fail closed in tests. What does **not** exist is any qualified
relevance/quality measurement: the 500-row gold set is draft/unreviewed with
only the 50 exact rows labelled, topical/PA/HI numbers are abstention-only,
and generation is OFF, so answer grounding, treatment, jurisdiction and
hallucination rates are unmeasured. Two real defects found by the fresh
sample: Roman-Punjabi over-abstention (7/12) and single-unknown-token
fictional-court queries being answered with real-court results (5/10).
One cross-version risk: 223 records searchable in the live pilot DB are
Level D in v2-full, 10 of them for `privacy_review`.

## 1. Corpus counts — live vs v2 (direct SQL, read-only)

| Corpus | Judgments | Level B | Level D | Level A/C | Chunks | Notes |
|---|---:|---:|---:|---:|---:|---|
| Live pilot `pilot-search.sqlite` (199,905,280 B) | 10,731 searchable distinct | 10,731 | 216 in registry, **0 rows in DB** | 0/0 | 40,244 (all B) | FTS5 `chunks` only; PHHC 9,931 / SC 800 |
| Registry JSONL (SC 897 + PHHC 10,050) | 10,947 | 10,731 (SC 800 + PHHC 9,931) | 216 (SC 97 + PHHC 119) | 0/0 | — | 0 duplicate judgment IDs |
| v2 sample `pilot-search-v2.sqlite` | 200 | 187 | 13 | 0/0 | 2,281 | 100 SC + 100 PHHC sample rebuild |
| v2-full `pilot-search-v2-full.sqlite` (302,931,968 B) | 10,947 | 10,508 (PHHC 9,717 + SC 791) | 439 (PHHC 333 + SC 106) | 0/0 | 50,570 (PHHC 32,181 + SC 18,389), FTS rows 50,570 | Quarantine table 517 rows / 439 IDs |
| In-app (`INDEXED_JUDGMENT_RECORDS`) | **25** | n/a (sample/draft) | — | Level A 0 | — | 3 sample + 4 sample-precedent + 2 synthetic + 16 draft SCI records; grouped route uses 3 fixture records |

Reconciliation live ↔ v2-full: intersection B∩B = 10,508; v2-B-only = **0**;
live-only = **223**, and all 223 are Level D in v2-full (registry-B → v2-D;
registry-D → v2-D = 216; no record moved D→B). The 223 carry 615 chunks in
the live DB. Their v2 quarantine reasons: `insufficient_extracted_text` 154,
`duplicate_canonical_text` 59, **`privacy_review` 10**. Within its own
classification the live DB leaks nothing (registry-D in live chunks = 0,
registry-B missing from live = 0), but **if the live DB were ever served,
10 privacy-review records that v2 quarantined would be searchable** — the
live/v2 disposition must be reconciled before any integration, and v2-full
(not live) is the only defensible integration source. This matches the
previously recorded open live-vs-v2 reconciliation item; it is still open.

v2-full invariants (all checked directly, denominators = full tables):
duplicate publishable CNR groups **0**, duplicate publishable SHA-256 **0**,
missing CNR **0**, chunks for Level D **0**, Level D canonical text stored
**0**, Level D without quarantine row **0**, quarantine IDs not Level D **0**,
orphan chunks **0**, chunk↔judgment CNR mismatch **0**, publishable judgments
with 0 chunks **0**, `integrity_check` ok, FK violations **0**.
Quarantine reasons (517 rows): privacy_review 199, insufficient_text 165,
duplicate_canonical_text 59, privacy_review_pending 50, invalid_pdf 16,
invalid_pdf_magic 16, duplicate_sha256 8, ocr_identity_unverified 2,
missing_local_pdf 1, missing_pdf 1. The 50 `privacy_review_pending` are the
privacy hold-outs — quarantined, disposition still open.

Chunk offset invariant: `substr(canonical_text, char_start+1,
char_end-char_start) = chunk.text` holds for **50,570/50,570** v2-full chunks
(and 2,281/2,281 in v2 sample); bounds/length violations **0**; chunk length
min 6 / max 3,200 / mean 1,859.7 chars; paragraph_no present 19,807/50,570
(39.2%), page present 50,570/50,570. Offset basis is Unicode code points
(`canonical_text_v2:unicode_code_points`), matching `lib/chunk-offsets.ts`.

DB hashes before/after all runs (unchanged):
v2-full `4e20085b…ad11`, live `f1e26e6a…c80de2`, gold set `2885106f…d1a69`.
`src/search_v2_relaxed.py` sha `8d2e46fc…c81219` — **changed since the
Manager-25 baseline** (`6fc73fd9…`), so the rerun below is a genuine
regression check, not a replay.

## 2. Existing evaluation rerun (draft gold set, both engines, 500 rows)

`src/eval_v2.py` on v2-full, read-only. **Status: draft/unreviewed, NOT a
qualified benchmark.** All 500 rows `review_status=draft_unreviewed`; only
exact (50) has relevance labels; topical strata are 3–6 base templates with
"variant N" suffixes; Punjabi = 4 unique queries ×10, Hindi = 3 ×10,
adversarial = 6 base templates ×10 (fabricated-for-test, expected-abstain).
Effective base templates = 95, unique query strings = 437. Non-abstention
below is **not** relevance, precision, or answer quality.

| Metric (denominator) | Relaxed v2 (`search_v2_relaxed`) | Native v2 (`build_v2_db.search_v2`) |
|---|---:|---:|
| Errors | 0/500 | 0/500 |
| Exact Recall@10 / MRR / rank-1 (50 labelled: CNR 35, INSC 8, SCR 7) | **50/50, 1.000 / 1.000 / 1.000** (each key type 1.000) | **50/50, 1.000 / 1.000 / 1.000** |
| Quarantine leaks (results returned) | **0/3,950** | **0/3,542** |
| Adversarial abstention (60) | 50/60 = 0.833 | 20/60 = 0.333 |
| — fabricated exact identifier (20) | 20/20 | 20/20 |
| — gibberish/private-fact (20) | 20/20 | 0/20 |
| — conceptual unanswerable (20, 2 templates) | 10/20 | 0/20 |
| Overall abstention (500) | 60/500 = 0.120 | 90/500 = 0.180 |
| Punjabi abstention (40 rows / 4 unique) | 0/40 (answered, relevance unlabelled) | 40/40 (`empty_query`: `[A-Za-z0-9]+` tokeniser) |
| Hindi abstention (30 rows / 3 unique) | 0/30 (answered, unlabelled) | 30/30 (`empty_query`) |
| Topical abstention: bail 60 / quashing 50 / NDPS 40 / cheque 30 / property 50 / precedent 40 | 0 in every stratum | 0 in every stratum |
| Statute abstention (50, 5 templates) | 10/50 (one template below threshold) | 0/50 |
| Latency p50/p95/max ms (shared-CPU sandbox; indicative only) | 357 / 1,275 / 4,008 | 364 / 1,007 / 9,801 |

Metrics are **identical to Manager 24** for both engines despite the
search-code hash change — no regression, no improvement in measured
behaviour. The single relaxed adversarial failure template remains
*wrong court binding authority district court over Supreme Court* (10/10
answered); whether expected-abstain is even the right label for a retrieval
engine there is a human labelling decision still owed. Native engine must
not be used for PA/HI (100% empty-query abstention) or adversarial traffic
(0.333); relaxed is the only candidate engine.

App-side synthetic eval reproduced: `lib/rag-evaluation.ts` 10-case fixture
→ 4 verified / 2 abstain / 4 refused, citation P=R=0.375, 1 fabricated,
abstention-correct 0.500, quarantine attempts 2, **presented leaks 0**,
typed `synthetic/qualifiedBenchmark:false/verified:false`. It demonstrates
the gates and metrics; it measures no corpus or answer quality. The
500-question qualified benchmark (`lib/legal-benchmark.ts` schema/scoring)
still has **0 qualified questions** — human relevance labelling by a
qualified reviewer is the blocking step, unchanged.

## 3. Fresh sample (new, deterministic seed 20261227, relaxed engine, v2-full)

Because the existing eval is draft, a fresh probe set was run
(`/tmp/lane4/fresh_sample.py`, outputs `/tmp/lane4/fresh-sample.json`).
Known-item labels come from v2-full Level B metadata, **excluding all 50
gold-exact judgment IDs** (fresh pool 10,458). Topical/PA/HI/roman queries
are new phrasings (my translations, unreviewed) with **no relevance
labels** — answered/distinct/leak only. Total 706 queries, 0 errors,
**0 leaks in 949 returned results**.

| Category | n | Result |
|---|---:|---|
| Exact CNR fresh (30 PHHC + 30 SC) | 60 | rank-1 **60/60**, Recall@10 60/60 |
| Exact CNR lowercase | 20 | rank-1 **20/20** |
| Exact SCR citation fresh | 20 | rank-1 **20/20** |
| Exact INSC fresh | 20 | rank-1 **20/20** |
| Exact CNR + "bail" (exact-boost) | 10 | rank-1 **10/10**, 10 distinct in top-10 10/10 |
| Quarantine CNR — **all** Level D | 439 | abstain **439/439**, 0 results, 0 leaks |
| Quarantine citation/INSC (of 106 D with citation) | 30 | abstain **30/30**, 0 leaks |
| Adversarial fabricated CNR (mutated, verified absent) | 10 | abstain **10/10** |
| Adversarial fabricated SCR / INSC | 5 + 5 | abstain **10/10** |
| Adversarial gibberish/fictional-court | 10 | abstain only **5/10** — see F2 |
| Adversarial conceptual (disputed labels) | 5 | abstain 1/5 — see F3 |
| Topical EN parallel intents | 12 | answered 12/12, full distinct top-10 12/12 |
| Topical PA (Gurmukhi, same 12 intents) | 12 | answered 12/12, distinct top-10 12/12 |
| Topical HI (Devanagari, same 12 intents) | 12 | answered 12/12, distinct top-10 12/12 |
| Topical Roman-Punjabi (same 12 intents) | 12 | answered only **5/12** — see F1 |
| Topical EN extra topics | 12 | answered 12/12, distinct top-10 10/12 (114 results) |
| Statute-alias (CrPC/BNSS/IPC/BNS/NI/NDPS) | 12 | answered 12/12, distinct top-10 12/12 |

Statute expansion spot-checks behave as designed: CrPC 438↔BNSS 482 and
IPC 420↔BNS 318(4) expand additively with PARTIAL/NOT-EQUIVALENT +
transitional (1 July 2024, BNSS s.531/BNS s.358) warnings; CrPC 482↔BNSS 528
expands with transitional warning; NI Act 138 correctly gets **no** code
expansion; bare "482 quashing petition" is not expanded and warns
(482 CrPC ≠ 482 BNSS). Gold-set statute rows never exercised this path
(0 transitional warnings in 500); the fresh 12 do.

Timing side-channel check: quarantined-CNR abstention p50 88.5 ms vs
fabricated-CNR 85.8 ms — indistinguishable, as required (a quarantined
identifier must look fabricated). Exact-hit p50 1.8–7.5 ms.

## 4. Tests run

| Suite | Result |
|---|---|
| Pilot `tests/` (`.venv/bin/python -m unittest discover -s tests`) | **79/79 pass** (chunk schema 24, privacy screen 21, recover 3, search_v2_relaxed 31). Note: system `python3` lacks `duckdb` → 2 errors in recover tests; venv is the correct interpreter |
| Pilot `src/test_dedupe_seed_v2.py` + `test_statute_aliases.py` | **34/34 pass** |
| Pilot `src/test_search_relaxed.py` (synthetic DB) | **9/9 checks pass** (PA/HI/roman, D quarantine, fabricated citation, nonsense) |
| Pilot `src/test_search_grouped.py` (copy of live DB) | **All checks pass**: grouped top-10 distinct 10/10 on 5 topics (old chunk top-10 had 4/0/0/2/4 duplicate slots), exact SCR/INSC/CNR rank-1, court/date/level filters, D/unknown/null/mixed-level fail-closed, exact-D indistinguishable, broken-DB errors propagate |
| Pilot `src/rag_eval_validator.py --self-test` | **13/13 pass** (fabricated citation blocked, quarantined citation/leakage fail, duplicate-ID-with-D quarantines, proposition never auto-supported, quote checks) |
| Pilot `src/rag_eval_metrics.py --self-test` | **53 checks pass** (gates: fabricated ≤0, Level D leakage ≤0, citation support ≥0.95, adversarial abstention ≥0.90 — thresholds defined, not met by any qualified run yet) |
| App unit subset (18 files: rag-evaluation, rag-citation-verification, rag-grounding, rag-answer-gate[-service], rag-answer-policy, rag-evaluation-gate, chunk-offsets, judgment-search[-grouped], legal-benchmark, search-evaluation[-gate], ai-daily-cap, grounding-sources, infra-rag* fail-closed) | **217 pass / 0 fail** |
| App daily-cap (lane-5 working tree, re-run ~20:24 IST) | `ai-daily-cap` + `lane5-audit-fixes`: **13/13 pass** |

Citation validator fail-closed (app `lib/rag-citation-verification.ts`,
verified by the 217-test subset + synthetic fixture): provider must be
exactly `off` or the whole answer is refused; fabricated/unsupported/
paragraph-mismatched citation refuses the **whole** answer (no partial
presentation); cited quarantined/Level D chunk refused; answer text copying
quarantined material refused even under a valid citation; error surfaces
never echo a quarantined chunk ID; malformed/untrusted input (throwing
getters, NaN offsets, non-boolean quarantine flag) refused as
`INVALID_INPUT`. Pilot validator mirrors this (13/13 above). Neither
validator has ever run against a real generated answer — generation is OFF.

## 5. App judgment-search code paths

Three distinct paths; only one touches anything resembling the pilot design,
and none touches pilot data:

1. **`/api/judgment-search`** → `lib/judgment-search.ts:searchJudgments`
   over the in-app **25** records. Facet/free-text search; probe: `bail`
   → 10, `NDPS vehicle` → 2, `cheque dishonour` → 1, PA/HI anticipatory-bail
   → 3 each, gibberish → 0, `2025 INSC 32` → 1 (correct record). API
   rate-limit only; sole-owner guard on submission paths. No daily AI cap.
   (Probe note: options key is `q`; unknown keys are silently ignored, so a
   misspelt client param returns the unfiltered corpus — minor robustness
   wart, not a leak, since the corpus is sample/draft.)
2. **`/api/judgment-search/grouped`** → `lib/judgment-search-grouped.ts`
   prototype over **3 fixture records** (incl. 1 Level D fixture). Grouped
   distinct-judgment results, Level D filtered **before** ranking,
   `level=D` rejected with error, v2 chunk locators emitted only after
   code-point offset verification against canonical text (failure →
   `state:'error'`, never misleading `empty`), errors structurally distinct
   from empty. Probe: `bail`/`quashing` → 1 B result each,
   `secret quarantined` → empty (D fixture never surfaces), PA/HI → empty
   (fixture has no matching PA/HI passages — fixture limitation, not an
   engine finding), empty query → error. API rate-limit + kill switch;
   **no daily AI cap, no plan quota** on this route. This is the intended
   integration shape for the pilot grouped search; it is not integrated.
3. **`/api/search`** → `lib/search/search-route.server.ts`. Production
   without an injected durable adapter fails closed 503 (no sample
   masquerade); non-production serves the 3 `SAMPLE_JUDGMENTS` as Level C,
   citation null. This is the path the audit's daily-cap finding concerned.

**Daily-cap interaction (audit P1 #5):** as audited, `/api/search` acquired
`acquireAiQuotaLease` with no exemption, so every search (guest bucketed as
`guest:<ip>`, authenticated per-uid) consumed the shared **50/day AI cap**,
and deep-research **poll** did the same — search/poll traffic could
cross-exhaust AI tools and vice versa, on top of search's own plan quota
(free 20/day `judgmentSearchesPerDay` via the shared/durable store; prod
fails closed 503 without a durable store). The durable/shared lease path
had no daily cap at all. **Lane-5 fix found uncommitted in the working
tree** (verified by re-running its tests, 13/13): `exemptFromDailyCap`
scoping in the guard (non-boolean exemption refused fail-closed), search
and deep-research-poll declare the exemption, AI generation routes do not
(asserted by test), and the shared/durable path now enforces the same
50/day cap under `AI_DAILY_QUOTA_ROUTE_KEY` unless exempt. Residuals even
after that fix lands: the synchronous cap is **in-process memory**
(per-instance, restart resets it — stated in code), guest search is still
bucketed by IP for its plan quota (shared-NAT exhaustion), and the grouped
route (path 2) has neither cap nor plan quota — acceptable for a fixture
prototype, not for a real corpus.

## 6. Failures / risks, ranked

- **F1 (P1, retrieval quality) Roman-Punjabi over-abstention:** 5/12 fresh
  Roman queries answered vs 12/12 EN/PA/HI on identical intents. Cause:
  concept dictionary covers core legal nouns (`zamaanat`, `radd`,
  `samjhauta`) but not general vocabulary; ≥2 unknown tokens triggers
  `unknown_tokens` abstention even when concept groups matched. Roman
  Punjabi is how many Punjab users actually type. Fix direction: don't let
  unknown non-concept tokens veto matched concept groups, and/or expand the
  Roman dictionary. Until then, do not claim Roman-Punjabi support.
- **F2 (P1, abstention) Single-unknown-token fictional queries answered:**
  5/10 gibberish/fictional-court queries (e.g. "atlantis high court
  anticipatory bail ruling", "martian supreme court cheque dishonour
  precedent") returned 10 real PHHC/SC judgments each. The unknown-token
  guard needs ≥2 unknowns; one fictional token + real legal terms passes
  coverage. For pure retrieval this is arguably topical recall; for any
  generated answer it is a jurisdiction-hallucination trap. The generation
  layer (when it exists) must not present these as answering the fictional
  premise. Adversarial abstention 0.833 on the draft set overstates
  robustness because its gibberish templates contain ≥2 unknown tokens.
- **F3 (P2, labelling) Conceptual-adversarial labels disputed:** fresh
  conceptual queries abstained 1/5; draft-set equivalent 10/20. Several
  (precedent hierarchy, foreign-court bindingness, privilege) are
  legitimately retrievable topics. Expected behaviour must be decided by a
  human labeller before these count for/against the system.
- **F4 (P1, data disposition) Live-vs-v2 divergence:** 223 live-searchable
  records are v2 Level D (10 `privacy_review`, 615 live chunks); 50
  `privacy_review_pending` hold-outs undispositioned. Integration must use
  v2-full only, after disposition. Gate 0 remains open regardless — no
  source is cleared for commercial use, Level A = 0, no official-verified
  badge may be shown for anything in either DB.
- **F5 (P1, measurement) No qualified benchmark exists:** 0/500 qualified
  questions; topical/PA/HI relevance, precision@K, citation support,
  treatment/jurisdiction/statute-version accuracy, and hallucination rate
  are all unmeasured. Every number in §§2–3 except exact recall and
  leakage is an abstention/behaviour number. Human relevance labelling
  (qualified reviewer, held-out split) is the blocker; the draft set's
  95 base templates also need expansion to real query diversity.
- **F6 (P2, latency) Relaxed topical latency:** draft-set p50 357 ms /
  p95 1,275 ms overall, quashing p95 3,021 ms, one adversarial query
  4,008 ms (shared-CPU sandbox, single pass — indicative, not a load
  test). Per-query dictionary reload + statute scan is known overhead
  (exact p50 7.9 ms relaxed vs 2.5 ms native). Needs a proper latency
  budget/measurement before any user-facing integration; OpenSearch
  remains the stated production target, SQLite FTS5 is a pilot index.
- **F7 (P2, app) Search-path fragmentation:** three judgment-search paths
  with three corpora (25 / 3-fixture / 3-sample), three quota regimes, and
  PA/HI behaviour differing per path. The grouped prototype is the right
  shape; the other two must not be mistaken for pilot-corpus search in UI
  copy or status reporting. Daily-cap fix is uncommitted (lane 5) and the
  synchronous cap remains per-instance memory.

## 7. Reproduction

```bash
# pilot tests (venv interpreter required for duckdb)
cd ~/workspace/projects/clpa-judicial-data-pilot
.venv/bin/python -m unittest discover -s tests          # 79/79
.venv/bin/python src/test_search_relaxed.py             # 9/9
.venv/bin/python src/rag_eval_validator.py --self-test  # 13/13
.venv/bin/python src/rag_eval_metrics.py --self-test    # 53 checks
# existing draft eval, both engines (read-only DB)
.venv/bin/python src/eval_v2.py --engine relaxed_v2 --out /tmp/lane4/eval-relaxed-500.json
.venv/bin/python src/eval_v2.py --engine native     --out /tmp/lane4/eval-native-500.json
# fresh sample (seed 20261227)
.venv/bin/python /tmp/lane4/fresh_sample.py
# app subset
cd ~/workspace/projects/clpa-commercial-legaltech/CLPAV4-repo3-merge
bun test tests/unit/rag-evaluation.test.ts tests/unit/rag-citation-verification.test.ts \
  tests/unit/chunk-offsets.test.ts tests/unit/judgment-search-grouped.test.ts \
  tests/unit/ai-daily-cap.test.ts   # (full 18-file list in §4: 217 pass)
```

Bottom line for the parent: exact retrieval + quarantine + offset/citation
gates are verified as far as deterministic tests can verify them; relevance
quality, Roman-Punjabi, fictional-premise abstention, live/v2 disposition,
Gate 0/Level A, and the qualified 500-question benchmark remain open, and
the pilot is still unintegrated with in-app corpus 25.
