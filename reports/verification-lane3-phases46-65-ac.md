# Verification Lane 3 — Phases 46–65 + AC02–AC40 Companions

Branch `monkey/repo3-extra-merge`, head `c477a24` (audit commit on merge `a1670a2`), worktree `CLPAV4-repo3-merge`. Read `AGENTS.md` and `reports/AUDIT-AFTER-REPO3-MERGE-2026-12-27.md`. No content edited; this report is uncommitted. No deploy/push/payments/spend/deletion/CAPTCHA/Vaquill.

**Status held throughout: verified phases 0/65, gates 0/12, Gate 0 open, Level A 0, verified education 0.** RAG-checked ≠ human verified. Every companion is `Draft — Legal Verification Pending`; nothing below upgrades any section to verified without named human/legal + language sign-off.

## Method

1. **Inventory (all):** imported `lib/academic-phases/registry.ts` (39 companions AC02–AC40, 975 sections = 39×25) and extracted every citation/section reference by regex over section bodies: SCC `(year) vol SCC page`, INSC, SCR, AIR, SCC OnLine, LiveLaw, PHHC neutral, CRM/CRR/CRA/SLP/WP(Crl), `Section/s./ss. N`, Article, Order/Rule; plus structured `references[]`, URLs, Gurmukhi/Devanagari script presence per section, source model, source gaps. Phases 46–65 inventoried from `lib/development-roadmap.ts` `EXTENDED_PHASES` + mapped content libs/components, same citation extraction.
2. **Correspondence audit (all extracted pairs):** 420 unique old→new pairs (1,324 occurrences) matching `new Act s.X / old s.Y` patterns, checked against known BNS/BNSS/BSA correspondences; anomalies read in context.
3. **Systematic claim sample:** AC34–AC40 read in full (175 sections, 18,891 words — every statutory claim); AC02–AC33 sampled by (a) all 2025/2026 INSC authorities, (b) same-citation/multiple-case-name and same-case/multiple-citation collisions, (c) deadline/punishment phrases, (d) crosswalk sections (usually S02/S03), (e) specimen/checklist sections that operationalise a claim. Phase 46–65 libs: all section references extracted; tutor/FIR/digest claims read at source lines.
4. **Judgment pilot RAG:** `~/workspace/projects/clpa-judicial-data-pilot/data/processed/pilot-search-v2-full.sqlite` read-only via `src/search_v2_relaxed.py` + direct exact-identifier matching against publishable rows only (Level B, not in quarantine). Pilot: 10,947 judgments (10,508 B / 439 D), 50,570 chunks, quarantine 439 distinct D judgments, publishable B-not-quarantined **10,508**, courts PHHC 10,050 + SC 897 (2025 only). Leak test: a quarantined exact identifier abstained with no title/snippet (leak 0 on this test).
5. **Primary/web sources** where RAG cannot reach (2026 SC, bare Acts): Supreme Court/India Code text as reproduced in search results; URLs in findings.

## Headline quantification

### AC02–AC40 (975 sections, ~1.16M words in `content`)

| Measure | Count |
|---|---|
| Sections | 975 (39 companions × 25) |
| Structured references (`references[]`) | **21 total, in 14/975 sections, in 1/39 companions (AC32 only)** |
| Sections with **no** structured reference | **961/975 (98.6%)** |
| Companions with zero structured references | **38/39** |
| URLs in section bodies | 2 total |
| SCC citations | 1,112 occurrences, 480 unique `(year) vol SCC page` strings (492 unique incl. bare forms) |
| INSC citations | 217 occurrences, 66 unique |
| SCR / AIR / SCC OnLine / LiveLaw / PHHC neutral | 20 / 99 / 92 / 9 / 18 occurrences |
| CRM / CRR / CRA / SLP / WP(Crl) numbers | 33 / 5 / 6 / 9 / 2 occurrences |
| Statutory section references (`Section/s./ss. N`) | 23,851 occurrences |
| Article references | 700 |
| PA: any Gurmukhi in section | 755/975 |
| PA: substantial (≥50 Gurmukhi chars) | 719/975 |
| PA: separate `contentPa` field | **25/975 (AC32 only)** — elsewhere PA is embedded inside the single mixed `content` field, so PA-only rendering/parity cannot be separated or audited field-wise |
| HI: `contentHi` with Devanagari | **0/975** |
| `SECONDARY READING ONLY` markers | 928 |
| `LOCAL PRACTICE—VERIFY` markers | 1,453 |
| Source models | Gemini Neon High 31 companions; ChatGPT supplement AC32; OpenHands AI agent AC34–AC40 |

**Missing-reference conclusion:** inline citations exist in volume, but there is effectively **no reference apparatus**: no source URL, no pinpoint paragraph, no court/date/bench field, no retrieval date for 961/975 sections. A citation string is not a verifiable reference. AC32 is the sole exception and the model to copy (21 references, official URLs, scope notes) — and even AC32 covers only 14/25 sections.

### AC34–AC40 specifically

175 sections, 18,891 words (~108 words/section vs ~1,200 average elsewhere), **PA 7/175** (one S23 Punjabi summary each; titles PA, bodies English), **HI 0/175**, **references 0**, **case law 0** (by design, stated in `sourceGaps`), section references 351. Banner in `lib/academic-phases/ai-draft.ts` claims “Statute sections were checked against official BNS, BNSS and BSA Gazette texts” — unverifiable provenance, no Gazette edition/date/page recorded (audit P1, confirmed). Sampled statutory claims are mostly accurate and carefully hedged (see §Findings F9–F11 for the exceptions); the risk is parity + provenance + omission, not wholesale fabrication.

### Pilot RAG coverage of AC citations

- INSC: **9/66 unique** exact publishable hits (54/217 occurrences): 2025 INSC 32, 78, 162, 734, 751, 760,  909, 968, 974 — titles match the companions' case names on inspection. 57/66 unique INSC (163 occurrences) abstain: pre-2025, 2026, or quarantined — pilot is 2025 SC + PHHC only, so abstention means “no publishable evidence in pilot”, **not** “citation false”.
- SCC/AIR/SCR: **0 field hits** — pilot `citation` is SCR form for SC rows and null for PHHC rows; SCC citations cannot be exact-matched in this corpus at all. RAG therefore cannot verify ~1,112 SCC occurrences; topical FTS hits are not citation verification.
- Quarantine: exact query for the quarantined identifier cited in AC03 (2025 INSC 444) returned `abstain: unresolved_exact_identifier`, no title — fail-closed, leak 0. But AC03 S13/S15/S21–S24 build binding DNA-report rules on that authority; it must be verified from the official SC text outside the pilot, never via pilot snippets.
- Topical RAG smoke (Level B only): anticipatory bail BNSS 482, default bail BNSS 187, NDPS 52A/Bharat Aambale (2025 INSC 78 exact), quashing BNSS 528 all returned publishable B results; BSA 63 hash query returned only relaxed, off-point results — no RAG support for the s.63 propositions as stated.

## Per-companion table

Words = `content` only (AC32 PA body is separate). PA = sections with any Gurmukhi. Refs = structured references. SCC/INSC = occurrences.

| AC | CLPAV4 phase | Words | PA | HI | Refs | SCC | INSC |
|---|---|---|---|---|---|---|---|
| AC02 | 12 | 21,586 | 23/25 | 0/25 | 0 | 36 | 19 |
| AC03 | 13 | 20,548 | 20/25 | 0/25 | 0 | 14 | 7 |
| AC04 | 14 | 23,191 | 16/25 | 0/25 | 0 | 48 | 7 |
| AC05 | 15 | 26,730 | 24/25 | 0/25 | 0 | 70 | 0 |
| AC06 | 16 | 26,764 | 17/25 | 0/25 | 0 | 5 | 10 |
| AC07 | 17 | 25,895 | 25/25 | 0/25 | 0 | 65 | 25 |
| AC08 | 18 | 24,895 | 25/25 | 0/25 | 0 | 89 | 12 |
| AC09 | 19 | 23,383 | 13/25 | 0/25 | 0 | 22 | 3 |
| AC10 | 20 | 26,798 | 25/25 | 0/25 | 0 | 51 | 0 |
| AC11 | 21 | 26,511 | 25/25 | 0/25 | 0 | 0 | 0 |
| AC12 | 22 | 19,220 | 23/25 | 0/25 | 0 | 0 | 0 |
| AC13 | 23 | 25,221 | 25/25 | 0/25 | 0 | 0 | 0 |
| AC14 | 24 | 26,324 | 25/25 | 0/25 | 0 | 25 | 3 |
| AC15 | 25 | 29,985 | 23/25 | 0/25 | 0 | 0 | 0 |
| AC16 | 26 | 36,621 | 25/25 | 0/25 | 0 | 24 | 1 |
| AC17 | 27 | 34,691 | 25/25 | 0/25 | 0 | 6 | 6 |
| AC18 | 28 | 38,883 | 16/25 | 0/25 | 0 | 14 | 20 |
| AC19 | 29 | 39,383 | 24/25 | 0/25 | 0 | 65 | 0 |
| AC20 | 30 | 50,278 | 24/25 | 0/25 | 0 | 3 | 0 |
| AC21 | 2 | 45,475 | 25/25 | 0/25 | 0 | 21 | 9 |
| AC22 | 3 | 44,658 | 25/25 | 0/25 | 0 | 36 | 22 |
| AC23 | 4 | 42,026 | 25/25 | 0/25 | 0 | 64 | 31 |
| AC24 | 5 | 43,590 | 25/25 | 0/25 | 0 | 15 | 0 |
| AC25 | 6 | 50,749 | 25/25 | 0/25 | 0 | 21 | 1 |
| AC26 | 7 | 43,843 | 25/25 | 0/25 | 0 | 28 | 0 |
| AC27 | 8 | 44,663 | 25/25 | 0/25 | 0 | 28 | 2 |
| AC28 | 9 | 52,042 | 25/25 | 0/25 | 0 | 29 | 30 |
| AC29 | 10 | 50,002 | 25/25 | 0/25 | 0 | 79 | 0 |
| AC30 | 11 | 55,102 | 25/25 | 0/25 | 0 | 72 | 0 |
| AC31 | 31 | 67,834 | 25/25 | 0/25 | 0 | 143 | 3 |
| AC32 | 32 | 2,766 | 25/25 | 0/25 | 21 | 0 | 0 |
| AC33 | 33 | 50,992 | 25/25 | 0/25 | 0 | 37 | 6 |
| AC34 | 34 | 3,336 | 1/25 | 0/25 | 0 | 0 | 0 |
| AC35 | 35 | 2,770 | 1/25 | 0/25 | 0 | 0 | 0 |
| AC36 | 36 | 2,695 | 1/25 | 0/25 | 0 | 0 | 0 |
| AC37 | 37 | 2,737 | 1/25 | 0/25 | 0 | 0 | 0 |
| AC38 | 38 | 2,589 | 1/25 | 0/25 | 0 | 0 | 0 |
| AC39 | 39 | 2,469 | 1/25 | 0/25 | 0 | 0 | 0 |
| AC40 | 40 | 2,295 | 1/25 | 0/25 | 0 | 0 | 0 |

Group roll-up: AC02–AC10 PA-any 188/225, refs 0; AC11–AC20 PA 235/250, refs 0 (AC11/12/13/15 have case names with **no** SCC/INSC citation at all — unverifiable as cited); AC21–AC30 PA 250/250, refs 0; AC31–AC33 PA 75/75, refs 21 (all AC32); AC34–AC40 PA 7/175, refs 0. HI 0 in every group. Weakest PA parity outside AC34–40: AC09 13/25, AC04 16/25, AC18 16/25, AC06 17/25, AC03 20/25.

## Phases 46–65 inventory

All 20 are `Partially implemented` except Phase 55 `Blocked` (`lib/development-roadmap.ts`). Mapped content files contain **0 SCC / 0 INSC / 0 AIR citations** — no case-law claims to verify, but also no source attribution for statutory claims. Content is synthetic/fictional/draft-labelled in the main; acceptance (legal/language/owner) pending for every phase. Section-reference counts below are for mapped lib+component files (shared files counted in each phase they serve).

| Phase | Title (roadmap) | Status | Main content files | Sec. refs | Language note |
|---|---|---|---|---|---|
| 46 | Punjab legal updates and judgment intelligence | Partial | `lib/punjab-legal-updates.ts`, PunjabLegalUpdatesClient | 13 | EN/PA/HI fields 40/40/40, script-present |
| 47 | Personalised legal digests and order summaries | Partial | `lib/legal-digests-bilingual.ts` | 16 | 44/44/44 script-present |
| 48 | Punjabi-English legal assistance and statutory links | Partial | `lib/legal-digests-bilingual.ts` (shared with 47) | 13 | No distinct Phase-48 content module found |
| 49 | Owner editorial workflow and Punjab practice bulletin | Partial | `lib/punjab-practice-bulletin.ts` | 37 | 38/38/38 script-present |
| 50 | Criminal law topic hubs and source attribution | Partial | `lib/practice-hub-search.ts` | 100 | **HI: 21 English strings in `hi:` fields** (e.g. line 369) |
| 51 | Unified cross-academy search and knowledge links | Partial | `lib/practice-hub-search.ts`, `lib/global-search-index.ts` | 422 | Inherits Phase-50 HI defect |
| 52 | Punjabi/Hindi bilingual and audio accessibility | Partial | `lib/bilingual-audio-parity.ts`, ReadAloudButton | 0 | Audit tooling; parity claim itself unproven (see F12) |
| 53 | Legal-verification audit dashboard | Partial | `lib/verification-audit-queue.ts` | 2 | 15/15/15 script-present |
| 54 | Owner editorial review and four-part verification gate | Partial | `lib/verification-audit-queue.ts` (shared) | 2 | No distinct Phase-54 module; gate not operated (0 verified) |
| 55 | Controlled launch, observability and disaster recovery | **Blocked** | `lib/release-readiness-gate.ts` | 0 | Launch not authorised — correct |
| 56 | Intelligent legal drafting studio | Partial | `lib/drafting-studio.ts` | 8 | 27/27/27; fictional templates labelled |
| 57 | Digital advocate diary | Partial | `lib/advocate-diary.ts` | 11 | 15/15/15; synthetic schedules |
| 58 | FIR and charge-sheet intelligence | Partial | `lib/fir-evidence-analysis.ts` | 117 | **HI: 90/178 `hi:` strings are English** (e.g. line 360) |
| 59 | Evidence and contradiction analysis | Partial | `lib/fir-evidence-analysis.ts` (shared) | 114 | Inherits Phase-58 HI defect |
| 60 | Virtual courtroom simulator | Partial | `lib/courtroom-simulator.ts` | 27 | 114/114/114 script-present |
| 61 | Digital chamber management | Partial | `lib/chamber-workspace.ts` | 11 | EN 47 vs PA/HI 42 fields |
| 62 | Court procedure and document automation | Partial | `lib/court-workflows-alerts.ts` | 53 | EN 121 vs PA/HI 46 fields — large untranslated surface |
| 63 | Advanced legal tutor and verification | Partial | `lib/advanced-legal-tutor.ts` | 192 | **HI: 44/159 `hi:` strings are English** (e.g. line 536) |
| 64 | Professional courses and institutional plans | Partial | chamber + `lib/commercial/plans.ts`, pricing-copy | 11 | Synthetic tiers; no live payments — correct |
| 65 | Commercial readiness, privacy and quality assurance | Partial | `lib/release-readiness-gate.ts`, commercial/features | 0 | Gate holds; launch blocked — correct |

Sampled Phase 46–65 statutory claims (tutor crosswalks BNSS 482/438, 528/482, 250/227, 262/239, BSA 63/65B, 142–143/137–138, 148/145, 157/154; e-FIR BNSS 173 signature in 3 days; BNS 318, 111, 152 vs IPC 124A) were **correct** on inspection. The material defects are language parity (F12) and absence of references, not wrong section numbers in the sample.

## Findings (file / line / claim / evidence / severity / correction + source)

Severity: P1 = would mislead a practitioner or falsely claim parity/verification; P2 = material incompleteness/inconsistency; P3 = minor.

**F1 — P1 — AC08 Hasina Yasmin consortium + amounts wrong/incomplete.**
`lib/academic-phases/ac08-phase18.ts:162` (S16), `:202` (S24), `:197/:207` (S23/S25). Claim: parental/filial consortium per claimant continues alongside spousal; specimen awards loss of estate/funeral ₹19,500 (or ₹19,965 compounded) and “4 claimants × escalated unit rate” consortium. Evidence: *Hasina Yasmin v. National Insurance Co. Ltd.*, 2026 INSC 1344 (25 Nov 2026) holds Pranay Sethi ₹40,000 consortium is **spousal only**; children/siblings get loss of love and affection ₹15,000–40,000 each with **no** 10% escalation, pending matters only; estate/funeral are single family sums; escalation table is compounded by disposal-date band (31 Oct 2026–30 Oct 2029: estate/funeral ₹19,965, spousal consortium ₹53,240, total ₹93,170). Correction: rewrite S16/S22–S25 specimen arithmetic and consortium heads to the judgment table; delete per-claimant parental/filial consortium at the escalated unit rate. Sources: https://indiankanoon.org/doc/122048266/ ; https://tuxglegal.com/notes/hasina-yasmin-conventional-heads.html

**F2 — P1 — AC04 Parvinder Singh proposition inverted/misleading.**
`lib/academic-phases/ac04-phase14.ts:66` (S01), `:176` (S23). Claim: “a proceeding initiated under the CrPC must reach its conclusion under the CrPC, and an inquiry commences when the court takes cognizance.” Evidence: *Parvinder Singh v. Directorate of Enforcement*, 2026 INSC 519 (19 May 2026) — PMLA complaint filed 24 Jun 2024 (pre-BNSS), cognizance 2 Jul 2024 (post-BNSS): BNSS s.223(1) hearing **applies**, cognizance without hearing void ab initio; mere filing/numbering is not an “inquiry” under s.531(2)(a)/2(1)(k). Correction: state the operative rule (cognizance-stage safeguard applies where inquiry had not commenced before 1 Jul 2024), not a blanket CrPC-continuation rule. Sources: https://judgments.lawcurb.in/judgements/parvinder-singh-vs-directorate-of-enforcement-2026-insc-519 ; https://www.legal500.com/intelligence/india/government-public-sector/section-223-bnss-applies-even-to-pre-bnss-pmla-complaints-where-cognizance-is-taken-post-bnss;-hearing-before-taking-cognizance-mandatory-supreme-court

**F3 — P1 — AC04/AC07 Pune Bar Association overstatement by omission.**
`ac04-phase14.ts:106` (S09), `:171/:176/:181` (S22–S24); `ac07-phase17.ts:127` (S10). Claim: s.63(4) BSA + Schedule “upheld”, dual-part hash/expert certificate mandatory, objection script treats Part B expert certification as settled. Evidence: *Pune Bar Association v. Union of India*, W.P.(C) 599/2026, order 22 May 2026 (2026 LiveLaw (SC) 551): petition **not admitted, no notice to Union**, manifest-arbitrariness challenge rejected, but who may sign Part B (s.79A IT Act notified examiner vs any expert) **expressly kept open**; Madras HC view not binding precedent. Correction: add the not-admitted/open-question qualifiers wherever the case is used to compel a Part B signatory. Sources: https://www.livelaw.in/top-stories/supreme-court-rejects-challenge-to-s634-bsa-mandating-hash-value-disclosure-for-electronic-evidence-535950 ; https://www.verdictum.in/pdf_upload/2026/05/28/pune-bar-association-1778412.pdf

**F4 — P1 — Missing references / parity (quantified above).**
38/39 companions, 961/975 sections: no structured reference, no URL, no pinpoint. HI 0/975; AC34–AC40 PA 7/175 with English bodies in PA mode and no fallback label (audit P1 confirmed); AC09 PA 13/25, AC04/AC18 16/25. Correction: AC32-style `references[]` per section (official source + pinpoint + retrieval date) before any “checked/verified” wording; PA fallback label now, PA/HI translation + named sign-off before parity claims. Source: registry extraction in this lane; `lib/academic-phases/ai-draft.ts` banner.

**F5 — P2 — Wrong dates for 2026 authorities.**
(a) `ac06-phase16.ts:151/:186/:206` (S14/S21/S25): *Anil Daima v. State of Rajasthan*, 2026 INSC 72 “decided 16 October 2026” — actual **19 Jan 2026**; proposition (s.17A PC Act does not shield bribe demand) correct. Source: https://indiankanoon.org/doc/20311301/
(b) `ac02-phase12.ts:145/:175` (S17/S23): *R. Manimaran v. State of Tamil Nadu*, 2026 INSC 946 “Sept 2026” — actual **24 Aug 2026**; proposition (s.63 NDPS confiscation is trial court's, DDC cannot dispose without court permission) correct in substance. Also “Bishwajit/Biswajit Dey” spelling varies; pilot title is BISHWAJIT DEY, 2025 INSC 32 exact RAG hit. Source: https://www.supremecourtcases.com/r-manimaran-v-state-of-tamil-nadu/
(c) *CBI v. Baljeet Singh*, 2026 INSC 221 (AC06 S13/S21) checked: proposition correct (s.7 PC Act conviction survives conspiracy failure), 10 Mar 2026. Source: https://indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com/data/pdf/year=2026/english/2026_3_415_431_EN.pdf

**F6 — P2 — Correspondence errors in crosswalks.**
(a) `ac25-phase06.ts` S13: BSA 159 = old IEA 157 — wrong: BSA 159 = IEA 156 (questions tending to corroborate), BSA **160** = IEA 157 (former statements). AC03/AC05 state 160 correctly; AC25 contradicts them.
(b) `ac22-phase03.ts:138` (S11): BSA 142 formerly IEA 138 — wrong: BSA 142 = IEA 137 (examination definitions), BSA **143** = IEA 138 (order of examinations). Tutor Phase 63 states this correctly.
(c) `ac25-phase06.ts:102` (S03): “Section 126 BNSS / old Section 107/151 CrPC” conflates security proceedings (CrPC 107 → BNSS 126) with preventive arrest (CrPC 151 → BNSS **170**).
(d) `ac16-phase26.ts` S13: passport impounding first mapped CrPC 104 → BNSS 107, then self-corrected in the same paragraph (BNSS 107 is new proceeds-of-crime attachment; impounding is BNSS 109). The wrong first statement must be deleted, not merely annotated — a reader skimming the specimen will cite s.107.
Sources: BSA text via https://ajinkyainnovations.com/tag/bsa-2023/ and https://constitutionofindia.in/chapter-10-of-the-bharatiya-sakshya-adhiniyam/ ; BNSS 107 text https://indiankanoon.org/doc/105332178/

**F7 — P2 — AC03 reliance on pilot-quarantined authority.**
`ac03-phase13.ts:119/:129/:159/:164/:174` (S13/S15/S21–S24): binding DNA rules built on 2025 INSC 444. Pilot RAG abstains (quarantined, leak 0 — correct behaviour). Correction: verify from official SC judgment text outside pilot; do not present pilot/RAG as support; record pinpoint paragraphs. (No quarantined title/snippet reproduced here beyond the citation already in the companion.)

**F8 — P2 — Default-bail threshold wording.**
`ac40-phase40.ts` S06 and AC02 S06 variants: “90 days where punishable with death, life or ten years or more.” BNSS s.187(3)(i) is death / life / imprisonment **not less than ten years**; “ten years or more” misclassifies offences with maximum ≥10 but minimum <10. Correction: use statutory wording + computation authority. AC02 staggered-custody 15 days in first 40/60 days otherwise correct.

**F9 — P2 — AC35 map/complaint-bar omissions.**
AC35 S02 omits BNS 242–245, 265, 266, 268, 270, 271 from the chapter map; S16 summarises BNSS 215(1)(b) as “sections 229 to 233 and others” without 236, 237, 242–248, 267 and omits 215(1)(b)(ii) document offences (BNS 336(1), 340(2), 342) and the conspiracy limb. A threshold cognizance check built on S16 alone will miss cases. Correction: full s.215 list. Source: BNSS 215 text https://www.vakilat.io/law/bnss-to-crpc/215
Checked correct in AC35: s.215(1)(a) BNS 206–223 excluding 209; BNSS 379/380/383 route; BNS 229(1) 7 years + ₹10,000; BNS 267/269.

**F10 — P2 — Cross-reference / remedy omissions in AC38/AC40.**
AC40 S15: private defence “See AC32” — AC32 is accessible/electronic practice, not private defence. AC38 S22: victim Rani “how Rani may be heard” routed via s.415 BNSS (convicted person's appeal) without BNSS **413 proviso** victim appeal (acquittal / lesser offence / inadequate compensation). Correction: fix cross-ref; add s.413 proviso + limitation.

**F11 — P3 — AC34–AC40 sampled claims otherwise sound.**
Read in full; spot-verified against bare-Act text: BNS 3(5)–3(8), 45–62, 189–191, 194; BNSS 217(3) conspiracy consent (source https://indiankanoon.org/doc/25081451/), 242/246 joinder, 250/262 discharge 60 days + 251/263 charge 60 days, 272/279 30-day complainant absence, 283/285 summary trial (₹20,000 / 3 months), 289–295 plea bargaining (30-day application, fractions), 359 compounding, 401 probation, 94–107/185–186 search/seizure/attachment (14-day show cause, rateable distribution), 395/396 compensation, 466–468 concurrency/set-off, 472 mercy 30 days, 473–477 remission/commutation, BNS 351–353/356 defamation/intimidation + BNSS 222/514 limitation. No material section-number error found in this sample; defects are F4/F9/F10 + thinness (~108 words/section cannot carry the stated learning outcomes) + no case law.

**F12 — P1/P2 — Phase 46–65 language parity false fields.**
`lib/fir-evidence-analysis.ts:360` ff.: 90/178 `hi:` strings English (Phases 58–59). `lib/advanced-legal-tutor.ts:536` ff.: 44/159 `hi:` English (Phase 63). `lib/practice-hub-search.ts:369` ff.: 21 `hi:` English (Phases 50–51). `lib/court-workflows-alerts.ts`: EN 121 vs PA/HI 46 fields (Phase 62); `lib/chamber-workspace.ts` EN 47 vs PA/HI 42 (61/64). Phase 52's parity tooling coexists with these defects — script-presence audit must run over `hi:`/`pa:` field values, not just key parity. Correction: translate or label English fallback honestly (as AC HI fallback does); do not claim EN/PA/HI parity for 50/51/58/59/62/63 until field-level script audit is 0.

**F13 — P2 — Citation-collision hygiene (no fabrication found in sample, but unverifiable bulk).**
Same-citation/multiple-name extraction produced 23 collisions, all explained on context read as short-form/party-order variants (e.g. (2020) 7 SCC 1 Arjun Panditrao Khotkar; (1977) 4 SCC 39 State of Bihar v. Ramesh Singh; (2019) 16 SCC 547 Dipakbhai Patel — each correctly named in situ). No SCC volume/page sanity outliers. That is **not** verification: 480 unique SCC + 66 INSC + 92 SCC OnLine citations remain unchecked against primary texts, 928 `SECONDARY READING ONLY` markers notwithstanding. AC11/12/13/15 cite cases by name with no reporter citation at all.

## Recommended order

1. Fix F1/F2/F3 propositions + F5 dates + F6 correspondences (content edits by owner-approved lane; not done here).
2. PA fallback label for AC34–AC40; field-level HI/PA script audit gate for Phases 50/51/58/59/62/63 (F12).
3. AC32-style structured references with pinpoints, companion by companion, starting AC08/AC04/AC03/AC06 (2026-authority-heavy); RAG exact-match only as a finding aid, Level B ≠ verified.
4. Human legal + PA/HI language sign-off per companion before any verified/parity claim. Verified education remains **0**.

## Limitations

AC02–AC33 (1.14M words) sampled systematically as above, not read line-by-line; local Sangrur/Sunam practice claims (1,453 markers) not field-verified; PHHC/local circulars, fees, rosters unverified. Pilot RAG covers 2025 SC + PHHC Level B only. Web checks used search-result reproductions of court/Act text; certified copies not obtained.
