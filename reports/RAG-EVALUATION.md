# RAG Evaluation
Smoke queries (bail, FIR quashing, NDPS bail, cheque dishonour, temporary injunction, exact citation) each returned source-linked Level B passages; no-evidence query returned 0 hits and abstains. This is not the required 500-question qualified benchmark. Before commercial reliance: Recall@K, Precision@K, citation existence/correctness/support, jurisdiction, statute-version, treatment, hallucination, abstention, Punjabi/Hindi, latency and cost/query must be measured. Zero tolerance for fabricated citations; deterministic validation before display.

## Deterministic offline evaluation runner (synthetic only)

`lib/rag-evaluation.ts` (`runRagEvaluation`, `generateSyntheticRagEvalCases`,
`formatRagEvaluationReport`) executes the real citation-verification and
grounding gates over synthetic candidate answers. Provider is hard-required
OFF (any other value throws), no external AI is called, Level A remains 0,
and every result is typed `synthetic: true`, `qualifiedBenchmark: false`,
`verified: false`, `commercialClaimAllowed: false`. This is NOT the required
500-question qualified benchmark (`lib/legal-benchmark.ts` covers that
schema/scoring) and makes no corpus-coverage or legal-correctness claim.

Metrics, overall and per language (EN/PA/HI): gate status counts
(verified/abstain/refused); citation precision/recall/F1 counting only
presented (verified-case) citations as correct; fabricated-citation count;
abstention correct/missed/over with correct rate; quarantine attempts,
refusals and presented leaks (must be 0); retrieval Precision@1/3/5 and
Recall@1/3/5 (macro-averaged, precision denominator K); gate error-code
histogram. Rates are `null` on a zero denominator, never invented.

The bundled 10-case fixture is deliberately adversarial (fabricated
citation, paragraph mismatch, quarantined cite, quarantined copy, missed
and over-abstention across EN/PA/HI), so its rates demonstrate the metrics,
not answer quality: 4 verified / 2 abstain / 4 refused, citation P=R=0.375,
1 fabricated, abstention correct rate 0.500, 2 quarantine attempts,
0 presented leaks. Reproduce with
`bun test tests/unit/rag-evaluation.test.ts`.
