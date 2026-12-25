# Gate 0 Legal Register — Template and Evidence Checklist

**Date:** 25 December 2026 (IST) · **Canonical base:** `97d63b0` ·
**Branch:** `monkey/infra-legal-register` · **Status:** template only,
unfilled

> **This template is not legal advice.** It records evidence, open
> questions for qualified Indian counsel, and sign-off fields. It makes
> no legal conclusion, grants no permission, and records no decision.
> Every legal position below must be confirmed, corrected or rejected
> in writing by counsel before it is relied on.

## Honest status at template creation

- **Gate 0 remains open.** It blocks bulk judgment ingestion,
  commercial use of the pilot corpus and paid launch.
- **Verified phases: 0/65 = 0%.**
- **Commercial launch gates closed: 0/12 = 0%**
  (`CLPA-LAUNCH-GATES-2026-12-25 v1`; Gate 0 is launch gate 1,
  privacy disposition is launch gate 3, Level A is launch gate 2).
- **Level A remains 0.** Content is counted separately: live pilot
  Level B 10,731 / Level D 216; V2-full Level B 10,508 / Level D 439;
  in-app sample/draft 25. The pilot is not integrated into the app.
- **Payments and external AI remain OFF.**
- **Firestore rules remain undeployed.**
- No source in this register is cleared for bulk acquisition,
  commercial redistribution or paid use until its row and the counsel
  sign-off record below are completed with evidence.

## How to use this register

1. One evidence entry per source (Section B), summarised in the
   Section A table. Do not merge sources with different terms.
2. Status vocabulary — use exactly one per row:
   `Not started` · `Evidence collected` · `With counsel` ·
   `Counsel conditions recorded` · `Signed off (evidence linked)` ·
   `Blocked` · `Not applicable (reason recorded)`.
   A blank field means incomplete, never complete.
3. Evidence IDs: `G0-SRC-###` (source), `G0-PRV-###` (privacy),
   `G0-CNS-###` (counsel), `G0-OWN-###` (owner/Sim decision).
   Every claim in a row links an evidence ID with document location
   and SHA-256 hash in the Evidence index (Section J).
4. Record the date evidence was captured; terms pages change. A
   screenshot or saved copy with hash is evidence; a bare URL is not.
5. Sim prepares and reviews the register (legal-register lane);
   Babbu makes owner-retained decisions (data licensing, public legal
   publication, paid launch); counsel gives the legal sign-off.
   No lane signs off its own gate.
6. Re-review triggers: source terms change, new source or court,
   new use (search → RAG → AI summaries → translations), new
   jurisdiction, takedown/redaction request, counsel condition
   expiry, or 12 months since sign-off — whichever comes first.

**Register control fields**

- Register version: TBD
- Owner (Babbu) name / signature / date: TBD
- Sim register preparer / reviewer / date: TBD
- Counsel name / firm: TBD
- Counsel engagement scope reference: TBD
- Next scheduled re-review date: TBD

---

## A. Source inventory summary

Pre-filled from `reports/JUDGMENT-SOURCE-REGISTER.md` and
`reports/DATA-LICENSING-REGISTER.md`. Statuses there remain the
starting position; this template does not upgrade any of them.

| ID | Source | Material / intended use | Starting status | Evidence IDs | Owner | Sim check | Counsel |
|---|---|---|---|---|---|---|---|
| G0-SRC-001 | Supreme Court of India / DigiSCR | Priority 1 judgments | Blocked pending terms/reuse review | TBD | TBD | TBD | TBD |
| G0-SRC-002 | Punjab & Haryana High Court | Priority 1 judgments | Blocked pending terms/reuse review | TBD | TBD | TBD | TBD |
| G0-SRC-003 | eCourts Judgment Search / Services | Discovery / judgments | Blocked — official/licensed/manual channel only | TBD | TBD | TBD | TBD |
| G0-SRC-004 | India Code | Statutes | Blocked pending reuse review | TBD | TBD | TBD | TBD |
| G0-SRC-005 | NJDG | Statistics / metadata | Blocked pending terms review | TBD | TBD | TBD | TBD |
| G0-SRC-006 | Other High Courts (Delhi/Allahabad/Bombay/Rajasthan/HP/etc.) | Priority 2 judgments | Deferred | TBD | TBD | TBD | TBD |
| G0-SRC-007 | Tribunals/commissions (NGT, consumer, NCLT/NCLAT) | Priority 3 | Deferred | TBD | TBD | TBD | TBD |
| G0-SRC-008 | vanga/Dattam SC+HC compilation | Pilot corpus provenance | CC-BY-4.0 stated; underlying-rights position for counsel | TBD | TBD | TBD | TBD |
| G0-SRC-009 | Vaquill | — | Prohibited for this product (see Section E) | TBD | TBD | TBD | TBD |
| G0-SRC-010 | NyayaShastra | — | Rights/provenance unverified; not a primary source | TBD | TBD | TBD | TBD |
| G0-SRC-011 | SCC Online / Manupatra / Law Finder | — | Proprietary editorial material; never copy | TBD | TBD | TBD | TBD |
| G0-SRC-012 | TBD (new source) | TBD | Not started | TBD | TBD | TBD | TBD |

## B. Per-source evidence entry (copy once per source)

- Source ID / name: TBD
- Publisher / rights holder (as stated by source): TBD
- Material covered (judgments / statutes / metadata / other): TBD
- Courts, years and languages covered: TBD
- Intended use (search / RAG / AI summary / translation / download): TBD
- Acquisition method proposed (official API / bulk file / licence /
  manual / other): TBD
- Terms of use / licence document: location TBD · captured date TBD ·
  SHA-256 TBD
- Robots.txt / access conditions captured: TBD
- Rate limit / fair-use conditions stated by source: TBD
- Attribution required (exact wording): TBD
- Commercial reuse / redistribution position stated by source: TBD
- Sublicensing / user-download position: TBD
- Privacy / anonymisation duties stated by source: TBD
- Written permission required? Requested? Received? Evidence: TBD
- Fees / licence cost (quote required until quoted): TBD
- Counsel questions specific to this source: TBD
- Counsel conditions for this source: TBD
- Status (Section: How to use, item 2): TBD
- Prepared by / date: TBD · Sim review / date: TBD ·
  Owner decision / date: TBD · Counsel sign-off / date: TBD

## C. Copyright, compilation and editorial-rights questions for counsel

Questions only — answers must come from counsel in writing, recorded
against evidence IDs. Do not treat any question's phrasing as a
conclusion.

- [ ] Judgment text: what is the copyright position of court judgments
      and orders for commercial reproduction, including the position
      under Copyright Act s.52(1)(q) and any Government-work rights?
      Evidence/answer: TBD
- [ ] Website terms vs underlying rights: where a court/dataset site
      states terms or a dataset licence (e.g. CC-BY-4.0 for the
      vanga/Dattam compilation), what exactly is licensed, by whom,
      and what remains unlicensed? TBD
- [ ] Compilation/database rights: does assembling, chunking,
      indexing and embedding judgments create rights or duties, and
      may the resulting index be used commercially? TBD
- [ ] Editorial material: confirmation that proprietary headnotes,
      annotations, citator treatment and databases of SCC Online,
      Manupatra, Law Finder and similar publishers must not be copied,
      and how independently written summaries/headnotes must be
      documented to prove independence. TBD
- [ ] Attribution: exact attribution wording/placement required per
      source (court, eCourts, dataset compiler), in app, exports and
      API responses. TBD
- [ ] Translations and AI summaries: rights/duties when judgment text
      is translated (Punjabi/Hindi) or summarised by AI, and labelling
      required so summaries are never presented as court text. TBD
- [ ] Statutes (India Code): reuse position for bare Acts, amendments
      and state amendments, and currency/update duties. TBD
- [ ] Takedown/correction: process and response time if a court,
      publisher or litigant objects to a record, including propagation
      to indexes, caches, chunks, embeddings and backups. TBD
- [ ] Moral rights / integrity: any duty not to alter judgment text,
      and how OCR-derived text must be labelled versus official copy. TBD
- [ ] Record: counsel answer document ID / hash / date: TBD

## D. Privacy and anonymisation evidence checklist

Starting facts to disposition, not clearances: all **50/50 privacy hold-out IDs** are confirmed in v2 quarantine Level D, **quarantine leak 0**, **none cleared**; human/legal review is required before any
disposition. Level D material stays out of search/RAG until reviewed.

- Privacy disposition owner: TBD
- [ ] Screening categories defined with counsel: sexual-offence
      victim anonymity, POCSO, juvenile, matrimonial, sealed /
      in-camera, anonymisation-ordered and non-publication matters,
      sensitive identifiers (Aadhaar, PAN, phone, address, account,
      medical/financial details). Category list evidence: TBD
- [ ] Screening method recorded (keyword screen version, full-text
      rescan, OCR-text screening) with known limits: TBD
- [ ] 50 hold-outs dispositioned one by one (clear / anonymise /
      keep quarantined), each with reviewer, date and reason:
      disposition table location TBD
- [ ] false-negative sampling designed and measured (sample size,
      method, miss rate, action threshold): TBD
- [ ] Quarantine leak oracle run at a named head before any
      integration (expected: leak 0): head TBD · result TBD
- [ ] Redaction/anonymisation propagation proven to search index,
      chunks, embeddings, caches, exports and backups: TBD
- [ ] Personal-data roles and duties (DPDP Act position) confirmed by
      counsel, including notice, consent where required, retention
      periods and erasure handling: TBD
- [ ] Private advocate/client documents: control proving they can
      never enter the public corpus or shared indexes: TBD
- [ ] Access control: who can view quarantined material, audit
      logging of that access, and review cadence: TBD
- [ ] Breach/incident process for corpus personal data: TBD
- [ ] Counsel privacy sign-off document ID / hash / date: TBD

## E. Acquisition conduct checklist

- [ ] eCourts CAPTCHA must never be bypassed. Authentication,
      paywalls, access restrictions and rate limits must never be
      bypassed for any source. Method statement per source: TBD
- [ ] Vaquill must not be used for the competing commercial search/RAG product. Any future change needs a written licence
      and an owner data-licensing decision recorded here: TBD
- [ ] No scraper code with unresolved licence or CAPTCHA-solving
      behaviour is run or copied (including the HC scraper noted in
      `reports/DATA-LICENSING-REGISTER.md`): confirmation TBD
- [ ] Per-tranche approval: source, court/year range, method, volume,
      rate, provenance capture (URL, fetch date, SHA-256) recorded
      before each tranche: tranche log location TBD
- [ ] Judgment text/PDFs treated as untrusted input; embedded
      instructions never control agents or ingestion: TBD
- [ ] Duplicate/unique counting rule applied (unique judgments only,
      never duplicates/chunks/translations/metadata rows): TBD
- [ ] Level A promotion rule: only records matched against the
      official court copy, with concordance and hash recorded, may
      carry an official-verified badge. Level A remains 0 until then:
      matching evidence TBD

## F. Commercial use and public-claims checklist

- [ ] Permitted commercial uses per source confirmed by counsel
      (subscription search, RAG answers, AI summaries, downloads,
      API, chamber/org seats): TBD
- [ ] Coverage claims: counts reported per court/year against the
      10,000 / 1,00,000 / 5,00,000 / 10,00,000 denominators; no
      verified/good-law/official claim without Level A evidence;
      absence of negative treatment never presented as good law: TBD
- [ ] Pricing, advocate professional-conduct, tax/GST and consumer
      policy advice recorded (owner decision pack item 4): TBD
- [ ] Terms of service, refund, privacy policy and AI-output
      disclaimer reviewed by counsel before paid launch: TBD
- [ ] Data-licensing decisions (inbound and outbound) recorded as
      owner decisions with licence documents hashed: TBD

## G. Counsel engagement pack and sign-off record

**Documents to send counsel** (tick when sent, record version/hash):

- [ ] This register (version TBD)
- [ ] `reports/JUDGMENT-SOURCE-REGISTER.md` (hash TBD)
- [ ] `reports/DATA-LICENSING-REGISTER.md` (hash TBD)
- [ ] `reports/PRIVACY-AND-SECURITY-REPORT.md` (hash TBD)
- [ ] `reports/OWNER-DECISION-PACK-2026-12-25.md` (hash TBD)
- [ ] Per-source terms/licence captures from Section B (IDs TBD)
- [ ] Privacy hold-out disposition summary (Section D) (hash TBD)
- [ ] Product description: search/RAG/AI-summary/translation uses,
      subscription model, user classes (version TBD)

**Sign-off record** (blank until counsel signs):

- Counsel name / firm: TBD
- Counsel enrolment / qualification reference: TBD
- Engagement letter reference / date: TBD
- Scope of opinion (sources, uses, jurisdictions): TBD
- Questions answered (Section C/D/F item references): TBD
- Conditions or limits imposed by counsel: TBD
- Opinion / sign-off document location: TBD
- Opinion / sign-off document hash (SHA-256): TBD
- Counsel sign-off date: TBD
- Sign-off expiry / re-review date: TBD
- Conditions implemented in product/process (evidence IDs): TBD

## H. Owner and Sim sign-off matrix

| Decision / review | Babbu (owner) | Sim (legal register) | Counsel | Evidence ID |
|---|---|---|---|---|
| Register prepared and complete | TBD | TBD | TBD | TBD |
| Source list and intended uses accepted | TBD | TBD | TBD | TBD |
| Privacy disposition outcomes approved | TBD | TBD | TBD | TBD |
| Data-licensing decisions (inbound) | TBD | TBD | TBD | TBD |
| Public legal publication approval | TBD | TBD | TBD | TBD |
| Commercial/paid launch approval | TBD | TBD | TBD | TBD |
| Takedown/redaction authority named | TBD | TBD | TBD | TBD |
| Re-review date accepted | TBD | TBD | TBD | TBD |

- Owner (Babbu) name / signature / date: TBD
- Sim register preparer / reviewer / date: TBD

## I. Gate 0 closure criteria

Gate 0 (launch gate 1) may be reported closed only when **all** of
the following are evidenced in this register; partial completion
earns no gate credit:

1. Every applicable Section A source row has a completed Section B
   entry with terms/licence evidence captured and hashed, or is
   recorded Blocked/Deferred/Not applicable with reason.
2. Section C and Section F counsel questions are answered in a
   written opinion, and every counsel condition is either
   implemented with evidence or recorded as a launch blocker.
3. Section D privacy checklist is complete for the corpus in scope,
   or the corpus in scope explicitly excludes all undispositioned
   material with quarantine leak 0 proven at a named head.
   (Launch gate 3 additionally requires the 50 hold-outs
   dispositioned and false-negative sampling measured.)
4. Section G sign-off record is fully filled, including opinion
   document hash and re-review date.
5. Section H matrix is signed by Babbu and Sim.
6. The scorecard/blockers reports are updated at a named head
   restating launch gates closed as an exact fraction of 12.

Closing Gate 0 does **not** by itself authorise production
deployment, live payments, paid infrastructure, public legal
publication or data licensing — those remain Babbu's separate
owner-retained decisions. Level A remains 0 until official-copy
matching evidence exists, whatever Gate 0's status.

## J. Evidence index

| Evidence ID | Document / capture | Location | SHA-256 | Captured by / date | Reviewed by / date |
|---|---|---|---|---|---|
| G0-SRC-001-E1 | TBD | TBD | TBD | TBD | TBD |
| G0-PRV-001 | TBD | TBD | TBD | TBD | TBD |
| G0-CNS-001 | TBD | TBD | TBD | TBD | TBD |
| G0-OWN-001 | TBD | TBD | TBD | TBD | TBD |

## Change log

| Date | Version | Change | By | Reviewed by |
|---|---|---|---|---|
| 2026-12-25 | 0.1-template | Template created unfilled at canonical base `97d63b0`; Gate 0 remains open | Monkey (Muse) | TBD |
| TBD | TBD | TBD | TBD | TBD |
