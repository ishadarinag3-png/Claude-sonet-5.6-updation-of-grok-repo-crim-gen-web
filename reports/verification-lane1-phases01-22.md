# Verification Lane 1 — Phases 01–22 (CLPAV4 merge branch)

Branch `monkey/repo3-extra-merge`, head `c477a24` (audit report read was at `a1670a2`; head has since advanced — counts below are from `c477a24` working tree). Read first: `AGENTS.md`, `reports/AUDIT-AFTER-REPO3-MERGE-2026-12-27.md`.
Standing limits honoured: no deploy/push/payments/paid spend/deletion/CAPTCHA/Vaquill; no content edited (this register only, uncommitted). **RAG-checked ≠ human legally verified. Verified education remains 0** — no human sign-off exists for any item below. All companion/panel content is labelled draft/verification-pending in-repo except the wording issue at F1.

## Mapping used (state of inventory)

Education content was mapped to CLPAV4 phases as follows. This is the lane's stated mapping; other lanes must not double-count the shared files.

| Phase | Academic companion | Panel / course / other education file attributed here |
|---|---|---|
| 01 | `lib/academic-phases/ac01-phase01.ts` | — (platform phase; companion is foundations) |
| 02 | `ac21-phase02.ts` | — |
| 03 | `ac22-phase03.ts` | `lib/curriculum-phase03.ts` (Modules 05–10, 6 courses/10 lessons) + `lib/legal-data.ts` (Modules 00–04, 5 courses/5 lessons, glossary/transition rows) — canonical-curriculum files; their subject matter spans later phases but they are counted once, here |
| 04 | `ac23-phase04.ts` | — |
| 05 | `ac24-phase05.ts` | `lib/punjab-criminal-laws.ts` (6 Punjab-law entries) |
| 06 | `ac25-phase06.ts` | `lib/statutory-comparison.ts` (8 bidirectional mappings; audit tracks this engine under Phase 41 — counted here as Phase 06 law-comparison education, flag for lane de-duplication) |
| 07 | `ac26-phase07.ts` | `lib/phase07/precedent-data.ts` (sample precedents) |
| 08 | `ac27-phase08.ts` | — |
| 09 | `ac28-phase09.ts` | — |
| 10 | `ac29-phase10.ts` | — |
| 11 | `ac30-phase11.ts` | `lib/phase11-complaint-to-police-report.ts` |
| 12 | `ac02-phase12.ts` | `lib/phase12-custody-bail-court-offices.ts` |
| 13 | `ac03-phase13.ts` | `lib/phase13-medical-forensic-records.ts` |
| 14 | `ac04-phase14.ts` | `lib/phase14-exhibits-electronic-evidence.ts` |
| 15 | `ac05-phase15.ts` | `lib/phase15-trial-advocacy.ts` |
| 16 | `ac06-phase16.ts` | `lib/phase16-vigilance-ndps-arms.ts` |
| 17 | `ac07-phase17.ts` | `lib/phase17-matrimonial-protective-remedies.ts` |
| 18 | `ac08-phase18.ts` | `lib/phase18-motor-accidents-mact.ts` + `lib/phase18-practice-supplement.ts` |
| 19 | `ac09-phase19.ts` | `lib/phase19-punjab-special-cyber-financial.ts` |
| 20 | `ac10-phase20.ts` | Advanced Practice ADV20.01–20.10 (`lib/advanced-practice/catalogue.ts` + lesson-bodies) — inventoried, title/sample-screened only, not in regex counts |
| 21 | `ac11-phase21.ts` | ADV21.01–21.10 — same caveat |
| 22 | `ac12-phase22.ts` | ADV22.01–22.10 — same caveat |

Companions are 25 sections each (AC01 in chapter form). Panels 11–19 have 6–9 stages, a statutory crosswalk (4–9 rows), and 5–6 assessment questions each.

## Method and honest denominators

Volume is huge (≈11,000 section-references and ≈1,800 reporter-citation references by regex across the mapped files, EN/PA/HI triplicates included), so checking was systematic-sample, not exhaustive human verification:

1. **Every citation/section reference extracted** by regex per phase (distinct Act+section and distinct reporter citations in the table). These were machine-screened for correspondence-pair consistency: 147 distinct new↔old pairs (232 occurrences) extracted across the lane (e.g. BNSS 187↔CrPC 167, BSA 63↔IEA 65B) and read against known correspondences; trap pairs (BNSS 482 anticipatory bail vs CrPC 482 quashing→BNSS 528; BNSS 311 record vs CrPC 311 recall→BNSS 348; BNSS 438 revision vs CrPC 438) specifically checked — content handles all three traps correctly.
2. **Every distinct INSC citation (81) exact-checked against the judgment-pilot RAG** (`search_v2_relaxed.py`, DB `pilot-search-v2-full.sqlite`, Level B publishable only, quarantine fail-closed in the CLI; no Level D surfaced — quarantine leak 0 in this lane). 11 resolved exact, 70 abstained `unresolved_exact_identifier`. Abstention mostly reflects corpus scope (2025 SC/PHHC, Level B 10,508) — pre-2023 and 2026 judgments are largely absent — and is **not** evidence of fabrication. One topical RAG query per phase also run; results were weakly relevant and are **not** counted as support for any specific claim.
3. **Structured rows read in full**: all panel crosswalks 11–19 (57 rows), the 8 statutory-comparison mappings, Punjab-law entries, and panel assessment keys for 18/19. All section correspondences in these rows are correct on the checks made (see spot list below).
4. **Claim sample per phase**: section titles + targeted numeric claims (limitation periods, NDPS thresholds, MACT amounts, default-bail 60/90, commencement notifications S.O. 848/849/850(E), Act Nos. 45/46/47) read and checked; primary/web verification for the items listed under "Primary-checked".
5. **Not done**: line-by-line verification of companion prose (550 sections), PA/HI parity of legal meaning, locality (Sangrur/Sunam desk) claims, PHHC/RCR citations, SCC/AIR citations beyond famous-case recognition in sample. Those remain unverified.

"Claims checked" in the table = distinct Act+section refs + distinct reporter citations extracted and screened as in (1)–(2). It is a screening denominator, not a verified count. "Still unverified" = distinct citations not exact-resolved in RAG; in truth **all** content remains human-unverified (verified education = 0).

## Per-phase table

| Ph | Distinct sec. refs screened | Distinct citations screened | Claims checked (sum) | RAG-supported (exact INSC resolved / distinct INSC) | Primary/web-checked (sample) | Mistakes flagged | Still unverified (citations not RAG-resolved) |
|---|---|---|---|---|---|---|---|
| 01 | 37 | 0 | 37 | 0/0 | commencement/transition framework | 0 | 0 |
| 02 | 156 | 20 | 176 | 0/2 | BNSS 173(3)/(4), 175(3) structure | 0 | 20 |
| 03 | 455 | 151 | 606 | 8/45 | Parvinder Singh 2026 INSC 519; Sanjabij Tari 2025 INSC 1158 (RAG); BSA 61/62/63 mapping; BNSS 497/503 | 1 (F1 wording, shared) | 143 |
| 04 | 71 | 27 | 98 | 1/6 | BNSS 35(7) <3 yrs/infirm/60+; ss.51–53, 58 | 0 | 26 |
| 05 | 100 | 19 | 119 | 0/0 | BSA 61 newly introduced (not 65A/65B); Punjab Excise s.61/78(2) as labelled pending | 0 | 19 |
| 06 | 228 | 25 | 253 | 0/0 | 8 statutory mappings (302→103, 415-420→318, 111/112, 124A repealed, 438→482, 154→173, IEA 25-27→BSA 23, 65B→63) | 0 | 25 |
| 07 | 249 | 31 | 280 | 4/10 | Satender Kumar Antil 2026 INSC 115 (15 Jan 2026, s.35 notice rule); BNS 106(2) not in force | 0 | 27 |
| 08 | 186 | 23 | 209 | 0/2 | BNS 303/304/308/309-313/314-316/317/318/324-326/335-344/61 headings; BNSS 262 discharge, 349, 359 | 0 | 23 |
| 09 | 112 | 30 | 142 | 0/7 | JJ Act s.12 exceptions, s.94 age; POCSO ss.24-26/33 headings | 0 | 30 |
| 10 | 145 | 36 | 181 | 0/0 | BNSS 125-130/148-152/164/167/170 mapping vs CrPC 106-151 | 0 | 36 |
| 11 | 82 | 50 | 132 | 0/0 | Panel crosswalk 5 rows: 173↔154, 174↔155, 105+176(3) new, 192↔172, 124A repealed/152 | 0 | 50 |
| 12 | 144 | 21 | 165 | 2/7 | Panel crosswalk 7 rows; BNSS 187 60/90 + staggered custody; Bishwajit Dey/Denash/Manimaran | 2 minor (F2, F3) | 19 |
| 13 | 91 | 11 | 102 | 0/1 | Panel crosswalk 4 rows (mostly number-free by design); BSA 63↔65B | 0 | 11 |
| 14 | 184 | 21 | 205 | 0/3 | Panel crosswalk 5 rows; BSA 61/62/63 + Schedule hash/dual signatory; S.O. 849(E) BSA | 0 | 21 |
| 15 | 236 | 51 | 287 | 0/0 | Panel crosswalk 7 rows: BSA 148↔145, BNSS 352↔314, 250-251↔227-228, 254/265, 258/392/393/401, 250(1) 60-day discharge | 0 | 51 |
| 16 | 130 | 5 | 135 | 1/3 | Panel crosswalk 8 rows (Arms 3/39, NDPS 37/52A, PC 17A/8/13(1)(d)); NDPS thresholds table | 1 minor (F4) | 4 |
| 17 | 112 | 53 | 165 | 2/9 | Panel crosswalk 9 rows (PWDVA 18-20, BNSS 528, BNS 85-86, BNSS 144, BSA 117-118, BNS 80); BNSS 514 limitation; Rupali Devi BNSS 199 | 1 minor (F5) | 51 |
| 18 | 106 | 59 | 165 | 0/2 | Panel crosswalk 6 rows (BNS 281/106/125, BNSS 497, MV 159/164); MV 164 ₹5L/₹2.5L; Hasina Yasmin 2026 INSC 1344 conventional heads | 1 material wording (F1) | 59 |
| 19 | 116 | 19 | 135 | 0/1 | Panel crosswalk 6 rows (BNSS 94/106/107, BSA 63, BNS 318, IT 66A struck down); BNSS 107 SP approval | 1 material wording (F1) | 19 |
| 20 | 157 | 52 | 209 | 0/0 | BNSS 413-435 appeals, 415 forum, 416/417 bars, 430 suspension, 438-445 revision, 528; limitation 30/60/90 sample | 0 | 52 |
| 21 | 238 | 0 | 238 | 0/0 | BNSS Ch.II ss.6-20, sentencing 22-25, conferral 26-29, committal 232 headings | 0 | 0 |
| 22 | 115 | 0 | 115 | 0/0 | Correspondence pairs incl. BNSS 63-73 summons, 84/85 proclamation, 223/230/232/335/337/351/392/403/404/461/489/491/497/498; BNS 206-223, 238 | 0 | 0 |

Totals: 3,450 distinct section refs + 704 distinct citations screened (phase sums; shared citations counted per phase). RAG exact INSC: 11/81 distinct resolved, all Level B. Primary/web sample checks: ~40 discrete claims (listed in table + findings). Mistakes flagged: 6 (1 material wording class affecting 3 phases, 5 minor). **No material statutory-mapping or fabricated-citation error was found in the screened sample** — that is a sample result, not a clean bill for the unscreened prose.

## Findings (fix lane; no edits made here)

### F1 — MATERIAL (wording honesty): "Gazette verified" / "verified against Gazette" labels vs verified education = 0
- Where: `lib/phase18-motor-accidents-mact.ts` (e.g. lines 196, 220, 232, 374, 566, 919: "Sec. 281 BNS 2023 (Gazette verified)"), `lib/phase19-punjab-special-cyber-financial.ts` (lines 196, 208, 220, 232, …), and 162 total occurrences of "Gazette verified / verified against / Verified against" across phase18/19 panels, `lib/legal-data.ts`, `lib/curriculum-phase03.ts`.
- Evidence: audit report + standing record — verified phases 0/65, verified education 0, no human sign-off; panels 11–17 correctly say "pending Sole-Owner legal review", panels 18/19 do not. The underlying section numbers checked are correct; the label overclaims the verification status and will read to learners as legally verified.
- Correct position: relabel to e.g. "section number checked against Gazette text in draft; legal verification pending" until named human sign-off. Source: `reports/AUDIT-AFTER-REPO3-MERGE-2026-12-27.md` (verified education 0).

### F2 — Minor: Bishwajit Dey decision date
- Where: `lib/academic-phases/ac02-phase12.ts:145,175` — "2025 INSC 32 (decided 07.01.2025)".
- Evidence: RAG exact hit (Level B): BISHWAJIT DEY v. STATE OF ASSAM, 2025 INSC 32, [2025] 1 S.C.R. 281, decision_date **2025-01-06**. Proposition (four-scenario superdari framework, ss.497/503 BNSS + s.51 NDPS) is supported.
- Correct: 06.01.2025 (verify against SCR before fixing; RAG is Level B, not Level A).

### F3 — Minor: R. Manimaran month
- Where: `ac02-phase12.ts:145,175` — "2026 INSC 946 (Sept 2026)".
- Evidence: web primary-adjacent reports: R. Manimaran v. State of Tamil Nadu, 2026 INSC 946, decided **24 August 2026** (Pardiwala & Vinod Chandran JJ); proposition (s.63 NDPS confiscation is trial court's, DDC cannot dispose independently) matches content. Denash v. State of Tamil Nadu, 2025 INSC 1258 (27 Oct 2025) proposition also matches.
- Correct: August 2026.

### F4 — Minor: NDPS small-quantity boundary stated as "≤ threshold"
- Where: `lib/academic-phases/ac06-phase16.ts:101` — "Small Quantity: Strictly less than or equal to the notified small-quantity threshold (note… s.2(xxiiia) says 'lesser than', while judicial practice… treat up to the notified threshold as small…)". The commercial boundary in the same section (exactly 250 g heroin = intermediate, not commercial) is correctly reasoned from s.2(viia) "greater than" and is supported by case law found (e.g. Abdul Razak Shah, Gauhati HC 2024, exactly 250 g = intermediate).
- Risk: the two boundaries are treated asymmetrically without a cited authority for the small-quantity side; exactly-at-threshold small-quantity classification should be flagged as arguable, not settled, or authority cited. Threshold table itself (heroin 5/250 g, opium 25 g/2.5 kg, poppy straw 1/50 kg, charas 100 g/1 kg, ganja 1/20 kg, cocaine 2/100 g, tramadol 5/250 g, alprazolam 5/100 g, codeine 10 g/1 kg, methamphetamine 2/50 g) matches notified quantities on sample check.
- Correct position: cite authority or qualify. Source: NDPS Act s.2(viia)/(xxiiia) text as quoted in content itself.

### F5 — Minor: Phase 17 assessment prompt conflates venue provisions
- Where: `lib/academic-phases/ac07-phase17.ts:202` (S25 Problem 1) asks jurisdiction "under Rupali Devi and Section 201(4) BNSS". Body text (line 107) correctly separates Rupali Devi venue (BNSS 199 / CrPC 179) from criminal-breach-of-trust venue (BNSS 201(4) / CrPC 181(4)). Prompt as written merges them; model answer should be checked by fix lane.

### F6 — Gap (not a mistake): Phase 13 panel avoids section numbers
- `lib/phase13-medical-forensic-records.ts` crosswalk/stages describe BNSS/BSA provisions "in words, pending" (only BSA 63↔IEA 65B numbered). Honest, but learners get no locators for MLR/post-mortem/inquest (cf. BNSS 194-196) or expert evidence (BSA 39). Recorded as still-unverified/incomplete, not error.

## Primary-checked correct (sample, with source type)

- Commencement: BNS/BNSS/BSA in force 01.07.2024; Act Nos. 45/46/47 of 2023; S.O. 850(E) BNS (except s.106(2)), 848(E) BNSS, 849(E) BSA, all 23.02.2024 — content correct wherever sampled (web, MHA notification summaries).
- BNSS 187: 90 days (death/life/≥10 yrs) / 60 days (other), police custody 15 days in whole or parts within first 60/40 days — panel 11/12 correct (web bare-act text).
- BSA 61 new / 62↔IEA 65A / 63↔IEA 65B + Schedule Part A/B, hash, dual signatory — curriculum/legal-data/panel 14/19 correct (web corresponding-section table).
- Parvinder Singh v. Directorate of Enforcement, 2026 INSC 519 (19.05.2026): s.223(1) proviso hearing mandatory where cognizance post-01.07.2024, s.531(2)(a) does not save ministerial numbering — content correct (web judgment reports). RAG abstained (2026, outside corpus).
- Satender Kumar Antil, 2026 INSC 115 (15.01.2026): s.35(3) notice is rule for ≤7-yr offences — content correct (web judgment text).
- Hasina Yasmin v. National Insurance, 2026 INSC 1344 (25.11.2026): Pranay Sethi conventional heads escalate 10%/3 yrs by date of disposal; AC08 already incorporates this cautiously with verification flag — no correction needed beyond F1-style labelling (web reports).
- Denash 2025 INSC 1258 / Manimaran 2026 INSC 946 / Bishwajit Dey 2025 INSC 32 NDPS-vehicle propositions — correct (RAG exact for Bishwajit; web for Denash/Manimaran).
- Sanjabij Tari, 2025 INSC 1158 — RAG exact Level B hit, title matches content's NI Act s.223-proviso use.

## Still unverified (explicit)

- All 550 companion sections' prose beyond sampled claims; all PA/HI legal-meaning parity; locality/desk/register claims (LOCAL PRACTICE—VERIFY markers remain load-bearing); PHHC/RCR/SCC-OnLine citations; 70/81 distinct INSC citations not in RAG corpus; ADV20–22 lesson bodies beyond title/sample screen; assessment model answers in companions (20 Qs × most phases) beyond panel keys sampled.
- RAG topical results were not used as claim support. Level A remains 0; nothing here upgrades any item to human legally verified.
