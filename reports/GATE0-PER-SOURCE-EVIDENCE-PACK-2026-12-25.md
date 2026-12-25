# Gate 0 Per-Source Evidence Pack — Checklist for Sim

**Date:** 25 December 2026 (IST) · **Canonical base:** `de62c3e` ·
**Branch:** `monkey/gate0-evidence` · **Priority:** Sim legal
register / Gate 0 first · **Status:** checklist only, unfilled

> This pack is **not legal advice**. It organises evidence capture,
> counsel questions and Sim's tasks from
> `reports/GATE0-LEGAL-REGISTER-TEMPLATE-2026-12-25.md`. It makes no
> legal conclusion, grants no permission and records no decision.
> No source is cleared by this pack, and Gate 0 remains open.

## Honest status (unchanged)

- Gate 0 blocks bulk judgment ingestion, commercial use of the pilot
  corpus and paid launch. Launch gates closed: **0/12**.
- Verified phases: **0/65 = 0%**. **Level A remains 0.**
- Content counted separately: live pilot Level B 10,731 / Level D 216;
  V2-full Level B 10,508 / Level D 439; in-app sample/draft 25.
  Pilot not integrated into the app.
- Privacy: 50/50 hold-out IDs in v2 quarantine Level D, quarantine
  leak 0, none cleared; human/legal review required.
- Payments and external AI remain OFF. Firestore rules undeployed.
- Every source status below is copied unchanged from the Gate 0
  template / source registers. Filling this pack does not upgrade
  any status; only counsel sign-off plus owner/Sim sign-off in the
  template (Sections G–I) can do that.

## Evidence capture protocol

For each source, Sim creates one evidence folder named by source ID
(e.g. `G0-SRC-001/`) in the location Babbu approves: TBD. For every
captured item record all of:

- Evidence ID (e.g. `G0-SRC-001-E1`): TBD
- Document/page title: TBD
- Exact URL captured: TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- Capture method (saved page / PDF / screenshot): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD

Rules for capture:

1. A bare URL is not evidence. Save the page/document and hash it;
   terms pages change, and the capture date is part of the evidence.
2. Manual capture of public terms/policy pages only. CAPTCHA must never be bypassed; authentication, paywalls, access restrictions
   and rate limits must never be bypassed to obtain evidence either.
3. No bulk downloading of judgments for evidence purposes. Evidence
   is terms, licences, policies and correspondence — not corpus.
4. Quote stated conditions verbatim; do not paraphrase a permission
   into existence. If a page is silent on commercial reuse, record
   "silent — counsel question", never "permitted".
5. Correspondence (permission requests/replies) is filed with dates
   and hashes; no outreach to any court/publisher without a Babbu
   owner decision recorded first: TBD.
6. One source per folder and per checklist. Courts/tribunals with
   different terms get separate rows (split G0-SRC-006/007 first).
7. Re-capture triggers: terms change, new use (search → RAG → AI
   summaries → translations), new court/jurisdiction, takedown or
   redaction request, counsel condition expiry, 12 months.

## Master evidence tracker

Pack status vocabulary: `Not started` · `Capturing` ·
`Ready for counsel` · `With counsel` · `Blocked` ·
`Not applicable (reason recorded)`. Blank = incomplete.

| ID | Source | Starting status (unchanged) | Pack status | Sim next action | Counsel questions |
|---|---|---|---|---|---|

| G0-SRC-001 | Supreme Court of India / DigiSCR | Blocked pending terms/reuse review | Not started | Capture terms + reuse pages; record exact URLs and dates | 2 below |
| G0-SRC-002 | Punjab & Haryana High Court | Blocked pending terms/reuse review | Not started | Capture terms + reuse pages; record exact URLs and dates | 2 below |
| G0-SRC-003 | eCourts Judgment Search / Services | Blocked — official/licensed/manual channel only | Not started | Capture terms/access-condition pages manually; never bypass CAPTCHA, authentication or rate limits to obtain evidence | 2 below |
| G0-SRC-004 | India Code | Blocked pending reuse review | Not started | Capture reuse policy pages; note Act/amendment coverage statements | 2 below |
| G0-SRC-005 | NJDG | Blocked pending terms review | Not started | Capture terms pages; record what data classes are offered (no bulk download for evidence) | 1 below |
| G0-SRC-006 | Other High Courts (Delhi/Allahabad/Bombay/Rajasthan/HP/etc.) | Deferred | Not started | No capture while Deferred; when Babbu activates a court, split into its own G0-SRC row first | 1 below |
| G0-SRC-007 | Tribunals/commissions (NGT, consumer, NCLT/NCLAT) | Deferred | Not started | No capture while Deferred; split per tribunal before any evidence work | 1 below |
| G0-SRC-008 | vanga/Dattam SC+HC compilation | CC-BY-4.0 stated; underlying-rights position for counsel | Not started | Capture licence + documentation pages; hash them | 2 below |
| G0-SRC-009 | Vaquill | Prohibited for this product | Not started | Confirm prohibition entry stays in register; flag any accidental reference in code/data lineage | 1 below |
| G0-SRC-010 | NyayaShastra | Rights/provenance unverified; not a primary source | Not started | Keep unverified flag; do not use to fill coverage gaps | 1 below |
| G0-SRC-011 | SCC Online / Manupatra / Law Finder | Proprietary editorial material; never copy | Not started | Maintain never-copy entry; start independence log format for future editorial work (blank) | 1 below |
| G0-SRC-012 | TBD (new source) | Not started | Not started | No work until a source is named; never merge a new source into an existing row with different terms | 1 below |

## Per-source evidence checklists

Copy of the capture fields per source; source-specific evidence,
counsel questions and Sim tasks follow each heading. All fields TBD
until Sim fills them with hashed evidence.


### G0-SRC-001 — Supreme Court of India / DigiSCR

- Intended use: Priority 1 judgments
- Starting status (unchanged): Blocked pending terms/reuse review
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Official terms of use / reuse policy for judgment PDFs and DigiSCR — location TBD · SHA-256 TBD
- [ ] Any bulk/API/licence channel statement and its conditions — location TBD · SHA-256 TBD
- [ ] Attribution wording required, if stated — location TBD · SHA-256 TBD
- [ ] Privacy/anonymisation notices for sensitive matters — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] Does the stated position permit commercial reproduction, indexing, RAG and AI summaries, or is written permission required? Answer/evidence: TBD
- [ ] What is the official-copy route for Level A matching, and may matched copies be stored and hashed? Answer/evidence: TBD

Sim tasks (this source):

- [ ] Capture terms + reuse pages; record exact URLs and dates
- [ ] Note whether a permission/licence contact is published (name/office only, no outreach without Babbu decision)


### G0-SRC-002 — Punjab & Haryana High Court

- Intended use: Priority 1 judgments
- Starting status (unchanged): Blocked pending terms/reuse review
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Official terms of use / reuse policy for judgments/orders — location TBD · SHA-256 TBD
- [ ] Any bulk/API/licence channel statement and its conditions — location TBD · SHA-256 TBD
- [ ] Attribution wording required, if stated — location TBD · SHA-256 TBD
- [ ] Anonymisation / non-publication practice notices — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] Does the stated position permit commercial reproduction, indexing, RAG and AI summaries, or is written permission required? Answer/evidence: TBD
- [ ] District-court (Punjab) material: separate source row needed, or covered by the same terms? Answer/evidence: TBD

Sim tasks (this source):

- [ ] Capture terms + reuse pages; record exact URLs and dates
- [ ] Flag Punjab district-court coverage question for counsel (new row G0-SRC-012 candidate, not assumed covered)


### G0-SRC-003 — eCourts Judgment Search / Services

- Intended use: Discovery / judgments
- Starting status (unchanged): Blocked — official/licensed/manual channel only
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Terms of use for Judgment Search / eCourts Services — location TBD · SHA-256 TBD
- [ ] Access conditions: CAPTCHA, authentication, rate limits as stated — location TBD · SHA-256 TBD
- [ ] Attribution wording required, if stated — location TBD · SHA-256 TBD
- [ ] Any official API/bulk/licence channel statement — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] Which channel (official API, licence, manual) is lawful for discovery and for judgment copies at our volumes? Answer/evidence: TBD
- [ ] What attribution to eCourts/court is required in app, exports and API responses? Answer/evidence: TBD

Sim tasks (this source):

- [ ] Capture terms/access-condition pages manually; never bypass CAPTCHA, authentication or rate limits to obtain evidence
- [ ] Record stated limits verbatim; do not test limits by automated fetching


### G0-SRC-004 — India Code

- Intended use: Statutes
- Starting status (unchanged): Blocked pending reuse review
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Reuse/copyright policy for bare Acts and amendments — location TBD · SHA-256 TBD
- [ ] Currency/update statement and amendment coverage — location TBD · SHA-256 TBD
- [ ] Attribution wording required, if stated — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] May bare Acts, amendments and state amendments be reproduced commercially, and what currency/update duty applies? Answer/evidence: TBD
- [ ] How must repealed/amended provisions be labelled to avoid misleading users? Answer/evidence: TBD

Sim tasks (this source):

- [ ] Capture reuse policy pages; note Act/amendment coverage statements
- [ ] List Punjab state amendments needed as a separate evidence item (TBD)


### G0-SRC-005 — NJDG

- Intended use: Statistics / metadata
- Starting status (unchanged): Blocked pending terms review
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Terms of use for NJDG statistics/metadata — location TBD · SHA-256 TBD
- [ ] Permitted reuse/redistribution statement, if any — location TBD · SHA-256 TBD
- [ ] Attribution wording required, if stated — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] May NJDG statistics/metadata be displayed commercially, and with what attribution and freshness labelling? Answer/evidence: TBD

Sim tasks (this source):

- [ ] Capture terms pages; record what data classes are offered (no bulk download for evidence)


### G0-SRC-006 — Other High Courts (Delhi/Allahabad/Bombay/Rajasthan/HP/etc.)

- Intended use: Priority 2 judgments
- Starting status (unchanged): Deferred
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Per-court terms/reuse policy (one sub-entry per court when activated) — location TBD · SHA-256 TBD
- [ ] Per-court attribution and anonymisation notices — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] Are terms uniform across High Courts or court-specific? (Assume court-specific until counsel confirms.) Answer/evidence: TBD

Sim tasks (this source):

- [ ] No capture while Deferred; when Babbu activates a court, split into its own G0-SRC row first
- [ ] Keep a candidate court list with priority reason: TBD


### G0-SRC-007 — Tribunals/commissions (NGT, consumer, NCLT/NCLAT)

- Intended use: Priority 3
- Starting status (unchanged): Deferred
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Per-tribunal terms/reuse policy (one sub-entry per tribunal when activated) — location TBD · SHA-256 TBD
- [ ] Per-tribunal privacy/anonymisation notices (consumer matters especially) — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] What privacy screening is required for consumer/tribunal records before any commercial display? Answer/evidence: TBD

Sim tasks (this source):

- [ ] No capture while Deferred; split per tribunal before any evidence work


### G0-SRC-008 — vanga/Dattam SC+HC compilation

- Intended use: Pilot corpus provenance
- Starting status (unchanged): CC-BY-4.0 stated; underlying-rights position for counsel
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Dataset licence text as published (CC-BY-4.0 statement) with capture + hash — location TBD · SHA-256 TBD
- [ ] Dataset documentation: provenance, courts/years, attribution to eCourts/court + Dattam/AWS as stated — location TBD · SHA-256 TBD
- [ ] Confirmation record: HC scraper code not run/copied (no licence file, solves CAPTCHA) — published S3 data only — location TBD · SHA-256 TBD
- [ ] Pilot manifest/counts reference (live B 10,731 / D 216; V2 B 10,508 / D 439) — provenance only, not clearance — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] What exactly does the dataset licence license, by whom, and what underlying Government/court rights remain unlicensed? Answer/evidence: TBD
- [ ] Does s.52(1)(q) or another basis support commercial use, with what attribution, privacy and takedown duties? Answer/evidence: TBD

Sim tasks (this source):

- [ ] Capture licence + documentation pages; hash them
- [ ] Reconcile pilot provenance note against dataset documentation; flag gaps, do not fill by assumption


### G0-SRC-009 — Vaquill

- Intended use: — (prohibited)
- Starting status (unchanged): Prohibited for this product
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Prohibition record only: PolyForm Shield code; competing data/search product use prohibited absent written licence — location TBD · SHA-256 TBD
- [ ] No terms capture for acquisition; no account, download or evaluation for this product — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] Only if Babbu ever directs otherwise: what written licence would be required? (No action until then.) Answer/evidence: TBD

Sim tasks (this source):

- [ ] Confirm prohibition entry stays in register; flag any accidental reference in code/data lineage


### G0-SRC-010 — NyayaShastra

- Intended use: — (unverified)
- Starting status (unchanged): Rights/provenance unverified; not a primary source
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Provenance note only: CC-BY tag stated, rights/provenance unverified — location TBD · SHA-256 TBD
- [ ] No acquisition; not a primary source for judgments — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] Is there any verified rights chain? (Treat as unusable unless counsel + evidence say otherwise.) Answer/evidence: TBD

Sim tasks (this source):

- [ ] Keep unverified flag; do not use to fill coverage gaps


### G0-SRC-011 — SCC Online / Manupatra / Law Finder

- Intended use: — (proprietary)
- Starting status (unchanged): Proprietary editorial material; never copy
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Never-copy record: headnotes, annotations, citator treatment and databases are proprietary editorial material — location TBD · SHA-256 TBD
- [ ] Independence log template for our own summaries/headnotes (author, date, source text used) — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] How must independently written summaries/headnotes be documented to prove independence from proprietary editorial material? Answer/evidence: TBD

Sim tasks (this source):

- [ ] Maintain never-copy entry; start independence log format for future editorial work (blank)


### G0-SRC-012 — TBD (new source)

- Intended use: TBD
- Starting status (unchanged): Not started
- Publisher / rights holder (as stated by source): TBD
- Courts, years and languages covered: TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms capture location: TBD
- Captured date/time (IST): TBD
- SHA-256: TBD
- Captured by: TBD
- Sim review / date: TBD
- Counsel answer / date: TBD
- Attribution required (exact wording, if stated): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Written permission required / requested / received: TBD
- Fees / licence cost (quote required until quoted): TBD
- Pack status: Not started

Evidence to capture:


- [ ] Full Section B entry from the Gate 0 template before any capture or use — location TBD · SHA-256 TBD

Counsel questions (this source):

- [ ] TBD — questions drafted only after source and intended use are named by Babbu/Sim Answer/evidence: TBD

Sim tasks (this source):

- [ ] No work until a source is named; never merge a new source into an existing row with different terms


## Consolidated counsel question bank

Numbered for the counsel engagement pack (template Sections C/D/F).
Answers must come from counsel in writing, recorded against evidence
IDs. Question phrasing is not a conclusion.

- [ ] G0-CNS-Q01 Judgment text copyright position for commercial
      reproduction, including Copyright Act s.52(1)(q) and any
      Government-work rights. Answer: TBD
- [ ] G0-CNS-Q02 Website/dataset terms vs underlying rights: what
      exactly is licensed, by whom, what remains unlicensed
      (incl. vanga/Dattam CC-BY-4.0 statement). Answer: TBD
- [ ] G0-CNS-Q03 Compilation/database rights and duties from
      assembling, chunking, indexing, embedding; commercial use of
      the resulting index. Answer: TBD
- [ ] G0-CNS-Q04 Editorial independence: never-copy confirmation for
      SCC Online / Manupatra / Law Finder material and documentation
      standard for our own summaries/headnotes. Answer: TBD
- [ ] G0-CNS-Q05 Exact attribution wording/placement per source in
      app, exports and API responses. Answer: TBD
- [ ] G0-CNS-Q06 Translations (Punjabi/Hindi) and AI summaries:
      rights, duties and labelling so summaries are never presented
      as court text. Answer: TBD
- [ ] G0-CNS-Q07 India Code statutes: reuse position, state
      amendments, currency/update duties. Answer: TBD
- [ ] G0-CNS-Q08 Takedown/correction process and propagation to
      indexes, caches, chunks, embeddings and backups. Answer: TBD
- [ ] G0-CNS-Q09 Moral rights/integrity: alteration duties; OCR text
      labelling vs official copy; Level A concordance standard.
      Answer: TBD
- [ ] G0-CNS-Q10 Privacy: screening categories (sexual-offence victim
      anonymity, POCSO, juvenile, matrimonial, sealed/in-camera,
      anonymisation-ordered), 50 hold-out disposition standard,
      false-negative sampling, redaction propagation. Answer: TBD
- [ ] G0-CNS-Q11 DPDP Act position: roles, notice, consent where
      required, retention, erasure, breach process for corpus
      personal data. Answer: TBD
- [ ] G0-CNS-Q12 Acquisition conduct: lawful channel per source,
      rate limits, per-tranche approval/provenance standard.
      Answer: TBD
- [ ] G0-CNS-Q13 Commercial uses per source (subscription search,
      RAG, AI summaries, downloads, API, org seats) and public
      coverage/claims wording. Answer: TBD
- [ ] G0-CNS-Q14 Pricing, advocate professional-conduct, tax/GST and
      consumer policy; terms/refund/privacy/AI-disclaimer review
      before paid launch. Answer: TBD
- [ ] Counsel answer document ID / hash / date: TBD

Hard prohibitions restated for the pack: Vaquill must not be used
for the competing commercial search/RAG product; eCourts CAPTCHA,
authentication, paywalls and rate limits must never be bypassed; no
proprietary headnotes/annotations/citator material may be copied.

## Sim task list (priority order)

1. [ ] Confirm evidence-folder location with Babbu: TBD. Set up
       `G0-SRC-001` … `G0-SRC-011` folders and the evidence index.
2. [ ] Priority 1 captures: G0-SRC-001 (SCI/DigiSCR), G0-SRC-002
       (PHHC), G0-SRC-003 (eCourts), G0-SRC-004 (India Code) —
       terms/reuse/access pages saved + hashed, fields above filled.
3. [ ] G0-SRC-008 vanga/Dattam provenance pack: licence +
       documentation captures, scraper non-use confirmation,
       pilot-count provenance note. No status upgrade.
4. [ ] G0-SRC-005 NJDG terms capture.
5. [ ] Prohibition/unverified records confirmed current:
       G0-SRC-009 Vaquill, G0-SRC-010 NyayaShastra, G0-SRC-011
       proprietary publishers; independence-log format started.
6. [ ] Privacy pack preparation (template Section D): hold-out
       disposition table shell (50 rows, reviewer/date/reason
       columns, all blank), screening-category list for counsel,
       false-negative sampling design draft. None cleared by Sim
       alone; disposition needs human/legal review.
7. [ ] Counsel engagement pack assembly (template Section G list):
       register, source/licensing registers, privacy report, owner
       decision pack, per-source captures, product description —
       each with version + SHA-256 recorded: TBD.
8. [ ] Deferred sources held: G0-SRC-006/007 stay Deferred until
       Babbu activates a named court/tribunal; then split rows first.
9. [ ] Weekly tracker update to Babbu/Monkey: pack status per
       source, evidence IDs added, blockers, counsel questions
       ready. Report counts as exact fractions (e.g. packs ready
       for counsel: n/11), never as Gate 0 progress percentage.
10. [ ] On counsel engagement (Babbu decision): send pack, log
        questions sent (G0-CNS-Q01…Q14 + per-source), record
        conditions verbatim in the template sign-off record.

## Evidence index placeholders

| Evidence ID | Document / capture | Location | SHA-256 | Captured by / date | Reviewed by / date |
|---|---|---|---|---|---|

| G0-SRC-001-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-002-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-003-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-004-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-005-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-006-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-007-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-008-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-009-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-010-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-SRC-011-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-PRV-001 | Privacy hold-out disposition table (shell) | TBD | TBD | TBD | TBD |
| G0-CNS-001 | Counsel question bank as sent | TBD | TBD | TBD | TBD |
| G0-OWN-001 | Babbu decisions (folder location, outreach, counsel route) | TBD | TBD | TBD | TBD |

## Pack completion definition

A per-source pack is `Ready for counsel` only when every evidence
item above is captured with location + SHA-256 + date, stated
conditions are quoted verbatim, silence is recorded as silence, and
Sim review is dated. A pack being ready does **not** clear the
source, close Gate 0, or authorise bulk ingestion, commercial use,
deployment, payments, publication or licensing. Gate 0 closure
requires the template Section I criteria in full: counsel written
opinion + conditions implemented, privacy checklist complete or
undispositioned material explicitly excluded with leak 0 at a named
head, and Babbu + Sim sign-off.

## Change log

| Date | Version | Change | By | Reviewed by |
|---|---|---|---|---|
| 2026-12-25 | 0.1-checklist | Per-source evidence pack checklist created unfilled at canonical base `de62c3e`; statuses unchanged, Gate 0 remains open | Monkey (Muse) | TBD |
| TBD | TBD | TBD | TBD | TBD |
